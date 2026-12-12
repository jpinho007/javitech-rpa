// Javitech RPA - renderer (UI). Vanilla JS, sem framework.
// Sidebar lista as aplicacoes (RPAs). Cada RPA tem sub-abas:
//   Executar / Configuracoes / Historico
//
// URL hash routing:
//   #/                              -> home (grade de RPAs)
//   #/rpa/<id>                      -> RPA, aba Executar (default)
//   #/rpa/<id>/historico            -> RPA, aba Historico
//   #/configuracoes[/<secao>]       -> Configuracoes (WhatsApp, cada RPA, Geral)

const view = document.getElementById('view');

function $(sel, root) { return (root || document).querySelector(sel); }
function $$(sel, root) { return [...(root || document).querySelectorAll(sel)]; }
function tpl(id) { return document.getElementById(id).content.cloneNode(true); }
function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ============== Estado global do front ==============
let RPAS_CACHE = null;
let prioridadeStep = null;       // null | 'login' | 'modo' | 'extract' | 'preview' | 'progress' | 'done'
let prioridadeBound = false;

let presetStep = null;
let presetBound = false;
let presetOkCount = 0, presetFailCount = 0;
let presetRunning = false;       // envio de Mensagens Prontas em andamento
let presetDraft = null;          // formulario de Mensagens Prontas (sobrevive a troca de tela)

// ============== ROUTER ==============
function parseHash() {
  const raw = location.hash.slice(1) || '/';
  if (raw === '/') return { kind: 'home' };
  if (raw === '/whatsapp') return { kind: 'settings', sec: 'whatsapp' };
  const s = raw.match(/^\/configuracoes(?:\/([^/]+))?$/);
  if (s) return { kind: 'settings', sec: s[1] || 'whatsapp' };
  const m = raw.match(/^\/rpa\/([^/]+)(?:\/([^/]+))?$/);
  // Links antigos para a aba Configuracoes de uma RPA vao para o menu unico.
  if (m && m[2] === 'configuracoes') return { kind: 'settings', sec: m[1] };
  if (m) return { kind: 'rpa', rpaId: m[1], subtab: m[2] || 'executar' };
  return { kind: 'home' };
}

function go(path) {
  if (location.hash !== '#' + path) location.hash = '#' + path;
  else render();
}

function render() {
  const route = parseHash();
  unmountLogistics();
  unmountIchat();
  view.innerHTML = '';
  // Telas com o Mercado Livre: ocupam tudo e o menu vira so icones.
  const full =
    (route.kind === 'rpa' && route.rpaId === 'enviar-prioridades' && route.subtab === 'executar') ||
    (route.kind === 'rpa' && route.rpaId === 'insucessos-ichat' && route.subtab === 'executar');
  view.classList.toggle('full', full);
  $('.app').classList.toggle('compact', full);
  if (route.kind === 'home') renderHome();
  else if (route.kind === 'settings') renderSettings(route.sec);
  else if (route.kind === 'rpa') renderRpaPage(route.rpaId, route.subtab);
  highlightSidebar(route);
}

window.addEventListener('hashchange', render);

// ============== Sidebar ==============
// Icones de linha (24x24, cor do texto).
const ICONS = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  truck: '<path d="M2 6h12v10H2z"/><path d="M14 9h4l4 4v3h-8"/><circle cx="6" cy="17.5" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  chat: '<path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.5-5.2A8.5 8.5 0 1 1 21 12z"/>',
  box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7v6"/><path d="M12 16.5v.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'
};
const RPA_ICON = { 'enviar-prioridades': 'truck', 'chat-preset': 'chat', 'insucessos-ichat': 'alert' };

function iconSvg(name) {
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.bolt}</svg>`;
}

function fillIcons(root) {
  $$('.ico[data-icon]', root).forEach(el => { el.innerHTML = iconSvg(el.dataset.icon); });
}

async function renderSidebar() {
  if (!RPAS_CACHE) RPAS_CACHE = await window.javitech.rpas.list();
  const nav = $('#apps-nav');
  nav.innerHTML = '';
  for (const rpa of RPAS_CACHE) {
    const a = document.createElement('a');
    a.dataset.rpaId = rpa.id;
    a.title = rpa.enabled ? rpa.title : rpa.title + ' (em breve)';
    if (rpa.enabled) a.href = `#/rpa/${rpa.id}`;
    a.innerHTML = `<span class="ico">${iconSvg(RPA_ICON[rpa.id] || 'bolt')}</span><span class="lbl">${escapeHtml(rpa.title)}</span>`;
    if (!rpa.enabled) a.classList.add('disabled');
    nav.appendChild(a);
  }
  fillIcons(document);
}

function highlightSidebar(route) {
  $$('.nav-item').forEach(a =>
    a.classList.toggle('active',
      (route.kind === 'home' && a.dataset.route === '/') ||
      (route.kind === 'settings' && a.dataset.route === '/configuracoes'))
  );
  $$('.apps-nav a').forEach(a =>
    a.classList.toggle('active', route.kind === 'rpa' && a.dataset.rpaId === route.rpaId)
  );
}

// ============== HOME ==============
async function renderHome() {
  view.appendChild(tpl('tpl-home'));
  const grid = $('#rpa-grid');
  if (!RPAS_CACHE) RPAS_CACHE = await window.javitech.rpas.list();
  for (const rpa of RPAS_CACHE) {
    const tile = document.createElement('button');
    tile.className = 'rpa-tile' + (rpa.enabled ? '' : ' disabled');
    tile.disabled = !rpa.enabled;
    tile.innerHTML = `
      <h3>${escapeHtml(rpa.title)}</h3>
      <p>${escapeHtml(rpa.description)}</p>
      <span class="badge">${rpa.enabled ? 'DISPONÍVEL' : 'EM BREVE'}</span>
    `;
    if (rpa.enabled) {
      tile.addEventListener('click', () => go(`/rpa/${rpa.id}`));
    }
    grid.appendChild(tile);
  }
}

// ============== RPA PAGE (com sub-abas) ==============
async function renderRpaPage(rpaId, subtab) {
  if (!RPAS_CACHE) RPAS_CACHE = await window.javitech.rpas.list();
  const rpa = RPAS_CACHE.find(r => r.id === rpaId);
  if (!rpa) { go('/'); return; }
  if (!rpa.enabled) { go('/'); return; }

  view.appendChild(tpl('tpl-rpa-page'));
  view.firstElementChild.classList.toggle('fill',
    (rpaId === 'enviar-prioridades' && (!subtab || subtab === 'executar')) ||
    (rpaId === 'insucessos-ichat' && (!subtab || subtab === 'executar')));
  $('#rpa-title').textContent = rpa.title;
  $('#rpa-desc').textContent = rpa.description;
  $('#rpa-config-link').href = `#/configuracoes/${rpaId}`;

  // Sub-abas: aponta href correto e marca a ativa
  $$('.subtab').forEach(t => {
    t.href = `#/rpa/${rpaId}/${t.dataset.subtab === 'executar' ? '' : t.dataset.subtab}`
      .replace(/\/$/, '');
    if (t.dataset.subtab === 'executar' && !subtab) t.classList.add('active');
    if (t.dataset.subtab === subtab) t.classList.add('active');
  });

  const content = $('#rpa-content');
  if (rpaId === 'enviar-prioridades') {
    if (subtab === 'historico')      return renderPrioridadesHistorico(content);
    return renderPrioridadesExecutar(content);
  }
  if (rpaId === 'insucessos-ichat') {
    if (subtab === 'historico') return renderIchatHistorico(content);
    return renderIchat(content);
  }
  if (rpaId === 'chat-preset') {
    if (subtab === 'historico')      return renderPresetHistorico(content);
    return renderPresetExecutar(content);
  }
  content.innerHTML = '<div class="card muted">Esta RPA ainda não está implementada.</div>';
}

// ============== CONFIGURAÇÕES (menu único) ==============
const SETTINGS_SECTIONS = {
  whatsapp: { desc: 'Conexão usada por todas as aplicações, lista de motoristas e contatos.', render: c => renderWhatsapp(c) },
  'enviar-prioridades': { desc: 'Login do Logistics e regras das paradas.', render: c => renderPrioridadesConfig(c) },
  'insucessos-ichat': { desc: 'Login do iChat e grupo que recebe o print.', render: c => renderIchatConfig(c) },
  geral: { desc: 'Intervalo entre mensagens, histórico e pasta de dados.', render: c => renderGeralConfig(c) }
};

function renderSettings(sec) {
  if (!SETTINGS_SECTIONS[sec]) { go('/configuracoes/whatsapp'); return; }
  view.appendChild(tpl('tpl-settings'));
  $$('#settings-tabs .subtab').forEach(t => t.classList.toggle('active', t.dataset.sec === sec));
  $('#settings-desc').textContent = SETTINGS_SECTIONS[sec].desc;
  return SETTINGS_SECTIONS[sec].render($('#settings-content'));
}

// Campo vazio/invalido volta ao padrao; 0 e um valor valido (ex.: sem intervalo).
function numField(input, def, min, max) {
  const n = parseInt(input.value, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

async function renderGeralConfig(container) {
  container.appendChild(tpl('tpl-geral-config'));
  const cfg = await window.javitech.settings.get();
  const f = $('#geral-form');
  if (!f) return; // usuario ja saiu da tela
  f.delayBetweenMessagesMs.value = cfg.delayBetweenMessagesMs;
  f.historyRetentionDays.value = cfg.historyRetentionDays;
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const saved = await window.javitech.settings.save({
        delayBetweenMessagesMs: numField(f.delayBetweenMessagesMs, 3000, 0, 60000),
        historyRetentionDays: numField(f.historyRetentionDays, 30, 1, 90)
      });
      if (saved) {
        f.delayBetweenMessagesMs.value = saved.delayBetweenMessagesMs;
        f.historyRetentionDays.value = saved.historyRetentionDays;
      }
      setStatus($('#geral-status'), '✓ Configurações salvas.', 'ok');
    } catch (e) {
      setStatus($('#geral-status'), '❌ ' + cleanIpcError(e), 'err');
    } finally {
      btn.disabled = false;
    }
  });
  $('#btn-open-userdata').addEventListener('click', () => window.javitech.app.openUserData());
}

// ============== ENVIAR PRIORIDADES - EXECUTAR ==============
// Tela dividida: Mercado Livre (Logistics) a esquerda, painel de passos a
// direita. Em "Conferir" e "Enviar" o painel ocupa a tela toda.
const STEP_TPL = {
  login: 'tpl-step-login',
  modo: 'tpl-step-modo',
  extract: 'tpl-step-extract',
  preview: 'tpl-step-preview',
  progress: 'tpl-step-progress',
  done: 'tpl-step-progress'
};
const STEP_INDEX = { login: 0, modo: 1, extract: 2, preview: 3, progress: 4, done: 4 };
const WIDE_STEPS = new Set(['preview', 'progress', 'done']);

let runnerState = 'idle';      // ultimo 'runner:state' do main
let runOpened = false;         // runner ja ligado a aba do ML
let loginBusy = false;
let loginAutoStarted = false;
let previewSel = null;         // Set de ids marcados no "Conferir"
let runData = { items: [], status: {}, summary: null }; // envio atual

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function renderPrioridadesExecutar(container) {
  container.appendChild(tpl('tpl-prioridades-executar'));
  bindLogisticsBar($('#run-ml'));
  const ml = await window.javitech.logistics.state();
  if (!$('#run')) return; // usuario ja saiu da tela
  mlState = { ...mlState, ...ml };
  updateLogisticsBars();
  updateRunStatus();
  // Voltando pra tela no meio de um processo: retoma de onde estava.
  if (runnerState === 'sending') showStep('progress');
  else if (runnerState === 'done' && runData.summary) showStep('done');
  else if (runnerState === 'extracting') showStep('extract');
  else if (runnerState === 'previewing' && window.__previewList) showStep('preview');
  else showStep('login');
}

function showStep(step) {
  prioridadeStep = step;
  const run = $('#run');
  const container = $('#prioridade-step');
  if (!run || !container) return;

  run.classList.toggle('wide', WIDE_STEPS.has(step));
  if (WIDE_STEPS.has(step)) unmountLogistics();
  else mountLogistics($('#run-ml-frame'));

  const idx = STEP_INDEX[step];
  $$('#stepper li').forEach((li, i) => {
    li.classList.toggle('done', i < idx || step === 'done');
    li.classList.toggle('current', i === idx && step !== 'done');
  });

  container.innerHTML = '';
  container.appendChild(tpl(STEP_TPL[step]));
  if (step === 'login') initLoginStep();
  if (step === 'modo') initModoStep();
  if (step === 'extract') initExtractStep();
  if (step === 'preview') initPreviewStep();
  if (step === 'progress' || step === 'done') initProgressStep();
}

// ----- Status (chips no topo + checklist do passo Entrar) -----
function mlStatusInfo() {
  if (mlState.loggedIn) return { cls: 'on', text: 'logado', detail: 'Painel de envios aberto ao lado.' };
  if (!mlState.started || mlState.loading) return { cls: 'pending', text: 'carregando...', detail: 'Abrindo o Mercado Livre ao lado...' };
  return { cls: 'off', text: 'faça login', detail: '← Faça login no Mercado Livre ao lado. Só precisa na primeira vez.' };
}

function waStatusInfo() {
  const s = waState.status;
  if (s === 'open') return { cls: 'on', text: 'conectado', detail: 'Conexão direta ativa.' };
  if (s === 'qr') return { cls: 'pending', text: 'ler QR Code', detail: 'No celular: WhatsApp → Dispositivos conectados → Conectar dispositivo, e aponte para o QR abaixo.' };
  if (s === 'connecting' || s === 'reconnecting') return { cls: 'pending', text: 'conectando...', detail: 'Conectando ao WhatsApp...' };
  return { cls: 'off', text: 'desconectado', detail: 'Conecte para poder enviar. Dá para ler as rotas mesmo assim.' };
}

function setChip(el, label, info) {
  if (!el) return;
  el.className = 'chip ' + info.cls;
  el.innerHTML = `<i class="dot ${info.cls}"></i>${escapeHtml(label)}: <strong>${escapeHtml(info.text)}</strong>`;
  el.title = info.detail;
}

function updateRunStatus() {
  const ml = mlStatusInfo();
  const wa = waStatusInfo();
  setChip($('#st-ml'), 'Mercado Livre', ml);
  setChip($('#st-wa'), 'WhatsApp', wa);

  if (prioridadeStep === 'login' && $('#chk-ml')) {
    $('#chk-ml').className = ml.cls;
    $('#chk-ml-text').textContent = ml.detail;
    $('#chk-wa').className = wa.cls;
    $('#chk-wa-text').textContent = wa.detail;
    const qr = $('#login-qr');
    const showQr = waState.status === 'qr' && waState.qr;
    qr.classList.toggle('hidden', !showQr);
    if (showQr) qr.querySelector('img').src = waState.qr;
    $('#btn-wa-connect-inline').classList.toggle('hidden',
      !['disconnected', 'logged-out'].includes(waState.status));
    $('#btn-login-done').disabled = loginBusy || !mlState.loggedIn;

    // Logado no ML (pagina ja carregada): segue sozinho.
    if (runOpened && mlState.loggedIn && !mlState.loading && !loginAutoStarted && !loginBusy) {
      loginAutoStarted = true;
      continueAfterLogin(true);
    }
  }
  if (prioridadeStep === 'preview') updatePreviewBanner();
}

// ----- Passo 1: Entrar -----
function initLoginStep() {
  loginAutoStarted = false;
  loginBusy = false;
  runOpened = false;
  const logEl = $('#login-log');
  $('#btn-login-done').addEventListener('click', () => continueAfterLogin(false));
  $('#btn-wa-connect-inline').addEventListener('click', async ev => {
    ev.currentTarget.disabled = true;
    try { await window.javitech.whatsapp.connect(); }
    catch (e) { appendLog($('#login-log'), 'Erro: ' + cleanIpcError(e), 'error'); }
    finally { const b = $('#btn-wa-connect-inline'); if (b) b.disabled = false; }
  });
  updateRunStatus();
  // Liga o robo a aba do Mercado Livre aqui dentro do app.
  window.javitech.prioridade.openBrowsers()
    .then(() => { runOpened = true; updateRunStatus(); })
    .catch(e => appendLog(logEl, 'Erro ao abrir: ' + cleanIpcError(e), 'error'));
}

async function continueAfterLogin(auto) {
  if (loginBusy) return;
  loginBusy = true;
  updateRunStatus();
  const logEl = $('#login-log');
  try {
    if (!runOpened) { await window.javitech.prioridade.openBrowsers(); runOpened = true; }
    appendLog(logEl, 'Procurando as rotas do dia...');
    let list = await window.javitech.prioridade.findRoutes();
    // Logo depois do login a lista pode ainda estar montando: tenta de novo.
    if (auto && list.length === 0) {
      await sleep(3000);
      if (prioridadeStep !== 'login') return;
      list = await window.javitech.prioridade.findRoutes();
    }
    window.__routesFound = list;
    if (prioridadeStep === 'login') showStep('modo');
  } catch (e) {
    appendLog(logEl, 'Erro: ' + cleanIpcError(e), 'error');
  } finally {
    loginBusy = false;
    updateRunStatus();
  }
}

// ----- Passo 2: Escolher -----
async function initModoStep() {
  const list = window.__routesFound || [];
  const st = await window.javitech.sentToday.load();
  if (prioridadeStep !== 'modo' || !$('#cnt-todas')) return;
  const sent = new Set((st.ids || []).map(String));
  const novas = list.filter(r => !sent.has(String(r.id))).length;
  $('#cnt-todas').textContent = list.length;
  $('#cnt-novas').textContent = novas;

  const summary = $('#modo-summary');
  const btnNovas = $('.modo-btn[data-modo="novas"]');
  const btnTodas = $('.modo-btn[data-modo="todas"]');
  if (list.length === 0) {
    summary.textContent = 'Nenhuma rota encontrada no monitoramento. Confira a tela ao lado e clique em "Procurar rotas de novo".';
    btnNovas.disabled = true;
    btnTodas.disabled = true;
  } else {
    summary.textContent = `${list.length} rota(s) no monitoramento · ${list.length - novas} já recebeu(ram) mensagem hoje.`;
    if (novas === 0) btnNovas.disabled = true;
  }
  btnNovas.addEventListener('click', () => startExtract(true));
  btnTodas.addEventListener('click', () => startExtract(false));

  const refresh = $('#btn-refresh-routes');
  refresh.addEventListener('click', async () => {
    refresh.disabled = true;
    refresh.textContent = 'Procurando...';
    try {
      window.__routesFound = await window.javitech.prioridade.findRoutes();
      if (prioridadeStep === 'modo') showStep('modo');
    } catch (e) {
      const log = $('#modo-log');
      log.classList.remove('hidden');
      appendLog(log, 'Erro: ' + cleanIpcError(e), 'error');
      refresh.disabled = false;
      refresh.textContent = '↻ Procurar rotas de novo';
    }
  });
}

// ----- Passo 3: Ler rotas -----
async function startExtract(onlyNew) {
  previewSel = null;
  window.__previewList = null;
  showStep('extract');
  try {
    await window.javitech.prioridade.extract({ onlyNew });
    window.__previewList = await window.javitech.prioridade.preview();
    if (prioridadeStep === 'extract') showStep('preview');
  } catch (e) {
    const log = $('#extract-log');
    if (log) appendLog(log, 'Erro: ' + cleanIpcError(e), 'error');
    const stop = $('#btn-extract-stop');
    if (stop) {
      stop.textContent = 'Voltar';
      stop.className = 'ghost';
      stop.disabled = false;
      stop.onclick = () => showStep('modo');
    }
  }
}

function initExtractStep() {
  const stop = $('#btn-extract-stop');
  stop.onclick = async () => {
    stop.disabled = true;
    stop.textContent = 'Parando...';
    await window.javitech.prioridade.abort();
  };
}

// ----- Passo 4: Conferir -----
const SOURCE_LABEL = {
  cadastro: 'Motorista cadastrado',
  contatos: 'Contato do WhatsApp',
  'contatos-novo': 'Achado nos contatos · cadastrado agora'
};

function titleName(s) {
  const small = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return String(s || '').toLowerCase().split(/\s+/).filter(Boolean)
    .map((w, i) => (i > 0 && small.has(w)) ? w : w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function fmtDest(m) {
  if (!m.contact) return '—';
  return /^55\d{10,11}$/.test(m.contact) ? fmtPhone(m.contact) : m.contact;
}

function previewItems() { return window.__previewList || []; }

function selectedIds() {
  return previewItems()
    .filter(m => !m.missingPhone && previewSel.has(String(m.id)))
    .map(m => String(m.id));
}

function initPreviewStep() {
  if (!previewSel) {
    previewSel = new Set(previewItems().filter(m => !m.missingPhone).map(m => String(m.id)));
  }
  $('#chk-all').addEventListener('change', ev => {
    for (const m of previewItems()) {
      if (m.missingPhone) continue;
      if (ev.target.checked) previewSel.add(String(m.id)); else previewSel.delete(String(m.id));
    }
    renderPreviewRows();
  });
  $('#btn-back-modo').addEventListener('click', () => showStep('modo'));
  $('#btn-send').addEventListener('click', async () => {
    const ids = selectedIds();
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    runData = { items: previewItems().filter(m => idSet.has(String(m.id))), status: {}, summary: null };
    showStep('progress');
    try { await window.javitech.prioridade.send({ ids }); }
    catch (e) { showSendError(e); }
  });
  renderPreviewRows();
  updatePreviewBanner();
}

function renderPreviewRows() {
  const tbody = $('#preview-rows');
  if (!tbody) return;
  const items = previewItems();
  tbody.innerHTML = '';

  if (items.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="muted">Nenhuma rota com paradas para avisar.</td></tr>';
  }

  for (const m of items) {
    const id = String(m.id);
    const tr = document.createElement('tr');
    if (m.missingPhone) tr.className = 'warn';
    tr.innerHTML = `
      <td class="c-check"><input type="checkbox" ${previewSel.has(id) && !m.missingPhone ? 'checked' : ''} ${m.missingPhone ? 'disabled' : ''} /></td>
      <td><strong>${escapeHtml(m.driver)}</strong><div class="muted small">Rota ${escapeHtml(id)}</div></td>
      <td class="mono">${escapeHtml(fmtDest(m))}</td>
      <td class="c-num">${m.stops == null ? '' : m.stops}</td>
      <td class="c-sit"></td>
      <td class="c-act"><button type="button" class="link">Ver mensagem</button></td>`;

    const sit = tr.querySelector('.c-sit');
    if (!m.missingPhone) {
      const label = SOURCE_LABEL[m.contactSource] || '';
      sit.innerHTML = `<span class="src ${m.contactSource === 'contatos-novo' ? 'new' : ''}">${escapeHtml(label)}</span>`;
    } else {
      sit.innerHTML = `
        <div class="warn-text small">Sem telefone</div>
        <form class="reg-form">
          <input class="input sm" placeholder="Telefone com DDD" inputmode="tel" />
          <button type="submit" class="primary sm">Cadastrar</button>
        </form>
        <div class="error-text small reg-err"></div>`;
      const form = sit.querySelector('form');
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        registerFromPreview(m, form.querySelector('input'), form.querySelector('button'), sit.querySelector('.reg-err'));
      });
    }

    tr.querySelector('input[type=checkbox]').addEventListener('change', ev => {
      if (ev.target.checked) previewSel.add(id); else previewSel.delete(id);
      updatePreviewSummary();
    });

    const msgRow = document.createElement('tr');
    msgRow.className = 'msg-row hidden';
    msgRow.innerHTML = `<td></td><td colspan="5"><pre>${escapeHtml(m.message)}</pre></td>`;
    const toggle = tr.querySelector('.c-act button');
    toggle.addEventListener('click', () => {
      msgRow.classList.toggle('hidden');
      toggle.textContent = msgRow.classList.contains('hidden') ? 'Ver mensagem' : 'Esconder';
    });

    tbody.appendChild(tr);
    tbody.appendChild(msgRow);
  }
  updatePreviewSummary();
}

function updatePreviewSummary() {
  const items = previewItems();
  const n = selectedIds().length;
  const missing = items.filter(m => m.missingPhone).length;
  const summary = $('#preview-summary');
  if (summary) {
    summary.textContent = `${items.length} rota(s) com paradas · ${n} marcada(s) para envio` +
      (missing ? ` · ⚠ ${missing} sem telefone (cadastre na própria linha)` : '');
  }
  const btn = $('#btn-send');
  if (btn) {
    btn.textContent = n ? `Enviar ${n} mensagem(ns)` : 'Nada marcado';
    btn.disabled = n === 0;
  }
  const all = $('#chk-all');
  if (all) {
    const selectable = items.filter(m => !m.missingPhone).length;
    all.checked = selectable > 0 && n === selectable;
    all.indeterminate = n > 0 && n < selectable;
  }
}

function updatePreviewBanner() {
  const banner = $('#preview-banner');
  if (!banner) return;
  const needConn = waState.status !== 'open';
  banner.classList.toggle('hidden', !needConn);
  if (!needConn) { banner.innerHTML = ''; return; }
  const info = waStatusInfo();
  const showQr = waState.status === 'qr' && waState.qr;
  const canConnect = ['disconnected', 'logged-out'].includes(waState.status);
  banner.innerHTML = `
    <div class="grow"><strong>WhatsApp ${escapeHtml(info.text)}.</strong> <span class="small">${escapeHtml(info.detail)}</span></div>
    ${showQr ? `<div class="qr-box qr-sm"><img src="${waState.qr}" alt="QR Code do WhatsApp" /></div>` : ''}
    ${canConnect ? '<button type="button" class="primary sm" id="btn-banner-connect">Conectar</button>' : ''}`;
  const btn = $('#btn-banner-connect');
  if (btn) {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await window.javitech.whatsapp.connect(); }
      catch (e) { btn.disabled = false; btn.textContent = 'Tentar de novo'; }
    });
  }
}

async function registerFromPreview(m, input, btn, errEl) {
  errEl.textContent = '';
  btn.disabled = true;
  try {
    const res = await window.javitech.whatsapp.addDriver({
      name: titleName(m.driver),
      phone: input.value,
      // So salva na agenda do celular se o WhatsApp estiver conectado.
      saveToWhatsapp: waState.status === 'open'
    });
    window.__previewList = await window.javitech.prioridade.preview();
    previewSel.add(String(m.id));
    renderPreviewRows();
    if (res.warning) {
      const banner = $('#preview-banner');
      banner.classList.remove('hidden');
      banner.innerHTML = `<div class="grow small">⚠ ${escapeHtml(res.warning)}</div>`;
    }
  } catch (e) {
    errEl.textContent = cleanIpcError(e);
    btn.disabled = false;
  }
}

// ----- Passo 5: Enviar (e resultado) -----
function sendStatusCell(s) {
  if (!s) return '<span class="muted">⏳ Na fila</span>';
  if (s.status === 'sending') return '<span class="st-sending">✉ Enviando...</span>';
  if (s.status === 'success') return '<span class="st-ok">✓ Enviado</span>';
  return `<span class="st-fail">✗ ${escapeHtml(s.error || 'Falhou')}</span>`;
}

function initProgressStep() {
  const tbody = $('#send-rows');
  for (const m of runData.items) {
    const tr = document.createElement('tr');
    tr.dataset.id = String(m.id);
    tr.innerHTML = `
      <td><strong>${escapeHtml(m.driver)}</strong><div class="muted small">Rota ${escapeHtml(m.id)}</div></td>
      <td class="mono c-dest">${escapeHtml(fmtDest(m))}</td>
      <td class="c-sit">${sendStatusCell(runData.status[String(m.id)])}</td>`;
    tbody.appendChild(tr);
  }
  const abort = $('#btn-abort');
  abort.addEventListener('click', async () => {
    abort.disabled = true;
    abort.textContent = 'Parando...';
    try { await window.javitech.prioridade.abort(); }
    catch (_) { abort.disabled = false; abort.textContent = 'Parar envio'; }
  });
  updateSendCounters();
  if (runData.summary) finishSendView();
}

function updateSendCounters(e) {
  const all = Object.values(runData.status);
  const ok = all.filter(s => s.status === 'success').length;
  const fail = all.filter(s => s.status === 'failed').length;
  const total = runData.items.length || (e && e.total) || 0;
  const done = ok + fail;
  const bar = $('#send-bar'), counter = $('#send-counter');
  if (bar) bar.style.width = (total ? (done / total) * 100 : 0) + '%';
  if (counter) counter.textContent = `${done} / ${total}`;
  const sOk = $('#stat-ok'); if (sOk) sOk.textContent = `✓ ${ok}`;
  const sFail = $('#stat-fail'); if (sFail) sFail.textContent = `✗ ${fail}`;
}

function finishSendView() {
  const s = runData.summary;
  if (!s || !$('#send-title')) return;
  $('#send-title').textContent = s.aborted ? 'Envio interrompido' : 'Concluído';
  $('#send-sub').innerHTML = `Enviadas: <strong class="success-text">${s.ok}</strong> · Falhas: <strong class="error-text">${s.fail}</strong> · Total: <strong>${s.total}</strong>`;
  $('#btn-abort').classList.add('hidden');
  $('#btn-go-history').classList.remove('hidden');
  $('#btn-new-run').classList.remove('hidden');
  $('#btn-go-history').onclick = () => go('/rpa/enviar-prioridades/historico');
  $('#btn-new-run').onclick = () => { resetRunData(); showStep('login'); };
  const retry = $('#btn-retry-failed');
  const failedItems = runData.items.filter(m => (runData.status[String(m.id)] || {}).status === 'failed');
  if (s.fail > 0) {
    retry.textContent = `Reenviar ${s.fail} falha(s)`;
    retry.classList.remove('hidden');
    retry.onclick = async () => {
      runData = { items: failedItems, status: {}, summary: null };
      showStep('progress');
      try { await window.javitech.prioridade.retryFailed(); }
      catch (e) { showSendError(e); }
    };
  }
  $$('#stepper li').forEach(li => { li.classList.add('done'); li.classList.remove('current'); });
}

function resetRunData() { runData = { items: [], status: {}, summary: null }; }

// O envio nem comecou (ex.: WhatsApp desconectado): mostra o motivo e deixa voltar.
function showSendError(e) {
  if (!$('#send-title')) return;
  $('#send-title').textContent = 'Não foi possível enviar';
  $('#send-sub').innerHTML = `<span class="error-text">${escapeHtml(cleanIpcError(e))}</span>`;
  $('#btn-abort').classList.add('hidden');
  const back = $('#btn-new-run');
  back.textContent = 'Voltar para conferir';
  back.classList.remove('hidden');
  back.onclick = () => showStep(window.__previewList ? 'preview' : 'login');
}

function bindPrioridadeEvents() {
  if (prioridadeBound) return;
  prioridadeBound = true;

  window.javitech.on('runner:state', s => { runnerState = s; });

  window.javitech.on('runner:browsers-opened', () => { runOpened = true; updateRunStatus(); });

  window.javitech.on('runner:log', e => {
    const target = $('#login-log') || $('#extract-log') || $('#modo-log');
    if (!target) return;
    target.classList.remove('hidden');
    appendLog(target, e.message, e.level);
  });

  window.javitech.on('runner:routes-found', list => { window.__routesFound = list; });

  window.javitech.on('runner:extract-progress', e => {
    const bar = $('#extract-bar'), counter = $('#extract-counter'), cur = $('#extract-current');
    if (bar) bar.style.width = ((e.index / e.total) * 100) + '%';
    if (counter) counter.textContent = `${e.index} / ${e.total}`;
    if (cur) cur.textContent = `Lendo rota ${e.route.id}${e.route.driver ? ' · ' + e.route.driver : ''}`;
  });

  window.javitech.on('runner:preview-ready', list => { window.__previewList = list; });

  window.javitech.on('runner:send-progress', e => {
    const id = String(e.route.id);
    runData.status[id] = { status: e.status, error: e.error };
    if (!runData.items.some(m => String(m.id) === id)) runData.items.push(e.route);
    const tr = document.querySelector(`#send-rows tr[data-id="${CSS.escape(id)}"]`);
    if (tr) {
      tr.querySelector('.c-sit').innerHTML = sendStatusCell(runData.status[id]);
      tr.querySelector('.c-dest').textContent = fmtDest(e.route);
      if (e.status === 'sending') tr.scrollIntoView({ block: 'nearest' });
    }
    updateSendCounters(e);
  });

  window.javitech.on('runner:send-done', e => {
    runData.summary = e;
    if (prioridadeStep === 'progress') {
      prioridadeStep = 'done';
      finishSendView();
    }
  });
}

// ============== ENVIAR PRIORIDADES - CONFIGURAÇÕES ==============
async function renderPrioridadesConfig(container) {
  container.appendChild(tpl('tpl-prioridades-configuracoes'));
  const cfg = await window.javitech.settings.get();
  const f = $('#settings-form');
  if (!f) return; // usuario ja saiu da tela
  f.residentialPackageThreshold.value = cfg.residentialPackageThreshold;
  f.residentialAnnotationThreshold.value = cfg.residentialAnnotationThreshold;
  const num = numField;

  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const status = $('#settings-status');
    const btn = f.querySelector('button[type=submit]');
    const partial = {
      residentialPackageThreshold: num(f.residentialPackageThreshold, 5, 1, 50),
      residentialAnnotationThreshold: num(f.residentialAnnotationThreshold, 20, 1, 200)
    };
    btn.disabled = true;
    try {
      const saved = await window.javitech.settings.save(partial);
      if (saved) {
        f.residentialPackageThreshold.value = saved.residentialPackageThreshold;
        f.residentialAnnotationThreshold.value = saved.residentialAnnotationThreshold;
      }
      setStatus(status, '✓ Configurações salvas.', 'ok');
    } catch (e) {
      setStatus(status, '❌ ' + cleanIpcError(e), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  initMlCredentials(f);
}

// Usuario/senha do Logistics. A senha nunca volta do main: o campo fica vazio
// e, se ja tem senha salva, deixar vazio mantem a que esta salva.
async function initMlCredentials(f) {
  const stateEl = $('#ml-cred-state');
  const status = $('#ml-cred-status');
  const say = (msg, ok) => {
    status.textContent = msg;
    status.className = 'status ' + (ok ? 'ok' : 'err');
    if (ok) setTimeout(() => { if (status.textContent === msg) status.textContent = ''; }, 3000);
  };
  const paint = info => {
    f.mlUser.value = info.user || '';
    f.mlPass.value = '';
    const saved = !!(info.user && info.hasPassword);
    f.mlPass.placeholder = saved ? '•••••••• (salva — deixe vazio para manter)' : '';
    stateEl.textContent = saved ? 'salvo' : 'não salvo';
    stateEl.className = 'chip ' + (saved ? 'on' : 'off');
    $('#btn-ml-cred-clear').disabled = !saved;
    if (!info.available) {
      say('A criptografia do Windows não está disponível; não dá para salvar a senha.', false);
      $('#btn-ml-cred-save').disabled = true;
    }
  };
  const info = await window.javitech.logistics.credInfo();
  if (!document.body.contains(f)) return;
  paint(info);

  // Enter num desses campos salva o login (e nao o formulario inteiro).
  [f.mlUser, f.mlPass].forEach(i => i.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); $('#btn-ml-cred-save').click(); }
  }));

  const btnSave = $('#btn-ml-cred-save');
  btnSave.addEventListener('click', async () => {
    btnSave.disabled = true;
    try {
      paint(await window.javitech.logistics.credSave(f.mlUser.value.trim(), f.mlPass.value));
      say('✓ Login salvo.', true);
    } catch (e) {
      say(cleanIpcError(e), false);
    } finally {
      btnSave.disabled = false;
    }
  });
  $('#btn-ml-cred-clear').addEventListener('click', async () => {
    const ok = await window.javitech.dialog.confirm({
      title: 'Esquecer login',
      message: 'Apagar o usuário e a senha do Logistics salvos neste computador?',
      buttons: ['Cancelar', 'Apagar']
    });
    if (ok !== 1) return;
    try {
      paint(await window.javitech.logistics.credClear());
      say('Login apagado.', true);
    } catch (e) {
      say(cleanIpcError(e), false);
    }
  });
}

// ============== ENVIAR PRIORIDADES - HISTÓRICO ==============
async function renderPrioridadesHistorico(container) {
  container.appendChild(tpl('tpl-prioridades-historico'));
  const [cfg, { all, buckets }] = await Promise.all([
    window.javitech.settings.get(),
    window.javitech.history.load('enviar-prioridades')
  ]);
  const target = $('#historico-buckets');
  if (!target) return; // usuario ja saiu da tela
  $('#hist-retention').textContent = cfg.historyRetentionDays;

  if (all.length === 0) {
    target.innerHTML = '<div class="card muted">Sem registros ainda.</div>';
  } else {
    renderBucket(target, 'Hoje', buckets.hoje);
    renderBucket(target, 'Ontem', buckets.ontem);
    renderBucket(target, 'Esta semana', buckets.semana);
    renderBucket(target, 'Este mês', buckets.mes);
    if (buckets.antigos && buckets.antigos.length) renderBucket(target, 'Mais antigos', buckets.antigos);
  }

  $('#btn-clear-history').addEventListener('click', async () => {
    const ok = await window.javitech.dialog.confirm({
      title: 'Limpar histórico',
      message: 'Apagar TODO o histórico desta RPA?',
      buttons: ['Cancelar', 'Apagar']
    });
    if (ok === 1) {
      await window.javitech.history.clear('enviar-prioridades');
      go('/rpa/enviar-prioridades/historico');
    }
  });
}

function renderBucket(target, label, entries) {
  if (!entries || entries.length === 0) return;
  const div = document.createElement('div');
  div.className = 'bucket card';
  div.innerHTML = `<h3>${escapeHtml(label)} (${entries.length})</h3>`;
  for (const e of entries) {
    const row = document.createElement('div');
    row.className = 'history-row';
    const t = new Date(e.sentAt);
    const time = t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const date = t.toLocaleDateString('pt-BR');
    const ok = e.status === 'success';
    const skipped = e.status === 'skipped';
    // Mensagens Prontas gravam o destino nos dois campos: nao repete.
    const dest = e.contact && e.contact !== e.driver ? '→ ' + fmtDest(e) : '';
    const meta = [dest, e.routeId ? 'rota ' + e.routeId : '', e.motivo || ''].filter(Boolean).join(' · ');
    const label = ok ? '✓ Enviado' : skipped ? '– Pulado' : '✗ Falhou';
    row.innerHTML = `
      <div class="time">${date}<br>${time}</div>
      <div class="driver">${escapeHtml(e.driver || '—')}</div>
      <div class="contact">${escapeHtml(meta)}${!ok && e.error ? `<div class="${skipped ? 'muted' : 'error-text'}">${escapeHtml(e.error)}</div>` : ''}</div>
      <div class="status ${ok ? 'success' : skipped ? 'skipped' : 'failed'}">${label}</div>
    `;
    div.appendChild(row);
  }
  target.appendChild(div);
}

// ============== UTILS ==============
function appendLog(el, message, level) {
  if (!el) return;
  const line = document.createElement('div');
  line.className = level || 'info';
  line.textContent = message;
  el.appendChild(line);
  el.scrollTop = el.scrollHeight;
}

// === Boot Gate (atualizacao obrigatoria no boot) ===
function bootGateInit() {
  const gate = document.getElementById('boot-gate');
  if (!gate) return;
  const status = document.getElementById('boot-gate-status');
  const bar = document.getElementById('boot-gate-bar');
  const actions = document.getElementById('boot-gate-actions');
  const hint = document.getElementById('boot-gate-hint');
  const btnRetry = document.getElementById('boot-gate-retry');
  const btnContinue = document.getElementById('boot-gate-continue');

  function setStatus(msg, pct) {
    if (status) status.textContent = msg;
    if (bar && typeof pct === 'number') bar.style.width = Math.min(100, pct) + '%';
  }
  function showActions() {
    if (actions) actions.classList.remove('hidden');
    if (hint) hint.classList.remove('hidden');
  }
  function hideActions() {
    if (actions) actions.classList.add('hidden');
    if (hint) hint.classList.add('hidden');
  }
  function unlock() {
    gate.classList.add('hidden');
    setTimeout(() => { gate.style.display = 'none'; }, 400);
  }

  btnRetry.addEventListener('click', async () => {
    hideActions();
    setStatus('Verificando novamente...', 0);
    await window.javitech.updater.recheck();
  });
  btnContinue.addEventListener('click', async () => {
    await window.javitech.updater.bypass();
    unlock();
  });

  window.javitech.on('updater:gate', s => {
    if (s.state === 'checking') {
      hideActions();
      setStatus('Verificando atualizações...', 0);
    } else if (s.state === 'downloading') {
      hideActions();
      const v = s.version ? `v${s.version}` : '';
      setStatus(`Baixando atualização ${v}... ${s.percent || 0}%`, s.percent || 0);
    } else if (s.state === 'applying') {
      hideActions();
      setStatus(`Aplicando atualização v${s.version}, reiniciando...`, 100);
    } else if (s.state === 'up-to-date') {
      unlock();
    } else if (s.state === 'error') {
      setStatus(`Não consegui verificar: ${s.message || 'erro desconhecido'}`);
      showActions();
    }
  });
}
bootGateInit();

// ============== CHAT DE PRESET - EXECUTAR ==============
function renderPresetExecutar(container) {
  container.appendChild(tpl('tpl-chat-preset-executar'));
  bindPresetEvents();
  if (presetRunning) showPresetStep('progress');
  else if (presetStep === 'done' && window.__presetSendSummary) showPresetStep('done');
  else showPresetStep('form');
}

function showPresetStep(step) {
  presetStep = step;
  const container = $('#preset-step');
  if (!container) return;
  container.innerHTML = '';
  const map = {
    form: 'tpl-preset-step-form',
    progress: 'tpl-preset-step-progress',
    done: 'tpl-preset-step-done'
  };
  container.appendChild(tpl(map[step]));
  if (step === 'form') initPresetFormStep();
  if (step === 'progress') initPresetProgressStep();
  if (step === 'done') initPresetDoneStep();
}

// Aviso de WhatsApp desconectado no topo do formulario (com QR / Conectar).
function updatePresetBanner() {
  const banner = $('#preset-wa-banner');
  if (!banner) return;
  const connected = waState.status === 'open';
  const send = $('#btn-preset-send');
  if (send) send.disabled = !connected;
  banner.classList.toggle('hidden', connected);
  if (connected) { banner.innerHTML = ''; return; }
  const info = waStatusInfo();
  const showQr = waState.status === 'qr' && waState.qr;
  const canConnect = ['disconnected', 'logged-out'].includes(waState.status);
  banner.innerHTML = `
    <div class="grow"><strong>WhatsApp ${escapeHtml(info.text)}.</strong> <span class="small">${escapeHtml(canConnect ? 'Conecte para poder enviar.' : info.detail)}</span></div>
    ${showQr ? `<div class="qr-box qr-sm"><img src="${waState.qr}" alt="QR Code do WhatsApp" /></div>` : ''}
    ${canConnect ? '<button type="button" class="primary sm" id="btn-preset-connect">Conectar</button>' : ''}`;
  const btn = $('#btn-preset-connect');
  if (btn) {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await window.javitech.whatsapp.connect(); }
      catch (e) { btn.disabled = false; btn.textContent = 'Tentar de novo'; }
    });
  }
}

async function initPresetFormStep() {
  const selectTemplate = $('#preset-select-template');
  const inputName = $('#preset-input-name');
  const inputTargets = $('#preset-input-targets');
  const inputMessage = $('#preset-input-message');
  const previewEl = $('#preset-message-preview');
  const statusEl = $('#preset-form-status');
  updatePresetBanner();

  const cfg = await window.javitech.settings.get();
  if (!document.body.contains(selectTemplate)) return; // usuario ja saiu da tela
  const presets = (cfg.presetChat && cfg.presetChat.presets) || [];
  $('#preset-no-templates').classList.toggle('hidden', presets.length > 0);

  // Popula o select com os templates cadastrados
  selectTemplate.innerHTML = '<option value="">— Escolha um modelo (opcional) —</option>';
  presets.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.title;
    selectTemplate.appendChild(opt);
  });

  // Atualiza preview ao modificar nome ou mensagem
  function updatePreview() {
    const text = inputMessage.value;
    const name = inputName.value;
    previewEl.textContent = text.replace(/{nome}/gi, name);
  }

  // Evento ao trocar de modelo
  selectTemplate.addEventListener('change', () => {
    const selectedId = selectTemplate.value;
    const found = presets.find(p => p.id === selectedId);
    if (found) {
      inputTargets.value = found.targets || '';
      inputMessage.value = found.text || '';
    } else {
      inputTargets.value = '';
      inputMessage.value = '';
    }
    updatePreview();
  });

  // Guarda o que foi digitado: voltar para esta tela nao perde o rascunho.
  const saveDraft = () => {
    presetDraft = {
      templateId: selectTemplate.value,
      name: inputName.value,
      targets: inputTargets.value,
      message: inputMessage.value
    };
  };
  if (presetDraft) {
    if (presets.some(p => p.id === presetDraft.templateId)) selectTemplate.value = presetDraft.templateId;
    inputName.value = presetDraft.name;
    inputTargets.value = presetDraft.targets;
    inputMessage.value = presetDraft.message;
  }

  [selectTemplate, inputName, inputTargets, inputMessage].forEach(el => {
    el.addEventListener('input', saveDraft);
    el.addEventListener('change', saveDraft);
  });
  inputName.addEventListener('input', updatePreview);
  inputMessage.addEventListener('input', updatePreview);
  updatePreview();

  $('#btn-preset-clear').addEventListener('click', () => {
    presetDraft = null;
    selectTemplate.value = '';
    inputName.value = '';
    inputTargets.value = '';
    inputMessage.value = '';
    updatePreview();
    statusEl.textContent = '';
  });

  $('#btn-preset-send').addEventListener('click', async () => {
    const targets = inputTargets.value.split(';').map(t => t.trim()).filter(Boolean);
    const name = inputName.value.trim();
    // Envia o texto final editado pelo usuario da textarea direta
    const message = inputMessage.value;

    if (targets.length === 0) {
      setStatus(statusEl, 'Informe ao menos um contato ou grupo de destino.', 'err');
      inputTargets.focus();
      return;
    }
    if (!message.trim()) {
      setStatus(statusEl, 'Escolha uma mensagem pronta ou digite o texto.', 'err');
      inputMessage.focus();
      return;
    }

    saveDraft();
    presetOkCount = 0;
    presetFailCount = 0;
    presetRunning = true;
    showPresetStep('progress');
    try {
      await window.javitech.chatPreset.send({ targets, name, message });
    } catch (e) {
      presetRunning = false;
      showPresetStep('form');
      const st = $('#preset-form-status');
      if (st) setStatus(st, '❌ ' + cleanIpcError(e), 'err');
    }
  });
}

function initPresetProgressStep() {
  const ok = $('#preset-stat-ok'); if (ok) ok.textContent = `✓ ${presetOkCount}`;
  const fail = $('#preset-stat-fail'); if (fail) fail.textContent = `✗ ${presetFailCount}`;
  const abort = $('#btn-preset-abort');
  abort.addEventListener('click', async () => {
    abort.disabled = true;
    abort.textContent = 'Parando...';
    try { await window.javitech.chatPreset.abort(); }
    catch (_) { abort.disabled = false; abort.textContent = 'Parar envio'; }
  });
}

function initPresetDoneStep() {
  const summary = window.__presetSendSummary || { ok: 0, fail: 0, total: 0 };
  $('#preset-done-title').textContent = summary.aborted ? 'Envio interrompido'
    : (summary.fail && !summary.ok ? 'Nenhuma mensagem enviada' : 'Concluído');
  $('#preset-done-summary').innerHTML = `
    Enviadas com sucesso: <strong class="success">${summary.ok}</strong>
    &middot; Falhas: <strong class="error">${summary.fail}</strong>
    &middot; Total: <strong>${summary.total}</strong>
    ${summary.aborted ? '<div class="muted small">Você parou o envio antes do fim.</div>' : ''}
  `;
  const retry = $('#btn-preset-retry-failed');
  if (summary.fail > 0) {
    retry.textContent = `Reenviar ${summary.fail} falha(s)`;
    retry.classList.remove('hidden');
    retry.addEventListener('click', async () => {
      presetOkCount = 0; presetFailCount = 0;
      presetRunning = true;
      showPresetStep('progress');
      try { await window.javitech.chatPreset.retryFailed(); }
      catch (e) {
        presetRunning = false;
        showPresetStep('done');
        const s = $('#preset-done-summary');
        if (s) s.insertAdjacentHTML('beforeend', `<div class="error-text small">${escapeHtml(cleanIpcError(e))}</div>`);
      }
    });
  }
  $('#btn-preset-new-run').addEventListener('click', () => showPresetStep('form'));
  $('#btn-preset-go-history').addEventListener('click', () =>
    go('/rpa/chat-preset/historico'));
}

function bindPresetEvents() {
  if (presetBound) return;
  presetBound = true;

  window.javitech.on('runner:preset:log', e => {
    const target = $('#preset-send-log');
    if (target) appendLog(target, e.message, e.level);
  });

  window.javitech.on('runner:preset:send-progress', e => {
    if (e.status === 'success') presetOkCount++;
    if (e.status === 'failed') presetFailCount++;
    if (presetStep !== 'progress') return;
    const bar = $('#preset-send-bar'), counter = $('#preset-send-counter'), log = $('#preset-send-log');
    const pct = (e.index / e.total) * 100;
    if (bar) bar.style.width = pct + '%';
    if (counter) counter.textContent = `${e.index} / ${e.total}`;
    
    if (e.status === 'success') {
      const stat = $('#preset-stat-ok'); if (stat) stat.textContent = `✓ ${presetOkCount}`;
      if (log) appendLog(log, `✓ Mensagem enviada para "${e.target}"`);
    } else if (e.status === 'failed') {
      const stat = $('#preset-stat-fail'); if (stat) stat.textContent = `✗ ${presetFailCount}`;
      if (log) appendLog(log, `✗ Falha ao enviar para "${e.target}": ${e.error || 'erro desconhecido'}`, 'error');
    } else if (e.status === 'sending') {
      if (log) appendLog(log, `Enviando para "${e.target}"...`);
    }
  });

  window.javitech.on('runner:preset:send-done', e => {
    presetRunning = false;
    window.__presetSendSummary = e;
    presetStep = 'done';
    showPresetStep('done');
  });
}

// ============== MENSAGENS PRONTAS - CONFIGURAÇÕES ==============
async function renderPresetConfig(container) {
  container.appendChild(tpl('tpl-chat-preset-configuracoes'));

  const listContainer = $('#preset-list-container');
  const editorForm = $('#preset-editor-form');
  const editorTitle = $('#preset-editor-title');
  const editorId = $('#preset-editor-id');
  const editorTitleInput = $('#preset-editor-title-input');
  const editorTargetsInput = $('#preset-editor-targets-input');
  const editorTextInput = $('#preset-editor-text-input');
  const btnCancel = $('#btn-preset-editor-cancel');
  const statusEl = $('#preset-editor-status');

  const cfg = await window.javitech.settings.get();
  if (!document.body.contains(listContainer)) return; // usuario ja saiu da tela
  let presets = (cfg.presetChat && cfg.presetChat.presets) || [];

  function renderList() {
    listContainer.innerHTML = '';
    if (presets.length === 0) {
      listContainer.innerHTML = '<div class="muted small">Nenhuma mensagem pronta cadastrada ainda. Cadastre a primeira abaixo.</div>';
      return;
    }
    presets.forEach(p => {
      const row = document.createElement('div');
      row.className = 'preset-row';

      const info = document.createElement('div');
      info.innerHTML = `
        <strong>${escapeHtml(p.title)}</strong>
        <div class="muted small">Para: ${escapeHtml(p.targets || 'definir na hora de enviar')}</div>
      `;

      const actions = document.createElement('div');
      actions.className = 'row-actions';

      const btnEdit = document.createElement('button');
      btnEdit.className = 'ghost sm';
      btnEdit.textContent = 'Editar';
      btnEdit.addEventListener('click', () => startEdit(p));

      const btnDelete = document.createElement('button');
      btnDelete.className = 'ghost danger sm';
      btnDelete.textContent = 'Excluir';
      btnDelete.addEventListener('click', () => deletePreset(p.id));

      actions.appendChild(btnEdit);
      actions.appendChild(btnDelete);

      row.appendChild(info);
      row.appendChild(actions);
      listContainer.appendChild(row);
    });
  }

  function startEdit(p) {
    editorTitle.textContent = 'Editar mensagem pronta';
    editorId.value = p.id;
    editorTitleInput.value = p.title;
    editorTargetsInput.value = p.targets || '';
    editorTextInput.value = p.text;
    btnCancel.classList.remove('hidden');
    editorForm.scrollIntoView({ behavior: 'smooth' });
  }

  function resetForm() {
    editorTitle.textContent = 'Nova mensagem pronta';
    editorId.value = '';
    editorTitleInput.value = '';
    editorTargetsInput.value = '';
    editorTextInput.value = '';
    btnCancel.classList.add('hidden');
  }

  async function deletePreset(id) {
    const confirmDelete = await window.javitech.dialog.confirm({
      title: 'Excluir modelo',
      message: 'Tem certeza que deseja excluir esta mensagem pronta?',
      buttons: ['Cancelar', 'Excluir']
    });
    if (confirmDelete !== 1) return;
    const next = presets.filter(p => p.id !== id);
    try {
      await window.javitech.settings.save({ presetChat: { presets: next } });
      presets = next;
      showStatus('✓ Mensagem excluída.', 'ok');
      renderList();
      resetForm();
    } catch (e) {
      showStatus('❌ ' + cleanIpcError(e), 'err');
    }
  }

  function showStatus(msg, type) {
    setStatus(statusEl, msg, type);
  }

  btnCancel.addEventListener('click', resetForm);

  editorForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const id = editorId.value;
    const title = editorTitleInput.value.trim();
    const targets = editorTargetsInput.value.trim();
    const text = editorTextInput.value.trim();

    if (!title || !text) {
      showStatus('❌ Preencha o título e o texto.', 'err');
      return;
    }

    const next = id
      ? presets.map(p => (p.id === id ? { ...p, title, targets, text } : p))
      : [...presets, { id: 'tpl-' + Date.now(), title, targets, text }];
    const btn = $('#btn-preset-editor-save');
    btn.disabled = true;
    try {
      await window.javitech.settings.save({ presetChat: { presets: next } });
      presets = next;
      showStatus(id ? '✓ Mensagem atualizada.' : '✓ Mensagem cadastrada.', 'ok');
      renderList();
      resetForm();
    } catch (e) {
      showStatus('❌ ' + cleanIpcError(e), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  renderList();
}

// ============== MENSAGENS PRONTAS - HISTÓRICO ==============
async function renderPresetHistorico(container) {
  container.appendChild(tpl('tpl-chat-preset-historico'));
  const [cfg, { all, buckets }] = await Promise.all([
    window.javitech.settings.get(),
    window.javitech.history.load('chat-preset')
  ]);
  const target = $('#preset-historico-buckets');
  if (!target) return; // usuario ja saiu da tela
  $('#preset-hist-retention').textContent = cfg.historyRetentionDays;

  if (all.length === 0) {
    target.innerHTML = '<div class="card muted">Sem registros ainda.</div>';
  } else {
    renderBucket(target, 'Hoje', buckets.hoje);
    renderBucket(target, 'Ontem', buckets.ontem);
    renderBucket(target, 'Esta semana', buckets.semana);
    renderBucket(target, 'Este mês', buckets.mes);
    if (buckets.antigos && buckets.antigos.length) renderBucket(target, 'Mais antigos', buckets.antigos);
  }

  $('#btn-preset-clear-history').addEventListener('click', async () => {
    const ok = await window.javitech.dialog.confirm({
      title: 'Limpar histórico',
      message: 'Apagar TODO o histórico de Mensagens Prontas?',
      buttons: ['Cancelar', 'Apagar']
    });
    if (ok === 1) {
      await window.javitech.history.clear('chat-preset');
      go('/rpa/chat-preset/historico');
    }
  });
}

// ============== LOGISTICS (Mercado Livre dentro do app) ==============
// A pagina do ML eh uma view nativa do Electron, desenhada POR CIMA da
// janela. Aqui reservamos um <div> e mandamos pro main o retangulo dele
// (recortado pela area do <main>, pra nunca cobrir o menu lateral).
let logisticsEl = null;
let logisticsCleanup = null;
let mlState = { url: '', loading: false, loggedIn: false, canGoBack: false, started: false };

function mountLogistics(el) {
  if (el && el === logisticsEl) return; // ja esta ali: evita piscar
  unmountLogistics();
  logisticsEl = el;
  let raf = 0;
  const send = () => {
    raf = 0;
    if (!logisticsEl || !document.body.contains(logisticsEl)) { unmountLogistics(); return; }
    const r = logisticsEl.getBoundingClientRect();
    const m = view.getBoundingClientRect();
    const x = Math.max(r.left, m.left), y = Math.max(r.top, m.top);
    const w = Math.min(r.right, m.right) - x, h = Math.min(r.bottom, m.bottom) - y;
    window.javitech.logistics.show({ x, y, width: Math.max(0, w), height: Math.max(0, h) });
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(send); };
  const ro = new ResizeObserver(schedule);
  ro.observe(logisticsEl);
  window.addEventListener('resize', schedule);
  document.addEventListener('scroll', schedule, true);
  logisticsCleanup = () => {
    ro.disconnect();
    window.removeEventListener('resize', schedule);
    document.removeEventListener('scroll', schedule, true);
    if (raf) cancelAnimationFrame(raf);
  };
  send();
}

function unmountLogistics() {
  if (!logisticsEl) return;
  logisticsEl = null;
  if (logisticsCleanup) logisticsCleanup();
  logisticsCleanup = null;
  window.javitech.logistics.hide();
}

// Barra de navegacao do ML (na tela de envio).
function bindLogisticsBar(root) {
  if (!root) return;
  const nav = action => () => window.javitech.logistics.navigate(action);
  root.querySelector('.lg-back').addEventListener('click', nav('back'));
  root.querySelector('.lg-reload').addEventListener('click', nav('reload'));
  root.querySelector('.lg-home').addEventListener('click', nav('home'));
}

function updateLogisticsBars() {
  $$('.lg-url').forEach(el => { el.textContent = (mlState.loading ? 'Carregando... ' : '') + (mlState.url || ''); });
  $$('.lg-back').forEach(b => { b.disabled = !mlState.canGoBack; });
  $$('.lg-login').forEach(el => {
    el.className = 'chip lg-login ' + (mlState.loggedIn ? 'on' : (mlState.loading || !mlState.started ? 'pending' : 'off'));
    el.innerHTML = `<i class="dot ${mlState.loggedIn ? 'on' : (mlState.loading || !mlState.started ? 'pending' : 'off')}"></i>` +
      (mlState.loggedIn ? 'Logado' : (mlState.loading || !mlState.started ? 'Carregando...' : 'Faça login'));
  });
}

window.javitech.on('logistics:nav', nav => {
  mlState = nav;
  updateLogisticsBars();
  updateRunStatus();
});

// ============== INSUCESSOS iCHAT ==============
// Mesmo esquema do Logistics: a pagina do iChat eh uma view nativa por cima
// do <div id="ichat-frame">. O robo eh injetado pelo main na propria pagina.
let ichatEl = null;
let ichatCleanup = null;
let ichatState = { url: '', loading: false, canGoBack: false, robot: false, started: false };

function mountIchat(el) {
  if (el && el === ichatEl) return;
  unmountIchat();
  ichatEl = el;
  let raf = 0;
  const send = () => {
    raf = 0;
    if (!ichatEl || !document.body.contains(ichatEl)) { unmountIchat(); return; }
    const r = ichatEl.getBoundingClientRect();
    const m = view.getBoundingClientRect();
    const x = Math.max(r.left, m.left), y = Math.max(r.top, m.top);
    const w = Math.min(r.right, m.right) - x, h = Math.min(r.bottom, m.bottom) - y;
    window.javitech.ichat.show({ x, y, width: Math.max(0, w), height: Math.max(0, h) });
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(send); };
  const ro = new ResizeObserver(schedule);
  ro.observe(ichatEl);
  window.addEventListener('resize', schedule);
  document.addEventListener('scroll', schedule, true);
  ichatCleanup = () => {
    ro.disconnect();
    window.removeEventListener('resize', schedule);
    document.removeEventListener('scroll', schedule, true);
    if (raf) cancelAnimationFrame(raf);
  };
  send();
}

function unmountIchat() {
  if (!ichatEl) return;
  ichatEl = null;
  if (ichatCleanup) ichatCleanup();
  ichatCleanup = null;
  window.javitech.ichat.hide();
}

function updateIchatBar() {
  $$('.ic-url').forEach(el => { el.textContent = (ichatState.loading ? 'Carregando... ' : '') + (ichatState.url || ''); });
  $$('.ic-back').forEach(b => { b.disabled = !ichatState.canGoBack; });
  $$('.ic-robot').forEach(el => {
    const cls = ichatState.robot ? 'on' : (ichatState.loading || !ichatState.started ? 'pending' : 'off');
    el.className = 'chip ic-robot ' + cls;
    el.innerHTML = '<i class="dot ' + cls + '"></i>' +
      (ichatState.robot ? (ichatState.loggedIn ? 'Robô pronto' : 'Faça login no iChat') : (cls === 'pending' ? 'Carregando...' : 'Robô não carregou — clique em ⟳'));
  });
}

async function renderIchat(container) {
  container.appendChild(tpl('tpl-ichat'));
  const root = $('.ichat-page');
  const nav = action => () => window.javitech.ichat.navigate(action);
  root.querySelector('.ic-back').addEventListener('click', nav('back'));
  root.querySelector('.ic-reload').addEventListener('click', nav('reload'));
  root.querySelector('.ic-home').addEventListener('click', nav('home'));
  mountIchat($('#ichat-frame'));
  bindRobotPanel($('#robot-panel'));
  const [st, robot, cfg] = await Promise.all([
    window.javitech.ichat.state(),
    window.javitech.ichat.robotState(),
    window.javitech.settings.get()
  ]);
  ichatState = st;
  robotState = robot;
  ichatGrupo = (cfg.ichat && cfg.ichat.grupo) || '';
  updateIchatBar();
  renderRobotPanel();
}

// ----- Painel do robo (lado direito) -----
let robotState = null;
let ichatGrupo = '';
const ROBOT_MODE = { todos: 'Tratando todos', simular: 'Simulação', um: 'Teste com 1 cliente' };
const ROBOT_KIND = {
  ok: ['ok', '✓ Tratado'],
  pulado: ['skip', '– Pulado'],
  problema: ['fail', '✗ Problema'],
  parado: ['skip', '⏹ Parado']
};

function bindRobotPanel(el) {
  el.addEventListener('click', async ev => {
    const btn = ev.target.closest('button[data-a]');
    if (!btn) return;
    const a = btn.dataset.a;
    if (a === 'parar') {
      btn.disabled = true;
      await window.javitech.ichat.robotStop();
      return;
    }
    if (a === 'todos') {
      const ok = await window.javitech.dialog.confirm({
        title: 'Tratar todos os insucessos',
        message: 'Tratar TODOS os insucessos (!) de todos os motoristas?',
        detail: `O robô envia a mensagem para cada comprador e o print da conversa para o grupo "${ichatGrupo}".`,
        buttons: ['Cancelar', 'Tratar todos']
      });
      if (ok !== 1) return;
    }
    btn.disabled = true;
    try { robotState = await window.javitech.ichat.robotStart(a); }
    catch (e) { robotState = { ...(robotState || {}), message: cleanIpcError(e), messageLevel: 'error' }; }
    renderRobotPanel();
  });
}

function robotItemHtml(it) {
  const [cls, label] = ROBOT_KIND[it.kind] || ROBOT_KIND.problema;
  const who = [it.cliente, it.parada ? 'parada ' + it.parada : ''].filter(Boolean).join(' · ') || it.motorista;
  const sub = [it.motorista, it.rota ? 'R ' + it.rota : '', it.motivo].filter(Boolean).join(' · ');
  return `<div class="robot-item ${cls}">
    <div class="ri-top"><strong>${escapeHtml(who)}</strong><span class="ri-st">${label}</span></div>
    <div class="muted small">${escapeHtml(sub)}</div>
    ${it.detalhe ? `<div class="small ri-det">${escapeHtml(it.detalhe)}</div>` : ''}
  </div>`;
}

function renderRobotPanel() {
  const el = $('#robot-panel');
  if (!el || !robotState) return;
  const s = robotState;
  const logged = !!ichatState.loggedIn;
  const c = s.counts || { ok: 0, pulados: 0, problemas: 0 };
  const hasResults = c.ok + c.pulados + c.problemas > 0 || (s.items || []).length > 0;
  const pct = s.driverTotal ? Math.round(((s.driverIndex - (s.running ? 1 : 0)) / s.driverTotal) * 100) : 0;

  let html = `
    <h2>Robô de insucessos</h2>
    <p class="muted small">Para cada insucesso (!): envia a mensagem ao comprador, tira o print da conversa e manda para o grupo
      <strong>${escapeHtml(ichatGrupo || '—')}</strong>. <a href="#/configuracoes/insucessos-ichat">Alterar</a></p>`;

  if (!logged && !s.running) {
    html += `<div class="banner"><div class="grow small">← Entre no iChat ao lado. Para entrar sozinho, salve o login em
      <a href="#/configuracoes/insucessos-ichat">Configurações</a>.</div></div>`;
  }

  if (s.running) {
    html += `
      <div class="robot-run">
        <div class="ri-top"><strong>${escapeHtml(ROBOT_MODE[s.mode] || '')}</strong>
          <span class="muted small">${s.driverTotal ? `motorista ${s.driverIndex} de ${s.driverTotal}` : ''}</span></div>
        <div class="progress-row"><div class="progress-bar"><div class="progress-fill" style="width:${Math.max(0, pct)}%"></div></div></div>
        <div class="small robot-phase">${escapeHtml(s.phase || '')}</div>
        <div class="actions"><button type="button" class="ghost danger" data-a="parar" ${s.stopping ? 'disabled' : ''}>${s.stopping ? 'Parando...' : '⏹ Parar'}</button></div>
      </div>`;
  } else {
    html += `
      <div class="robot-actions">
        <button type="button" class="primary" data-a="todos" ${logged ? '' : 'disabled'}>▶ Tratar todos</button>
        <div class="robot-actions-row">
          <button type="button" class="ghost" data-a="simular" ${logged ? '' : 'disabled'} title="Só lista o que seria tratado. Não envia nada.">🔍 Simular</button>
          <button type="button" class="ghost" data-a="um" ${logged ? '' : 'disabled'} title="Trata só o primeiro cliente pendente.">Testar 1 cliente</button>
        </div>
      </div>`;
  }

  if (s.message && !s.running) {
    html += `<div class="robot-msg ${s.messageLevel === 'error' ? 'err' : ''}">${escapeHtml(s.message)}</div>`;
  }

  if (hasResults) {
    html += `<div class="stats robot-stats">
      <span class="stat success">✓ ${c.ok} tratados</span>
      <span class="stat">– ${c.pulados} pulados</span>
      <span class="stat fail">✗ ${c.problemas} problemas</span></div>`;
  }

  if (s.simulation && s.simulation.items) {
    const items = s.simulation.items;
    const ign = items.filter(i => i.pulo).length;
    html += `<h3 class="robot-h3">Simulação · ${items.length - ign} a tratar · ${ign} ignorados</h3>
      <div class="robot-list">${items.map(i => `
        <div class="robot-item ${i.pulo ? 'skip' : ''}">
          <div class="ri-top"><strong>${escapeHtml([i.cliente, i.parada ? 'parada ' + i.parada : ''].filter(Boolean).join(' · ') || i.motorista)}</strong>
            <span class="ri-st">${i.pulo ? 'ignorado' : 'a tratar'}</span></div>
          <div class="muted small">${escapeHtml([i.motorista, 'R ' + i.rota, i.motivo].filter(Boolean).join(' · '))}</div>
          ${i.pulo ? `<div class="small ri-det">${escapeHtml(i.pulo)}</div>` : ''}
        </div>`).join('') || '<div class="muted small">Nenhum pendente.</div>'}</div>`;
  }

  if ((s.items || []).length) {
    html += `<h3 class="robot-h3">Resultado desta rodada</h3>
      <div class="robot-list">${s.items.map(robotItemHtml).join('')}</div>`;
  }

  html += `<div class="actions"><a class="link-btn" href="#/rpa/insucessos-ichat/historico">Ver histórico completo →</a></div>`;
  el.innerHTML = html;
}

window.javitech.on('ichat:robot', s => {
  robotState = s;
  renderRobotPanel();
});

// ----- Historico do iChat -----
async function renderIchatHistorico(container) {
  container.appendChild(tpl('tpl-ichat-historico'));
  const [cfg, { all, buckets }] = await Promise.all([
    window.javitech.settings.get(),
    window.javitech.history.load('insucessos-ichat')
  ]);
  const target = $('#ic-historico-buckets');
  if (!target) return; // usuario ja saiu da tela
  $('#ic-hist-retention').textContent = cfg.historyRetentionDays;
  if (all.length === 0) {
    target.innerHTML = '<div class="card muted">Sem registros ainda. Rode o robô na aba Executar.</div>';
  } else {
    renderBucket(target, 'Hoje', buckets.hoje);
    renderBucket(target, 'Ontem', buckets.ontem);
    renderBucket(target, 'Esta semana', buckets.semana);
    renderBucket(target, 'Este mês', buckets.mes);
    if (buckets.antigos && buckets.antigos.length) renderBucket(target, 'Mais antigos', buckets.antigos);
  }
  const csv = $('#btn-ic-csv');
  csv.disabled = all.length === 0;
  csv.addEventListener('click', () => downloadIchatCsv(all));
  $('#btn-ic-clear-history').addEventListener('click', async () => {
    const ok = await window.javitech.dialog.confirm({
      title: 'Limpar histórico',
      message: 'Apagar TODO o histórico do robô de insucessos?',
      buttons: ['Cancelar', 'Apagar']
    });
    if (ok === 1) {
      await window.javitech.history.clear('insucessos-ichat');
      go('/rpa/insucessos-ichat/historico');
    }
  });
}

function downloadIchatCsv(entries) {
  const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const STATUS = { success: 'Tratado', skipped: 'Pulado', failed: 'Problema' };
  const head = ['Quando', 'Motorista', 'Rota', 'Cliente / parada', 'Motivo', 'Pacote', 'Situação', 'Detalhe'];
  const rows = entries.map(e => [
    new Date(e.sentAt).toLocaleString('pt-BR'), e.driver, e.routeId ? '\t' + e.routeId : '', e.contact,
    e.motivo, e.pacote ? '\t' + e.pacote : '', STATUS[e.status] || e.status, e.error
  ].map(q).join(';'));
  const csv = '\ufeff' + [head.map(q).join(';'), ...rows].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'insucessos_' + new Date().toISOString().slice(0, 10) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Configuracoes: login do iChat (senha criptografada) + grupo do envio.
async function renderIchatConfig(container) {
  container.appendChild(tpl('tpl-ichat-config'));
  const cfg = await window.javitech.settings.get();
  const f = $('#ichat-form');
  if (!f) return; // usuario ja saiu da tela
  f.grupo.value = (cfg.ichat && cfg.ichat.grupo) || '';

  const say = (el, msg, ok) => {
    el.textContent = msg;
    el.className = 'status ' + (ok ? 'ok' : 'err');
    if (ok) setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 3000);
  };
  const errMsg = e => String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  const paint = info => {
    f.icUser.value = info.user || '';
    f.icPass.value = '';
    const saved = !!(info.user && info.hasPassword);
    f.icPass.placeholder = saved ? '•••••••• (salva — deixe vazio para manter)' : '';
    const st = $('#ic-cred-state');
    st.textContent = saved ? 'salvo' : 'não salvo';
    st.className = 'chip ' + (saved ? 'on' : 'off');
    $('#btn-ic-cred-clear').disabled = !saved;
    if (!info.available) {
      say($('#ic-cred-status'), 'A criptografia do Windows não está disponível; não dá para salvar a senha.', false);
      $('#btn-ic-cred-save').disabled = true;
    }
  };
  const info = await window.javitech.ichat.credInfo();
  if (!document.body.contains(f)) return;
  paint(info);

  const btnSave = $('#btn-ic-cred-save');
  btnSave.addEventListener('click', async () => {
    btnSave.disabled = true;
    try {
      paint(await window.javitech.ichat.credSave(f.icUser.value.trim(), f.icPass.value));
      say($('#ic-cred-status'), '✓ Login salvo. O app entra sozinho na próxima vez que o iChat pedir login.', true);
    } catch (e) { say($('#ic-cred-status'), errMsg(e), false); }
    finally { btnSave.disabled = false; }
  });
  $('#btn-ic-cred-clear').addEventListener('click', async () => {
    const ok = await window.javitech.dialog.confirm({
      title: 'Esquecer login',
      message: 'Apagar o e-mail e a senha do iChat salvos neste computador?',
      buttons: ['Cancelar', 'Apagar']
    });
    if (ok !== 1) return;
    try {
      paint(await window.javitech.ichat.credClear());
      say($('#ic-cred-status'), 'Login apagado.', true);
    } catch (e) { say($('#ic-cred-status'), errMsg(e), false); }
  });
  [f.icUser, f.icPass].forEach(i => i.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); $('#btn-ic-cred-save').click(); }
  }));

  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    try {
      const r = await window.javitech.ichat.saveConfig({ grupo: f.grupo.value });
      f.grupo.value = r.grupo;
      say($('#ic-grupo-status'), '✓ Grupo salvo. O robô já usa o novo grupo.', true);
    } catch (e) { say($('#ic-grupo-status'), errMsg(e), false); }
  });
}

window.javitech.on('ichat:nav', nav => {
  const wasLogged = ichatState.loggedIn;
  ichatState = nav;
  updateIchatBar();
  if (wasLogged !== nav.loggedIn) renderRobotPanel();
});

// ============== WHATSAPP (aba de Configurações) ==============
const WA_STATUS_LABEL = {
  disconnected: 'Desconectado',
  connecting: 'Conectando...',
  qr: 'Aguardando leitura do QR Code',
  open: 'Conectado',
  reconnecting: 'Reconectando...',
  'logged-out': 'Desvinculado pelo celular'
};

// Erros de ipcRenderer.invoke chegam como "Error invoking remote method 'x': Error: msg".
function cleanIpcError(e) {
  return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

let waState = { status: 'disconnected' };

function updateWaDot() {
  const dot = $('#wa-dot');
  if (!dot) return;
  dot.className = 'dot';
  if (waState.status === 'open') dot.classList.add('on');
  else if (['connecting', 'qr', 'reconnecting'].includes(waState.status)) dot.classList.add('pending');
  else dot.classList.add('off');
  dot.title = 'WhatsApp: ' + (WA_STATUS_LABEL[waState.status] || waState.status);
}

function updateWaPage() {
  const text = $('#wa-status-text');
  if (!text) return; // tela WhatsApp nao esta aberta
  const s = waState;
  text.textContent = WA_STATUS_LABEL[s.status] || s.status;
  text.className = s.status === 'open' ? 'success-text' : '';
  const phone = s.me && s.me.id ? s.me.id.split(/[:@]/)[0] : '';
  $('#wa-me').textContent = s.status === 'open' && phone
    ? `Conectado como ${s.me.name ? s.me.name + ' · ' : ''}+${phone}` : '';
  $('#wa-error').textContent = s.status !== 'open' && s.lastError ? s.lastError : '';
  $('#wa-qr-box').classList.toggle('hidden', !(s.status === 'qr' && s.qr));
  if (s.status === 'qr' && s.qr) $('#wa-qr').src = s.qr;

  const busy = ['connecting', 'qr', 'reconnecting'].includes(s.status);
  $('#btn-wa-connect').classList.toggle('hidden', s.status === 'open' || busy);
  $('#btn-wa-disconnect').classList.toggle('hidden', !(s.status === 'open' || busy));
  $('#btn-wa-logout').classList.toggle('hidden', !s.hasSession && s.status !== 'open');
}

async function renderWhatsapp(container) {
  container.appendChild(tpl('tpl-whatsapp'));
  const st = await window.javitech.whatsapp.state();
  if (!$('#wa-status-text')) return; // usuario ja saiu da tela
  waState = { ...waState, ...st };

  const run = (btn, fn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    try { await fn(); }
    catch (e) { $('#wa-error').textContent = cleanIpcError(e); }
    finally { btn.disabled = false; }
  });
  run($('#btn-wa-connect'), () => window.javitech.whatsapp.connect());
  run($('#btn-wa-disconnect'), () => window.javitech.whatsapp.disconnect());
  run($('#btn-wa-logout'), async () => {
    const ok = await window.javitech.dialog.confirm({
      title: 'Desvincular aparelho',
      message: 'Desvincular este computador do WhatsApp?',
      detail: 'Para usar de novo será preciso escanear o QR Code.',
      buttons: ['Cancelar', 'Desvincular']
    });
    if (ok === 1) await window.javitech.whatsapp.logout();
  });

  await initDriversAndContacts();

  // Grupos
  run($('#btn-wa-groups'), async () => {
    const box = $('#wa-groups');
    box.innerHTML = '<span class="muted small">Carregando...</span>';
    try {
      const groups = await window.javitech.whatsapp.groups();
      box.innerHTML = groups.length ? '' : '<span class="muted small">Nenhum grupo encontrado.</span>';
      for (const g of groups) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ghost';
        b.textContent = g.subject || '(sem nome)';
        b.title = 'Copiar nome';
        b.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(g.subject); } catch (_) { return; }
          b.textContent = '✓ copiado';
          setTimeout(() => { b.textContent = g.subject; }, 1200);
        });
        box.appendChild(b);
      }
    } catch (e) {
      box.innerHTML = '';
      $('#wa-error').textContent = cleanIpcError(e);
    }
  });

  updateWaDot();
  updateWaPage();
}

// ----- Motoristas + contatos do WhatsApp -----
let waDrivers = [];
let waContacts = [];
const MAX_ROWS = 150;

// Mesmo criterio do main (src/wa/targets.js normalizeName)
function normName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}
function fmtPhone(p) {
  const m = String(p || '').match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : '+' + p;
}
function setStatus(el, msg, type) {
  el.textContent = msg;
  el.className = 'status ' + (type || '');
  if (type === 'ok') setTimeout(() => { if (el.textContent === msg) el.textContent = ''; }, 4000);
}

function matches(person, q) {
  if (!q) return true;
  const digits = q.replace(/\D/g, '');
  return normName(person.name).includes(normName(q)) || (digits.length >= 3 && person.phone.includes(digits));
}

function renderDriversList() {
  const box = $('#wa-drivers');
  if (!box) return;
  const q = $('#wa-drivers-filter').value;
  const list = waDrivers.filter(d => matches(d, q));
  box.innerHTML = list.length ? '' :
    `<span class="muted small">${waDrivers.length ? 'Nenhum motorista com esse filtro.' : 'Nenhum motorista cadastrado ainda.'}</span>`;
  for (const d of list.slice(0, MAX_ROWS)) {
    const row = document.createElement('div');
    row.className = 'person-row';
    row.innerHTML = `<span>${escapeHtml(d.name)}</span><span class="phone">${escapeHtml(fmtPhone(d.phone))}</span>`;
    const del = document.createElement('button');
    del.className = 'ghost danger';
    del.textContent = 'Remover';
    del.addEventListener('click', async () => {
      const ok = await window.javitech.dialog.confirm({
        title: 'Remover motorista',
        message: `Remover ${d.name} da lista de motoristas?`,
        detail: 'O contato continua salvo no WhatsApp do celular.',
        buttons: ['Cancelar', 'Remover']
      });
      if (ok !== 1) return;
      try {
        waDrivers = await window.javitech.whatsapp.removeDriver(d.name);
        renderDriversList();
        renderContactsList();
      } catch (e) {
        setStatus($('#wa-driver-status'), '❌ ' + cleanIpcError(e), 'err');
      }
    });
    row.appendChild(del);
    box.appendChild(row);
  }
}

function renderContactsList() {
  const box = $('#wa-contacts');
  if (!box) return;
  $('#wa-contacts-count').textContent = waContacts.length;
  const q = $('#wa-contacts-filter').value;
  const list = waContacts.filter(c => matches(c, q));
  const driverPhones = new Set(waDrivers.map(d => d.phone));
  box.innerHTML = list.length ? '' : `<span class="muted small">${waContacts.length
    ? 'Nenhum contato com essa busca.'
    : 'Nenhum contato importado ainda. Conecte e clique em "Sincronizar contatos".'}</span>`;
  for (const c of list.slice(0, MAX_ROWS)) {
    const row = document.createElement('div');
    row.className = 'person-row';
    row.innerHTML = `<span>${escapeHtml(c.name)}</span><span class="phone">${escapeHtml(fmtPhone(c.phone))}</span>`;
    if (driverPhones.has(c.phone)) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = '✓ motorista';
      row.appendChild(tag);
    } else {
      const add = document.createElement('button');
      add.className = 'ghost';
      add.textContent = 'Adicionar';
      add.title = 'Cadastrar como motorista';
      add.addEventListener('click', async () => {
        add.disabled = true;
        try {
          // Ja esta salvo no WhatsApp: nao precisa salvar de novo.
          const res = await window.javitech.whatsapp.addDriver({ name: c.name, phone: c.phone, saveToWhatsapp: false });
          waDrivers = res.drivers;
          renderDriversList();
          renderContactsList();
          setStatus($('#wa-driver-status'), `✓ ${c.name} adicionado aos motoristas.`, 'ok');
        } catch (e) {
          add.disabled = false;
          setStatus($('#wa-driver-status'), '❌ ' + cleanIpcError(e), 'err');
        }
      });
      row.appendChild(add);
    }
    box.appendChild(row);
  }
  if (list.length > MAX_ROWS) {
    const more = document.createElement('span');
    more.className = 'muted small';
    more.textContent = `Mostrando ${MAX_ROWS} de ${list.length}. Use a busca para achar os demais.`;
    box.appendChild(more);
  }
}

async function initDriversAndContacts() {
  [waDrivers, waContacts] = await Promise.all([
    window.javitech.whatsapp.drivers(),
    window.javitech.whatsapp.contacts()
  ]);
  if (!$('#wa-drivers')) return; // usuario ja saiu da tela
  $('#wa-drivers-filter').addEventListener('input', renderDriversList);
  $('#wa-contacts-filter').addEventListener('input', renderContactsList);

  const form = $('#wa-driver-form');
  const fName = form.elements.namedItem('name');
  const fPhone = form.elements.namedItem('phone');
  const fSave = form.elements.namedItem('saveToWhatsapp');
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    const st = $('#wa-driver-status');
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const res = await window.javitech.whatsapp.addDriver({
        name: fName.value,
        phone: fPhone.value,
        saveToWhatsapp: fSave.checked
      });
      waDrivers = res.drivers;
      if (fSave.checked && !res.warning) {
        waContacts = await window.javitech.whatsapp.contacts();
      }
      renderDriversList();
      renderContactsList();
      if (res.warning) setStatus(st, '⚠ ' + res.warning, 'err');
      else setStatus(st, `✓ ${res.entry.name} cadastrado${fSave.checked ? ' e salvo no WhatsApp' : ''}.`, 'ok');
      fName.value = '';
      fPhone.value = '';
      fName.focus();
    } catch (e) {
      setStatus(st, '❌ ' + cleanIpcError(e), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  const syncBtn = $('#btn-wa-sync-contacts');
  syncBtn.addEventListener('click', async () => {
    const st = $('#wa-contacts-status');
    syncBtn.disabled = true;
    setStatus(st, 'Sincronizando com o WhatsApp... pode levar alguns segundos.', '');
    try {
      const res = await window.javitech.whatsapp.syncContacts();
      waContacts = await window.javitech.whatsapp.contacts();
      renderContactsList();
      setStatus(st, `✓ ${res.count} contato(s) importado(s).`, 'ok');
    } catch (e) {
      setStatus(st, '❌ ' + cleanIpcError(e), 'err');
    } finally {
      syncBtn.disabled = false;
    }
  });

  renderDriversList();
  renderContactsList();
}

window.javitech.on('wa:status', async s => {
  const before = waState.contactsCount;
  waState = { ...waState, ...s };
  updateWaDot();
  updateWaPage();
  updateRunStatus();
  updatePresetBanner();
  // Chegaram contatos novos (sync automatico): atualiza a lista na tela.
  if ($('#wa-contacts') && s.contactsCount !== undefined && s.contactsCount !== before) {
    waContacts = await window.javitech.whatsapp.contacts();
    renderContactsList();
  }
});

// === Boot ===
(async function boot() {
  const info = await window.javitech.app.info();
  $('#version-tag').textContent = `v${info.version}`;
  bindPrioridadeEvents();
  [waState, mlState] = await Promise.all([
    window.javitech.whatsapp.state(),
    window.javitech.logistics.state()
  ]);
  updateWaDot();
  await renderSidebar();
  render();
})();
