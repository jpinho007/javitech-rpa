const { autoUpdater } = require('electron-updater');
const { app } = require('electron');

// Auto-update FORCADO no boot.
// Estados emitidos pro renderer (canal 'updater:gate'):
//   checking      -> verificando atualizacoes
//   downloading   -> versao nova encontrada, baixando ({ version, percent })
//   applying      -> download terminou, aplicando ({ version })
//   up-to-date    -> ja na versao mais nova, libera o app
//   error         -> deu erro ({ message }), o renderer mostra retry/continuar
//
// O renderer mantem uma "boot gate" (overlay fullscreen) ate receber
// 'up-to-date' OU o usuario clicar "Continuar mesmo assim" depois de erro.

const TIMEOUT_MS = 30000; // 30s pra verificacao terminar antes de mostrar erro

// Mensagem curta em portugues (o detalhe tecnico vai so pro log).
function friendlyError(err) {
  const msg = String((err && err.message) || err || '');
  if (/ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|net::|socket|network|Tempo esgotado/i.test(msg)) {
    return 'Sem conexão com a internet (ou o servidor de atualização não respondeu).';
  }
  return 'Não consegui verificar a atualização agora.';
}

// opts.canRestartNow(): false quando a pessoa ja liberou o app e esta usando
// (ex.: no meio de um envio). Ai a atualizacao baixada so instala ao fechar.
function setupAutoUpdater(mainWindow, log, opts) {
  const canRestartNow = (opts && opts.canRestartNow) || (() => true);
  const send = (state, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:gate', { state, ...(payload || {}) });
    }
  };

  // Em dev (npm run dev) nao tenta atualizar - libera direto.
  if (!app.isPackaged) {
    log.info('updater: app nao empacotado, liberando gate em dev');
    setTimeout(() => send('up-to-date'), 200);
    return { recheck: () => {} };
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false; // queremos instalar logo, nao no quit
  autoUpdater.logger = log;

  let timeoutHandle = null;
  function startTimeout() {
    clearTimeout(timeoutHandle);
    timeoutHandle = setTimeout(() => {
      send('error', { message: friendlyError('Tempo esgotado') });
    }, TIMEOUT_MS);
  }
  function clearGuardTimeout() { clearTimeout(timeoutHandle); }

  autoUpdater.on('checking-for-update', () => send('checking'));

  autoUpdater.on('update-available', (info) => {
    clearGuardTimeout();
    send('downloading', { version: info.version, percent: 0 });
  });

  autoUpdater.on('update-not-available', () => {
    clearGuardTimeout();
    send('up-to-date');
  });

  autoUpdater.on('error', (err) => {
    clearGuardTimeout();
    log.warn('updater: erro:', err && err.message);
    send('error', { message: friendlyError(err) });
  });

  autoUpdater.on('download-progress', (p) => {
    send('downloading', { percent: Math.round(p.percent || 0) });
  });

  autoUpdater.on('update-downloaded', (info) => {
    if (!canRestartNow()) {
      // App em uso: nao reinicia no meio do trabalho. Instala quando fechar.
      log.info('updater: v' + info.version + ' baixada; instala ao fechar o app');
      autoUpdater.autoInstallOnAppQuit = true;
      return;
    }
    send('applying', { version: info.version });
    // Aguarda 2s pra mostrar a mensagem e chama quitAndInstall (silent=false,
    // forceRunAfter=true).
    setTimeout(() => {
      try { autoUpdater.quitAndInstall(false, true); }
      catch (e) { send('error', { message: 'Falha ao aplicar: ' + e.message }); }
    }, 2000);
  });

  function recheck() {
    startTimeout();
    autoUpdater.checkForUpdates().catch(e => {
      log.warn('updater: erro ao checar:', e.message);
      clearGuardTimeout();
      send('error', { message: friendlyError(e) });
    });
  }

  // Primeira checagem assim que o renderer carregar
  recheck();

  return { recheck };
}

module.exports = { setupAutoUpdater };
