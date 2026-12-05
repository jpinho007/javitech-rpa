const EventEmitter = require('events');
const config = require('../config');
const browser = require('../browser');
const history = require('../history');
const { sendBatch } = require('../send-batch');
const { getMode, createSender } = require('../wa/sender');
const baileys = require('../wa/baileys-client');
const { splitTargets, fillTemplate } = require('./template');

// RPA "Mensagens Prontas": manda o mesmo texto pra uma lista de contatos/grupos.
class PresetChatRunner extends EventEmitter {
  constructor() {
    super();
    this.state = 'idle';
    this.aborted = false;
  }

  setState(s) {
    this.state = s;
    this.emit('state', s);
  }

  log(message, level) {
    this.emit('log', { level: level || 'info', message });
  }

  // No modo navegador abre o WhatsApp Web; na conexao direta so confere
  // se esta conectado.
  async openBrowser(profileDir) {
    this.aborted = false;
    this.setState('opening');
    const mode = getMode();

    if (mode === 'baileys') {
      if (!baileys.isConnected()) {
        this.setState('error');
        throw new Error('A conexão direta do WhatsApp não está ativa. Abra a tela "WhatsApp" no menu e conecte.');
      }
      this.log('WhatsApp conectado (conexão direta).');
      this.setState('login');
      this.emit('browsers-opened', { mode });
      return;
    }

    this.log(browser.isOpen() ? 'Navegador já estava aberto, reutilizando.' : 'Abrindo navegador...');
    try {
      await browser.openPage(profileDir, 'wa', config.whatsapp.url);
    } catch (e) {
      this.log('Erro ao abrir o navegador: ' + e.message, 'error');
      this.setState('error');
      throw e;
    }
    this.setState('login');
    this.emit('browsers-opened', { mode });
    this.log('Navegador aberto. Faça login no WhatsApp Web.');
  }

  async runSend(targets, name, rawMessage) {
    this.aborted = false;
    this.setState('sending');

    const list = splitTargets(targets);
    const finalMessage = fillTemplate(rawMessage, name);
    this.log(`Iniciando envio para ${list.length} contato(s)/grupo(s)...`);

    const send = createSender({
      mode: getMode(),
      getPage: () => browser.getPage('wa'),
      log: (m, l) => this.log(m, l)
    });

    const result = await sendBatch(list, {
      shouldAbort: () => this.aborted,
      delayMs: config.delayBetweenMessagesMs,
      sendOne: target => send(target, finalMessage),
      onProgress: ({ index, total, item: target, status, error }) => {
        if (status === 'sending') this.log(`Enviando mensagem para "${target}"...`);
        if (status === 'failed') this.log(`Erro ao enviar para "${target}": ${error}`, 'error');
        if (status !== 'sending') {
          history.append({
            rpa: 'chat-preset',
            routeId: `preset-${index}`,
            driver: target,
            contact: target,
            status: status === 'success' ? 'success' : 'failed',
            ...(error ? { error } : {})
          }, config.historyRetentionDays);
        }
        this.emit('send-progress', { index, total, target, status, error });
      }
    });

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

  async close() {
    await browser.closePages(['wa']);
    this.setState('idle');
  }
}

module.exports = { PresetChatRunner };
