const test = require('node:test');
const assert = require('node:assert/strict');
const { sendBatch } = require('../src/send-batch');

const noSleep = () => Promise.resolve();

test('conta sucesso e falha e reporta progresso na ordem', async () => {
  const events = [];
  const res = await sendBatch(['a', 'b', 'c'], {
    sleep: noSleep,
    sendOne: async item => { if (item === 'b') throw new Error('falhou b'); },
    onProgress: e => events.push(`${e.index}:${e.item}:${e.status}${e.error ? ':' + e.error : ''}`)
  });
  assert.deepEqual(res, { ok: 2, fail: 1, total: 3, aborted: false });
  assert.deepEqual(events, [
    '1:a:sending', '1:a:success',
    '2:b:sending', '2:b:failed:falhou b',
    '3:c:sending', '3:c:success'
  ]);
});

test('espera o delay entre mensagens, mas nao depois da ultima', async () => {
  const sleeps = [];
  await sendBatch([1, 2, 3], {
    delayMs: 500,
    sleep: ms => { sleeps.push(ms); return Promise.resolve(); },
    sendOne: async () => {}
  });
  assert.deepEqual(sleeps, [500, 500]);
});

test('abort para depois do item em andamento', async () => {
  let aborted = false;
  const sent = [];
  const res = await sendBatch([1, 2, 3, 4], {
    sleep: noSleep,
    shouldAbort: () => aborted,
    sendOne: async item => { sent.push(item); if (item === 2) aborted = true; }
  });
  assert.deepEqual(sent, [1, 2]);
  assert.equal(res.ok, 2);
  assert.equal(res.aborted, true);
});

test('lista vazia', async () => {
  const res = await sendBatch([], { sendOne: async () => {} });
  assert.deepEqual(res, { ok: 0, fail: 0, total: 0, aborted: false });
});
