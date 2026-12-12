// "Logistics": o painel do Mercado Livre aberto DENTRO da janela do app.
// - Sessao 'persist:logistics': o login do ML fica salvo entre aberturas.
// - Preenche usuario/senha salvos na tela de login (Okta); a verificacao em
//   duas etapas fica sempre com a pessoa.
// - page() devolve um objeto com a "cara" de uma Page do Playwright
//   (url/goto/evaluate/waitForTimeout) usada pelo src/scraper.js.

const { EmbeddedView } = require('./embedded-view');
const { isMlLoggedInUrl, isMlLoginUrl, buildAutofillScript } = require('../src/ml-session');
const credentials = require('./credentials').createStore('ml-credentials.json');

// Dominios que podem abrir dentro da aba (login, painel, Mercado Pago).
const INTERNAL = /(^|\.)(mercadolivre\.com(\.br)?|mercadolibre\.com|adminml\.com|mercadopago\.com(\.br)?|mlstatic\.com|okta\.com|oktacdn\.com)$/i;
const LOAD_TIMEOUT_MS = 45000;

class Logistics extends EmbeddedView {
  constructor() {
    super({ partition: 'persist:logistics' });
    this.home = 'about:blank';
    this.lastNav.loggedIn = false;
    // Cada campo do login so uma vez por tentativa: senha errada nunca e repetida.
    this.autofill = { user: false, pass: false };
  }

  credentials() { return credentials; }
  setHomeUrl(url) { this.home = url; }
  homeUrl() { return this.home; }
  isInternal(url) {
    try { return INTERNAL.test(new URL(url).hostname); } catch (_) { return false; }
  }
  navExtra(wc) { return { loggedIn: isMlLoggedInUrl(wc.getURL()) }; }

  setup(wc) {
    // Pagina de login carregada do zero: pode preencher o usuario de novo.
    // A senha so volta a ser preenchida depois de entrar no painel (ou de
    // salvar a senha de novo).
    wc.on('did-navigate', (_e, url) => { if (isMlLoginUrl(url)) this.autofill.user = false; });
    this.every(wc, 1000, () => this.tickAutofill());
  }

  // Credenciais mudaram: libera preencher de novo.
  resetAutofill() { this.autofill = { user: false, pass: false }; }

  // A Okta troca de etapa sem mudar de pagina (usuario -> 2 etapas -> senha).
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
