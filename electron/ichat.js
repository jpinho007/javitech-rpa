// "Insucessos iChat": o iChat (Impacta) aberto DENTRO da janela do app, com o
// robo de insucessos (src/ichat/robo.js, o mesmo script do Tampermonkey)
// injetado na pagina. O painel do robo aparece no canto da tela do iChat.
// - Sessao 'persist:ichat': o login fica salvo; com e-mail/senha salvos nas
//   Configuracoes, o app entra sozinho.
// - O robo continua rodando se a pessoa trocar de tela no app.

const fs = require('fs');
const path = require('path');
const { EmbeddedView } = require('./embedded-view');
const { buildIchatLoginScript } = require('../src/ichat/login');
const credentials = require('./credentials').createStore('ichat-credentials.json');

const HOME_URL = 'https://ichat.impactasistemas.com.br/';
const ROBO_FILE = path.join(__dirname, '..', 'src', 'ichat', 'robo.js');

function isIchat(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'ichat.impactasistemas.com.br';
  } catch (_) { return false; }
}

class Ichat extends EmbeddedView {
  constructor() {
    super({ partition: 'persist:ichat' });
    Object.assign(this.lastNav, { robot: false, loggedIn: false });
    this.log = console;
    this.getConfig = () => ({});
    this.loginTried = false; // uma tentativa de login por vez
  }

  homeUrl() { return HOME_URL; }
  isInternal(url) { return isIchat(url); }
  credentials() { return credentials; }
  setLogger(log) { this.log = log; }
  setConfigGetter(fn) { this.getConfig = fn; }
  resetLogin() { this.loginTried = false; }

  setup(wc) {
    // Pagina nova (carregou/recarregou): o robo some junto -> injeta de novo.
    wc.on('did-start-navigation', (_e, _url, inPage, isMainFrame) => {
      if (isMainFrame && !inPage) this.lastNav = { ...this.lastNav, robot: false };
    });
    wc.on('did-finish-load', () => this.injectRobot());
    this.every(wc, 1500, () => this.tickLogin());
  }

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
      if (r === 'logged') this.loginTried = false; // entrou: se cair de novo, pode tentar
      else if (r === 'filled') this.loginTried = true;
      if ((r === 'logged') !== !!this.lastNav.loggedIn) this.emitNav({ loggedIn: r === 'logged' });
    }).catch(() => {});
  }

  // Le o robo a cada injecao: em dev da pra editar sem reiniciar o app.
  injectRobot() {
    if (!this.alive()) return;
    const wc = this.view.webContents;
    if (!isIchat(wc.getURL())) return;
    let code;
    try { code = fs.readFileSync(ROBO_FILE, 'utf8'); } catch (e) { this.log.error('[ichat] robo nao encontrado:', e); return; }
    wc.executeJavaScript(this.roboConfigJs() + '\n' + code, true)
      .then(() => wc.executeJavaScript('!!document.getElementById("robo-painel")', true))
      .then(ok => this.emitNav({ robot: !!ok }))
      .catch(e => this.log.error('[ichat] falha ao injetar o robo:', e));
  }
}

module.exports = new Ichat();
