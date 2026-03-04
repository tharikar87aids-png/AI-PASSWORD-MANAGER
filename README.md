# NeuralVault · AI Password Manager

A full-stack AI-powered password manager with a Python ML backend and a
cyberpunk-themed browser frontend split into clean, separate files.

---

## 📁 File Structure

```
neuralvault/
│
├── index.html      ← HTML structure & layout (all views, modals)
├── style.css       ← All CSS: variables, components, animations, responsive
├── app.js          ← All JavaScript: ML engine, vault, UI, AI chat
└── backend.py      ← Python ML backend server (no external deps)
```

---

## 🚀 How to Run

### Step 1 — Start the Python ML backend

```bash
python3 backend.py
```

The server starts at **http://localhost:8765** and prints a status banner.

### Step 2 — Open the frontend

Open `index.html` in your browser. No build step or server needed for the frontend.

```bash
# macOS / Linux
open index.html

# Or just double-click index.html in your file manager
```

> **Note:** The frontend works fully offline too — it has a built-in JavaScript
> ML fallback that mirrors the Python logic when the backend is unavailable.

---

## 🧠 ML Modules (backend.py)

| Module                    | Algorithm                              | Purpose                          |
|---------------------------|----------------------------------------|----------------------------------|
| `PasswordStrengthML`      | Shannon entropy + feature engineering  | Score passwords 0–100            |
| `SmartPasswordGenerator`  | Entropy-maximized generation           | Create strong passwords          |
| `PasswordRiskDetector`    | KNN-inspired anomaly + hash matching   | Scan vault for risks             |

### ML Features Extracted Per Password

- **Length** — scored on a non-linear scale
- **Uppercase / Lowercase / Digit / Symbol** — character class diversity
- **Shannon Entropy** — information content in bits
- **Common password check** — matched against breach dataset
- **Sequential penalty** — detects `abc`, `123`, etc.
- **Repeated char penalty** — detects `aaa`, `111`, etc.
- **Breach pattern matching** — 10 regex-based anomaly signatures

---

## 🌐 REST API (backend.py)

```
GET  /health
     → { status, version, modules[] }

GET  /analyze?password=MyPass123!
     → { score, label, color, entropy, crack_time, features, suggestions }

GET  /generate?style=random&length=16
     → { password, analysis, style }
     styles: random | memorable | passphrase | pin

POST /analyze-vault
     Body: { "passwords": [{ "site": "GitHub", "password": "abc" }] }
     → { entries[], overall_risk }
```

---

## 💻 Frontend Modules (app.js)

| Function                  | Purpose                                          |
|---------------------------|--------------------------------------------------|
| `localAnalyze(pwd)`       | JS ML engine (Shannon entropy + weighted score)  |
| `localGenerate(style, n)` | JS password generator (4 styles)                 |
| `analyze(pwd)`            | Try Python backend → fallback to local JS        |
| `generatePassword()`      | Generate + display + score a new password        |
| `runRiskScan()`           | POST vault to backend for full risk analysis     |
| `sendChat()`              | Send message to Claude AI (security advisor)     |
| `renderVault()`           | Render vault table with strength indicators      |
| `saveEntry()`             | Add + analyze + save a new vault entry           |
| `updateDashboard()`       | Compute stats and update the risk gauge          |

---

## 🔒 Security Notes

- All passwords are stored in **localStorage** (client-side only)
- The Python backend never logs or stores passwords
- Passwords are fingerprinted with SHA-256 for reuse detection (raw password never stored or sent unnecessarily)
- AI chat context uses aggregate vault stats only, never raw passwords

---

## 📦 Dependencies

| Layer    | Dependencies                          |
|----------|---------------------------------------|
| Frontend | None (vanilla HTML/CSS/JS)            |
| Fonts    | Google Fonts (Space Mono + Syne)      |
| AI Chat  | Anthropic Claude API (optional)       |
| Backend  | Python 3.7+ standard library only     |

No `pip install` required. No `npm install` required.