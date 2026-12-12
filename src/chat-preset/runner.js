const EventEmitter = require('events');
const config = require('../config');
const history = require('../history');
const { sendBatch } = require('../send-batch');
const { createSender } = require('../wa/sender');
const baileys = require('../wa/baileys-client');
const { splitTargets, fillTemplate } = require('./template');

// RPA "Mensagens Prontas": manda o mesmo texto pra uma lista de contatos/grupos.
class PresetChatRunner extends EventEmitter {
  constructor() {
    super();
    this.state = 'idle';
    this.aborted = false;
    this.last = null; // { failed: [destinos], name, rawMessage } do ultimo envio
  }

  setState(s) {
    this.state = s;
    this.emit('state', s);
  }

  log(message, level) {
    this.emit('log', { level: level || 'info', message });
  }


  // Reenvia o mesmo texto so para os destinos que falharam no ultimo envio.
  async retryFailed() {
    const last = this.last;
    if (!last || last.failed.length === 0) return { ok: 0, fail: 0, total: 0, aborted: false };
    this.log(`Reenviando para ${last.failed.length} destino(s) que falharam...`);
    return this.runSend(last.failed, last.name, last.rawMessage);
  }

  async runSend(targets, name, rawMessage) {
    this.aborted = false;
    this.setState('sending');

    const list = splitTargets(targets);
    const finalMessage = fillTemplate(rawMessage, name);
    const failed = [];
    this.log(`Iniciando envio para ${list.length} contato(s)/grupo(s)...`);

    if (!baileys.isConnected()) {
      throw new Error('O WhatsApp não está conectado. Abra a tela "WhatsApp" no menu e conecte.');
    }
    const send = createSender({ log: (m, l) => this.log(m, l) });

    const result = await sendBatch(list, {
      shouldAbort: () => this.aborted,
      delayMs: config.delayBetweenMessagesMs,
      sendOne: target => send(target, finalMessage),
      onProgress: ({ index, total, item: target, status, error }) => {
        if (status === 'sending') this.log(`Enviando mensagem para "${target}"...`);
        if (status === 'failed') {
          failed.push(target);
          this.log(`Erro ao enviar para "${target}": ${error}`, 'error');
        }
        if (status !== 'sending') {
          history.append({
            rpa: 'chat-preset',
            routeId: '',
            driver: target,
            contact: target,
            status: status === 'success' ? 'success' : 'failed',
            ...(error ? { error } : {})
          }, config.historyRetentionDays);
        }
        this.emit('send-progress', { index, total, target, status, error });
      }
    });

    this.last = { failed, name, rawMessage };
    if (result.aborted) this.log('Envio abortado pelo usuário.', 'warn');
    this.setState('done');
    this.emit('send-done', result);
    return result;
  }

  // So sinaliza: o envio em andamento termina e o laco para em seguida.
  // O estado vira 'done' quando runSend realmente sair.
  abort() {
    this.aborted = true;
    this.log('Abortando... (a mensagem em andamento termina antes de parar)', 'warn');
  }

}

module.exports = { PresetChatRunner };
