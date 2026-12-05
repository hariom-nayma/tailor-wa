const fs = require('fs');
const path = require('path');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function defaultState() {
  const sevenDays = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return {
    defaultExpiry: process.env.DEFAULT_TRIAL_EXPIRY || sevenDays,
    showTrialBanner: true,
    licenses: {}, // { [installId]: { active, expiresAt, unlimited, note, firstSeen, lastSeen } }
    logs: [], // [{ id, timestamp, type, phone, status, preview, error }]
  };
}

function loadState() {
  ensureDir();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = defaultState();
    fs.writeFileSync(STATE_FILE, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    return { ...defaultState(), ...JSON.parse(raw) };
  } catch (_) {
    return defaultState();
  }
}

function saveState(state) {
  ensureDir();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function addWhatsappLog(entry) {
  const state = loadState();
  state.logs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (state.logs.length > 200) {
    state.logs = state.logs.slice(0, 200);
  }
  saveState(state);
}

function checkAndRegisterDevice(installId) {
  const state = loadState();
  const id = (installId || 'UNKNOWN').trim().toUpperCase();
  const nowIso = new Date().toISOString();

  if (!state.licenses[id]) {
    state.licenses[id] = {
      active: true,
      unlimited: false,
      expiresAt: state.defaultExpiry,
      note: 'Auto-registered demo',
      firstSeen: nowIso,
      lastSeen: nowIso,
    };
  } else {
    state.licenses[id].lastSeen = nowIso;
  }
  saveState(state);

  const rec = state.licenses[id];
  const showBanner = state.showTrialBanner !== false;
  if (!rec.active) {
    return { active: false, unlimited: false, expiresAt: rec.expiresAt, showBanner, reason: 'revoked' };
  }
  if (rec.unlimited) {
    return { active: true, unlimited: true, expiresAt: '2099-12-31', showBanner };
  }

  const expiryEnd = new Date(`${rec.expiresAt}T23:59:59.999Z`);
  const notExpired = !Number.isNaN(expiryEnd.getTime()) && new Date() <= expiryEnd;
  return {
    active: notExpired,
    unlimited: false,
    expiresAt: rec.expiresAt,
    showBanner,
    reason: notExpired ? 'ok' : 'expired',
  };
}

module.exports = {
  DATA_DIR,
  loadState,
  saveState,
  addWhatsappLog,
  checkAndRegisterDevice,
};
