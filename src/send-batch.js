// Laco de envio comum as RPAs: manda um item por vez, conta sucesso/falha,
// respeita o abort e espera um delay entre mensagens.
//
// O envio de cada item (e qualquer retry) fica com quem chama, em sendOne.
// onProgress recebe {index, total, item, status: 'sending'|'success'|'failed', error?}.

const defaultSleep = ms => new Promise(r => setTimeout(r, ms));

async function sendBatch(items, opts) {
  const {
    sendOne,
    onProgress = () => {},
    shouldAbort = () => false,
    delayMs = 0,
    sleep = defaultSleep
  } = opts || {};

  const total = items.length;
  let ok = 0, fail = 0, aborted = false;

  for (let i = 0; i < total; i++) {
    if (shouldAbort()) { aborted = true; break; }
    const item = items[i];
    onProgress({ index: i + 1, total, item, status: 'sending' });
    try {
      await sendOne(item, i);
      ok++;
      onProgress({ index: i + 1, total, item, status: 'success' });
    } catch (e) {
      fail++;
      onProgress({ index: i + 1, total, item, status: 'failed', error: (e && e.message) || String(e) });
    }
    if (i < total - 1 && delayMs > 0 && !shouldAbort()) await sleep(delayMs);
  }
  if (!aborted && shouldAbort() && ok + fail < total) aborted = true;

  return { ok, fail, total, aborted };
}

module.exports = { sendBatch };
