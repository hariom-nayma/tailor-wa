const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const pino = require('pino');

let _baileysPromise;
function loadBaileys() {
  if (!_baileysPromise) {
    _baileysPromise = import('@whiskeysockets/baileys');
  }
  return _baileysPromise;
}

class BaileysManager {
  constructor() {
    this.sock = null;
    this.status = 'disconnected'; // disconnected | connecting | qr_required | connected
    this.qr = null;
    this.phone = null;
    this.lastError = null;
    this.authDir =
      process.env.SESSIONS_DIR ||
      (process.env.DATA_DIR
        ? path.join(process.env.DATA_DIR, 'sessions')
        : path.join(__dirname, '..', 'sessions'));
    this._reconnectTimer = null;
  }

  hasSavedSession() {
    return fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  clearAuthDir() {
    try {
      if (fs.existsSync(this.authDir)) {
        fs.rmSync(this.authDir, { recursive: true, force: true });
      }
    } catch (_) {}
  }

  exportSessionToken() {
    if (!fs.existsSync(this.authDir)) return null;
    const files = fs.readdirSync(this.authDir);
    if (!files.includes('creds.json')) return null;
    const bundle = {};
    for (const file of files) {
      const fullPath = path.join(this.authDir, file);
      if (fs.statSync(fullPath).isFile()) {
        bundle[file] = fs.readFileSync(fullPath).toString('base64');
      }
    }
    return zlib.gzipSync(Buffer.from(JSON.stringify(bundle), 'utf8')).toString('base64');
  }

  importSessionToken(token) {
    const raw = zlib.gunzipSync(Buffer.from(String(token).trim(), 'base64')).toString('utf8');
    const bundle = JSON.parse(raw);
    fs.mkdirSync(this.authDir, { recursive: true });
    for (const [file, b64] of Object.entries(bundle)) {
      const safeName = path.basename(file);
      fs.writeFileSync(path.join(this.authDir, safeName), Buffer.from(b64, 'base64'));
    }
  }

  _scheduleReconnect(delayMs = 3000) {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
    }
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  async connect() {
    if (this.status === 'connecting' || this.status === 'connected') {
      return;
    }

    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }

    this.status = 'connecting';
    this.lastError = null;

    try {
      fs.mkdirSync(this.authDir, { recursive: true });
      const {
        default: makeWASocket,
        DisconnectReason,
        useMultiFileAuthState,
        fetchLatestBaileysVersion,
        Browsers,
      } = await loadBaileys();

      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      const { version } = await fetchLatestBaileysVersion();

      if (this.sock) {
        try {
          this.sock.ev.removeAllListeners();
          this.sock.end(undefined);
        } catch (_) {}
        this.sock = null;
      }

      this.sock = makeWASocket({
        version,
        auth: state,
        browser: Browsers.ubuntu('Chrome'),
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        keepAliveIntervalMs: 25000,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        retryRequestDelayMs: 2000,
        shouldIgnoreJid: (jid) => jid === 'status@broadcast',
      });

      this.sock.ev.on('creds.update', saveCreds);

      this.sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.qr = qr;
          this.status = 'qr_required';
        }

        if (connection === 'open') {
          this.status = 'connected';
          this.qr = null;
          this.lastError = null;
          this.phone = this.sock.user?.id?.split(':')[0] || null;
          console.log(`[WA] Connected as ${this.phone || 'unknown'}`);
        } else if (connection === 'close') {
          const code = lastDisconnect?.error?.output?.statusCode;
          const errMsg = lastDisconnect?.error?.message || `code ${code ?? 'unknown'}`;
          const isLoggedOut = code === DisconnectReason.loggedOut;
          console.log(`[WA] Connection closed (${errMsg}), loggedOut=${isLoggedOut}`);

          this.status = 'disconnected';
          this.qr = null;

          if (isLoggedOut) {
            this.phone = null;
            this.lastError = 'Logged out from WhatsApp. Please scan QR again.';
            this.clearAuthDir();
          } else {
            this.lastError = `Reconnecting (${errMsg})...`;
            this._scheduleReconnect(3000);
          }
        }
      });
    } catch (err) {
      this.status = 'disconnected';
      this.lastError = err.message;
      this._scheduleReconnect(5000);
    }
  }

  async logout() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch (_) {}
      try {
        this.sock.ev.removeAllListeners();
      } catch (_) {}
      this.sock = null;
    }
    this.clearAuthDir();
    this.status = 'disconnected';
    this.qr = null;
    this.phone = null;
  }

  formatJid(phone) {
    let digits = String(phone).replace(/\D/g, '').replace(/^0+/, '');
    if (digits.length === 10) {
      const cc = process.env.DEFAULT_COUNTRY_CODE || '91';
      digits = `${cc}${digits}`;
    }
    return `${digits}@s.whatsapp.net`;
  }

  async sendText(phone, message) {
    if (!this.sock || this.status !== 'connected') {
      throw new Error('WhatsApp is not connected.');
    }
    const jid = this.formatJid(phone);
    console.log(`[WA] Sending text to ${jid}`);
    await this.sock.sendMessage(jid, { text: message });
  }

  async sendImage(phone, caption, buffer, mimeType) {
    if (!this.sock || this.status !== 'connected') {
      throw new Error('WhatsApp is not connected.');
    }
    const jid = this.formatJid(phone);
    console.log(`[WA] Sending image (${buffer.length} bytes) to ${jid}`);
    await this.sock.sendMessage(jid, {
      image: buffer,
      mimetype: mimeType || 'image/png',
      caption: caption || '',
    });
  }

  async sendDocument(phone, caption, fileName, buffer) {
    if (!this.sock || this.status !== 'connected') {
      throw new Error('WhatsApp is not connected.');
    }
    const jid = this.formatJid(phone);
    console.log(`[WA] Sending PDF (${fileName}, ${buffer.length} bytes) to ${jid}`);
    await this.sock.sendMessage(jid, {
      document: buffer,
      mimetype: 'application/pdf',
      fileName: fileName || 'invoice.pdf',
      caption: caption || '',
    });
  }

  getState() {
    return {
      status: this.status,
      qr: this.qr,
      phone: this.phone,
      message: this.lastError,
    };
  }
}

module.exports = { BaileysManager };
