const fs = require('fs');
const path = require('path');

// Configuracoes do Javitech RPA.
//
// Os valores padrao ficam SO aqui. O config.json (em userData no app; o
// electron/main.js define JAVITECH_CONFIG_PATH) guarda apenas o que a pessoa
// mudou - assim um padrao novo numa versao nova chega pra todo mundo.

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
    // Destino fixo quando "enviar direto para o motorista" esta desligado:
    // telefone, ou nome de contato/grupo do WhatsApp.
    contactName: 'MEU OI',
    sendDirectToDriver: false,
    // Motoristas cadastrados no app: [{ name: 'Nome do Motorista', phone: '5561999998888' }]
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

// Secoes que sao objetos (mescladas campo a campo).
const SECTIONS = ['ml', 'whatsapp', 'ichat', 'presetChat'];
// Chaves de versoes antigas que nao existem mais (modo WhatsApp Web,
// Mercado Livre em navegador separado).
const OBSOLETE = { whatsapp: ['url', 'mode'], ml: ['useExternalBrowser'] };

function readUser() {
  const configPath = resolveConfigPath();
  if (!fs.existsSync(configPath)) return {};
  try {
    const user = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    return user && typeof user === 'object' ? user : {};
  } catch (_) {
    return {};
  }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function load() {
  const user = readUser();
  const out = { ...defaults, ...user };
  for (const s of SECTIONS) out[s] = { ...defaults[s], ...(user[s] || {}) };
  for (const [s, keys] of Object.entries(OBSOLETE)) keys.forEach(k => delete out[s][k]);
  return out;
}

// Grava so o que difere do padrao.
function save(partial) {
  partial = partial || {};
  const user = readUser();
  const merged = { ...user, ...partial };
  for (const s of SECTIONS) merged[s] = { ...(user[s] || {}), ...(partial[s] || {}) };

  const out = {};
  for (const [k, v] of Object.entries(merged)) {
    if (SECTIONS.includes(k)) {
      const sec = {};
      for (const [sk, sv] of Object.entries(v)) {
        if ((OBSOLETE[k] || []).includes(sk)) continue;
        if (!same(sv, defaults[k][sk])) sec[sk] = sv;
      }
      if (Object.keys(sec).length) out[k] = sec;
    } else if (!same(v, defaults[k])) {
      out[k] = v;
    }
  }
  const configPath = resolveConfigPath();
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(out, null, 2), 'utf-8');
  return load();
}

// Muitos modulos usam o objeto direto (config.delayBetweenMessagesMs).
// O proxy le na primeira vez e guarda; save() + __reload() pra mudar.
let cached = null;
function get() {
  if (cached === null) cached = load();
  return cached;
}
function reload() { cached = null; return get(); }

module.exports = new Proxy({}, {
  get(_t, prop) {
    if (prop === '__load') return load;
    if (prop === '__save') return save;
    if (prop === '__reload') return reload;
    return get()[prop];
  }
});
