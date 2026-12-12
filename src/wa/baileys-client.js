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
const { parseTarget, normalizeName, normalizePhone, phoneFromJid, matchContactByName } = require('./targets');

const GROUPS_TTL_MS = 5 * 60 * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Erros do Baileys vem em ingles ("Connection Failure", "Stream Errored"...):
// mostra uma frase curta em portugues.
function friendlyError(msg) {
  msg = String(msg || '');
  if (/Connection (Failure|Closed|Lost)|Stream Errored|timed? ?out|ECONN|ENOTFOUND|socket/i.test(msg)) {
    return 'A conexão com o WhatsApp caiu (' + msg + '). Tentando de novo...';
  }
  return msg;
}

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
    this.authState = null;
    // Contatos da agenda do celular (nome salvo + telefone), chave = telefone.
    // Chegam pela sincronizacao do WhatsApp e ficam salvos em disco.
    this.contacts = new Map();
    this.contactsFile = null;
    this.contactsSaveTimer = null;
    this.contactsSyncing = null;
    this.autoSyncTimer = null;
  }

  getState() {
    return {
      status: this.status,
      qr: this.status === 'qr' ? this.qr : null,
      me: this.me,
      lastError: this.lastError,
      hasSession: this.hasSession(),
      contactsCount: this.contacts.size
    };
  }

  setStatus(status) {
    this.status = status;
    this.emit('status', this.getState());
  }

  setAuthDir(dir) {
    this.authDir = dir;
    this.contactsFile = path.join(path.dirname(dir), '.wa-contacts.json');
    this._loadContacts();
  }

  // ===== Contatos =====

  _loadContacts() {
    this.contacts.clear();
    try {
      const list = JSON.parse(fs.readFileSync(this.contactsFile, 'utf-8'));
      for (const c of list) if (c.phone && c.name) this.contacts.set(c.phone, c);
    } catch (_) { /* sem arquivo ainda */ }
  }

  _saveContactsSoon() {
    clearTimeout(this.contactsSaveTimer);
    this.contactsSaveTimer = setTimeout(() => {
      try {
        fs.writeFileSync(this.contactsFile, JSON.stringify(this.listContacts(), null, 1), 'utf-8');
      } catch (_) {}
      this.emit('contacts', this.contacts.size);
    }, 500);
  }

  // Eventos contacts.upsert/update do Baileys. So guardamos quem tem NOME
  // SALVO na agenda (c.name) e telefone; o "notify" (nome do perfil) nao serve.
  _ingestContacts(list) {
    let changed = false;
    for (const c of list || []) {
      const phone = phoneFromJid(c.phoneNumber) || phoneFromJid(c.id);
      const name = c.name && String(c.name).trim();
      if (!phone || !name) continue;
      const prev = this.contacts.get(phone);
      if (!prev || prev.name !== name) {
        this.contacts.set(phone, { name, phone });
        changed = true;
      }
    }
    if (changed) this._saveContactsSoon();
  }

  listContacts() {
    return [...this.contacts.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }

  // Pede ao WhatsApp a copia completa da agenda (e demais dados de
  // sincronizacao). Apagar a versao salva forca o download do snapshot
  // inteiro, que emite contacts.upsert pra cada contato.
  async syncContacts() {
    const sock = this._requireOpen();
    if (this.contactsSyncing) return this.contactsSyncing;
    this.contactsSyncing = (async () => {
      const { ALL_WA_PATCH_NAMES } = await loadBaileys();
      const reset = {};
      for (const name of ALL_WA_PATCH_NAMES) reset[name] = null;
      await this.authState.keys.set({ 'app-state-sync-version': reset });
      await sock.resyncAppState(ALL_WA_PATCH_NAMES, true);
      await sleep(800); // eventos sao entregues em lote no fim do resync
      return { count: this.contacts.size };
    })();
    try { return await this.contactsSyncing; }
    finally { this.contactsSyncing = null; }
  }

  // Salva (ou renomeia) um contato na agenda do WhatsApp do celular.
  async saveContact(name, rawPhone) {
    const sock = this._requireOpen();
    const phone = normalizePhone(rawPhone);
    if (!phone) throw new Error(`Telefone inválido: "${rawPhone}"`);
    const fullName = String(name || '').trim();
    if (!fullName) throw new Error('Informe o nome.');
    const res = await sock.onWhatsApp(phone);
    const hit = (res || []).find(r => r.exists);
    if (!hit) throw new Error(`O número ${phone} não tem WhatsApp.`);
    await sock.addOrEditContact(hit.jid, {
      fullName,
      firstName: fullName.split(/\s+/)[0],
      saveOnPrimaryAddressbook: true
    });
    const realPhone = phoneFromJid(hit.jid) || phone;
    this.contacts.set(realPhone, { name: fullName, phone: realPhone });
    this._saveContactsSoon();
    return { name: fullName, phone: realPhone };
  }

  hasSession() {
    return !!this.authDir && fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  isConnected() { return !!this.sock && this.status === 'open'; }

  async start() {
    if (!this.authDir) throw new Error('authDir nao configurado');
    this.wantConnected = true;
    if (this.sock && ['open', 'connecting', 'qr'].includes(this.status)) return this.getState();
    // Ja tem uma conexao sendo montada (ex.: a automatica do inicio): espera ela.
    if (!this.connecting) {
      this.retries = 0;
      this.connecting = this._connect().finally(() => { this.connecting = null; });
    }
    await this.connecting;
    return this.getState();
  }

  async _connect() {
    clearTimeout(this.reconnectTimer);
    const b = await loadBaileys();
    const makeWASocket = b.makeWASocket || b.default;
    const { useMultiFileAuthState, DisconnectReason, Browsers, fetchLatestBaileysVersion } = b;

    fs.mkdirSync(this.authDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    this.authState = state;

    // Versao do protocolo mais recente; se a internet falhar aqui, o Baileys
    // usa a versao embutida.
    let version;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch (_) {}

    // Pediram para desconectar enquanto montava: nao abre o socket.
    if (!this.wantConnected) { this.setStatus('disconnected'); return; }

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
    sock.ev.on('contacts.upsert', list => this._ingestContacts(list));
    sock.ev.on('contacts.update', list => this._ingestContacts(list));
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
        // Primeira conexao ja traz a agenda sozinha. Se depois de um tempo
        // ainda nao tivermos contatos (ex: aparelho vinculado numa versao
        // antiga do app), pede a sincronizacao completa uma vez.
        clearTimeout(this.autoSyncTimer);
        this.autoSyncTimer = setTimeout(() => {
          if (this.contacts.size === 0 && this.isConnected()) {
            this.syncContacts().catch(e => { this.lastError = 'Falha ao importar contatos: ' + e.message; });
          }
        }, 20000);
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
        // 440 / "conflict": a mesma sessao foi aberta em outro lugar (outra
        // copia do app). Reconectar so derrubaria a outra, em loop: para aqui.
        if (code === DisconnectReason.connectionReplaced || /conflict|replaced/i.test((err && err.message) || '')) {
          this.wantConnected = false;
          this.lastError = 'Este WhatsApp foi conectado em outro lugar (outra janela do Javitech RPA aberta?). Feche a outra e clique em "Conectar".';
          this.setStatus('disconnected');
          return;
        }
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
        this.lastError = err ? friendlyError(err.message) : null;
        this.setStatus('reconnecting');
        this.reconnectTimer = setTimeout(() => {
          this._connect().catch(e => {
            this.lastError = friendlyError(e.message);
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
    clearTimeout(this.autoSyncTimer);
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
    clearTimeout(this.autoSyncTimer);
    clearTimeout(this.contactsSaveTimer);
    if (this.authDir) {
      try { fs.rmSync(this.authDir, { recursive: true, force: true }); } catch (_) {}
    }
    // Contatos pertencem a conta desvinculada: apaga junto.
    this.contacts.clear();
    if (this.contactsFile) {
      try { fs.rmSync(this.contactsFile, { force: true }); } catch (_) {}
    }
    this.emit('contacts', 0);
  }

  _requireOpen() {
    if (!this.isConnected()) {
      throw new Error('WhatsApp (conexão direta) não está conectado. Conecte em Configurações → WhatsApp.');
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

    // 1) Contato da agenda com esse nome exato
    const contactHit = matchContactByName(this.listContacts(), t.name);
    if (contactHit && contactHit.ambiguous) {
      throw new Error(`Existem ${contactHit.ambiguous} contatos chamados "${t.name}". Use o número.`);
    }
    if (contactHit && contactHit.phone) {
      return this.resolveJid(contactHit.phone).then(r => ({ ...r, label: `${t.name} (${contactHit.phone})` }));
    }

    // 2) Grupo com esse nome exato
    const find = groups => groups.filter(g => normalizeName(g.subject) === wanted);
    let matches = find(await this.listGroups(false));
    if (matches.length === 0) matches = find(await this.listGroups(true)); // grupo novo?
    if (matches.length === 1) return { jid: matches[0].id, label: matches[0].subject };
    if (matches.length > 1) {
      throw new Error(`Existem ${matches.length} grupos chamados "${t.name}". Renomeie um deles para diferenciar.`);
    }
    throw new Error(`Nenhum contato ou grupo chamado "${t.name}". Confira o nome exato, sincronize os contatos em Configurações → WhatsApp ou use o número.`);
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
