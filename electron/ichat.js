// "Insucessos iChat": o iChat (Impacta) aberto DENTRO da janela do app, com o
// robo de insucessos (src/ichat/robo.js, o mesmo script do Tampermonkey)
// injetado na pagina. O painel do robo aparece no canto da tela do iChat.
//
// - Sessao propria e persistente (partition 'persist:ichat'): o login fica salvo.
// - Mesmo esquema do Logistics: a UI reserva um <div> e aqui a view nativa e
//   posicionada por cima dele.
// - backgroundThrottling desligado: o robo continua rodando se a pessoa
//   trocar de tela no app.

const { WebContentsView, shell, app } = require('electron');
const fs = require('fs');
const path = require('path');

const PARTITION = 'persist:ichat';
const HOME_URL = 'https://ichat.impactasistemas.com.br/';
const ROBO_FILE = path.join(__dirname, '..', 'src', 'ichat', 'robo.js');
const { buildIchatLoginScript } = require('../src/ichat/login');
const credentials = require('./credentials').createStore('ichat-credentials.json');

function isIchat(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'ichat.impactasistemas.com.br';
  } catch (_) { return false; }
}

function cleanUserAgent() {
  return app.userAgentFallback
    .split(' ')
    .filter(t => !/^(Electron|javitech-rpa|Javitech)/i.test(t))
    .join(' ');
}

class Ichat {
  constructor() {
    this.win = null;
    this.view = null;
    this.visible = false;
    this.onNav = () => {};
    this.log = console;
    this.lastNav = { url: '', title: '', canGoBack: false, loading: false, robot: false, started: false };
    this.getConfig = () => ({});
    // Login automatico: uma tentativa por vez (senha errada nunca e repetida).
    this.loginTried = false;
    this.loginTimer = null;
  }

  credentials() { return credentials; }
  setConfigGetter(fn) { this.getConfig = fn; }

  // Credenciais mudaram: libera nova tentativa de login.
  resetLogin() { this.loginTried = false; }

  // Config que o robo le dentro da pagina (window.__roboConfig).
  roboConfigJs() {
    const c = this.getConfig() || {};
    return 'window.__roboConfig = ' + JSON.stringify({ grupo: String(c.grupo || '') }) + ';';
  }

  // Grupo mudou nas Configuracoes: atualiza a pagina ja aberta.
  pushConfig() {
    if (!this.alive() || !isIchat(this.view.webContents.getURL())) return;
    this.view.webContents.executeJavaScript(this.roboConfigJs(), true).catch(() => {});
  }

  tickLogin() {
    if (!this.alive()) return;
    const wc = this.view.webContents;
    if (!isIchat(wc.getURL()) || wc.isLoading()) return;
    const cred = credentials.load();
    const allow = !!cred && !this.loginTried;
    wc.executeJavaScript(buildIchatLoginScript(cred && cred.user, cred && cred.pass, allow), true).then(r => {
      if (r === 'logged') this.loginTried = false;   // entrou: se cair de novo, pode tentar
      else if (r === 'filled') this.loginTried = true;
      if ((r === 'logged') !== !!this.lastNav.loggedIn) {
        this.lastNav = { ...this.lastNav, loggedIn: r === 'logged' };
        this.onNav(this.lastNav);
      }
    }).catch(() => {});
  }

  state() { return this.lastNav; }

  attach(win, onNav, log) {
    this.win = win;
    if (onNav) this.onNav = onNav;
    if (log) this.log = log;
    win.on('closed', () => { this.win = null; this.view = null; this.visible = false; });
  }

  alive() { return !!this.view && !this.view.webContents.isDestroyed(); }

  // Le o robo a cada injecao: em dev da pra editar sem reiniciar o app.
  injectRobot() {
    if (!this.alive()) return;
    const wc = this.view.webContents;
    if (!isIchat(wc.getURL())) return;
    let code;
    try { code = fs.readFileSync(ROBO_FILE, 'utf8'); } catch (e) { this.log.error('[ichat] robo nao encontrado:', e); return; }
    wc.executeJavaScript(this.roboConfigJs() + '\n' + code, true)
      .then(() => wc.executeJavaScript('!!document.getElementById("robo-painel")', true))
      .then(ok => { this.lastNav = { ...this.lastNav, robot: !!ok }; this.onNav(this.lastNav); })
      .catch(e => this.log.error('[ichat] falha ao injetar o robo:', e));
  }

  ensure() {
    if (this.alive()) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false
      }
    });
    const wc = view.webContents;
    wc.setUserAgent(cleanUserAgent());
    wc.setWindowOpenHandler(({ url }) => {
      if (isIchat(url)) wc.loadURL(url);
      else shell.openExternal(url);
      return { action: 'deny' };
    });
    const emitNav = () => {
      if (wc.isDestroyed()) return;
      this.lastNav = {
        ...this.lastNav,
        url: wc.getURL(),
        title: wc.getTitle(),
        canGoBack: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(),
        loading: wc.isLoading(),
        started: true
      };
      this.onNav(this.lastNav);
    };
    ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated']
      .forEach(ev => wc.on(ev, emitNav));
    // Pagina nova (carregou/recarregou): o robo some junto -> injeta de novo.
    wc.on('did-start-navigation', (_e, _url, inPage, isMainFrame) => {
      if (isMainFrame && !inPage) this.lastNav = { ...this.lastNav, robot: false };
    });
    wc.on('did-finish-load', () => this.injectRobot());

    clearInterval(this.loginTimer);
    this.loginTimer = setInterval(() => this.tickLogin(), 1500);
    wc.once('destroyed', () => clearInterval(this.loginTimer));

    this.view = view;
    wc.loadURL(HOME_URL).catch(() => {});
    return view;
  }

  show(bounds) {
    if (!this.win) return;
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) { this.hide(); return; }
    const view = this.ensure();
    if (!this.visible) {
      this.win.contentView.addChildView(view);
      this.visible = true;
    }
    view.setBounds({
      x: Math.round(bounds.x), y: Math.round(bounds.y),
      width: Math.round(bounds.width), height: Math.round(bounds.height)
    });
  }

  hide() {
    if (this.win && this.view && this.visible) {
      try { this.win.contentView.removeChildView(this.view); } catch (_) {}
    }
    this.visible = false;
  }

  navigate(action) {
    const wc = this.ensure().webContents;
    const hist = wc.navigationHistory;
    if (action === 'back') {
      if (hist ? hist.canGoBack() : wc.canGoBack()) hist ? hist.goBack() : wc.goBack();
    } else if (action === 'reload') {
      wc.reload();
    } else if (action === 'home') {
      wc.loadURL(HOME_URL).catch(() => {});
    }
  }
}

module.exports = new Ichat();
