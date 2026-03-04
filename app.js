/**
 * ═══════════════════════════════════════════════════════════════
 * NeuralVault · AI Password Manager
 * app.js — All client-side logic: ML, vault, UI, AI chat
 * ═══════════════════════════════════════════════════════════════
 */

"use strict";

// ─── CONFIG ──────────────────────────────────────────────────────────────────
const BACKEND      = "http://localhost:8765";
const CLAUDE_MODEL = "claude-sonnet-4-20250514";
const CLAUDE_API   = "https://api.anthropic.com/v1/messages";

// ─── STATE ───────────────────────────────────────────────────────────────────
let vault         = JSON.parse(localStorage.getItem("nv_vault") || "[]");
let currentStyle  = "random";
let lastGenerated = "";
let analyzeTimer  = null;
let analyzeVis    = false;
let modalPwdVis   = false;

// ─── NAVIGATION ──────────────────────────────────────────────────────────────
/**
 * Switch between dashboard / vault / analyzer / generator / risk / chat
 */
function switchView(id) {
  document.querySelectorAll(".view").forEach(v => v.classList.remove("active"));
  document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));

  const view = document.getElementById("view-" + id);
  if (view) view.classList.add("active");

  // Mark matching nav button active
  document.querySelectorAll(".nav-btn").forEach(b => {
    if (b.getAttribute("data-view") === id) b.classList.add("active");
  });

  // Lifecycle hooks per view
  if (id === "dashboard") updateDashboard();
  if (id === "vault")     renderVault();
}

// ─── BACKEND HEALTH CHECK ────────────────────────────────────────────────────
async function checkBackend() {
  const dot    = document.getElementById("serverDot");
  const status = document.getElementById("serverStatus");
  try {
    const r = await fetch(`${BACKEND}/health`, { signal: AbortSignal.timeout(2000) });
    await r.json();
    dot.classList.remove("offline");
    status.textContent = "ML Engine Active";
    return true;
  } catch {
    dot.classList.add("offline");
    status.textContent = "ML Offline · Local Mode";
    return false;
  }
}

// ─── LOCAL ML ENGINE (JavaScript fallback) ───────────────────────────────────
/**
 * Mirrors the Python ML logic for offline use.
 * Uses Shannon entropy + feature engineering + weighted scoring.
 */
const COMMON_PASSWORDS = new Set([
  "password", "123456", "password123", "admin", "letmein",
  "qwerty", "abc123", "monkey", "1234567890", "iloveyou",
  "princess", "dragon", "master", "sunshine", "welcome",
  "shadow", "superman", "michael", "football", "baseball"
]);

function localAnalyze(pwd) {
  if (!pwd) return { score: 0, label: "Empty", color: "#555", features: {}, suggestions: [], entropy: 0, crack_time: "—" };

  const len    = pwd.length;
  const hasUp  = /[A-Z]/.test(pwd);
  const hasLow = /[a-z]/.test(pwd);
  const hasDig = /\d/.test(pwd);
  const hasSym = /[^a-zA-Z0-9]/.test(pwd);
  const common = COMMON_PASSWORDS.has(pwd.toLowerCase());

  // Shannon entropy
  const freq = {};
  for (const c of pwd) freq[c] = (freq[c] || 0) + 1;
  let entropy = 0;
  for (const f of Object.values(freq)) {
    const p = f / len;
    entropy -= p * Math.log2(p);
  }
  const entropyScore = Math.min(entropy / 4.5, 1);

  // Sequential / repeated penalties
  let seqPenalty = 0, repPenalty = 0;
  for (let i = 0; i < len - 2; i++) {
    if (pwd.charCodeAt(i + 1) - pwd.charCodeAt(i) === 1 &&
        pwd.charCodeAt(i + 2) - pwd.charCodeAt(i + 1) === 1) seqPenalty += 0.05;
  }
  for (let i = 0; i < len - 1; i++) {
    if (pwd[i] === pwd[i + 1]) repPenalty += 0.03;
  }

  // Weighted scoring
  let score = 0;
  if      (len >= 16) score += 25;
  else if (len >= 12) score += 18;
  else if (len >= 8)  score += 10;
  else if (len >= 6)  score += 5;
  else                score += 2;

  if (hasUp)  score += 10;
  if (hasLow) score += 10;
  if (hasDig) score += 10;
  if (hasSym) score += 15;

  score += Math.round(entropyScore * 25);
  if (common) score = Math.max(0, score - 50);
  score -= Math.round(Math.min(seqPenalty, 0.3) * 100);
  score -= Math.round(Math.min(repPenalty, 0.2) * 100);
  score = Math.max(0, Math.min(100, score));

  // Label & color
  let label, color;
  if      (score >= 80) [label, color] = ["Very Strong", "#00e676"];
  else if (score >= 60) [label, color] = ["Strong",      "#69f0ae"];
  else if (score >= 40) [label, color] = ["Moderate",    "#ffab40"];
  else if (score >= 20) [label, color] = ["Weak",        "#ff7043"];
  else                  [label, color] = ["Very Weak",   "#f44336"];

  // Suggestions
  const suggestions = [];
  if (len < 12)              suggestions.push("Use at least 12 characters for better security.");
  if (!hasUp)                suggestions.push("Add uppercase letters (A–Z).");
  if (!hasLow)               suggestions.push("Add lowercase letters (a–z).");
  if (!hasDig)               suggestions.push("Include numbers (0–9).");
  if (!hasSym)               suggestions.push("Add special characters (!@#$%^&*).");
  if (common)                suggestions.push("This is a commonly used password — avoid it!");
  if (seqPenalty > 0.1)      suggestions.push("Avoid sequential characters like 'abc' or '123'.");
  if (repPenalty > 0.1)      suggestions.push("Avoid repeated characters like 'aaa' or '111'.");
  if (!suggestions.length)   suggestions.push("Great password! Keep it safe and unique.");

  // Crack time estimate
  let crack_time;
  if      (score >= 80) crack_time = "Centuries";
  else if (score >= 60) crack_time = "Years";
  else if (score >= 40) crack_time = "Days to Months";
  else if (score >= 20) crack_time = "Hours to Days";
  else                  crack_time = "Seconds to Minutes";

  return {
    score, label, color,
    entropy: parseFloat(entropy.toFixed(2)),
    crack_time, suggestions,
    features: { has_upper: hasUp, has_lower: hasLow, has_digit: hasDig, has_symbol: hasSym, length: len }
  };
}

/**
 * Try Python ML backend first; fall back to local JS ML engine.
 */
async function analyze(pwd) {
  if (!pwd) return null;
  try {
    const r = await fetch(
      `${BACKEND}/analyze?password=${encodeURIComponent(pwd)}`,
      { signal: AbortSignal.timeout(1500) }
    );
    return await r.json();
  } catch {
    return localAnalyze(pwd);
  }
}

// ─── LOCAL PASSWORD GENERATOR (JS fallback) ──────────────────────────────────
const WORD_LIST = [
  "Falcon","Storm","River","Blade","Quantum","Nexus","Cipher","Titan","Vortex","Ember",
  "Arctic","Solar","Prism","Vector","Atlas","Comet","Matrix","Orbit","Zenith","Lyric",
  "Ghost","Nova","Phoenix","Ranger","Cobra","Eagle","Maverick","Specter","Hydra","Inferno"
];
const SYMBOLS = "!@#$%^&*-_=+";
const DIGITS  = "0123456789";
const UPPER   = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWER   = "abcdefghijklmnopqrstuvwxyz";
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS;

function randItem(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function randChar(str) { return str[Math.floor(Math.random() * str.length)]; }

function localGenerate(style, length) {
  if (style === "pin") {
    return Array.from({ length }, () => randChar(DIGITS)).join("");
  }
  if (style === "passphrase") {
    const words = [...WORD_LIST].sort(() => Math.random() - 0.5).slice(0, 4);
    const sep   = randChar("-_!@#");
    const num   = Math.floor(Math.random() * 90) + 10;
    return `${words[0]}${sep}${words[1]}${num}${sep}${words[2]}`;
  }
  if (style === "memorable") {
    const w1  = randItem(WORD_LIST);
    const w2  = randItem(WORD_LIST);
    const num = Math.floor(Math.random() * 900) + 100;
    const sym = randChar(SYMBOLS);
    return `${w1}${sym}${w2}${num}`.substring(0, length);
  }
  // Random (default)
  const base = [
    randChar(UPPER), randChar(LOWER), randChar(DIGITS), randChar(SYMBOLS),
    ...Array.from({ length: Math.max(0, length - 4) }, () => randChar(ALL_CHARS))
  ];
  return base.sort(() => Math.random() - 0.5).join("");
}

// ─── ANALYZER VIEW ────────────────────────────────────────────────────────────
function toggleAnalyzeVisibility() {
  analyzeVis = !analyzeVis;
  const el = document.getElementById("analyzeInput");
  el.type = analyzeVis ? "text" : "password";
}

function analyzePassword(pwd) {
  clearTimeout(analyzeTimer);
  if (!pwd) { resetAnalyzer(); return; }
  analyzeTimer = setTimeout(async () => {
    const res = await analyze(pwd);
    if (res) renderAnalyzerResult(res);
  }, 280);
}

function renderAnalyzerResult(res) {
  const bar       = document.getElementById("analyzeBar");
  const labelEl   = document.getElementById("analyzeLabel");
  const scoreEl   = document.getElementById("analyzeScore");
  const entEl     = document.getElementById("analyzeEntropy");
  const crackEl   = document.getElementById("analyzeCrack");
  const suggBox   = document.getElementById("suggestionsBox");

  bar.style.width      = res.score + "%";
  bar.style.background = res.color;
  labelEl.textContent  = res.label;
  labelEl.style.color  = res.color;
  scoreEl.textContent  = `Score: ${res.score}/100`;
  entEl.textContent    = res.entropy ?? "—";
  crackEl.textContent  = res.crack_time || "—";

  const f = res.features || {};
  setChip("chip-upper",  f.has_upper);
  setChip("chip-lower",  f.has_lower);
  setChip("chip-digit",  f.has_digit);
  setChip("chip-symbol", f.has_symbol);

  const good = res.score >= 80;
  suggBox.innerHTML = (res.suggestions || []).map(s =>
    `<div class="suggestion-item ${good ? "good" : ""}">
       <span>${good ? "✓" : "→"}</span> ${esc(s)}
     </div>`
  ).join("");
}

function setChip(id, active) {
  const el = document.getElementById(id);
  if (el) el.className = "feature-chip" + (active ? " active" : "");
}

function resetAnalyzer() {
  document.getElementById("analyzeBar").style.width  = "0";
  document.getElementById("analyzeLabel").textContent = "Waiting...";
  document.getElementById("analyzeLabel").style.color = "var(--muted)";
  document.getElementById("analyzeScore").textContent = "Score: —";
  document.getElementById("analyzeEntropy").textContent = "—";
  document.getElementById("analyzeCrack").textContent  = "—";
  document.getElementById("suggestionsBox").innerHTML  = "";
  ["chip-upper","chip-lower","chip-digit","chip-symbol"].forEach(id => setChip(id, false));
}

// ─── GENERATOR VIEW ───────────────────────────────────────────────────────────
function selectStyle(btn, style) {
  document.querySelectorAll(".style-btn").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  currentStyle = style;
  const lenRow = document.getElementById("lenSlider")?.parentElement;
  if (lenRow) lenRow.style.display = (style === "passphrase") ? "none" : "block";
}

async function generatePassword() {
  const length  = parseInt(document.getElementById("lenSlider")?.value || "16");
  const out     = document.getElementById("genOutput");
  const strBox  = document.getElementById("genStrength");

  out.style.color = "var(--muted)";
  out.textContent = "Generating…";

  let pwd, analysis;

  try {
    const url = `${BACKEND}/generate?style=${currentStyle}&length=${length}`;
    const r   = await fetch(url, { signal: AbortSignal.timeout(2000) });
    const d   = await r.json();
    pwd      = d.password;
    analysis = d.analysis;
  } catch {
    pwd      = localGenerate(currentStyle, length);
    analysis = localAnalyze(pwd);
  }

  lastGenerated      = pwd;
  out.textContent    = pwd;
  out.style.color    = "var(--text)";
  strBox.style.display = "block";

  document.getElementById("genBar").style.width      = analysis.score + "%";
  document.getElementById("genBar").style.background = analysis.color;
  document.getElementById("genLabel").textContent    = analysis.label;
  document.getElementById("genLabel").style.color    = analysis.color;
  document.getElementById("genScore").textContent    = `Score: ${analysis.score}/100`;
}

function copyGenerated() {
  if (!lastGenerated) return;
  navigator.clipboard.writeText(lastGenerated).then(showFlash);
}

function saveGenerated() {
  if (!lastGenerated) lastGenerated = localGenerate("random", 16);
  document.getElementById("m-pwd").value = lastGenerated;
  modalAnalyze(lastGenerated);
  openAddModal();
}

function fillGenerated() {
  if (!lastGenerated) lastGenerated = localGenerate("random", 16);
  document.getElementById("m-pwd").value = lastGenerated;
  modalAnalyze(lastGenerated);
}

// ─── VAULT ────────────────────────────────────────────────────────────────────
function saveVault() {
  localStorage.setItem("nv_vault", JSON.stringify(vault));
  const badge = document.getElementById("vaultCount");
  if (badge) badge.textContent = vault.length;
}

function renderVault() {
  const wrap = document.getElementById("vaultTableWrap");
  if (!wrap) return;

  if (!vault.length) {
    wrap.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🔒</div>
        <p>Your vault is empty.<br>Add your first password to get started.</p>
      </div>`;
    return;
  }

  wrap.innerHTML = `
    <table class="vault-table">
      <thead>
        <tr>
          <th>Site</th><th>Username</th><th>Password</th><th>Strength</th><th>Actions</th>
        </tr>
      </thead>
      <tbody>
        ${vault.map((e, i) => buildVaultRow(e, i)).join("")}
      </tbody>
    </table>`;
}

function buildVaultRow(e, i) {
  const a     = e.analysis || localAnalyze(e.password);
  const color = a.color || "var(--muted)";
  return `
    <tr>
      <td>
        <div class="site-name">${esc(e.site)}</div>
        <div class="site-url">${esc(e.url || "")}</div>
      </td>
      <td style="font-family:var(--font-mono);font-size:.8rem">${esc(e.username || "")}</td>
      <td>
        <div class="pwd-masked"
             onclick="togglePwdCell(this,'${esc(e.password)}')"
             title="Click to reveal">
          ••••••••
        </div>
      </td>
      <td>
        <div style="display:flex;align-items:center;gap:8px">
          <div class="mini-bar">
            <div class="mini-bar-fill" style="width:${a.score}%;background:${color}"></div>
          </div>
          <span style="font-size:.7rem;font-family:var(--font-mono);color:${color}">${a.label}</span>
        </div>
      </td>
      <td>
        <div class="actions-cell">
          <button class="btn btn-ghost btn-sm" onclick="copyPwd(${i})">📋</button>
          <button class="btn btn-danger btn-sm" onclick="deleteEntry(${i})">🗑</button>
        </div>
      </td>
    </tr>`;
}

function togglePwdCell(el, pwd) {
  el.textContent = el.textContent.trim() === "••••••••" ? pwd : "••••••••";
}

function copyPwd(i) {
  navigator.clipboard.writeText(vault[i].password).then(showFlash);
}

function deleteEntry(i) {
  if (!confirm(`Delete entry for "${vault[i].site}"?`)) return;
  vault.splice(i, 1);
  saveVault();
  renderVault();
  updateDashboard();
}

// ─── ADD MODAL ────────────────────────────────────────────────────────────────
function openAddModal() {
  document.getElementById("addModal").classList.add("open");
}

function closeModal() {
  document.getElementById("addModal").classList.remove("open");
  ["m-site", "m-url", "m-user", "m-pwd"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  document.getElementById("modalBar").style.width   = "0";
  document.getElementById("modalStrLabel").textContent = "";
}

function toggleModalPwd() {
  modalPwdVis = !modalPwdVis;
  const el = document.getElementById("m-pwd");
  if (el) el.type = modalPwdVis ? "text" : "password";
}

async function modalAnalyze(pwd) {
  const bar   = document.getElementById("modalBar");
  const label = document.getElementById("modalStrLabel");
  if (!pwd) { bar.style.width = "0"; label.textContent = ""; return; }
  const res = await analyze(pwd);
  if (!res) return;
  bar.style.width      = res.score + "%";
  bar.style.background = res.color;
  label.textContent    = `${res.label} (${res.score}/100)`;
  label.style.color    = res.color;
}

async function saveEntry() {
  const site = document.getElementById("m-site")?.value.trim();
  const pwd  = document.getElementById("m-pwd")?.value;
  if (!site || !pwd) { alert("Site name and password are required."); return; }

  const analysis = await analyze(pwd);
  vault.unshift({
    site,
    url:      document.getElementById("m-url")?.value.trim()  || "",
    username: document.getElementById("m-user")?.value.trim() || "",
    password: pwd,
    analysis,
    added: new Date().toISOString()
  });
  saveVault();
  closeModal();
  renderVault();
  updateDashboard();
}

// ─── DASHBOARD ────────────────────────────────────────────────────────────────
function updateDashboard() {
  const total = vault.length;
  setText("stat-total", total);

  if (!total) {
    setText("stat-strong", 0);
    setText("stat-weak",   0);
    setText("stat-avg",    "—");
    updateGauge(null);
    return;
  }

  const scores = vault.map(e => e.analysis?.score ?? localAnalyze(e.password).score);
  const strong = scores.filter(s => s >= 60).length;
  const weak   = scores.filter(s => s < 40).length;
  const avg    = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);

  setText("stat-strong", strong);
  setText("stat-weak",   weak);
  setText("stat-avg",    avg);

  const riskScore = Math.max(0, 100 - avg - weak * 8);
  updateGauge(riskScore);
}

function updateGauge(score) {
  const gc = document.getElementById("gaugeCircle");
  const gt = document.getElementById("gaugeText");
  const gl = document.getElementById("gaugeLabel");
  const gd = document.getElementById("gaugeDesc");

  if (score === null) {
    gc.style.background = `conic-gradient(var(--muted) 0%, var(--surface) 0%)`;
    gt.textContent = "—";
    gl.textContent = "No Data";
    gd.textContent = "Add passwords to your vault to get an AI risk analysis.";
    return;
  }

  let color, label;
  if      (score < 25) { color = "var(--accent3)"; label = "Low Risk"; }
  else if (score < 50) { color = "var(--warn)";    label = "Medium Risk"; }
  else                 { color = "var(--danger)";   label = "High Risk"; }

  gc.style.background = `conic-gradient(${color} ${score * 3.6}deg, var(--surface) 0deg)`;
  gt.textContent = score;
  gl.textContent = label;
  gd.textContent = `Vault security score ${100 - score}/100. ${
    score < 25 ? "Keep up the great work!" : "Consider strengthening weak passwords."
  }`;
}

// ─── RISK SCANNER ─────────────────────────────────────────────────────────────
async function runRiskScan() {
  const box = document.getElementById("riskResults");
  box.innerHTML = `<div class="muted mono" style="font-size:.8rem">Scanning vault with ML…</div>`;

  const passwords = vault.map(e => ({ site: e.site, password: e.password }));
  let result;

  try {
    const r = await fetch(`${BACKEND}/analyze-vault`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passwords }),
      signal: AbortSignal.timeout(3000)
    });
    result = await r.json();
  } catch {
    // Local risk analysis fallback
    const pwdHashes = {};
    passwords.forEach(p => {
      const h = simpleHash(p.password);
      pwdHashes[h] = pwdHashes[h] || [];
      pwdHashes[h].push(p.site);
    });

    const entries = vault.map(e => {
      const a     = localAnalyze(e.password);
      const hash  = simpleHash(e.password);
      const flags = [];
      if (a.score < 40) flags.push("Weak password detected by ML");
      if ((pwdHashes[hash] || []).length > 1) flags.push(`Reused across ${pwdHashes[hash].length} sites`);
      return { site: e.site, strength_score: a.score, strength_label: a.label, risk_flags: flags };
    });

    const flagged = entries.filter(e => e.risk_flags.length).length;
    const avg     = entries.length ? entries.reduce((a, b) => a + b.strength_score, 0) / entries.length : 0;
    const risk    = Math.max(0, 100 - avg - flagged * 10);
    result = {
      entries,
      overall_risk: {
        score: Math.round(risk),
        label: risk < 25 ? "Low Risk" : risk < 50 ? "Medium Risk" : "High Risk",
        flagged_count: flagged
      }
    };
  }

  renderRiskResults(result);
}

function renderRiskResults(result) {
  const box = document.getElementById("riskResults");
  if (!result.entries?.length) {
    box.innerHTML = `<div class="empty-state"><div class="empty-icon">🛡️</div><p>Add passwords to scan.</p></div>`;
    return;
  }

  const or     = result.overall_risk;
  const rColor = or.score < 25 ? "var(--accent3)" : or.score < 50 ? "var(--warn)" : "var(--danger)";

  box.innerHTML = `
    <div style="background:var(--surface2);border-radius:10px;padding:16px;margin-bottom:16px;
                display:flex;gap:16px;align-items:center;">
      <div style="font-size:2rem;font-family:var(--font-mono);font-weight:800;color:${rColor}">${or.score}</div>
      <div>
        <div style="font-weight:700;color:${rColor}">${or.label}</div>
        <div style="font-size:.75rem;font-family:var(--font-mono);color:var(--muted)">
          ${or.flagged_count} entries flagged by ML anomaly detector
        </div>
      </div>
    </div>
    <div style="display:flex;flex-direction:column;gap:8px">
      ${result.entries.map(e => `
        <div style="background:var(--surface2);border:1px solid var(--border);
                    border-radius:8px;padding:12px 16px;display:flex;
                    justify-content:space-between;align-items:center;">
          <div>
            <div style="font-weight:700;font-size:.85rem">${esc(e.site)}</div>
            ${e.risk_flags.map(f =>
              `<div style="font-size:.7rem;font-family:var(--font-mono);
                           color:var(--danger);margin-top:2px">⚠ ${esc(f)}</div>`
            ).join("")}
          </div>
          <div style="text-align:right">
            <div style="font-family:var(--font-mono);font-size:.8rem;
                        color:${e.strength_score>=60?"var(--accent3)":e.strength_score>=40?"var(--warn)":"var(--danger)"}">
              ${e.strength_label}
            </div>
            <div style="font-size:.65rem;font-family:var(--font-mono);color:var(--muted)">
              ${e.strength_score}/100
            </div>
          </div>
        </div>`
      ).join("")}
    </div>`;
}

// ─── AI CHAT ─────────────────────────────────────────────────────────────────
const chatHistory = [];

async function sendChat() {
  const inp = document.getElementById("chatInput");
  const msg = inp.value.trim();
  if (!msg) return;
  inp.value = "";

  appendMessage("user", msg);
  chatHistory.push({ role: "user", content: msg });

  const typingId = "typing-" + Date.now();
  appendTyping(typingId);

  const vaultCtx = vault.length
    ? `User has ${vault.length} passwords. Avg strength: ${
        Math.round(vault.reduce((a, e) => a + (e.analysis?.score || 50), 0) / vault.length)
      }/100.`
    : "User has an empty password vault.";

  try {
    const res = await fetch(CLAUDE_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 1000,
        system: `You are NeuralVault AI, an expert password security assistant embedded in a password manager.
Help users with: password security, strength analysis, best practices, account protection, breach prevention.
Be concise, practical, friendly, and technically accurate.
${vaultCtx}`,
        messages: chatHistory.slice(-10) // keep last 10 turns for context
      })
    });

    const data  = await res.json();
    const reply = data.content?.map(b => b.text || "").join("") || "I encountered an error. Please try again.";
    chatHistory.push({ role: "assistant", content: reply });

    document.getElementById(typingId)?.remove();
    appendMessage("ai", reply);
  } catch {
    document.getElementById(typingId)?.remove();
    const fallback = getOfflineFallback(msg);
    appendMessage("ai", fallback + " (offline mode)");
  }

  scrollChat();
}

function appendMessage(role, text) {
  const area = document.getElementById("chatArea");
  const div  = document.createElement("div");
  div.className = `chat-msg ${role}`;
  div.innerHTML = `<div class="sender">${role === "ai" ? "NeuralVault AI" : "You"}</div>${esc(text)}`;
  area.appendChild(div);
  scrollChat();
}

function appendTyping(id) {
  const area = document.getElementById("chatArea");
  area.innerHTML += `
    <div class="typing" id="${id}">
      <span></span><span></span><span></span>
    </div>`;
  scrollChat();
}

function scrollChat() {
  const area = document.getElementById("chatArea");
  if (area) area.scrollTop = area.scrollHeight;
}

function getOfflineFallback(msg) {
  const tips = [
    "Use a unique password for every account — reuse is one of the biggest security risks.",
    "Enable two-factor authentication wherever possible for an extra layer of protection.",
    "A strong password needs at least 12 characters with uppercase, lowercase, numbers, and symbols.",
    "Consider a passphrase — 4 random words are both memorable and very strong.",
    "Regularly audit your passwords and update any that are weak or reused.",
    "Never share passwords via email, SMS, or chat — use a secure sharing method.",
    "Password managers are one of the best tools for maintaining unique, strong passwords."
  ];
  return tips[Math.floor(Math.random() * tips.length)];
}

// ─── UTILITIES ────────────────────────────────────────────────────────────────
function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = val;
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  }
  return h.toString(36);
}

function showFlash() {
  const f = document.getElementById("copyFlash");
  if (!f) return;
  f.style.display = "block";
  setTimeout(() => (f.style.display = "none"), 2000);
}

// ─── INIT ─────────────────────────────────────────────────────────────────────
document.addEventListener("DOMContentLoaded", () => {
  // Initial checks
  checkBackend();
  setInterval(checkBackend, 10000);

  const badge = document.getElementById("vaultCount");
  if (badge) badge.textContent = vault.length;

  updateDashboard();

  // Close modal on overlay click
  document.getElementById("addModal")?.addEventListener("click", e => {
    if (e.target === e.currentTarget) closeModal();
  });

  // Enter to send chat
  document.getElementById("chatInput")?.addEventListener("keydown", e => {
    if (e.key === "Enter") sendChat();
  });

  // Length slider live label
  document.getElementById("lenSlider")?.addEventListener("input", function () {
    setText("lenLabel", this.value);
  });
});