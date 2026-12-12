// Orquestrador do robo de insucessos do iChat.
//
// Quem clica na pagina e o robo (src/ichat/robo.js) injetado no iChat; ele
// expoe window.__robo com passos pequenos (listar motoristas, abrir um,
// listar pendentes, tratar UM cliente). Aqui fica a ordem das coisas, o
// estado mostrado no painel do app e o historico.
//
// Se a pagina recarregar no meio (o robo some junto), espera ela voltar e
// segue para o proximo cliente/motorista.
//
// Eventos: 'update' (estado completo, pra UI), 'log' ({ message, level }).

const { EventEmitter } = require('events');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const MAX_ITEMS = 300;

class PageLost extends Error {}

class IchatRunner extends EventEmitter {
  /**
   * @param {object} deps
   * @param {(expr: string, timeoutMs: number) => Promise<any>} deps.evaluate  roda JS na pagina do iChat
   * @param {() => {robot: boolean, loggedIn: boolean}} deps.pageState
   * @param {{ append: Function }} deps.history
   * @param {() => object} deps.getConfig  config completa (historyRetentionDays, ichat.grupo)
   * @param {object} [deps.timing]  so pros testes
   */
  constructor({ evaluate, pageState, history, getConfig, timing }) {
    super();
    this.evaluate = evaluate;
    this.pageState = pageState;
    this.history = history;
    this.getConfig = getConfig;
    this.t = { readyMs: 90000, pollMs: 1000, betweenMs: 1500, stepMs: 60000, clientMs: 180000, ...timing };
    this.st = this.blank();
  }

  blank() {
    return {
      running: false, stopping: false, mode: null,
      phase: '', message: '', messageLevel: 'info',
      driverIndex: 0, driverTotal: 0, driver: null,
      counts: { ok: 0, pulados: 0, problemas: 0 },
      items: [], simulation: null, startedAt: null, finishedAt: null
    };
  }

  state() { return JSON.parse(JSON.stringify(this.st)); }
  isRunning() { return this.st.running; }

  set(patch) {
    Object.assign(this.st, patch);
    this.emit('update', this.state());
  }

  log(message, level = 'info') { this.emit('log', { message, level }); }

  stop() {
    if (!this.st.running) return;
    this.set({ stopping: true, phase: 'Parando depois do passo atual...' });
    this.evaluate('window.__robo && window.__robo.parar()', 5000).catch(() => {});
  }

  // Chama um passo do robo. Resposta do robo: { ok, v, erro, parado }.
  async call(expr, timeoutMs) {
    let r;
    try {
      r = await this.evaluate(expr, timeoutMs || this.t.stepMs);
    } catch (e) {
      throw new PageLost('A página do iChat recarregou ou parou de responder');
    }
    if (!r || typeof r !== 'object') throw new PageLost('O robô não está carregado na página do iChat');
    if (r.parado) { const e = new Error('Parado'); e.parado = true; throw e; }
    if (!r.ok) throw new Error(r.erro || 'Erro no robô');
    return r.v;
  }

  // Espera o iChat estar logado e o robo carregado.
  async waitReady() {
    const fim = Date.now() + this.t.readyMs;
    let warned = false;
    while (Date.now() < fim) {
      if (this.st.stopping) return false;
      const s = this.pageState() || {};
      if (s.robot && s.loggedIn) {
        try {
          if (await this.evaluate('typeof window.__robo === "object"', 5000)) return true;
        } catch (_) { /* recarregando */ }
      }
      if (!warned) {
        warned = true;
        this.set({ phase: s.loggedIn ? 'Esperando o iChat carregar...' : 'Esperando o login no iChat...' });
      }
      await sleep(this.t.pollMs);
    }
    throw new Error(this.pageState().loggedIn
      ? 'O robô não carregou na página do iChat. Clique em ⟳ e tente de novo.'
      : 'O iChat não está logado. Entre no iChat (ou salve o login em Configurações) e tente de novo.');
  }

  pushItem(item) {
    const items = [item, ...this.st.items].slice(0, MAX_ITEMS);
    this.set({ items });
  }

  // Resultado de um cliente -> contadores, painel e historico.
  record(reg, mot) {
    const conferido = String(reg.conferido || '');
    let kind;
    let detalhe = reg.detalhe || '';
    if (reg.status === 'ok' && conferido.startsWith('sim')) kind = 'ok';
    else if (reg.status === 'pulado') kind = 'pulado';
    else if (reg.status === 'parado') kind = 'parado';
    else {
      kind = 'problema';
      if (reg.status === 'ok') detalhe = `Enviado, mas o card não virou ✓ (${conferido || 'sem conferência'}). Confira no iChat.`;
    }
    const item = {
      kind,
      motorista: reg.motorista || mot.nome, rota: reg.rota || mot.rota,
      parada: reg.parada || '', cliente: reg.cliente || '', motivo: reg.motivo || '',
      pacote: reg.pacote || '', detalhe, at: new Date().toISOString()
    };
    this.pushItem(item);
    if (kind === 'parado') return item;

    const counts = { ...this.st.counts };
    if (kind === 'ok') counts.ok++;
    else if (kind === 'pulado') counts.pulados++;
    else counts.problemas++;
    this.set({ counts });

    const cfg = this.getConfig() || {};
    try {
      this.history.append({
        rpa: 'insucessos-ichat',
        routeId: item.rota,
        driver: item.motorista,
        contact: [item.cliente, item.parada ? 'parada ' + item.parada : ''].filter(Boolean).join(' · '),
        status: kind === 'ok' ? 'success' : kind === 'pulado' ? 'skipped' : 'failed',
        motivo: item.motivo,
        pacote: item.pacote,
        ...(detalhe ? { error: detalhe } : {})
      }, cfg.historyRetentionDays);
    } catch (e) {
      this.log('Não consegui gravar no histórico: ' + e.message, 'warn');
    }
    return item;
  }

  problem(mot, detalhe, extra) {
    this.record({ status: 'erro', detalhe, ...(extra || {}) }, mot || { nome: '', rota: '' });
  }

  /** mode: 'todos' | 'simular' | 'um' */
  async start(mode) {
    if (this.st.running) throw new Error('O robô já está rodando.');
    if (!['todos', 'simular', 'um'].includes(mode)) throw new Error('Modo inválido: ' + mode);
    this.st = { ...this.blank(), running: true, mode, phase: 'Preparando...', startedAt: new Date().toISOString() };
    this.emit('update', this.state());
    const label = { todos: 'Tratar todos', simular: 'Simulação', um: 'Teste com 1 cliente' }[mode];
    this.log(`Robô iniciado (${label}).`);

    let message = '';
    let level = 'info';
    try {
      if (!(await this.waitReady())) throw Object.assign(new Error('Parado'), { parado: true });
      await this.call('window.__robo.preparar()');
      const drivers = (await this.call('window.__robo.motoristas()')).filter(m => m.falhas > 0);
      this.set({ driverTotal: drivers.length });
      if (drivers.length === 0) {
        message = 'Nenhum motorista com insucesso (!) na lista do iChat.';
      } else if (mode === 'simular') {
        message = await this.simulate(drivers);
      } else {
        message = await this.treat(drivers, mode);
      }
    } catch (e) {
      if (e.parado || this.st.stopping) message = 'Parado. ' + this.summary();
      else { message = e.message; level = 'error'; }
    } finally {
      if (this.st.stopping && !/^Parado/.test(message)) message = 'Parado. ' + this.summary();
      this.set({
        running: false, stopping: false, phase: '', driver: null,
        message, messageLevel: level, finishedAt: new Date().toISOString()
      });
      this.log(message, level === 'error' ? 'error' : 'info');
    }
    return this.state();
  }

  summary() {
    const c = this.st.counts;
    return `${c.ok} tratado(s), ${c.pulados} pulado(s), ${c.problemas} com problema.`;
  }

  async openDriver(d) {
    return this.call(`window.__robo.abrir(${JSON.stringify(d.rota)})`);
  }

  async simulate(drivers) {
    const items = [];
    for (let i = 0; i < drivers.length; i++) {
      if (this.st.stopping) break;
      const d = drivers[i];
      this.set({ driverIndex: i + 1, driver: d, phase: `Lendo ${d.nome}...` });
      try {
        await this.openDriver(d);
        const pend = await this.call('window.__robo.pendentes(true)');
        pend.forEach(p => items.push({ motorista: d.nome, rota: d.rota, parada: p.parada, cliente: p.cliente, motivo: p.motivo, pulo: p.pulo || '' }));
      } catch (e) {
        if (e.parado) break;
        if (e instanceof PageLost) await this.waitReady();
        items.push({ motorista: d.nome, rota: d.rota, parada: '', cliente: '', motivo: '', pulo: 'Não consegui ler: ' + e.message });
      }
      this.set({ simulation: { items: items.slice() } });
    }
    const ign = items.filter(x => x.pulo).length;
    return `Simulação: ${items.length - ign} serão tratados · ${ign} ignorados. Nada foi enviado.`;
  }

  async treat(drivers, mode) {
    let lostInRow = 0;
    for (let i = 0; i < drivers.length; i++) {
      if (this.st.stopping) break;
      const d = drivers[i];
      this.set({ driverIndex: i + 1, driver: d, phase: `Abrindo ${d.nome}...` });
      const tried = new Set();
      try {
        let mot = await this.openDriver(d);
        for (let guard = 0; guard < 60; guard++) {
          if (this.st.stopping) break;
          const pend = (await this.call('window.__robo.pendentes(false)')).filter(p => !tried.has(p.chave));
          if (pend.length === 0) break;
          const p = pend[0];
          tried.add(p.chave);
          this.set({ phase: `${d.nome} · parada ${p.parada} · ${p.cliente}` });
          let reg;
          try {
            reg = await this.call(
              `window.__robo.tratar(${JSON.stringify(p.chave)}, ${JSON.stringify({ nome: mot.nome || d.nome, rota: d.rota })})`,
              this.t.clientMs);
          } catch (e) {
            if (e.parado) throw e;
            if (!(e instanceof PageLost)) throw e;
            // Pode ter enviado a mensagem antes de cair: nao tenta de novo.
            this.problem(d, 'A página do iChat recarregou no meio deste cliente. Confira no iChat se a mensagem e o print foram enviados.',
              { parada: p.parada, cliente: p.cliente, motivo: p.motivo });
            await this.waitReady();
            mot = await this.openDriver(d);
            continue;
          }
          lostInRow = 0;
          this.record(reg, { nome: d.nome, rota: d.rota });
          if (mode === 'um') return 'Teste concluído. ' + this.summary();
          await sleep(this.t.betweenMs);
          if (this.st.stopping) break;
          mot = await this.openDriver(d); // recarrega a rota do mesmo motorista
        }
      } catch (e) {
        if (e.parado) throw e;
        if (e instanceof PageLost) {
          lostInRow++;
          if (lostInRow >= 3) throw new Error('A página do iChat caiu várias vezes seguidas. ' + this.summary());
          this.problem(d, 'Não consegui terminar este motorista (a página do iChat recarregou). Os que faltaram ficam para a próxima rodada.');
          await this.waitReady();
          continue;
        }
        this.problem(d, e.message);
      }
    }
    if (this.st.stopping) return 'Parado. ' + this.summary();
    if (mode === 'um' && this.st.items.length === 0) return 'Nenhum cliente pendente para testar.';
    return 'Concluído: ' + this.summary();
  }
}

module.exports = { IchatRunner, PageLost };
