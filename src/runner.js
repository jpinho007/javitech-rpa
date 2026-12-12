const EventEmitter = require('events');
const config = require('./config');
const { extractRoutesList, extractRouteDetail } = require('./scraper');
const { buildMessage, countStops, fullNameTitleCase } = require('./message');
const { sendBatch } = require('./send-batch');
const { createSender } = require('./wa/sender');
const baileys = require('./wa/baileys-client');
const { resolveDriverPhone, mergeDrivers } = require('./wa/targets');
const sentToday = require('./sent-today');
const history = require('./history');

// Orquestrador da RPA "Enviar Prioridades".
// Eventos emitidos:
//   'log'              {level, message}
//   'browsers-opened'  {}      -> Mercado Livre pronto pra login
//   'routes-found'     [{id, driver}]
//   'extract-progress' {index, total, route}
//   'preview-ready'    [{id, driver, contact, contactSource, message, sendDirect, missingPhone, missingReason}]
//   'send-progress'    {index, total, route, status, error?}
//   'send-done'        {ok, fail, total, aborted}
//   'state'            'idle'|'opening'|'login'|'ready'|'extracting'|'previewing'|'sending'|'done'|'error'

class PriorityRunner extends EventEmitter {
  constructor() {
    super();
    this.routes = [];
    this.results = [];
    this.toSend = [];
    this.state = 'idle';
    this.aborted = false;
    this.failed = [];      // itens que falharam no ultimo envio (pra "Reenviar falhas")
    this.ml = null;        // pagina do ML (aba Logistics, dentro do app)
    this.logistics = null; // fornecido pelo electron/main.js
  }

  setLogistics(logistics) { this.logistics = logistics; }

  setState(s) {
    this.state = s;
    this.emit('state', s);
  }

  log(message, level) {
    this.emit('log', { level: level || 'info', message });
  }

  // Contatos do WhatsApp (conexao direta). Separado pra poder trocar nos testes.
  getContacts() {
    return baileys.listContacts();
  }

  mlPage() {
    if (!this.ml || this.ml.isClosed()) {
      throw new Error('A página do Mercado Livre foi fechada. Volte e abra de novo.');
    }
    return this.ml;
  }

  // Prepara o passo "Entrar": usa a aba Logistics e confere o WhatsApp.
  async openBrowser() {
    this.aborted = false;
    this.setState('opening');
    if (!this.logistics) {
      this.setState('error');
      throw new Error('A aba do Mercado Livre (Logistics) não está disponível.');
    }
    this.ml = this.logistics.page();
    this.log('Mercado Livre aberto aqui no app (Logistics).');
    this.log(baileys.isConnected()
      ? 'WhatsApp conectado.'
      : 'Atenção: o WhatsApp não está conectado. Conecte em Configurações → WhatsApp antes de enviar.',
    baileys.isConnected() ? 'info' : 'warn');
    this.setState('login');
    this.emit('browsers-opened', {});
  }

  /**
   * O usuario clicou "Ja fiz login, prosseguir".
   * Aqui descobrimos as rotas do dia e devolvemos a lista.
   */
  async findRoutes() {
    this.setState('ready');
    let routes;
    if (config.routeIds && config.routeIds.length > 0) {
      this.log(`Usando ${config.routeIds.length} routeIds do config.json`);
      routes = config.routeIds.map(id => ({ id: String(id), driver: '' }));
    } else {
      this.log('Procurando rotas ativas no painel...');
      routes = await extractRoutesList(this.mlPage());
      this.log(`Encontradas ${routes.length} rota(s).`);
    }
    this.routes = routes;
    this.emit('routes-found', routes);
    return routes;
  }

  /**
   * Extrai detalhe de cada rota.
   * @param {object} options
   * @param {boolean} options.onlyNew  - filtra rotas ja enviadas hoje
   */
  async extractDetails(options) {
    options = options || {};
    this.aborted = false;
    this.setState('extracting');

    const todayState = sentToday.load();
    const list = options.onlyNew
      ? this.routes.filter(r => !todayState.ids.has(String(r.id)))
      : this.routes;

    if (options.onlyNew) {
      const skipped = this.routes.length - list.length;
      this.log(`Modo "novas": pulando ${skipped} rota(s) já enviada(s) hoje.`);
    }

    const page = this.mlPage();
    this.results = [];
    for (let i = 0; i < list.length; i++) {
      if (this.aborted) break;
      const r = list[i];
      this.emit('extract-progress', { index: i + 1, total: list.length, route: r });
      try {
        const data = await extractRouteDetail(page, r.id);
        const driverName = data.driver || r.driver || `Rota ${r.id}`;
        this.results.push({ id: r.id, driver: driverName, data, skip: false });
        const cb = (data.coletaBuyers || []).length;
        const total = countStops(data);
        this.log(`[${r.id}] ${driverName}: ${data.sacas.length} sac / ${data.places.length} pla / ${cb} cb / ${data.comerciais.length} com / ${data.residenciais.length} res${total === 0 ? ' (nada pra enviar)' : ''}`);
      } catch (e) {
        this.log(`[${r.id}] ERRO: ${e.message}`, 'error');
        this.results.push({ id: r.id, driver: r.driver || `Rota ${r.id}`, data: null, skip: true, error: e.message });
      }
    }
    return this.results;
  }

  /**
   * Gera o preview (mensagens prontas) das rotas com conteudo. Tambem
   * decide o "contato" de cada uma (fixo ou do motorista).
   */
  buildPreview() {
    this.setState('previewing');
    const cfg = config.__load();
    const sendDirect = !!cfg.whatsapp.sendDirectToDriver;
    const fixedContact = cfg.whatsapp.contactName;

    let contactsCache = null;
    const contacts = () => contactsCache || (contactsCache = this.getContacts());
    // Motoristas achados nos contatos do WhatsApp: entram no cadastro do app
    // automaticamente (nome como vem do Mercado Livre).
    const autoAdded = [];

    this.toSend = [];
    for (const r of this.results) {
      if (r.skip || !r.data || countStops(r.data) === 0) continue;
      const message = buildMessage(r.driver, r.data);
      let contact;
      let contactSource = null;
      let missingReason = null;
      if (!sendDirect) {
        contact = fixedContact;
      } else {
        // Telefone do cadastro do app ou, se nao tiver, do contato salvo
        // no WhatsApp com o mesmo nome do motorista.
        const res = resolveDriverPhone(cfg.whatsapp.driverPhones, contacts(), r.driver);
        contact = res.phone;
        contactSource = res.source || null;
        missingReason = res.reason || null;
        if (res.source === 'contatos') {
          autoAdded.push({ name: fullNameTitleCase(r.driver), phone: res.phone });
          contactSource = 'contatos-novo';
        }
      }
      this.toSend.push({
        id: r.id,
        driver: r.driver,
        contact,
        contactSource,
        message,
        sendDirect,
        stops: countStops(r.data),
        missingPhone: !contact,
        missingReason
      });
    }

    if (autoAdded.length > 0) {
      const merged = mergeDrivers(cfg.whatsapp.driverPhones, autoAdded);
      config.__save({ whatsapp: { driverPhones: merged } });
      config.__reload();
      this.log(`${autoAdded.length} motorista(s) encontrado(s) nos contatos do WhatsApp e cadastrado(s) automaticamente: ${autoAdded.map(d => d.name).join(', ')}`);
    }

    this.emit('preview-ready', this.toSend);
    return this.toSend;
  }

  // "Reenviar falhas": manda de novo so o que falhou no ultimo envio,
  // procurando o telefone outra vez - o usuario pode ter cadastrado o
  // motorista depois da falha.
  async retryFailed() {
    if (this.failed.length === 0) return { ok: 0, fail: 0, total: 0, aborted: false };
    const cfg = config.__load();
    this.toSend = this.failed.map(r => {
      if (!r.sendDirect) return r;
      const res = resolveDriverPhone(cfg.whatsapp.driverPhones, this.getContacts(), r.driver);
      return res.phone
        ? { ...r, contact: res.phone, contactSource: res.source, missingPhone: false, missingReason: null }
        : { ...r, missingReason: res.reason };
    });
    this.log(`Reenviando ${this.toSend.length} mensagem(ns) que falharam...`);
    return this.runSend();
  }

  // options.ids: envia so as rotas marcadas na tela "Conferir".
  async runSend(options) {
    const ids = options && Array.isArray(options.ids) ? new Set(options.ids.map(String)) : null;
    if (ids) this.toSend = this.toSend.filter(r => ids.has(String(r.id)));
    this.aborted = false;
    this.setState('sending');
    const failed = [];
    const send = createSender({ log: (m, l) => this.log(m, l) });

    const result = await sendBatch(this.toSend, {
      shouldAbort: () => this.aborted,
      delayMs: config.delayBetweenMessagesMs,
      sendOne: async r => {
        if (!r.contact) {
          throw new Error(`Sem telefone para "${r.driver}" (${r.missingReason || 'não encontrado'}). Cadastre em Configurações → WhatsApp → Motoristas.`);
        }
        await send(r.contact, r.message);
      },
      onProgress: ({ index, total, item: r, status, error }) => {
        if (status === 'success') sentToday.markSent(r.id, r.driver);
        if (status === 'failed') failed.push(r);
        if (status !== 'sending') {
          history.append({
            rpa: 'enviar-prioridades',
            routeId: r.id, driver: r.driver, contact: r.contact || '—',
            status: status === 'success' ? 'success' : 'failed',
            ...(error ? { error } : {})
          }, config.historyRetentionDays);
        }
        this.emit('send-progress', { index, total, route: r, status, error });
      }
    });

    this.failed = failed;
    if (result.aborted) this.log('Envio abortado pelo usuário.', 'warn');
    this.setState('done');
    this.emit('send-done', result);
    return result;
  }

  abort() {
    this.aborted = true;
    this.log('Abortando... (a mensagem em andamento termina antes de parar)', 'warn');
  }

}

function createPriorityRunner() {
  return new PriorityRunner();
}

module.exports = { createPriorityRunner, PriorityRunner };
