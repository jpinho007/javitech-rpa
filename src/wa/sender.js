// Envio de mensagem no WhatsApp pela conexao direta (ver baileys-client.js).
// Tenta 2 vezes, menos nos erros em que tentar de novo nao adianta.

const baileys = require('./baileys-client');

// Erros em que tentar de novo nao adianta.
const PERMANENT = /não tem WhatsApp|Nenhum contato ou grupo|Existem \d+ (grupos|contatos)|não está conectado|Destino vazio|Sem telefone|Telefone inválido/i;

/**
 * @param {object} opts
 * @param {(msg: string, level?: string) => void} opts.log
 * @returns {(target: string, message: string) => Promise<void>}
 */
function createSender({ log }) {
  return async (target, message) => {
    const maxAttempts = 2;
    for (let attempt = 1; ; attempt++) {
      try {
        const { label } = await baileys.sendText(target, message);
        log(`    > enviado (${label})`);
        return;
      } catch (e) {
        if (attempt >= maxAttempts || PERMANENT.test(e.message)) throw e;
        log(`  (tentativa ${attempt} falhou: ${e.message}, tentando de novo)`, 'warn');
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  };
}

module.exports = { createSender };
