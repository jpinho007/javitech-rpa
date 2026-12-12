const fs = require('fs');
const path = require('path');

// Config padrao do Javitech RPA. O arquivo .json fica na raiz do projeto
// (durante desenvolvimento) ou na pasta de userData (em producao).
//
// Em producao (app empacotado) o electron/main.js define
// process.env.JAVITECH_CONFIG_PATH apontando pra userData. Sem essa variavel
// (dev/testes) caimos em path.join(__dirname, '..', 'config.json').
//
// Os valores padrao ficam SO aqui (inclusive as mensagens prontas de
// exemplo); o config.json da raiz guarda apenas o que difere disso.

function resolveConfigPath() {
  if (process.env.JAVITECH_CONFIG_PATH) return process.env.JAVITECH_CONFIG_PATH;
  return path.join(__dirname, '..', 'config.json');
}

const defaults = {
  ml: {
    monitoringUrl: 'https://envios.adminml.com/logistics/monitoring-distribution?site=MLB',
    detailUrlTemplate: 'https://envios.adminml.com/logistics/monitoring-distribution/detail/{id}?site=MLB'
  },
  whatsapp: {
    url: 'https://web.whatsapp.com',
    contactName: 'MEU OI',
    sendDirectToDriver: false,
    // 'web' = automacao do WhatsApp Web no navegador
    // 'baileys' = conexao direta (QR na tela "WhatsApp" do app)
    mode: 'web',
    // Usado na conexao direta: [{ name: 'Nome do Motorista', phone: '5561999998888' }]
    driverPhones: []
  },
  ichat: {
    // Grupo do WhatsApp (no iChat) que recebe o print de cada insucesso
    grupo: 'CGB - Eco Express - SMR1'
  },
  routeIds: [],
  residentialPackageThreshold: 5,
  residentialAnnotationThreshold: 20,
  delayBetweenMessagesMs: 3000,
  historyRetentionDays: 30,
  presetChat: {
    presets: [
      {
        id: 'tpl-1',
        title: 'Aviso de Saída da Rota',
        targets: 'Grupo de Logística; Supervisor',
        text: 'Olá {nome}! A rota já saiu para entrega.'
      },
      {
        id: 'tpl-2',
        title: 'Cobrança de Devoluções',
        targets: 'Financeiro; Supervisão Geral',
        text: 'Atenção {nome}, favor confirmar as devoluções de hoje.'
      }
    ]
  }
};

function load() {
  const configPath = resolveConfigPath();
  let user = {};
  if (fs.existsSync(configPath)) {
    try {
      user = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    } catch (_) {
      user = {};
    }
  }
  return {
    ...defaults,
    ...user,
    ml: { ...defaults.ml, ...(user.ml || {}) },
    whatsapp: { ...defaults.whatsapp, ...(user.whatsapp || {}) },
    ichat: { ...defaults.ichat, ...(user.ichat || {}) },
    presetChat: { ...defaults.presetChat, ...(user.presetChat || {}) }
  };
}

function save(partial) {
  const configPath = resolveConfigPath();
  const current = load();
  const merged = {
    ...current,
    ...partial,
    ml: { ...current.ml, ...(partial.ml || {}) },
    whatsapp: { ...current.whatsapp, ...(partial.whatsapp || {}) },
    ichat: { ...current.ichat, ...(partial.ichat || {}) },
    presetChat: { ...current.presetChat, ...(partial.presetChat || {}) }
  };
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(merged, null, 2), 'utf-8');
  return merged;
}

// Mantem retrocompatibilidade: muitos modulos requerem o objeto direto.
// O proxy chama load() na primeira leitura e cacheia. Uso save() pra mudar.
let cached = null;
function get() {
  if (cached === null) cached = load();
  return cached;
}
function reload() { cached = null; return get(); }

const handler = {
  get(_t, prop) {
    if (prop === '__load') return load;
    if (prop === '__save') return save;
    if (prop === '__reload') return reload;
    if (prop === '__path') return resolveConfigPath;
    return get()[prop];
  }
};

module.exports = new Proxy({}, handler);
