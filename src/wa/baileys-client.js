// Conexao direta com o WhatsApp via Baileys (protocolo do WhatsApp Web,
// sem navegador). Roda no processo principal do Electron.
//
// - O usuario escaneia um QR (mostrado na tela "WhatsApp" do app) uma vez;
//   a sessao fica salva em <userData>/.wa-auth e reconecta sozinha.
// - Envia por NUMERO (contatos) ou pelo NOME EXATO do grupo. Nao existe
//   busca de contato por nome: a agenda do celular nao vem pelo protocolo.
//
// Status emitidos em 'status': disconnected | connecting | qr | open |
// reconnecting | logged-out

const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const QRCode = require('qrcode');
const { parseTarget, normalizeName } = require('./targets');

const GROUPS_TTL_MS = 5 * 60 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let baileysModule = null;
async function loadBaileys() {
  // Baileys 7 eh ESM-only; o resto do app eh CommonJS.
  if (!baileysModule) baileysModule = await import('baileys');
  return baileysModule;
}

class BaileysClient extends EventEmitter {
  constructor() {
    super();
    this.sock = null;
    this.status = 'disconnected';
    this.qr = null;
    this.me = null;
    this.lastError = null;
    this.authDir = null;
    this.wantConnected = false;
    this.reconnectTimer = null;
    this.retries = 0;
    this.groups = null;
    this.groupsAt = 0;
  }

  getState() {
    return {
      status: this.status,
      qr: this.status === 'qr' ? this.qr : null,
      me: this.me,
      lastError: this.lastError,
      hasSession: this.hasSession()
    };
  }

  setStatus(status) {
    this.status = status;
    this.emit('status', this.getState());
  }

  setAuthDir(dir) { this.authDir = dir; }

  hasSession() {
    return !!this.authDir && fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  isConnected() { return !!this.sock && this.status === 'open'; }

  async start() {
    if (!this.authDir) throw new Error('authDir nao configurado');
    this.wantConnected = true;
    if (this.sock && ['open', 'connecting', 'qr'].includes(this.status)) return this.getState();
    this.retries = 0;
    await this._connect();
    return this.getState();
  }

  async _connect() {
    clearTimeout(this.reconnectTimer);
    const b = await loadBaileys();
    const makeWASocket = b.makeWASocket || b.default;
    const { useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion } = b;

    fs.mkdirSync(this.authDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);

    // Versao do protocolo mais recente; se a internet falhar aqui, o Baileys
    // usa a versao embutida.
    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch (_) {}

    this.qr = null;
    this.lastError = null;
    this.setStatus('connecting');

    const sock = makeWASocket({
      auth: state,
      version,
      logger: require('pino')({ level: 'silent' }),
      browser: Browsers.windows('Javitech RPA'),
      markOnlineOnConnect: false,
      syncFullHistory: false
    });
    this.sock = sock;

    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async (u) => {
      if (sock !== this.sock) return; // evento de um socket antigo

      if (u.qr) {
        try {
          this.qr = await QRCode.toDataURL(u.qr, { margin: 1, width: 280 });
          this.setStatus('qr');
        } catch (e) {
          this.lastError = 'Falha ao gerar QR: ' + e.message;
        }
      }

      if (u.connection === 'open') {
        this.qr = null;
        this.retries = 0;
        this.groups = null;
        this.lastError = null;
        this.me = sock.user ? { id: sock.user.id, name: sock.user.name || null } : null;
        this.setStatus('open');
      }

      if (u.connection === 'close') {
        const err = u.lastDisconnect && u.lastDisconnect.error;
        const code = err && err.output && err.output.statusCode;
        const wasQr = this.status === 'qr';
        this.sock = null;

        if (code === DisconnectReason.loggedOut) {
          // Desvinculado pelo celular: a sessao salva nao serve mais.
          this._wipeAuth();
          this.me = null;
          this.wantConnected = false;
          this.lastError = 'O aparelho foi desconectado pelo celular. Escaneie o QR de novo.';
          this.setStatus('logged-out');
          return;
        }
        if (!this.wantConnected) { this.setStatus('disconnected'); return; }
        if (wasQr && !this.hasSession()) {
          // QR expirou sem ninguem escanear: para de gerar QR em segundo plano.
          this.wantConnected = false;
          this.lastError = 'O QR expirou. Clique em "Conectar" para gerar outro.';
          this.setStatus('disconnected');
          return;
        }

        this.retries++;
        // 515 (restartRequired) vem logo depois de escanear o QR: reconecta na hora.
        const wait = code === DisconnectReason.restartRequired ? 0 : Math.min(30000, 2000 * this.retries);
        this.lastError = err ? err.message : null;
        this.setStatus('reconnecting');
        this.reconnectTimer = setTimeout(() => {
          this._connect().catch(e => {
            this.lastError = e.message;
            this.setStatus('disconnected');
          });
        }, wait);
      }
    });
  }

  // Desconecta mas mantem a sessao (proxima conexao nao pede QR).
  async stop() {
    this.wantConnected = false;
    clearTimeout(this.reconnectTimer);
    const sock = this.sock;
    this.sock = null;
    if (sock) { try { sock.end(undefined); } catch (_) {} }
    this.qr = null;
    this.setStatus('disconnected');
  }

  // Desvincula o aparelho e apaga a sessao salva.
  async logout() {
    this.wantConnected = false;
    clearTimeout(this.reconnectTimer);
    const sock = this.sock;
    this.sock = null;
    if (sock) {
      try { await sock.logout(); } catch (_) {}
      try { sock.end(undefined); } catch (_) {}
    }
    this._wipeAuth();
    this.me = null;
    this.qr = null;
    this.lastError = null;
    this.setStatus('disconnected');
  }

  _wipeAuth() {
    if (this.authDir) {
      try { fs.rmSync(this.authDir, { recursive: true, force: true }); } catch (_) {}
    }
  }

  _requireOpen() {
    if (!this.isConnected()) {
      throw new Error('WhatsApp (conexão direta) não está conectado. Abra a tela "WhatsApp" no menu e conecte.');
    }
    return this.sock;
  }

  async listGroups(force) {
    const sock = this._requireOpen();
    if (!force && this.groups && Date.now() - this.groupsAt < GROUPS_TTL_MS) return this.groups;
    const all = await sock.groupFetchAllParticipating();
    this.groups = Object.values(all || {})
      .map(g => ({ id: g.id, subject: g.subject || '' }))
      .sort((a, b) => a.subject.localeCompare(b.subject, 'pt-BR'));
    this.groupsAt = Date.now();
    return this.groups;
  }

  // Converte o destino digitado pelo usuario num JID do WhatsApp.
  async resolveJid(rawTarget) {
    const sock = this._requireOpen();
    const t = parseTarget(rawTarget);
    if (!t) throw new Error('Destino vazio.');

    if (t.kind === 'jid') return { jid: t.jid, label: t.jid };

    if (t.kind === 'phone') {
      // onWhatsApp tambem resolve a questao do 9o digito em numeros BR.
      const res = await sock.onWhatsApp(t.phone);
      const hit = (res || []).find(r => r.exists);
      if (!hit) throw new Error(`O número ${t.phone} não tem WhatsApp.`);
      return { jid: hit.jid, label: t.phone };
    }

    const wanted = normalizeName(t.name);
    const find = groups => groups.filter(g => normalizeName(g.subject) === wanted);
    let matches = find(await this.listGroups(false));
    if (matches.length === 0) matches = find(await this.listGroups(true)); // grupo novo?
    if (matches.length === 1) return { jid: matches[0].id, label: matches[0].subject };
    if (matches.length > 1) {
      throw new Error(`Existem ${matches.length} grupos chamados "${t.name}". Renomeie um deles para diferenciar.`);
    }
    throw new Error(`Nenhum grupo chamado "${t.name}". Na conexão direta, contatos são informados pelo número (ex: 61999998888).`);
  }

  async sendText(rawTarget, text) {
    const { jid, label } = await this.resolveJid(rawTarget);
    const sock = this._requireOpen();
    // "digitando..." por um instante: comportamento mais parecido com o
    // de uma pessoa, reduz chance de o WhatsApp marcar como automacao.
    try {
      await sock.sendPresenceUpdate('composing', jid);
      await sleep(800 + Math.min(2000, text.length * 10));
      await sock.sendPresenceUpdate('paused', jid);
    } catch (_) {}
    await sock.sendMessage(jid, { text });
    return { jid, label };
  }
}

// Uma conexao por app.
module.exports = new BaileysClient();
module.exports.BaileysClient = BaileysClient;
