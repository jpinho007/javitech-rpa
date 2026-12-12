// Base dos sites abertos DENTRO da janela do app (Logistics, iChat).
// Cada um e uma WebContentsView nativa com sessao propria e persistente
// (o login fica salvo). A UI reserva um <div> e manda o retangulo dele;
// aqui a view e posicionada por cima.
//
// Subclasses informam: partition, homeUrl(), isInternal(url) e, se quiserem,
// setup(wc) (eventos extras) e navExtra(wc) (campos extras do estado).

const { WebContentsView, shell, app } = require('electron');

// User-Agent de Chrome "puro": sem os trechos Electron/<app> que alguns
// sites usam pra bloquear ou estranhar o navegador.
function cleanUserAgent() {
  return app.userAgentFallback
    .split(' ')
    .filter(t => !/^(Electron|javitech-rpa|Javitech)/i.test(t))
    .join(' ');
}

class EmbeddedView {
  constructor({ partition }) {
    this.partition = partition;
    this.win = null;
    this.view = null;
    this.visible = false;
    this.onNav = () => {};
    this.lastNav = { url: '', title: '', canGoBack: false, loading: false, started: false };
  }

  // --- pontos de extensao ---
  homeUrl() { return 'about:blank'; }
  isInternal(_url) { return false; }
  setup(_wc) {}
  navExtra(_wc) { return {}; }

  // Ultimo estado conhecido (pra tela que acabou de abrir).
  state() { return this.lastNav; }

  attach(win, onNav) {
    this.win = win;
    if (onNav) this.onNav = onNav;
    win.on('closed', () => { this.win = null; this.view = null; this.visible = false; });
  }

  alive() { return !!this.view && !this.view.webContents.isDestroyed(); }

  // Atualiza o estado e avisa a UI.
  emitNav(patch) {
    this.lastNav = { ...this.lastNav, ...patch };
    this.onNav(this.lastNav);
  }

  ensure() {
    if (this.alive()) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        partition: this.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Robos/leitura rodam com a aba escondida: sem isso o Chromium
        // desacelera timers/JS de abas invisiveis.
        backgroundThrottling: false
      }
    });
    const wc = view.webContents;
    wc.setUserAgent(cleanUserAgent());
    wc.setWindowOpenHandler(({ url }) => {
      if (this.isInternal(url)) wc.loadURL(url);
      else shell.openExternal(url);
      return { action: 'deny' };
    });
    const update = () => {
      if (wc.isDestroyed()) return;
      this.emitNav({
        url: wc.getURL(),
        title: wc.getTitle(),
        canGoBack: wc.navigationHistory ? wc.navigationHistory.canGoBack() : wc.canGoBack(),
        loading: wc.isLoading(),
        started: true,
        ...this.navExtra(wc)
      });
    };
    ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading', 'page-title-updated']
      .forEach(ev => wc.on(ev, update));

    this.view = view;
    this.setup(wc);
    wc.loadURL(this.homeUrl()).catch(() => {});
    return view;
  }

  // Repete fn a cada ms enquanto a view existir.
  every(wc, ms, fn) {
    const t = setInterval(fn, ms);
    wc.once('destroyed', () => clearInterval(t));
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
      wc.loadURL(this.homeUrl()).catch(() => {});
    }
  }
}

module.exports = { EmbeddedView };
