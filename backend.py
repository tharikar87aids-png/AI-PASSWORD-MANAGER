
from flask import Flask, request, jsonify
from flask_cors import CORS
import math
import random
import string

app = Flask(__name__)
CORS(app)

COMMON_PASSWORDS = set([
	"password", "123456", "password123", "admin", "letmein",
	"qwerty", "abc123", "monkey", "1234567890", "iloveyou",
	"princess", "dragon", "master", "sunshine", "welcome",
	"shadow", "superman", "michael", "football", "baseball"
])


def analyze_password(pwd: str):
	if not pwd:
		return {"score": 0, "label": "Empty", "color": "#555", "features": {},
				"suggestions": [], "entropy": 0, "crack_time": "—"}

	length = len(pwd)
	has_up = any(c.isupper() for c in pwd)
	has_low = any(c.islower() for c in pwd)
	has_digit = any(c.isdigit() for c in pwd)
	has_sym = any(not c.isalnum() for c in pwd)
	common = pwd.lower() in COMMON_PASSWORDS

	# Shannon entropy
	freq = {}
	for c in pwd:
		freq[c] = freq.get(c, 0) + 1
	entropy = 0.0
	for f in freq.values():
		p = f / length
		entropy -= p * math.log2(p)
	entropy_score = min(entropy / 4.5, 1.0)

	# sequential and repeated penalties
	seq_penalty = 0.0
	rep_penalty = 0.0
	for i in range(length - 2):
		if ord(pwd[i+1]) - ord(pwd[i]) == 1 and ord(pwd[i+2]) - ord(pwd[i+1]) == 1:
			seq_penalty += 0.05
	for i in range(length - 1):
		if pwd[i] == pwd[i+1]:
			rep_penalty += 0.03

	score = 0
	if length >= 16:
		score += 25
	elif length >= 12:
		score += 18
	elif length >= 8:
		score += 10
	elif length >= 6:
		score += 5
	else:
		score += 2

	if has_up: score += 10
	if has_low: score += 10
	if has_digit: score += 10
	if has_sym: score += 15

	score += round(entropy_score * 25)
	if common:
		score = max(0, score - 50)
	score -= round(min(seq_penalty, 0.3) * 100)
	score -= round(min(rep_penalty, 0.2) * 100)
	score = max(0, min(100, score))

	if score >= 80:
		label, color = "Very Strong", "#00e676"
	elif score >= 60:
		label, color = "Strong", "#69f0ae"
	elif score >= 40:
		label, color = "Moderate", "#ffab40"
	elif score >= 20:
		label, color = "Weak", "#ff7043"
	else:
		label, color = "Very Weak", "#f44336"

	suggestions = []
	if length < 12:
		suggestions.append("Use at least 12 characters for better security.")
	if not has_up:
		suggestions.append("Add uppercase letters (A–Z).")
	if not has_low:
		suggestions.append("Add lowercase letters (a–z).")
	if not has_digit:
		suggestions.append("Include numbers (0–9).")
	if not has_sym:
		suggestions.append("Add special characters (!@#$%^&*).")
	if common:
		suggestions.append("This is a commonly used password — avoid it!")
	if seq_penalty > 0.1:
		suggestions.append("Avoid sequential characters like 'abc' or '123'.")
	if rep_penalty > 0.1:
		suggestions.append("Avoid repeated characters like 'aaa' or '111'.")
	if not suggestions:
		suggestions.append("Great password! Keep it safe and unique.")

	if score >= 80:
		crack_time = "Centuries"
	elif score >= 60:
		crack_time = "Years"
	elif score >= 40:
		crack_time = "Days to Months"
	elif score >= 20:
		crack_time = "Hours to Days"
	else:
		crack_time = "Seconds to Minutes"

	return {
		"score": score,
		"label": label,
		"color": color,
		"entropy": round(entropy, 2),
		"crack_time": crack_time,
		"suggestions": suggestions,
		"features": {
			"has_upper": has_up,
			"has_lower": has_low,
			"has_digit": has_digit,
			"has_symbol": has_sym,
			"length": length
		}
	}


def generate_password(style: str, length: int):
	SYMBOLS = "!@#$%^&*-_=+"
	DIGITS = string.digits
	UPPER = string.ascii_uppercase
	LOWER = string.ascii_lowercase
	ALL = UPPER + LOWER + DIGITS + SYMBOLS

	if style == "pin":
		return ''.join(random.choice(DIGITS) for _ in range(length))
	if style == "passphrase":
		words = ["Falcon","Storm","River","Blade","Quantum","Nexus","Cipher","Titan","Vortex","Ember",
				 "Arctic","Solar","Prism","Vector","Atlas","Comet","Matrix","Orbit","Zenith","Lyric"]
		chosen = random.sample(words, 3)
		sep = random.choice("-_!@#")
		num = random.randint(10, 99)
		return f"{chosen[0]}{sep}{chosen[1]}{num}{sep}{chosen[2]}"
	if style == "memorable":
		words = ["Falcon","Storm","River","Blade","Quantum","Nexus","Cipher","Titan","Vortex","Ember"]
		return (random.choice(words) + random.choice(SYMBOLS) + random.choice(words) + str(random.randint(100,999)))[:length]

	# random default
	# ensure at least one of each class
	pwd_chars = [random.choice(UPPER), random.choice(LOWER), random.choice(DIGITS), random.choice(SYMBOLS)]
	pwd_chars += [random.choice(ALL) for _ in range(max(0, length - 4))]
	random.shuffle(pwd_chars)
	return ''.join(pwd_chars)[:length]


@app.route('/health')
def health():
	return jsonify({"status": "ok"})


@app.route('/analyze')
def analyze_route():
	pwd = request.args.get('password', '')
	res = analyze_password(pwd)
	return jsonify(res)


@app.route('/generate')
def generate_route():
	style = request.args.get('style', 'random')
	try:
		length = int(request.args.get('length', '16'))
	except ValueError:
		length = 16
	length = max(4, min(64, length))
	pwd = generate_password(style, length)
	analysis = analyze_password(pwd)
	return jsonify({"password": pwd, "analysis": analysis})


if __name__ == '__main__':
	app.run(host='0.0.0.0', port=8765)
