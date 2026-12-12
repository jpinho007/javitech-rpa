// Orquestrador do robo de insucessos com uma "pagina do iChat" falsa.
const test = require('node:test');
const assert = require('node:assert/strict');
const { IchatRunner } = require('../src/ichat/runner');

// Pagina falsa: motoristas -> clientes pendentes. tratar() resolve conforme `outcome`.
function fakePage(drivers, opts = {}) {
  const pend = {};
  drivers.forEach(d => { pend[d.rota] = d.clientes.map(c => ({ ...c })); });
  let open = null;
  const calls = [];
  const page = {
    calls,
    stopNow: false,
    lostOnce: opts.lostOnce || null,
    async evaluate(expr) {
      calls.push(expr);
      const ok = v => ({ ok: true, v });
      if (expr.startsWith('typeof window.__robo')) return true;
      if (expr.includes('__robo.parar')) { page.stopNow = true; return true; }
      if (expr.includes('__robo.preparar')) return ok(true);
      if (expr.includes('__robo.motoristas')) {
        return ok(drivers.map(d => ({ rota: d.rota, nome: d.nome, falhas: pend[d.rota].length })));
      }
      let m = expr.match(/__robo\.abrir\("([^"]+)"\)/);
      if (m) { open = m[1]; return ok({ rota: open, nome: drivers.find(d => d.rota === open).nome }); }
      m = expr.match(/__robo\.pendentes\((true|false)\)/);
      if (m) {
        const all = pend[open].map(c => ({ ...c, chave: c.parada + '|' + c.cliente, pulo: c.pulo || '' }));
        return ok(m[1] === 'true' ? all : all.filter(c => !c.pulo));
      }
      m = expr.match(/__robo\.tratar\("([^"]+)", (\{.*\})\)/);
      if (m) {
        const chave = m[1];
        if (page.lostOnce === chave) { page.lostOnce = null; throw new Error('Render frame was disposed'); }
        const list = pend[open];
        const c = list.find(x => x.parada + '|' + x.cliente === chave);
        const reg = { motorista: JSON.parse(m[2]).nome, rota: open, parada: c.parada, cliente: c.cliente, motivo: c.motivo || '', pacote: '9' };
        if (c.outcome === 'ok') { list.splice(list.indexOf(c), 1); return ok({ ...reg, status: 'ok', conferido: 'sim ✓' }); }
        if (c.outcome === 'pulado') return ok({ ...reg, status: 'pulado', detalhe: 'Este número não é WhatsApp', conferido: '-' });
        if (c.outcome === 'semcheck') return ok({ ...reg, status: 'ok', conferido: 'NÃO (ainda com !)' });
        return ok({ ...reg, status: 'erro', detalhe: 'Tempo esgotado esperando: botão Recortar', conferido: 'não' });
      }
      throw new Error('expr inesperada: ' + expr);
    }
  };
  return page;
}

function makeRunner(page, extra = {}) {
  const hist = [];
  const r = new IchatRunner({
    evaluate: (e, t) => page.evaluate(e, t),
    pageState: () => ({ robot: true, loggedIn: true }),
    history: { append: (e) => hist.push(e) },
    getConfig: () => ({ historyRetentionDays: 30 }),
    timing: { readyMs: 200, pollMs: 5, betweenMs: 0 },
    ...extra
  });
  return { r, hist };
}

const DRIVERS = () => [
  { rota: '100', nome: 'Ana', clientes: [
    { parada: '1', cliente: 'Joao', outcome: 'ok' },
    { parada: '2', cliente: 'Maria', outcome: 'pulado' },
    { parada: '3', cliente: 'Place X', pulo: 'Tipo Place' }
  ] },
  { rota: '200', nome: 'Bruno', clientes: [
    { parada: '7', cliente: 'Pedro', outcome: 'erro' },
    { parada: '8', cliente: 'Lia', outcome: 'semcheck' }
  ] },
  { rota: '300', nome: 'Sem Falha', clientes: [] }
];

test('tratar todos: conta, grava historico e nao repete cliente que falhou', async () => {
  const page = fakePage(DRIVERS());
  const { r, hist } = makeRunner(page);
  const st = await r.start('todos');
  assert.equal(st.running, false);
  assert.equal(st.driverTotal, 2); // motorista sem falha fica de fora
  assert.deepEqual(st.counts, { ok: 1, pulados: 1, problemas: 2 });
  assert.match(st.message, /^Concluído: 1 tratado/);
  assert.deepEqual(hist.map(h => [h.contact, h.status]), [
    ['Joao · parada 1', 'success'],
    ['Maria · parada 2', 'skipped'],
    ['Pedro · parada 7', 'failed'],
    ['Lia · parada 8', 'failed']
  ]);
  assert.match(hist[3].error, /card não virou ✓/);
  assert.ok(hist.every(h => h.rpa === 'insucessos-ichat'));
  // cada cliente tratado uma vez so
  assert.equal(page.calls.filter(c => c.includes('__robo.tratar')).length, 4);
});

test('simular: lista tudo (inclusive ignorados) e nao trata ninguem', async () => {
  const page = fakePage(DRIVERS());
  const { r, hist } = makeRunner(page);
  const st = await r.start('simular');
  assert.equal(page.calls.filter(c => c.includes('__robo.tratar')).length, 0);
  assert.equal(hist.length, 0);
  assert.equal(st.simulation.items.length, 5);
  assert.match(st.message, /4 serão tratados · 1 ignorados/);
});

test('testar 1: trata so o primeiro cliente', async () => {
  const page = fakePage(DRIVERS());
  const { r, hist } = makeRunner(page);
  const st = await r.start('um');
  assert.equal(hist.length, 1);
  assert.match(st.message, /Teste concluído/);
});

test('pagina recarregou no meio do cliente: marca para conferir e segue', async () => {
  const page = fakePage(DRIVERS(), { lostOnce: '1|Joao' });
  const { r, hist } = makeRunner(page);
  const st = await r.start('todos');
  assert.match(hist[0].error, /recarregou no meio/);
  assert.equal(hist[0].status, 'failed');
  // seguiu com os demais
  assert.ok(hist.some(h => h.contact.startsWith('Pedro')));
  assert.equal(st.running, false);
});

test('parar: termina depois do passo atual', async () => {
  const page = fakePage(DRIVERS());
  const { r, hist } = makeRunner(page);
  r.on('update', s => { if (s.counts.ok === 1 && !s.stopping && s.running) r.stop(); });
  const st = await r.start('todos');
  assert.equal(hist.length, 1);
  assert.match(st.message, /^Parado/);
  assert.equal(page.stopNow, true);
});

test('iChat sem login: avisa e nao comeca', async () => {
  const page = fakePage(DRIVERS());
  const { r } = makeRunner(page, { pageState: () => ({ robot: false, loggedIn: false }) });
  const st = await r.start('todos');
  assert.equal(st.messageLevel, 'error');
  assert.match(st.message, /não está logado/);
});

test('nao deixa iniciar duas vezes', async () => {
  const page = fakePage(DRIVERS());
  const { r } = makeRunner(page);
  const p = r.start('simular');
  await assert.rejects(r.start('todos'), /já está rodando/);
  await p;
});
