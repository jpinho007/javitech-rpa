const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const log = require('electron-log');

// Uma copia so: duas abertas brigam pela mesma sessao do WhatsApp (uma
// derruba a outra sem parar). A segunda so traz a primeira pra frente.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
  return;
}

// userData fica em %APPDATA%/Javitech RPA - todos os arquivos de estado
// (config.json, historico, sessao do WhatsApp, senhas criptografadas) ficam la.
const USER_DATA_DIR = app.getPath('userData');
fs.mkdirSync(USER_DATA_DIR, { recursive: true });
process.env.JAVITECH_USERDATA = USER_DATA_DIR;
process.env.JAVITECH_CONFIG_PATH = path.join(USER_DATA_DIR, 'config.json');
log.transports.file.resolvePathFn = () => path.join(USER_DATA_DIR, 'javitech-rpa.log');
log.info('Javitech RPA iniciando. userData:', USER_DATA_DIR);

const config = require('../src/config');
const history = require('../src/history');
const sentToday = require('../src/sent-today');
const { createPriorityRunner } = require('../src/runner');
const { PresetChatRunner } = require('../src/chat-preset/runner');
const baileys = require('../src/wa/baileys-client');
const { normalizePhone, normalizeName } = require('../src/wa/targets');
const { setupAutoUpdater } = require('./updater');
const logistics = require('./logistics');
const ichat = require('./ichat');
const { IchatRunner } = require('../src/ichat/runner');

logistics.credentials().setDir(USER_DATA_DIR);
ichat.credentials().setDir(USER_DATA_DIR);
ichat.setLogger(log);
ichat.setConfigGetter(() => config.__load().ichat);

let mainWindow = null;
let runner = null;
let presetRunner = null;
let updaterCtl = null;
let updateBypassed = false;

// Robo de insucessos do iChat: comanda o robo injetado na pagina.
const ichatRunner = new IchatRunner({
  evaluate: (expr, ms) => ichat.evaluate(expr, ms),
  pageState: () => ichat.state(),
  history,
  getConfig: () => config.__load()
});

function broadcast(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
}

// Repassa eventos de um runner pra UI: evento 'x' vira o canal prefixo + 'x'.
function forward(emitter, prefix, events) {
  events.forEach(ev => emitter.on(ev, payload => broadcast(prefix + ev, payload)));
}

ichatRunner.on('update', s => broadcast('ichat:robot', s));
ichatRunner.on('log', e => log[e.level === 'error' ? 'error' : 'info']('[ichat-robo]', e.message));

// Sessao da conexao direta do WhatsApp fica em userData/.wa-auth
baileys.setAuthDir(path.join(USER_DATA_DIR, '.wa-auth'));
baileys.on('status', s => {
  log.info('[whatsapp]', s.status, s.lastError || '');
  broadcast('wa:status', s);
});
// Contatos importados/atualizados: manda o estado de novo (traz contactsCount).
baileys.on('contacts', () => broadcast('wa:status', baileys.getState()));

function createWindow() {
  // Cabe em qualquer monitor (workArea exclui a barra de tarefas).
  const { width: areaW, height: areaH } = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1360, areaW - 40),
    height: Math.min(840, areaH - 40),
    minWidth: 900,
    minHeight: Math.min(600, areaH - 80),
    title: 'Javitech RPA',
    backgroundColor: '#0f172a',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    useContentSize: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // A UI so fala com o Node pelo preload, entao roda isolada no sandbox.
      sandbox: true
    }
  });

  mainWindow.center();
  // Notebook / tela pequena: abre maximizado pra caber ML + painel.
  if (areaW <= 1440) mainWindow.maximize();
  mainWindow.removeMenu();
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });

  // Sites dentro do app
  logistics.setHomeUrl(config.__load().ml.monitoringUrl);
  logistics.attach(mainWindow, nav => broadcast('logistics:nav', nav));
  ichat.attach(mainWindow, nav => broadcast('ichat:nav', nav));
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.whenReady().then(() => {
  createWindow();
  mainWindow.webContents.once('did-finish-load', () => {
    // Atualizacao baixada com o app em uso (pessoa ja liberou a tela de
    // atualizacao): nao reinicia no meio do trabalho, instala ao fechar.
    updaterCtl = setupAutoUpdater(mainWindow, log, { canRestartNow: () => !updateBypassed && !ichatRunner.isRunning() });
    // Carrega o Mercado Livre escondido: o menu ja mostra se esta logado.
    try { logistics.ensure(); } catch (e) { log.error('[logistics] falha ao carregar:', e); }
  });

  // WhatsApp ja vinculado antes: reconecta em segundo plano.
  if (baileys.hasSession()) {
    baileys.start().catch(e => log.error('[whatsapp] falha ao conectar:', e));
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  // stop() mantem a sessao salva; so logout() desvincula o aparelho.
  try { await baileys.stop(); } catch (_) {}
  if (process.platform !== 'darwin') app.quit();
});

// ===== IPC =====

// Aplicacoes do menu. Adicionar novas aqui (ver COMO-CRIAR-NOVA-RPA.md).
const RPAS = [
  {
    id: 'enviar-prioridades',
    title: 'Enviar Prioridades',
    description: 'Lê as rotas do Mercado Livre e manda as prioridades de cada motorista no WhatsApp.',
    enabled: true
  },
  {
    id: 'insucessos-ichat',
    title: 'Insucessos iChat',
    description: 'Trata os insucessos (!) no iChat: envia ao comprador, tira o print da conversa e manda para o grupo.',
    enabled: true
  }
  // 'chat-preset' (Mensagens Prontas) fica fora do menu por enquanto: o codigo
  // continua no projeto; para voltar, e so recolocar a entrada aqui.
];

ipcMain.handle('list-rpas', () => RPAS);
ipcMain.handle('app-info', () => ({ name: app.getName(), version: app.getVersion(), userData: USER_DATA_DIR }));
ipcMain.handle('open-userdata', () => shell.openPath(USER_DATA_DIR));

// === Atualizacao (tela de inicio) ===
ipcMain.handle('updater-recheck', () => {
  if (updaterCtl) updaterCtl.recheck();
  return true;
});
ipcMain.handle('updater-bypass', () => { updateBypassed = true; return true; });

// === Configuracoes ===
ipcMain.handle('settings-get', () => config.__load());
ipcMain.handle('settings-save', (_e, partial) => {
  const updated = config.__save(partial);
  config.__reload();
  return updated;
});

// === WhatsApp (conexao direta) ===
ipcMain.handle('wa:state', () => baileys.getState());
ipcMain.handle('wa:connect', () => baileys.start());
ipcMain.handle('wa:disconnect', () => baileys.stop());
ipcMain.handle('wa:logout', () => baileys.logout());
ipcMain.handle('wa:groups', () => baileys.listGroups(true));
ipcMain.handle('wa:contacts', () => baileys.listContacts());
ipcMain.handle('wa:contacts-sync', () => baileys.syncContacts());

// Motoristas cadastrados no app: [{ name, phone }]
function loadDrivers() { return config.__load().whatsapp.driverPhones || []; }
function saveDrivers(list) {
  config.__save({ whatsapp: { driverPhones: list } });
  config.__reload();
}
ipcMain.handle('wa:drivers-get', () => loadDrivers());
ipcMain.handle('wa:driver-remove', (_e, name) => {
  const key = normalizeName(name);
  saveDrivers(loadDrivers().filter(d => normalizeName(d.name) !== key));
  return loadDrivers();
});
// Cadastra (ou atualiza) um motorista; opcionalmente salva tambem na
// agenda do WhatsApp do celular.
ipcMain.handle('wa:driver-add', async (_e, { name, phone, saveToWhatsapp }) => {
  const cleanName = String(name || '').trim().replace(/\s+/g, ' ');
  const cleanPhone = normalizePhone(phone);
  if (!cleanName) throw new Error('Informe o nome do motorista.');
  if (!cleanPhone) throw new Error(`Telefone inválido: "${phone}". Use DDD + número, ex: 61 99999-8888.`);

  let entry = { name: cleanName, phone: cleanPhone };
  let warning = null;
  if (saveToWhatsapp) {
    try {
      const saved = await baileys.saveContact(cleanName, cleanPhone);
      entry = { name: cleanName, phone: saved.phone };
    } catch (e) {
      warning = 'Cadastrado no app, mas não salvei nos contatos do WhatsApp: ' + e.message;
    }
  }
  const key = normalizeName(cleanName);
  const list = loadDrivers().filter(d => normalizeName(d.name) !== key);
  list.push(entry);
  list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  saveDrivers(list);
  return { entry, warning, drivers: list };
});

// === Historico ===
ipcMain.handle('history-load', (_e, rpaId) => {
  const all = history.load(config.__load().historyRetentionDays, rpaId || null);
  return { all, buckets: history.bucketize(all) };
});
ipcMain.handle('history-clear', (_e, rpaId) => { history.clear(rpaId || null); return true; });

// === Estado do dia (rotas ja enviadas hoje) ===
ipcMain.handle('sent-today-load', () => {
  const s = sentToday.load();
  return { date: s.date, ids: [...s.ids], entries: s.entries };
});

// === RPA: Enviar Prioridades ===
function ensureRunner() {
  if (!runner) {
    runner = createPriorityRunner();
    runner.setLogistics(logistics);
    forward(runner, 'runner:', ['state', 'log', 'browsers-opened', 'routes-found',
      'extract-progress', 'preview-ready', 'send-progress', 'send-done']);
  }
  return runner;
}

ipcMain.handle('rpa:open-browsers', async () => { await ensureRunner().openBrowser(); return true; });
ipcMain.handle('rpa:find-routes', () => ensureRunner().findRoutes());
ipcMain.handle('rpa:extract', (_e, options) => ensureRunner().extractDetails(options || {}));
ipcMain.handle('rpa:preview', () => ensureRunner().buildPreview());
ipcMain.handle('rpa:send', (_e, opts) => ensureRunner().runSend(opts || {}));
ipcMain.handle('rpa:retry-failed', () => ensureRunner().retryFailed());
ipcMain.handle('rpa:abort', () => { if (runner) runner.abort(); return true; });

// === RPA: Mensagens Prontas ===
function ensurePresetRunner() {
  if (!presetRunner) {
    presetRunner = new PresetChatRunner();
    forward(presetRunner, 'runner:preset:', ['log', 'send-progress', 'send-done']);
  }
  return presetRunner;
}

ipcMain.handle('rpa:preset:send', (_e, { targets, name, message }) => ensurePresetRunner().runSend(targets, name, message));
ipcMain.handle('rpa:preset:retry-failed', () => ensurePresetRunner().retryFailed());
ipcMain.handle('rpa:preset:abort', () => { if (presetRunner) presetRunner.abort(); return true; });

// === Logistics (Mercado Livre dentro do app) ===
ipcMain.handle('logistics:show', (_e, bounds) => { logistics.show(bounds); return true; });
ipcMain.handle('logistics:hide', () => { logistics.hide(); return true; });
ipcMain.handle('logistics:navigate', (_e, action) => { logistics.navigate(action); return true; });
ipcMain.handle('logistics:state', () => logistics.state());
// Usuario/senha do login do ML. A senha nunca volta pra tela.
ipcMain.handle('logistics:cred-info', () => logistics.credentials().info());
ipcMain.handle('logistics:cred-save', (_e, { user, pass } = {}) => {
  const r = logistics.credentials().save(user, pass);
  logistics.resetAutofill();
  return r;
});
ipcMain.handle('logistics:cred-clear', () => logistics.credentials().clear());

// === iChat (Insucessos) ===
ipcMain.handle('ichat:show', (_e, bounds) => { ichat.show(bounds); return true; });
ipcMain.handle('ichat:hide', () => { ichat.hide(); return true; });
ipcMain.handle('ichat:navigate', (_e, action) => { ichat.navigate(action); return true; });
ipcMain.handle('ichat:state', () => ichat.state());
ipcMain.handle('ichat:robot-state', () => ichatRunner.state());
ipcMain.handle('ichat:robot-start', (_e, mode) => {
  ichat.ensure();
  // Nao espera terminar: o andamento vai pelo evento 'ichat:robot'.
  ichatRunner.start(mode).catch(e => log.error('[ichat-robo]', e));
  return ichatRunner.state();
});
ipcMain.handle('ichat:robot-stop', () => { ichatRunner.stop(); return ichatRunner.state(); });
ipcMain.handle('ichat:cred-info', () => ichat.credentials().info());
ipcMain.handle('ichat:cred-save', (_e, { user, pass } = {}) => {
  const r = ichat.credentials().save(user, pass);
  ichat.resetLogin();
  return r;
});
ipcMain.handle('ichat:cred-clear', () => ichat.credentials().clear());
ipcMain.handle('ichat:save-config', (_e, partial) => {
  const grupo = String((partial && partial.grupo) || '').trim();
  if (!grupo) throw new Error('Informe o nome do grupo.');
  config.__save({ ichat: { grupo } });
  config.__reload();
  ichat.pushConfig();
  return config.__load().ichat;
});

ipcMain.handle('confirm-dialog', async (_e, opts) => {
  const result = await dialog.showMessageBox(mainWindow, {
    type: opts.type || 'question',
    buttons: opts.buttons || ['Cancelar', 'Confirmar'],
    defaultId: opts.defaultId || 0,
    title: opts.title || 'Javitech RPA',
    message: opts.message || '',
    detail: opts.detail || ''
  });
  return result.response;
});
