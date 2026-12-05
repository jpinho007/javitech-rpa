// Javitech RPA - renderer (UI). Vanilla JS, sem framework.
// Sidebar lista as aplicacoes (RPAs). Cada RPA tem sub-abas:
//   Executar / Configuracoes / Historico
//
// URL hash routing:
//   #/                              -> home (grade de RPAs)
//   #/rpa/<id>                      -> RPA, aba Executar (default)
//   #/rpa/<id>/configuracoes        -> RPA, aba Config
//   #/rpa/<id>/historico            -> RPA, aba Historico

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
let okCount = 0, failCount = 0;

let presetStep = null;
let presetBound = false;
let presetOkCount = 0, presetFailCount = 0;

// ============== ROUTER ==============
function parseHash() {
  const raw = location.hash.slice(1) || '/';
  if (raw === '/') return { kind: 'home' };
  if (raw === '/whatsapp') return { kind: 'whatsapp' };
  if (raw === '/logistics') return { kind: 'logistics' };
  const m = raw.match(/^\/rpa\/([^/]+)(?:\/([^/]+))?$/);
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
  view.innerHTML = '';
  view.classList.toggle('full', route.kind === 'logistics');
  if (route.kind === 'home') renderHome();
  else if (route.kind === 'logistics') renderLogistics();
  else if (route.kind === 'whatsapp') renderWhatsapp();
  else if (route.kind === 'rpa') renderRpaPage(route.rpaId, route.subtab);
  highlightSidebar(route);
}

window.addEventListener('hashchange', render);

// ============== Sidebar ==============
async function renderSidebar() {
  if (!RPAS_CACHE) RPAS_CACHE = await window.javitech.rpas.list();
  const nav = $('#apps-nav');
  nav.innerHTML = '';
  for (const rpa of RPAS_CACHE) {
    const a = document.createElement('a');
    a.dataset.rpaId = rpa.id;
    a.href = rpa.enabled ? `#/rpa/${rpa.id}` : '#';
    a.textContent = rpa.title;
    if (!rpa.enabled) a.classList.add('disabled');
    nav.appendChild(a);
  }
}

function highlightSidebar(route) {
  $$('.nav-item').forEach(a =>
    a.classList.toggle('active',
      (route.kind === 'home' && a.dataset.route === '/') ||
      (route.kind === 'whatsapp' && a.dataset.route === '/whatsapp') ||
      (route.kind === 'logistics' && a.dataset.route === '/logistics'))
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
  $('#rpa-title').textContent = rpa.title;
  $('#rpa-desc').textContent = rpa.description;

  // Sub-abas: aponta href correto e marca a ativa
  $$('.subtab').forEach(t => {
    t.href = `#/rpa/${rpaId}/${t.dataset.subtab === 'executar' ? '' : t.dataset.subtab}`
      .replace(/\/$/, '');
    if (t.dataset.subtab === 'executar' && !subtab) t.classList.add('active');
    if (t.dataset.subtab === subtab) t.classList.add('active');
  });

  const content = $('#rpa-content');
  if (rpaId === 'enviar-prioridades') {
    if (subtab === 'configuracoes') return renderPrioridadesConfig(content);
    if (subtab === 'historico')      return renderPrioridadesHistorico(content);
    return renderPrioridadesExecutar(content);
  }
  if (rpaId === 'chat-preset') {
    if (subtab === 'configuracoes') return renderPresetConfig(content);
    if (subtab === 'historico')      return renderPresetHistorico(content);
    return renderPresetExecutar(content);
  }
  content.innerHTML = '<div class="card muted">Esta RPA ainda não está implementada.</div>';
}

// ============== ENVIAR PRIORIDADES - EXECUTAR ==============
function renderPrioridadesExecutar(container) {
  container.appendChild(tpl('tpl-prioridades-executar'));
  prioridadeStep = 'login';
  bindPrioridadeEvents();
  showStep('login');
}

function showStep(step) {
  prioridadeStep = step;
  const container = $('#prioridade-step');
  if (!container) return;
  unmountLogistics();
  container.innerHTML = '';
  const map = {
    login: 'tpl-step-login',
    modo: 'tpl-step-modo',
    extract: 'tpl-step-extract',
    preview: 'tpl-step-preview',
    progress: 'tpl-step-progress',
    done: 'tpl-step-done'
  };
  container.appendChild(tpl(map[step]));
  if (step === 'login') initLoginStep();
  if (step === 'modo') initModoStep();
  if (step === 'preview') initPreviewStep();
  if (step === 'progress') initProgressStep();
  if (step === 'done') initDoneStep();
}

function initLoginStep() {
  const btnOpen = $('#btn-open-browser');
  const btnDone = $('#btn-login-done');
  const logEl = $('#login-log');
  let embedded = true;
  appendLog(logEl, 'Aguardando você clicar em "Abrir e fazer login".');
  window.javitech.settings.get().then(cfg => {
    embedded = !cfg.ml.useExternalBrowser;
    const direct = cfg.whatsapp.mode === 'baileys';
    if (embedded) {
      $('#login-ml-item').innerHTML = 'Mercado Livre — <span class="muted">abre aqui mesmo, logo abaixo (Logistics). Faça login se pedir.</span>';
    }
    if (direct) {
      $('#login-wa-item').innerHTML = 'WhatsApp — <span class="muted">usa a conexão direta (sem navegador). Status na tela "WhatsApp" do menu.</span>';
    } else {
      $('#login-wa-item').innerHTML = 'WhatsApp Web — <span class="muted">abre num navegador separado; escaneie o QR Code se for a primeira vez.</span>';
    }
  });

  btnOpen.addEventListener('click', async () => {
    btnOpen.disabled = true;
    btnOpen.textContent = 'Abrindo...';
    try {
      await window.javitech.prioridade.openBrowsers();
      if (embedded) {
        const box = $('#login-logistics');
        box.classList.remove('hidden');
        mountLogistics(box);
      }
    } catch (e) {
      appendLog(logEl, 'Erro: ' + cleanIpcError(e), 'error');
      btnOpen.disabled = false;
      btnOpen.textContent = 'Abrir e fazer login';
    }
  });

  btnDone.addEventListener('click', async () => {
    btnDone.disabled = true;
    appendLog(logEl, 'Procurando rotas do dia...');
    try {
      const list = await window.javitech.prioridade.findRoutes();
      window.__routesFound = list;
      showStep('modo');
    } catch (e) {
      appendLog(logEl, 'Erro: ' + e.message, 'error');
      btnDone.disabled = false;
    }
  });
}

function initModoStep() {
  const summary = $('#modo-summary');
  const list = window.__routesFound || [];
  window.javitech.sentToday.load().then(st => {
    summary.textContent = `Encontradas ${list.length} rota(s). ${st.entries.length} já enviada(s) hoje.`;
  });

  $$('.modo-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const modo = btn.dataset.modo;
      if (modo === 'cancelar') {
        await window.javitech.prioridade.close();
        go('/');
        return;
      }
      showStep('extract');
      try {
        await window.javitech.prioridade.extract({ onlyNew: modo === 'novas' });
        await window.javitech.prioridade.preview();
        showStep('preview');
      } catch (e) {
        const log = $('#extract-log') || $('#login-log');
        if (log) appendLog(log, 'Erro: ' + e.message, 'error');
      }
    });
  });
}

function initPreviewStep() {
  const list = $('#preview-list');
  const summary = $('#preview-summary');
  const messages = window.__previewList || [];
  const missing = messages.filter(m => m.missingPhone).length;
  summary.textContent = `${messages.length} mensagem(ns) prontas pra envio.` +
    (missing ? ` ⚠ ${missing} sem telefone (vão falhar; cadastre em WhatsApp → Motoristas).` : '');
  const SOURCE = {
    cadastro: ' (cadastro)',
    contatos: ' (contatos do WhatsApp)',
    'contatos-novo': ' (achado nos contatos do WhatsApp, cadastrado automaticamente)'
  };
  for (const m of messages) {
    const card = document.createElement('div');
    card.className = 'preview-card' + (m.missingPhone ? ' warn' : '');
    const dest = m.missingPhone
      ? `<span class="warn-text">⚠ ${escapeHtml(m.missingReason || 'sem telefone cadastrado')}</span>`
      : `${m.sendDirect ? '🧑 ' : '📞 '}${escapeHtml(m.contact)}${escapeHtml(SOURCE[m.contactSource] || '')}`;
    card.innerHTML = `
      <h4>${escapeHtml(m.driver)}</h4>
      <div class="meta">Rota ${escapeHtml(m.id)} → ${dest}</div>
      <pre>${escapeHtml(m.message)}</pre>
    `;
    list.appendChild(card);
  }
  $('#btn-back-modo').addEventListener('click', () => showStep('modo'));
  $('#btn-send').addEventListener('click', async () => {
    showStep('progress');
    okCount = 0; failCount = 0;
    try { await window.javitech.prioridade.send(); }
    catch (e) { console.error(e); }
  });
}

function initProgressStep() {
  $('#btn-abort').addEventListener('click', async () => {
    await window.javitech.prioridade.abort();
  });
}

function initDoneStep() {
  const summary = window.__sendSummary || { ok: 0, fail: 0, total: 0 };
  $('#done-summary').innerHTML = `
    Enviadas: <strong class="success">${summary.ok}</strong>
    &middot; Falhas: <strong class="error">${summary.fail}</strong>
    &middot; Total: <strong>${summary.total}</strong>
    ${summary.aborted ? '<div class="muted small">Envio interrompido pelo botão Abortar.</div>' : ''}
  `;
  const retry = $('#btn-retry-failed');
  if (summary.fail > 0) {
    retry.textContent = `Reenviar ${summary.fail} falha(s)`;
    retry.classList.remove('hidden');
    retry.addEventListener('click', async () => {
      showStep('progress');
      okCount = 0; failCount = 0;
      try { await window.javitech.prioridade.retryFailed(); }
      catch (e) { console.error(e); }
    });
  }
  $('#btn-new-run').addEventListener('click', async () => {
    await window.javitech.prioridade.close();
    go('/');
  });
  $('#btn-go-history').addEventListener('click', () =>
    go('/rpa/enviar-prioridades/historico'));
}

function bindPrioridadeEvents() {
  if (prioridadeBound) return;
  prioridadeBound = true;

  window.javitech.on('runner:browsers-opened', e => {
    if (prioridadeStep !== 'login') return;
    const btnOpen = $('#btn-open-browser');
    const btnDone = $('#btn-login-done');
    const logEl = $('#login-log');
    if (btnOpen) btnOpen.classList.add('hidden');
    if (btnDone) btnDone.classList.remove('hidden');
    const ml = e && e.embedded ? 'no Mercado Livre (aqui embaixo)' : 'no Mercado Livre';
    const wa = e && e.mode === 'web' ? ' e no WhatsApp Web (no navegador)' : '';
    if (logEl) appendLog(logEl, `Pronto! Faça login ${ml}${wa} e clique em "Já fiz login, prosseguir".`);
  });

  window.javitech.on('runner:log', e => {
    const target = $('#login-log') || $('#extract-log') || $('#send-log');
    if (target) appendLog(target, e.message, e.level);
  });

  window.javitech.on('runner:routes-found', list => { window.__routesFound = list; });

  window.javitech.on('runner:extract-progress', e => {
    const bar = $('#extract-bar'), counter = $('#extract-counter'), log = $('#extract-log');
    const pct = (e.index / e.total) * 100;
    if (bar) bar.style.width = pct + '%';
    if (counter) counter.textContent = `${e.index} / ${e.total}`;
    if (log) appendLog(log, `Extraindo rota ${e.route.id}...`);
  });

  window.javitech.on('runner:preview-ready', list => { window.__previewList = list; });

  window.javitech.on('runner:send-progress', e => {
    if (prioridadeStep !== 'progress') return;
    const bar = $('#send-bar'), counter = $('#send-counter'), log = $('#send-log');
    const pct = (e.index / e.total) * 100;
    if (bar) bar.style.width = pct + '%';
    if (counter) counter.textContent = `${e.index} / ${e.total}`;
    if (e.status === 'success') {
      okCount++;
      const stat = $('#stat-ok'); if (stat) stat.textContent = `✓ ${okCount}`;
      if (log) appendLog(log, `[${e.route.id}] ✓ ${e.route.driver} → ${e.route.contact}`);
    } else if (e.status === 'failed') {
      failCount++;
      const stat = $('#stat-fail'); if (stat) stat.textContent = `✗ ${failCount}`;
      if (log) appendLog(log, `[${e.route.id}] ✗ ${e.route.driver}: ${e.error}`, 'error');
    } else if (e.status === 'sending') {
      if (log) appendLog(log, `Enviando ${e.route.driver}...`);
    }
  });

  window.javitech.on('runner:send-done', e => {
    window.__sendSummary = e;
    showStep('done');
  });
}

// ============== ENVIAR PRIORIDADES - CONFIGURAÇÕES ==============
async function renderPrioridadesConfig(container) {
  container.appendChild(tpl('tpl-prioridades-configuracoes'));
  const cfg = await window.javitech.settings.get();
  const f = $('#settings-form');
  f.contactName.value = cfg.whatsapp.contactName || '';
  f.sendDirectToDriver.checked = !!cfg.whatsapp.sendDirectToDriver;
  f.useExternalBrowser.checked = !!cfg.ml.useExternalBrowser;
  f.residentialPackageThreshold.value = cfg.residentialPackageThreshold;
  f.residentialAnnotationThreshold.value = cfg.residentialAnnotationThreshold;
  f.delayBetweenMessagesMs.value = cfg.delayBetweenMessagesMs;
  f.historyRetentionDays.value = cfg.historyRetentionDays;

  if (cfg.whatsapp.mode === 'baileys') {
    $('#contact-mode-hint').textContent =
      'Conexão direta: informe o número (ex: 61999998888) ou o nome exato de um contato ou grupo do WhatsApp.';
    $('#direct-mode-hint').textContent =
      'Envia para o telefone de cada motorista: o cadastrado na tela WhatsApp → Motoristas ou, se não tiver, o contato do WhatsApp com o mesmo nome.';
  }

  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const partial = {
      whatsapp: {
        contactName: f.contactName.value.trim(),
        sendDirectToDriver: f.sendDirectToDriver.checked
      },
      ml: { useExternalBrowser: f.useExternalBrowser.checked },
      residentialPackageThreshold: parseInt(f.residentialPackageThreshold.value, 10) || 5,
      residentialAnnotationThreshold: parseInt(f.residentialAnnotationThreshold.value, 10) || 20,
      delayBetweenMessagesMs: parseInt(f.delayBetweenMessagesMs.value, 10) || 3000,
      historyRetentionDays: parseInt(f.historyRetentionDays.value, 10) || 30
    };
    await window.javitech.settings.save(partial);
    const status = $('#settings-status');
    status.textContent = '✓ Configurações salvas.';
    status.className = 'status ok';
    setTimeout(() => { status.textContent = ''; }, 3000);
  });

  $('#btn-open-userdata').addEventListener('click', () =>
    window.javitech.app.openUserData());
}

// ============== ENVIAR PRIORIDADES - HISTÓRICO ==============
async function renderPrioridadesHistorico(container) {
  container.appendChild(tpl('tpl-prioridades-historico'));
  const cfg = await window.javitech.settings.get();
  $('#hist-retention').textContent = cfg.historyRetentionDays;

  const { all, buckets } = await window.javitech.history.load('enviar-prioridades');
  const target = $('#historico-buckets');

  if (all.length === 0) {
    target.innerHTML = '<div class="card muted">Sem registros ainda.</div>';
  } else {
    renderBucket(target, 'Hoje', buckets.hoje);
    renderBucket(target, 'Ontem', buckets.ontem);
    renderBucket(target, 'Esta semana', buckets.semana);
    renderBucket(target, 'Este mês', buckets.mes);
    if (buckets.antigos.length) renderBucket(target, 'Mais antigos', buckets.antigos);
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
    row.innerHTML = `
      <div class="time">${date} ${time}</div>
      <div class="driver">${escapeHtml(e.driver || '—')}</div>
      <div class="contact">→ ${escapeHtml(e.contact || '—')} (rota ${escapeHtml(e.routeId)})</div>
      <div class="status ${e.status}">${e.status === 'success' ? '✓' : '✗'} ${e.status}</div>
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
  presetStep = 'login';
  bindPresetEvents();
  showPresetStep('login');
}

function showPresetStep(step) {
  presetStep = step;
  const container = $('#preset-step');
  if (!container) return;
  container.innerHTML = '';
  const map = {
    login: 'tpl-preset-step-login',
    form: 'tpl-preset-step-form',
    progress: 'tpl-preset-step-progress',
    done: 'tpl-preset-step-done'
  };
  container.appendChild(tpl(map[step]));
  if (step === 'login') initPresetLoginStep();
  if (step === 'form') initPresetFormStep();
  if (step === 'progress') initPresetProgressStep();
  if (step === 'done') initPresetDoneStep();
}

function initPresetLoginStep() {
  const btnOpen = $('#btn-preset-open-browser');
  const btnDone = $('#btn-preset-login-done');
  const logEl = $('#preset-login-log');
  let mode = 'web';
  const idleLabel = () => mode === 'baileys' ? 'Prosseguir' : 'Abrir navegador e conectar';

  getWaMode().then(m => {
    mode = m;
    const direct = mode === 'baileys';
    $('#preset-login-web')?.classList.toggle('hidden', direct);
    $('#preset-login-direct')?.classList.toggle('hidden', !direct);
    if (!btnOpen.disabled) btnOpen.textContent = idleLabel();
    appendLog(logEl, direct ? 'Conexão direta selecionada.' : 'Aguardando você conectar ao WhatsApp Web.');
  });

  btnOpen.addEventListener('click', async () => {
    btnOpen.disabled = true;
    btnOpen.textContent = mode === 'baileys' ? 'Conferindo...' : 'Abrindo...';
    if (mode !== 'baileys') appendLog(logEl, 'Abrindo navegador e carregando WhatsApp Web...');
    try {
      await window.javitech.chatPreset.openBrowser();
      // Conexao direta nao tem login manual: vai direto pro formulario.
      if (mode === 'baileys') showPresetStep('form');
    } catch (e) {
      appendLog(logEl, 'Erro: ' + cleanIpcError(e), 'error');
      btnOpen.disabled = false;
      btnOpen.textContent = idleLabel();
    }
  });

  btnDone.addEventListener('click', () => {
    showPresetStep('form');
  });
}

async function initPresetFormStep() {
  const selectTemplate = $('#preset-select-template');
  const inputName = $('#preset-input-name');
  const inputTargets = $('#preset-input-targets');
  const inputMessage = $('#preset-input-message');
  const previewEl = $('#preset-message-preview');

  const cfg = await window.javitech.settings.get();
  const presets = (cfg.presetChat && cfg.presetChat.presets) || [];
  if (cfg.whatsapp.mode === 'baileys') {
    $('#preset-targets-hint').textContent =
      'Conexão direta: use o número (ex: 61999998888) ou o nome exato do contato ou grupo.';
  }

  // Popula o select com os templates cadastrados
  selectTemplate.innerHTML = '<option value="">-- Selecione um modelo --</option>';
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

  inputName.addEventListener('input', updatePreview);
  inputMessage.addEventListener('input', updatePreview);
  updatePreview();

  $('#btn-preset-back-login').addEventListener('click', async () => {
    await window.javitech.chatPreset.close();
    showPresetStep('login');
  });

  $('#btn-preset-send').addEventListener('click', async () => {
    const targets = inputTargets.value.split(';').map(t => t.trim()).filter(Boolean);
    const name = inputName.value.trim();
    // Envia o texto final editado pelo usuario da textarea direta
    const message = inputMessage.value;

    if (targets.length === 0) {
      alert('Por favor, informe ao menos um contato ou grupo de destino.');
      return;
    }
    if (!message.trim()) {
      alert('Por favor, selecione ou digite uma mensagem para enviar.');
      return;
    }

    showPresetStep('progress');
    presetOkCount = 0;
    presetFailCount = 0;
    try {
      await window.javitech.chatPreset.send({ targets, name, message });
    } catch (e) {
      console.error(e);
    }
  });
}

function initPresetProgressStep() {
  $('#btn-preset-abort').addEventListener('click', async () => {
    await window.javitech.chatPreset.abort();
  });
}

function initPresetDoneStep() {
  const summary = window.__presetSendSummary || { ok: 0, fail: 0, total: 0 };
  $('#preset-done-summary').innerHTML = `
    Enviadas com sucesso: <strong class="success">${summary.ok}</strong>
    &middot; Falhas: <strong class="error">${summary.fail}</strong>
    &middot; Total: <strong>${summary.total}</strong>
    ${summary.aborted ? '<div class="muted small">Envio interrompido pelo botão Abortar.</div>' : ''}
  `;
  const retry = $('#btn-preset-retry-failed');
  if (summary.fail > 0) {
    retry.textContent = `Reenviar ${summary.fail} falha(s)`;
    retry.classList.remove('hidden');
    retry.addEventListener('click', async () => {
      showPresetStep('progress');
      presetOkCount = 0; presetFailCount = 0;
      try { await window.javitech.chatPreset.retryFailed(); }
      catch (e) { console.error(e); }
    });
  }
  $('#btn-preset-new-run').addEventListener('click', async () => {
    await window.javitech.chatPreset.close();
    go('/');
  });
  $('#btn-preset-go-history').addEventListener('click', () =>
    go('/rpa/chat-preset/historico'));
}

function bindPresetEvents() {
  if (presetBound) return;
  presetBound = true;

  window.javitech.on('runner:preset:browsers-opened', e => {
    if (e && e.mode === 'baileys') return; // conexao direta pula esse passo
    if (presetStep !== 'login') return;
    const btnOpen = $('#btn-preset-open-browser');
    const btnDone = $('#btn-preset-login-done');
    const logEl = $('#preset-login-log');
    if (btnOpen) btnOpen.classList.add('hidden');
    if (btnDone) btnDone.classList.remove('hidden');
    if (logEl) appendLog(logEl, 'Navegador aberto! Escaneie o QR Code no WhatsApp e depois clique em "Já fiz login, prosseguir".');
  });

  window.javitech.on('runner:preset:log', e => {
    const target = $('#preset-login-log') || $('#preset-send-log');
    if (target) appendLog(target, e.message, e.level);
  });

  window.javitech.on('runner:preset:send-progress', e => {
    if (presetStep !== 'progress') return;
    const bar = $('#preset-send-bar'), counter = $('#preset-send-counter'), log = $('#preset-send-log');
    const pct = (e.index / e.total) * 100;
    if (bar) bar.style.width = pct + '%';
    if (counter) counter.textContent = `${e.index} / ${e.total}`;
    
    if (e.status === 'success') {
      presetOkCount++;
      const stat = $('#preset-stat-ok'); if (stat) stat.textContent = `✓ ${presetOkCount}`;
      if (log) appendLog(log, `✓ Mensagem enviada para "${e.target}"`);
    } else if (e.status === 'failed') {
      presetFailCount++;
      const stat = $('#preset-stat-fail'); if (stat) stat.textContent = `✗ ${presetFailCount}`;
      if (log) appendLog(log, `✗ Falha ao enviar para "${e.target}": ${e.error || 'erro desconhecido'}`, 'error');
    } else if (e.status === 'sending') {
      if (log) appendLog(log, `Enviando para "${e.target}"...`);
    }
  });

  window.javitech.on('runner:preset:send-done', e => {
    window.__presetSendSummary = e;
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

  let cfg = await window.javitech.settings.get();
  let presets = (cfg.presetChat && cfg.presetChat.presets) || [];

  function renderList() {
    listContainer.innerHTML = '';
    if (presets.length === 0) {
      listContainer.innerHTML = '<div class="muted small" style="padding: 10px 0;">Nenhuma mensagem pronta cadastrada ainda.</div>';
      return;
    }
    presets.forEach(p => {
      const row = document.createElement('div');
      row.className = 'card';
      row.style.padding = '12px 16px';
      row.style.margin = '0 0 8px 0';
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.background = 'var(--bg-elev)';
      row.style.boxShadow = 'none';

      const info = document.createElement('div');
      info.innerHTML = `
        <strong style="font-size: 14px; color: var(--text);">${escapeHtml(p.title)}</strong>
        <div class="muted small" style="margin-top: 2px;">Para: ${escapeHtml(p.targets || 'Ninguém (definir ao enviar)')}</div>
      `;

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '6px';

      const btnEdit = document.createElement('button');
      btnEdit.className = 'ghost small';
      btnEdit.style.padding = '4px 10px';
      btnEdit.textContent = 'Editar';
      btnEdit.addEventListener('click', () => startEdit(p));

      const btnDelete = document.createElement('button');
      btnDelete.className = 'ghost danger small';
      btnDelete.style.padding = '4px 10px';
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
    editorTitle.textContent = 'Editar Mensagem Pronta';
    editorId.value = p.id;
    editorTitleInput.value = p.title;
    editorTargetsInput.value = p.targets || '';
    editorTextInput.value = p.text;
    btnCancel.classList.remove('hidden');
    editorForm.scrollIntoView({ behavior: 'smooth' });
  }

  function resetForm() {
    editorTitle.textContent = 'Cadastrar Mensagem Pronta';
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
    if (confirmDelete === 1) {
      presets = presets.filter(p => p.id !== id);
      await window.javitech.settings.save({ presetChat: { presets } });
      showStatus('✓ Modelo excluído.', 'ok');
      renderList();
      resetForm();
    }
  }

  function showStatus(msg, type) {
    statusEl.textContent = msg;
    statusEl.className = 'status ' + type;
    setTimeout(() => { statusEl.textContent = ''; }, 3000);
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

    if (id) {
      // Editar
      presets = presets.map(p => {
        if (p.id === id) {
          return { ...p, title, targets, text };
        }
        return p;
      });
      showStatus('✓ Modelo atualizado.', 'ok');
    } else {
      // Criar novo
      const newId = 'tpl-' + Date.now();
      presets.push({ id: newId, title, targets, text });
      showStatus('✓ Modelo cadastrado.', 'ok');
    }

    await window.javitech.settings.save({ presetChat: { presets } });
    renderList();
    resetForm();
  });

  renderList();
}

// ============== MENSAGENS PRONTAS - HISTÓRICO ==============
async function renderPresetHistorico(container) {
  container.appendChild(tpl('tpl-chat-preset-historico'));
  const cfg = await window.javitech.settings.get();
  $('#preset-hist-retention').textContent = cfg.historyRetentionDays;

  const { all, buckets } = await window.javitech.history.load('chat-preset');
  const target = $('#preset-historico-buckets');

  if (all.length === 0) {
    target.innerHTML = '<div class="card muted">Sem registros ainda neste módulo.</div>';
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

function mountLogistics(el) {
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

function renderLogistics() {
  view.appendChild(tpl('tpl-logistics'));
  $('#btn-lg-back').addEventListener('click', () => window.javitech.logistics.navigate('back'));
  $('#btn-lg-reload').addEventListener('click', () => window.javitech.logistics.navigate('reload'));
  $('#btn-lg-home').addEventListener('click', () => window.javitech.logistics.navigate('home'));
  mountLogistics($('#logistics-frame'));
}

window.javitech.on('logistics:nav', nav => {
  const url = $('#lg-url');
  if (url) url.textContent = (nav.loading ? 'Carregando... ' : '') + (nav.url || '');
  const back = $('#btn-lg-back');
  if (back) back.disabled = !nav.canGoBack;
});

// ============== WHATSAPP (modo de envio + conexão direta) ==============
const WA_STATUS_LABEL = {
  disconnected: 'Desconectado',
  connecting: 'Conectando...',
  qr: 'Aguardando leitura do QR Code',
  open: 'Conectado',
  reconnecting: 'Reconectando...',
  'logged-out': 'Desvinculado pelo celular'
};

async function getWaMode() {
  const cfg = await window.javitech.settings.get();
  return cfg.whatsapp.mode === 'baileys' ? 'baileys' : 'web';
}

// Erros de ipcRenderer.invoke chegam como "Error invoking remote method 'x': Error: msg".
function cleanIpcError(e) {
  return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

let waState = { mode: 'web', status: 'disconnected' };

function updateWaDot() {
  const dot = $('#wa-dot');
  if (!dot) return;
  dot.className = 'wa-dot';
  if (waState.mode !== 'baileys') return;
  if (waState.status === 'open') dot.classList.add('open');
  else if (['connecting', 'qr', 'reconnecting'].includes(waState.status)) dot.classList.add('pending');
  else dot.classList.add('off');
  dot.title = 'Conexão direta: ' + (WA_STATUS_LABEL[waState.status] || waState.status);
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

async function renderWhatsapp() {
  view.appendChild(tpl('tpl-whatsapp'));
  waState = await window.javitech.whatsapp.state();

  const section = $('#wa-direct-section');
  const radios = $$('input[name="wa-mode"]');
  radios.forEach(r => { r.checked = r.value === waState.mode; });
  section.classList.toggle('hidden', waState.mode !== 'baileys');

  radios.forEach(r => r.addEventListener('change', async () => {
    if (!r.checked) return;
    await window.javitech.settings.save({ whatsapp: { mode: r.value } });
    waState = await window.javitech.whatsapp.state();
    section.classList.toggle('hidden', waState.mode !== 'baileys');
    const st = $('#wa-mode-status');
    st.textContent = r.value === 'baileys'
      ? '✓ Conexão direta ativada. Clique em "Conectar" abaixo.'
      : '✓ Modo navegador ativado.';
    st.className = 'status ok';
    updateWaDot(); updateWaPage();
  }));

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
      waDrivers = await window.javitech.whatsapp.removeDriver(d.name);
      renderDriversList();
      renderContactsList();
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
        // Ja esta salvo no WhatsApp: nao precisa salvar de novo.
        const res = await window.javitech.whatsapp.addDriver({ name: c.name, phone: c.phone, saveToWhatsapp: false });
        waDrivers = res.drivers;
        renderDriversList();
        renderContactsList();
        setStatus($('#wa-driver-status'), `✓ ${c.name} adicionado aos motoristas.`, 'ok');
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
  waState = await window.javitech.whatsapp.state();
  updateWaDot();
  await renderSidebar();
  render();
})();
