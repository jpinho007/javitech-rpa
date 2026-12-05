// Navegador (Chromium/Playwright) compartilhado por todas as RPAs.
//
// Antes cada RPA abria o seu launchPersistentContext na MESMA pasta de
// perfil - abrir a segunda com a primeira aberta falhava (perfil travado).
// Agora existe um unico contexto, e cada RPA pede a aba que precisa por
// uma chave ('ml', 'wa', ...). A aba do WhatsApp Web eh a mesma pra todas,
// entao o login vale pra todo mundo.

const { chromium } = require('playwright');

let context = null;
let opening = null;
const pages = {};
const closeListeners = new Set();

function launch(profileDir) {
  if (opening) return opening;
  opening = chromium.launchPersistentContext(profileDir, {
    headless: false,
    // viewport: null faz o conteudo encher a janela inteira
    viewport: null,
    args: ['--start-maximized', '--window-size=1366,768']
  }).then(ctx => {
    context = ctx;
    // Usuario fechou o Chromium no X: limpa tudo pra proxima abertura.
    ctx.on('close', () => {
      if (context === ctx) context = null;
      for (const k of Object.keys(pages)) delete pages[k];
      for (const fn of closeListeners) { try { fn(); } catch (_) {} }
    });
    return ctx;
  }).finally(() => { opening = null; });
  return opening;
}

async function openPageOnce(profileDir, key, url) {
  const ctx = context || await launch(profileDir);
  const existing = pages[key];
  if (existing && !existing.isClosed()) {
    await existing.bringToFront().catch(() => {});
    return existing;
  }
  // Reaproveita a aba em branco que o Chromium abre ao iniciar.
  const taken = new Set(Object.values(pages));
  const blank = ctx.pages().find(p => !taken.has(p) && !p.isClosed() && p.url() === 'about:blank');
  const page = blank || await ctx.newPage();
  pages[key] = page;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}

// Abre (ou traz pra frente) a aba `key` apontando pra `url`.
async function openPage(profileDir, key, url) {
  try {
    return await openPageOnce(profileDir, key, url);
  } catch (e) {
    // Contexto morto (navegador travou/fechou no meio): descarta e tenta 1x.
    if (!context) throw e;
    try { await context.close(); } catch (_) {}
    context = null;
    for (const k of Object.keys(pages)) delete pages[k];
    return await openPageOnce(profileDir, key, url);
  }
}

function getPage(key) {
  const p = pages[key];
  return p && !p.isClosed() ? p : null;
}

function isOpen() { return !!context; }

// Fecha as abas pedidas; se nao sobrar nenhuma aba, fecha o navegador.
async function closePages(keys) {
  for (const k of keys) {
    const p = pages[k];
    delete pages[k];
    if (p && !p.isClosed()) { try { await p.close(); } catch (_) {} }
  }
  if (context && context.pages().filter(p => !p.isClosed()).length === 0) {
    await closeAll();
  }
}

async function closeAll() {
  const ctx = context;
  context = null;
  for (const k of Object.keys(pages)) delete pages[k];
  if (ctx) { try { await ctx.close(); } catch (_) {} }
}

function onClose(fn) {
  closeListeners.add(fn);
  return () => closeListeners.delete(fn);
}

module.exports = { openPage, getPage, isOpen, closePages, closeAll, onClose };
