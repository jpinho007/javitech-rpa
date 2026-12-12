const { contextBridge, ipcRenderer } = require('electron');

// Bridge segura entre renderer (UI) e main (Node). Tudo que a UI consome
// passa por aqui — nada de require('electron') no renderer.
contextBridge.exposeInMainWorld('javitech', {
  app: {
    info: () => ipcRenderer.invoke('app-info'),
    openUserData: () => ipcRenderer.invoke('open-userdata')
  },
  updater: {
    recheck: () => ipcRenderer.invoke('updater-recheck'),
    bypass: () => ipcRenderer.invoke('updater-bypass')
  },
  rpas: {
    list: () => ipcRenderer.invoke('list-rpas')
  },
  settings: {
    get: () => ipcRenderer.invoke('settings-get'),
    save: partial => ipcRenderer.invoke('settings-save', partial)
  },
  history: {
    load: (rpaId) => ipcRenderer.invoke('history-load', rpaId),
    clear: (rpaId) => ipcRenderer.invoke('history-clear', rpaId)
  },
  sentToday: {
    load: () => ipcRenderer.invoke('sent-today-load')
  },
  prioridade: {
    openBrowsers: () => ipcRenderer.invoke('rpa:open-browsers'),
    findRoutes: () => ipcRenderer.invoke('rpa:find-routes'),
    extract: opts => ipcRenderer.invoke('rpa:extract', opts),
    preview: () => ipcRenderer.invoke('rpa:preview'),
    send: opts => ipcRenderer.invoke('rpa:send', opts),
    retryFailed: () => ipcRenderer.invoke('rpa:retry-failed'),
    abort: () => ipcRenderer.invoke('rpa:abort'),
    close: () => ipcRenderer.invoke('rpa:close')
  },
  chatPreset: {
    openBrowser: () => ipcRenderer.invoke('rpa:preset:open-browser'),
    send: (input) => ipcRenderer.invoke('rpa:preset:send', input),
    retryFailed: () => ipcRenderer.invoke('rpa:preset:retry-failed'),
    abort: () => ipcRenderer.invoke('rpa:preset:abort'),
    close: () => ipcRenderer.invoke('rpa:preset:close')
  },
  logistics: {
    show: bounds => ipcRenderer.invoke('logistics:show', bounds),
    hide: () => ipcRenderer.invoke('logistics:hide'),
    navigate: action => ipcRenderer.invoke('logistics:navigate', action),
    state: () => ipcRenderer.invoke('logistics:state'),
    credInfo: () => ipcRenderer.invoke('logistics:cred-info'),
    credSave: (user, pass) => ipcRenderer.invoke('logistics:cred-save', { user, pass }),
    credClear: () => ipcRenderer.invoke('logistics:cred-clear')
  },
  ichat: {
    show: bounds => ipcRenderer.invoke('ichat:show', bounds),
    hide: () => ipcRenderer.invoke('ichat:hide'),
    navigate: action => ipcRenderer.invoke('ichat:navigate', action),
    state: () => ipcRenderer.invoke('ichat:state'),
    credInfo: () => ipcRenderer.invoke('ichat:cred-info'),
    credSave: (user, pass) => ipcRenderer.invoke('ichat:cred-save', { user, pass }),
    credClear: () => ipcRenderer.invoke('ichat:cred-clear'),
    saveConfig: partial => ipcRenderer.invoke('ichat:save-config', partial)
  },
  whatsapp: {
    state: () => ipcRenderer.invoke('wa:state'),
    connect: () => ipcRenderer.invoke('wa:connect'),
    disconnect: () => ipcRenderer.invoke('wa:disconnect'),
    logout: () => ipcRenderer.invoke('wa:logout'),
    groups: () => ipcRenderer.invoke('wa:groups'),
    contacts: () => ipcRenderer.invoke('wa:contacts'),
    syncContacts: () => ipcRenderer.invoke('wa:contacts-sync'),
    drivers: () => ipcRenderer.invoke('wa:drivers-get'),
    addDriver: input => ipcRenderer.invoke('wa:driver-add', input),
    removeDriver: name => ipcRenderer.invoke('wa:driver-remove', name)
  },
  on: (channel, handler) => {
    const allowed = [
      'runner:state', 'runner:log',
      'runner:browsers-opened', 'runner:routes-found',
      'runner:extract-progress', 'runner:extract-done',
      'runner:preview-ready',
      'runner:send-progress', 'runner:send-done',
      'runner:preset:state', 'runner:preset:log',
      'runner:preset:browsers-opened',
      'runner:preset:send-progress', 'runner:preset:send-done',
      'updater:gate',
      'wa:status',
      'logistics:nav',
      'ichat:nav'
    ];
    if (!allowed.includes(channel)) return () => {};
    const wrapped = (_e, payload) => handler(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
  dialog: {
    confirm: opts => ipcRenderer.invoke('confirm-dialog', opts)
  }
});
