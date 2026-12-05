const express = require('express');
const cors = require('cors');
const QRCode = require('qrcode');
const { BaileysManager } = require('./baileysManager');
const {
  loadState,
  saveState,
  addWhatsappLog,
  checkAndRegisterDevice,
} = require('./store');
const { renderAdminPage } = require('./adminHtml');

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

const manager = new BaileysManager();

// Optional Basic Auth for /admin panel (default password: rolex2026)
function requireAdminAuth(req, res, next) {
  const expectedPass = process.env.ADMIN_PASSWORD || 'rolex2026';
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Basic ')) {
    const decoded = Buffer.from(authHeader.slice(6), 'base64').toString('utf8');
    const sep = decoded.indexOf(':');
    const pass = sep >= 0 ? decoded.slice(sep + 1) : '';
    if (pass === expectedPass) return next();
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="Rolex Tailors Admin"');
  return res.status(401).send('Authentication required');
}

// Optional API key check for public cloud deployments
function requireGatewayKey(req, res, next) {
  const apiKey = process.env.GATEWAY_API_KEY;
  if (!apiKey) return next();
  if (req.headers['x-api-key'] === apiKey) return next();
  return res.status(401).json({ error: 'Invalid or missing x-api-key' });
}

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/', (_req, res) => {
  res.redirect('/admin');
});

// Public Trial Verification API for Flutter Demo APK
app.get('/api/trial/check', (req, res) => {
  const installId = String(req.query.installId || '').trim();
  if (!installId) {
    return res.status(400).json({ error: 'installId is required' });
  }
  const result = checkAndRegisterDevice(installId);
  res.json(result);
});

// Admin Control Panel & APIs
app.get('/admin', requireAdminAuth, (_req, res) => {
  res.type('html').send(renderAdminPage());
});

app.get('/admin/api/state', requireAdminAuth, async (_req, res) => {
  const state = loadState();
  const wa = manager.getState();
  let qrDataUrl = null;
  if (wa.qr) {
    try {
      qrDataUrl = await QRCode.toDataURL(wa.qr, { width: 240, margin: 2 });
    } catch (_) {
      qrDataUrl = null;
    }
  }
  res.json({ ...state, wa: { ...wa, qrDataUrl } });
});

app.post('/admin/api/default-expiry', requireAdminAuth, (req, res) => {
  const { defaultExpiry } = req.body || {};
  if (!defaultExpiry) {
    return res.status(400).json({ error: 'defaultExpiry is required' });
  }
  const state = loadState();
  state.defaultExpiry = String(defaultExpiry).trim();
  saveState(state);
  res.json({ ok: true, defaultExpiry: state.defaultExpiry });
});

app.post('/admin/api/trial-banner', requireAdminAuth, (req, res) => {
  const { showTrialBanner } = req.body || {};
  const state = loadState();
  state.showTrialBanner = Boolean(showTrialBanner);
  saveState(state);
  res.json({ ok: true, showTrialBanner: state.showTrialBanner });
});

app.get('/admin/api/session-backup', requireAdminAuth, (_req, res) => {
  const token = manager.exportSessionToken();
  if (!token) {
    return res.status(404).json({ error: 'No active WhatsApp session to export' });
  }
  res.json({ token });
});

app.post('/admin/api/license', requireAdminAuth, (req, res) => {
  const { installId, active, expiresAt, unlimited, note } = req.body || {};
  const id = String(installId || '').trim().toUpperCase();
  if (!id) {
    return res.status(400).json({ error: 'installId is required' });
  }
  const state = loadState();
  const existing = state.licenses[id] || {
    active: true,
    unlimited: false,
    expiresAt: state.defaultExpiry,
    firstSeen: new Date().toISOString(),
  };
  state.licenses[id] = {
    ...existing,
    ...(active !== undefined ? { active: Boolean(active) } : {}),
    ...(expiresAt !== undefined ? { expiresAt: String(expiresAt) } : {}),
    ...(unlimited !== undefined ? { unlimited: Boolean(unlimited) } : {}),
    ...(note !== undefined ? { note: String(note) } : {}),
    lastSeen: new Date().toISOString(),
  };
  saveState(state);
  res.json({ ok: true, license: state.licenses[id] });
});

// WhatsApp Gateway Endpoints
app.get('/status', requireGatewayKey, (_req, res) => {
  res.json(manager.getState());
});

app.post('/connect', requireGatewayKey, (_req, res) => {
  manager.connect().catch((err) => {
    console.error('Baileys connect error:', err);
  });
  res.json(manager.getState());
});

app.post('/logout', requireGatewayKey, async (_req, res) => {
  await manager.logout();
  res.json(manager.getState());
});

app.post('/send-text', requireGatewayKey, async (req, res) => {
  const { phone, message } = req.body || {};
  try {
    if (!phone || !message) {
      return res.status(400).json({ error: 'phone and message are required' });
    }
    await manager.sendText(phone, message);
    addWhatsappLog({
      type: 'text',
      phone,
      status: 'sent',
      preview: String(message).slice(0, 120),
    });
    res.json({ ok: true });
  } catch (err) {
    addWhatsappLog({
      type: 'text',
      phone: phone || '-',
      status: 'failed',
      error: err.message,
    });
    res.status(500).json({ error: err.message });
  }
});

app.post('/send-image', requireGatewayKey, async (req, res) => {
  const { phone, caption, base64, mimeType } = req.body || {};
  try {
    if (!phone || !base64) {
      return res.status(400).json({ error: 'phone and base64 are required' });
    }
    const buffer = Buffer.from(base64, 'base64');
    await manager.sendImage(phone, caption, buffer, mimeType);
    addWhatsappLog({
      type: 'image',
      phone,
      status: 'sent',
      preview: String(caption || 'Image').slice(0, 120),
    });
    res.json({ ok: true });
  } catch (err) {
    addWhatsappLog({
      type: 'image',
      phone: phone || '-',
      status: 'failed',
      error: err.message,
    });
    res.status(500).json({ error: err.message });
  }
});

app.post('/send-pdf', requireGatewayKey, async (req, res) => {
  const { phone, caption, fileName, base64 } = req.body || {};
  try {
    if (!phone || !base64) {
      return res.status(400).json({ error: 'phone and base64 are required' });
    }
    const buffer = Buffer.from(base64, 'base64');
    await manager.sendDocument(phone, caption, fileName, buffer);
    addWhatsappLog({
      type: 'pdf',
      phone,
      status: 'sent',
      preview: `${fileName || 'invoice.pdf'} — ${String(caption || '').slice(0, 80)}`,
    });
    res.json({ ok: true });
  } catch (err) {
    addWhatsappLog({
      type: 'pdf',
      phone: phone || '-',
      status: 'failed',
      error: err.message,
    });
    res.status(500).json({ error: err.message });
  }
});

const port = process.env.PORT || 3010;
app.listen(port, '0.0.0.0', () => {
  console.log(`Rolex Tailors Gateway & Admin listening on port ${port}`);
  if (!manager.hasSavedSession() && process.env.WA_SESSION_B64) {
    try {
      manager.importSessionToken(process.env.WA_SESSION_B64);
      console.log('[WA] Restored session from WA_SESSION_B64.');
    } catch (err) {
      console.error('[WA] Failed to restore WA_SESSION_B64:', err.message);
    }
  }
  if (manager.hasSavedSession()) {
    console.log(`[WA] Saved session found in ${manager.authDir}; auto-connecting...`);
    manager.connect().catch((err) => {
      console.error('[WA] Auto-connect error:', err);
    });
  }
});
