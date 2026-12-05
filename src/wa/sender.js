// Escolhe como mandar mensagem no WhatsApp, conforme config.whatsapp.mode:
//   'web'     -> automacao da tela do WhatsApp Web no navegador (Playwright)
//   'baileys' -> conexao direta, sem navegador (ver baileys-client.js)

const config = require('../config');
const { sendMessage } = require('../whatsapp');
const baileys = require('./baileys-client');

function getMode(cfg) {
  cfg = cfg || config.__load();
  return cfg.whatsapp && cfg.whatsapp.mode === 'baileys' ? 'baileys' : 'web';
}

// Erros em que tentar de novo nao adianta.
const PERMANENT = /não tem WhatsApp|Nenhum contato ou grupo|Existem \d+ (grupos|contatos)|não está conectado|Destino vazio|Sem telefone|Telefone inválido/i;

/**
 * @param {object} opts
 * @param {'web'|'baileys'} opts.mode
 * @param {() => import('playwright').Page|null} opts.getPage  aba do WA Web (modo web)
 * @param {(msg: string, level?: string) => void} opts.log
 * @returns {(target: string, message: string) => Promise<void>}
 */
function createSender(opts) {
  const { mode, getPage, log } = opts;

  if (mode === 'baileys') {
    return async (target, message) => {
      const maxAttempts = 2;
      for (let attempt = 1; ; attempt++) {
        try {
          const { label } = await baileys.sendText(target, message);
          log(`    > enviado via conexão direta (${label})`);
          return;
        } catch (e) {
          if (attempt >= maxAttempts || PERMANENT.test(e.message)) throw e;
          log(`  (tentativa ${attempt} falhou: ${e.message}, tentando de novo)`, 'warn');
          await new Promise(r => setTimeout(r, 2000));
        }
      }
    };
  }

  return async (target, message) => {
    const page = getPage();
    if (!page) throw new Error('A aba do WhatsApp Web foi fechada.');
    await sendMessage(page, target, message, {
      maxAttempts: 3,
      onRetry: ({ attempt, error, waitMs }) =>
        log(`  (tentativa ${attempt} falhou: ${error.message.split('\n')[0]}, aguardando ${waitMs}ms)`, 'warn'),
      onStep: ({ step, level }) => log(`    > ${step}`, level || 'info')
    });
  };
}

module.exports = { getMode, createSender, PERMANENT };
