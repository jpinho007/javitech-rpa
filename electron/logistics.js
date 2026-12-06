// "Logistics": o painel do Mercado Livre aberto DENTRO da janela do app
// (WebContentsView), em vez de um Chromium separado do Playwright.
//
// - Sessao propria e persistente (partition 'persist:logistics'): o login
//   do ML fica salvo entre aberturas do app.
// - A UI (renderer) diz onde a aba deve aparecer mandando o retangulo de um
//   <div> reservado; aqui so posicionamos a view por cima dele.
// - page() devolve um objeto com a mesma "cara" de uma Page do Playwright
//   (url/goto/evaluate/waitForTimeout), entao o src/scraper.js funciona igual.

const { WebContentsView, shell, app } = require('electron');
const { isMlLoggedInUrl, isMlLoginUrl, buildAutofillScript } = require('../src/ml-session');
const credentials = require('./ml-credentials');

const PARTITION = 'persist:logistics';
// Dominios que podem abrir dentro da aba (login, painel, Mercado Pago).
// O login do painel de envios passa pela Okta.
const INTERNAL = /(^|\.)(mercadolivre\.com(\.br)?|mercadolibre\.com|adminml\.com|mercadopago\.com(\.br)?|mlstatic\.com|okta\.com|oktacdn\.com)$/i;
const LOAD_TIMEOUT_MS = 45000;

function isInternal(url) {
  try { return INTERNAL.test(new URL(url).hostname); } catch (_) { return false; }
}

// User-Agent de Chrome "puro": sem os trechos Electron/<app> que alguns
// sites usam pra bloquear ou estranhar o navegador.
function cleanUserAgent() {
  return app.userAgentFallback
    .split(' ')
    .filter(t => !/^(Electron|javitech-rpa|Javitech)/i.test(t))
    .join(' ');
}

class Logistics {
  constructor() {
    this.win = null;
    this.view = null;
    this.visible = false;
    this.homeUrl = null;
    this.onNav = () => {};
    this.lastNav = { url: '', title: '', canGoBack: false, loading: false, loggedIn: false, started: false };
    // Preenchimento automatico do login: cada campo so uma vez por tentativa,
    // pra nunca ficar repetindo senha errada (e bloquear a conta).
    this.autofill = { user: false, pass: false };
    this.autofillTimer = null;
  }

  // Credenciais mudaram ou o login recomecou: libera preencher de novo.
  resetAutofill() { this.autofill = { user: false, pass: false }; }

  // Enquanto a aba estiver na tela de login, tenta preencher a cada 1s.
  // A Okta troca de etapa sem mudar de pagina (usuario -> 2 etapas -> senha);
  // a verificacao em duas etapas fica sempre com a pessoa.
  tickAutofill() {
    if (!this.alive()) return;
    const wc = this.view.webContents;
    const url = wc.getURL();
    if (isMlLoggedInUrl(url)) { this.resetAutofill(); return; }
    if (!isMlLoginUrl(url) || wc.isLoading()) return;
    if (this.autofill.user && this.autofill.pass) return;
    const cred = credentials.load();
    if (!cred) return;
    const script = buildAutofillScript(cred.user, cred.pass, { user: !this.autofill.user, pass: !this.autofill.pass });
    wc.executeJavaScript(script, true).then(done => {
      if (!Array.isArray(done)) return;
      if (done.includes('user')) this.autofill.user = true;
      if (done.includes('pass')) this.autofill.pass = true;
    }).catch(() => {});
  }

  // Ultimo estado conhecido da aba (pra tela que acabou de abrir).
  state() { return this.lastNav; }

  attach(win, homeUrl, onNav) {
    this.win = win;
    this.homeUrl = homeUrl;
    if (onNav) this.onNav = onNav;
    win.on('closed', () => { this.win = null; this.view = null; this.visible = false; });
  }

  setHomeUrl(url) { this.homeUrl = url; }

  alive() { return !!this.view && !this.view.webContents.isDestroyed(); }

  ensure() {
    if (this.alive()) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // A leitura das rotas roda com a aba escondida: sem isso o Chromium
        // desacelera timers/JS de abas invisiveis.
        backgroundThrottling: false
      }
    });
    const wc = view.webContents;
    wc.setUserAgent(cleanUserAgent());
    wc.setWindowOpenHandler(({ url }) => {
      if (isInternal(url)) wc.loadURL(url);
      else shell.openExternal(url);
      return { action: 'deny' };
    });
    const emitNav = () => {
      if (wc.isDestroyed()) return;
      const url = wc.getURL();
      this.lastNav = {
        url,
        title: wc.getTitle(),
        canGoBack: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(),
        loading: wc.isLoading(),
        loggedIn: isMlLoggedInUrl(url),
        started: true
      };
      this.onNav(this.lastNav);
    };
    ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated']
      .forEach(ev => wc.on(ev, emitNav));

    // Pagina de login carregada do zero: pode preencher o usuario de novo.
    // A senha NAO: so volta a ser preenchida depois de entrar no painel
    // (ou de salvar a senha de novo) - senha errada nunca e repetida.
    wc.on('did-navigate', (_e, url) => { if (isMlLoginUrl(url)) this.autofill.user = false; });
    clearInterval(this.autofillTimer);
    this.autofillTimer = setInterval(() => this.tickAutofill(), 1000);
    wc.once('destroyed', () => clearInterval(this.autofillTimer));

    this.view = view;
    wc.loadURL(this.homeUrl).catch(() => {});
    return view;
  }

  // bounds em pixels CSS da janela; largura/altura <= 0 esconde.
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
      wc.loadURL(this.homeUrl).catch(() => {});
    }
  }

  // Interface "tipo Playwright" usada pelo scraper.
  page() {
    const wc = () => this.ensure().webContents;
    return {
      url: () => wc().getURL(),
      goto: async (url) => {
        const load = wc().loadURL(url).catch(e => {
          // ERR_ABORTED: a propria pagina redirecionou (SPA) - nao eh erro.
          if (!/ERR_ABORTED|\(-3\)/.test(String(e && e.message))) throw e;
        });
        let timer;
        const timeout = new Promise(resolve => { timer = setTimeout(resolve, LOAD_TIMEOUT_MS); });
        try { await Promise.race([load, timeout]); } finally { clearTimeout(timer); }
      },
      waitForTimeout: ms => new Promise(r => setTimeout(r, ms)),
      // fn roda dentro da pagina do ML (sem acesso a variaveis daqui).
      evaluate: fn => wc().executeJavaScript(`(${fn.toString()})()`, true),
      bringToFront: async () => {},
      isClosed: () => !this.alive()
    };
  }
}

module.exports = new Logistics();
