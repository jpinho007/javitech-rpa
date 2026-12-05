// Testa o buildPreview da "Enviar Prioridades" nos tres jeitos de escolher
// o destino. Usa um config.json temporario (nao mexe no do projeto).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'javitech-preview-'));
process.env.JAVITECH_CONFIG_PATH = path.join(tmp, 'config.json');
process.env.JAVITECH_USERDATA = tmp;

const config = require('../src/config');
const { PriorityRunner } = require('../src/runner');
const { countStops } = require('../src/message');

const emptyData = { sacas: [], places: [], coletaBuyers: [], comerciais: [], residenciais: [] };
const results = [
  { id: '1', driver: 'JOSÉ DA SILVA', skip: false, data: { ...emptyData, sacas: ['E-1'] } },
  { id: '2', driver: 'Maria Souza', skip: false, data: { ...emptyData, places: ['E-2'] } },
  { id: '3', driver: 'Sem Paradas', skip: false, data: emptyData },
  { id: '4', driver: 'Com Erro', skip: true, data: null }
];

function preview(whatsapp) {
  config.__save({ whatsapp });
  config.__reload();
  const r = new PriorityRunner();
  r.results = results;
  r.getContacts = () => [{ name: 'Maria Souza', phone: '5561977776666' }];
  return r.buildPreview();
}

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('countStops', () => {
  assert.equal(countStops(null), 0);
  assert.equal(countStops(emptyData), 0);
  assert.equal(countStops({ sacas: [1], residenciais: [1, 2] }), 3);
});

test('contato fixo: todas pro mesmo destino, pula rotas vazias e com erro', () => {
  const list = preview({ mode: 'baileys', sendDirectToDriver: false, contactName: '61999998888' });
  assert.deepEqual(list.map(x => x.id), ['1', '2']);
  assert.ok(list.every(x => x.contact === '61999998888' && !x.missingPhone));
});

test('direto pelo navegador: busca pelo nome completo titulizado', () => {
  const list = preview({ mode: 'web', sendDirectToDriver: true });
  assert.deepEqual(list.map(x => x.contact), ['José da Silva', 'Maria Souza']);
});

test('direto pela conexao direta: cadastro primeiro, depois contatos do WhatsApp', () => {
  const list = preview({
    mode: 'baileys',
    sendDirectToDriver: true,
    driverPhones: [{ name: 'Jose da Silva', phone: '5561999998888' }]
  });
  assert.equal(list[0].contact, '5561999998888');
  assert.equal(list[0].missingPhone, false);
  assert.equal(list[0].contactSource, 'cadastro');
  assert.equal(list[1].contact, '5561977776666');
  assert.equal(list[1].contactSource, 'contatos-novo');
  assert.equal(list[1].missingPhone, false);

  // Achado nos contatos -> foi cadastrado automaticamente
  const saved = config.__load().whatsapp.driverPhones;
  assert.deepEqual(saved, [
    { name: 'Jose da Silva', phone: '5561999998888' },
    { name: 'Maria Souza', phone: '5561977776666' }
  ]);

  // Na proxima vez ja vem do cadastro
  const again = preview({ mode: 'baileys', sendDirectToDriver: true });
  assert.equal(again[1].contactSource, 'cadastro');
});

test('conexao direta: sem cadastro e sem contato fica marcado com motivo', () => {
  const list = preview({ mode: 'baileys', sendDirectToDriver: true, driverPhones: [] });
  assert.equal(list[0].missingPhone, true);
  assert.match(list[0].missingReason, /sem telefone/);
});

test('retryFailed reenvia so as falhas e busca o telefone de novo', async () => {
  config.__save({ whatsapp: { mode: 'baileys', sendDirectToDriver: true, driverPhones: [] } });
  config.__reload();
  const r = new PriorityRunner();
  r.getContacts = () => [{ name: 'Pedro Alves', phone: '5561955554444' }];
  r.failed = [
    { id: '7', driver: 'Pedro Alves', contact: null, sendDirect: true, missingPhone: true, message: 'x' },
    { id: '8', driver: 'Sem Contato', contact: null, sendDirect: true, missingPhone: true, message: 'y' }
  ];
  let sent = null;
  r.runSend = async function () { sent = this.toSend; return { ok: 0, fail: 0, total: sent.length }; };
  await r.retryFailed();
  assert.equal(sent.length, 2);
  assert.equal(sent[0].contact, '5561955554444');
  assert.equal(sent[0].missingPhone, false);
  assert.equal(sent[1].contact, null);
  assert.match(sent[1].missingReason, /sem telefone/);
});

test('preview traz o numero de paradas de cada rota', () => {
  const list = preview({ mode: 'baileys', sendDirectToDriver: false, contactName: 'X' });
  assert.deepEqual(list.map(x => x.stops), [1, 1]);
});

test('runSend com ids envia so as rotas marcadas', async () => {
  config.__save({ delayBetweenMessagesMs: 0, whatsapp: { mode: 'baileys' } });
  config.__reload();
  const r = new PriorityRunner();
  // Sem telefone: falha na hora, sem tentar conectar no WhatsApp.
  r.toSend = ['1', '2', '3'].map(id => ({ id, driver: 'M' + id, contact: null, message: 'x' }));
  const seen = [];
  r.on('send-progress', e => { if (e.status !== 'sending') seen.push(e.route.id); });
  const res = await r.runSend({ ids: ['1', '3'] });
  assert.equal(res.total, 2);
  assert.deepEqual(seen, ['1', '3']);
  assert.deepEqual(r.failed.map(x => x.id), ['1', '3']);
});

test('retryFailed sem falhas nao envia nada', async () => {
  const r = new PriorityRunner();
  assert.deepEqual(await r.retryFailed(), { ok: 0, fail: 0, total: 0, aborted: false });
});
