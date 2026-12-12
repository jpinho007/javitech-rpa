const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const log = require('electron-log');

// Playwright em producao usa o Chromium embarcado em
// resources/playwright-browsers/. Em dev, usa o cache padrao do sistema
// (%LOCALAPPDATA%\ms-playwright). Tem que setar ANTES de require qualquer
// modulo que use playwright.
if (app.isPackaged) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(process.resourcesPath, 'playwright-browsers');
}

// userData fica em %APPDATA%/Javitech RPA - todos os arquivos de estado
// (config.json, .sent-today.json, .history.json, .browser-profile/) ficam la.
function bootstrapUserData() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  process.env.JAVITECH_USERDATA = dir;
  process.env.JAVITECH_CONFIG_PATH = path.join(dir, 'config.json');

  // Se nao tem config.json no userData, copia o template do bundle.
  if (!fs.existsSync(process.env.JAVITECH_CONFIG_PATH)) {
    const template = path.join(__dirname, '..', 'config.json');
    if (fs.existsSync(template)) {
      fs.copyFileSync(template, process.env.JAVITECH_CONFIG_PATH);
    }
  }
  return dir;
}

const USER_DATA_DIR = bootstrapUserData();
log.transports.file.resolvePathFn = () => path.join(USER_DATA_DIR, 'javitech-rpa.log');
log.info('Javitech RPA iniciando. userData:', USER_DATA_DIR);

const config = require('../src/config');
const history = require('../src/history');
const sentToday = require('../src/sent-today');
const { createPriorityRunner } = require('../src/runner');
const { PresetChatRunner } = require('../src/chat-preset/runner');
const browser = require('../src/browser');
const baileys = require('../src/wa/baileys-client');
const { getMode } = require('../src/wa/sender');
const { normalizePhone, normalizeName } = require('../src/wa/targets');
const { setupAutoUpdater } = require('./updater');
const logistics = require('./logistics');
const ichat = require('./ichat');
const mlCredentials = require('./ml-credentials');
mlCredentials.setDir(USER_DATA_DIR);

// Sessao da conexao direta (Baileys) fica em userData/.wa-auth
baileys.setAuthDir(path.join(USER_DATA_DIR, '.wa-auth'));
baileys.on('status', s => {
  log.info('[whatsapp-direto]', s.status, s.lastError || '');
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('wa:status', s);
});
// Contatos importados/atualizados: manda o estado de novo (traz contactsCount).
baileys.on('contacts', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('wa:status', baileys.getState());
});

let mainWindow = null;
let runner = null;
let presetRunner = null;
let updaterCtl = null;
let updateBypassed = false;

function ensurePresetRunner() {
  if (!presetRunner) {
    presetRunner = new PresetChatRunner();
    const broadcast = (channel, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
      }
    };
    presetRunner.on('state', s => broadcast('runner:preset:state', s));
    presetRunner.on('log', e => broadcast('runner:preset:log', e));
    presetRunner.on('browsers-opened', e => broadcast('runner:preset:browsers-opened', e));
    presetRunner.on('send-progress', e => broadcast('runner:preset:send-progress', e));
    presetRunner.on('send-done', e => broadcast('runner:preset:send-done', e));
  }
  return presetRunner;
}

function createWindow() {
  // Pega tamanho da tela disponivel (workArea exclui a barra de tarefas).
  // Ajusta a janela pra caber em qualquer monitor: notebook 1366x768
  // tipico ate ultrawide.
  const display = screen.getPrimaryDisplay();
  const { width: areaW, height: areaH } = display.workAreaSize;

  // Tamanho ideal: 1100x760, mas nunca maior que a tela menos 60px de margem.
  // Maior que antes: a tela de envio mostra o Mercado Livre e o painel lado a lado.
  const winW = Math.min(1360, areaW - 40);
  const winH = Math.min(840, areaH - 40);

  mainWindow = new BrowserWindow({
    width: winW,
    height: winH,
    minWidth: 900,
    minHeight: Math.min(600, areaH - 80),
    title: 'Javitech RPA',
    backgroundColor: '#0f172a',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    useContentSize: true,  // tamanho refere ao conteudo, nao a borda da janela
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // A UI so fala com o Node pelo preload (contextBridge + ipcRenderer),
      // entao pode rodar isolada no sandbox do Chromium.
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

  // Aba "Logistics" (Mercado Livre dentro do app)
  logistics.attach(mainWindow, config.__load().ml.monitoringUrl, nav => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('logistics:nav', nav);
  });

  // "Insucessos iChat" (iChat dentro do app, com o robo injetado)
  ichat.credentials().setDir(USER_DATA_DIR);
  ichat.setConfigGetter(() => config.__load().ichat);
  ichat.attach(mainWindow, nav => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('ichat:nav', nav);
  }, log);
}

app.whenReady().then(async () => {
  createWindow();
  // Espera o renderer carregar antes de comecar a checar updates -
  // garante que o overlay/listener ja esta pronto pra receber eventos.
  mainWindow.webContents.once('did-finish-load', () => {
    updaterCtl = setupAutoUpdater(mainWindow, log);
    // Carrega o Mercado Livre em segundo plano (escondido): quando o usuario
    // abrir a tela ja esta pronto, e o menu ja mostra se esta logado.
    try { logistics.ensure(); } catch (e) { log.error('[logistics] falha ao carregar:', e); }
  });

  // Conexao direta ja configurada antes: reconecta em segundo plano pra
  // estar pronta quando o usuario for enviar.
  if (getMode() === 'baileys' && baileys.hasSession()) {
    baileys.start().catch(e => log.error('[whatsapp-direto] falha ao conectar:', e));
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', async () => {
  if (runner) { try { await runner.close(); } catch (_) {} runner = null; }
  if (presetRunner) { try { await presetRunner.close(); } catch (_) {} presetRunner = null; }
  try { await browser.closeAll(); } catch (_) {}
  // stop() mantem a sessao salva; so logout() desvincula o aparelho.
  try { await baileys.stop(); } catch (_) {}
  if (process.platform !== 'darwin') app.quit();
});

// ===== IPC =====

// Lista de RPAs disponíveis. Adicionar novas RPAs aqui.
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
    description: 'Abre o iChat aqui dentro e trata os insucessos (!): Enviar ao Comprador, print da conversa e envio ao grupo configurado.',
    enabled: true
  },
  {
    id: 'chat-preset',
    title: 'Mensagens Prontas',
    description: 'Envia mensagens rápidas customizadas para múltiplos grupos ou contatos.',
    enabled: true
  }
];

ipcMain.handle('list-rpas', () => RPAS);

ipcMain.handle('app-info', () => ({
  name: app.getName(),
  version: app.getVersion(),
  userData: USER_DATA_DIR
}));

ipcMain.handle('open-userdata', () => shell.openPath(USER_DATA_DIR));

// === Updater controle (boot gate) ===
ipcMain.handle('updater-recheck', () => {
  if (updaterCtl && typeof updaterCtl.recheck === 'function') updaterCtl.recheck();
  return true;
});
ipcMain.handle('updater-bypass', () => { updateBypassed = true; return true; });
ipcMain.handle('updater-bypassed', () => updateBypassed);

// === Configuracoes ===
ipcMain.handle('settings-get', () => config.__load());
ipcMain.handle('settings-save', async (_e, partial) => {
  const updated = config.__save(partial);
  config.__reload();
  // Voltou pro modo navegador: nao precisa manter a conexao direta aberta.
  if (getMode(updated) !== 'baileys' && baileys.status !== 'disconnected') {
    await baileys.stop();
  }
  return updated;
});

// === WhatsApp: conexao direta (Baileys) ===
ipcMain.handle('wa:state', () => ({ mode: getMode(), ...baileys.getState() }));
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
  const cfg = config.__load();
  const all = history.load(cfg.historyRetentionDays, rpaId || null);
  return { all, buckets: history.bucketize(all) };
});
ipcMain.handle('history-clear', (_e, rpaId) => { history.clear(rpaId || null); return true; });

// === Estado do dia (sent-today) ===
ipcMain.handle('sent-today-load', () => {
  const s = sentToday.load();
  return { date: s.date, ids: [...s.ids], entries: s.entries };
});

// === RPA: Enviar Prioridades ===
function ensureRunner() {
  if (!runner) {
    runner = createPriorityRunner();
    runner.setLogistics(logistics);
    const broadcast = (channel, payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(channel, payload);
      }
    };
    runner.on('state', s => broadcast('runner:state', s));
    runner.on('log', e => broadcast('runner:log', e));
    runner.on('browsers-opened', e => broadcast('runner:browsers-opened', e));
    runner.on('routes-found', list => broadcast('runner:routes-found', list));
    runner.on('extract-progress', e => broadcast('runner:extract-progress', e));
    runner.on('extract-done', list => broadcast('runner:extract-done', list));
    runner.on('preview-ready', list => broadcast('runner:preview-ready', list));
    runner.on('send-progress', e => broadcast('runner:send-progress', e));
    runner.on('send-done', e => broadcast('runner:send-done', e));
  }
  return runner;
}

ipcMain.handle('rpa:open-browsers', async () => {
  const r = ensureRunner();
  const profileDir = path.join(USER_DATA_DIR, '.browser-profile');
  await r.openBrowser(profileDir);
  return true;
});

ipcMain.handle('rpa:find-routes', async () => {
  const r = ensureRunner();
  return await r.findRoutes();
});

ipcMain.handle('rpa:extract', async (_e, options) => {
  const r = ensureRunner();
  return await r.extractDetails(options || {});
});

ipcMain.handle('rpa:preview', () => {
  const r = ensureRunner();
  return r.buildPreview();
});

ipcMain.handle('rpa:send', async (_e, opts) => {
  const r = ensureRunner();
  return await r.runSend(opts || {});
});

ipcMain.handle('rpa:retry-failed', async () => {
  const r = ensureRunner();
  return await r.retryFailed();
});

// === Logistics (Mercado Livre embutido) ===
ipcMain.handle('logistics:show', (_e, bounds) => { logistics.show(bounds); return true; });
ipcMain.handle('logistics:hide', () => { logistics.hide(); return true; });
ipcMain.handle('logistics:navigate', (_e, action) => { logistics.navigate(action); return true; });
ipcMain.handle('logistics:state', () => logistics.state());

// === iChat (Insucessos) ===
ipcMain.handle('ichat:show', (_e, bounds) => { ichat.show(bounds); return true; });
ipcMain.handle('ichat:hide', () => { ichat.hide(); return true; });
ipcMain.handle('ichat:navigate', (_e, action) => { ichat.navigate(action); return true; });
ipcMain.handle('ichat:state', () => ichat.state());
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
// Usuario/senha do login do Logistics. A senha nunca volta pra tela.
ipcMain.handle('logistics:cred-info', () => mlCredentials.info());
ipcMain.handle('logistics:cred-save', (_e, { user, pass } = {}) => {
  const r = mlCredentials.save(user, pass);
  logistics.resetAutofill();
  return r;
});
ipcMain.handle('logistics:cred-clear', () => mlCredentials.clear());

ipcMain.handle('rpa:abort', () => {
  if (runner) runner.abort();
  return true;
});

ipcMain.handle('rpa:close', async () => {
  if (runner) {
    try { await runner.close(); } catch (_) {}
    runner = null;
  }
  return true;
});

// === RPA: Chat de Preset ===
ipcMain.handle('rpa:preset:open-browser', async () => {
  const r = ensurePresetRunner();
  const profileDir = path.join(USER_DATA_DIR, '.browser-profile');
  await r.openBrowser(profileDir);
  return true;
});

ipcMain.handle('rpa:preset:send', async (_e, { targets, name, message }) => {
  const r = ensurePresetRunner();
  return await r.runSend(targets, name, message);
});

ipcMain.handle('rpa:preset:retry-failed', async () => {
  const r = ensurePresetRunner();
  return await r.retryFailed();
});

ipcMain.handle('rpa:preset:abort', () => {
  if (presetRunner) presetRunner.abort();
  return true;
});

ipcMain.handle('rpa:preset:close', async () => {
  if (presetRunner) {
    try { await presetRunner.close(); } catch (_) {}
    presetRunner = null;
  }
  return true;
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
