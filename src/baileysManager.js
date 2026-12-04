const path = require('path');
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
  }

  async connect() {
    if (this.status === 'connecting' || this.status === 'connected') {
      return;
    }

    this.status = 'connecting';
    this.lastError = null;

    try {
      const {
        default: makeWASocket,
        DisconnectReason,
        useMultiFileAuthState,
        fetchLatestBaileysVersion,
      } = await loadBaileys();

      const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
      const { version } = await fetchLatestBaileysVersion();

      this.sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true,
        syncFullHistory: false,
        markOnlineOnConnect: false,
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
          this.phone = this.sock.user?.id?.split(':')[0] || null;
        } else if (connection === 'close') {
          const code = lastDisconnect?.error?.output?.statusCode;
          const shouldReconnect = code !== DisconnectReason.loggedOut;
          this.status = 'disconnected';
          this.qr = null;

          if (shouldReconnect) {
            setTimeout(() => this.connect(), 3000);
          }
        }
      });
    } catch (err) {
      this.status = 'disconnected';
      this.lastError = err.message;
    }
  }

  async logout() {
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch (_) {}
      this.sock = null;
    }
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
