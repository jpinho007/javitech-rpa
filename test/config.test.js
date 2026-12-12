// config.json guarda so o que difere do padrao e limpa chaves antigas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'javitech-config-'));
const file = path.join(tmp, 'config.json');
process.env.JAVITECH_CONFIG_PATH = file;

const config = require('../src/config');
const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('salva so o que mudou; padrao nao fica gravado', () => {
  config.__save({ delayBetweenMessagesMs: 3000, ichat: { grupo: 'Grupo X' }, whatsapp: { driverPhones: [] } });
  assert.deepEqual(read(), { ichat: { grupo: 'Grupo X' } });
  const c = config.__load();
  assert.equal(c.delayBetweenMessagesMs, 3000);
  assert.equal(c.ichat.grupo, 'Grupo X');
  // Voltou ao padrao: some do arquivo.
  config.__save({ ichat: { grupo: 'CGB - Eco Express - SMR1' } });
  assert.deepEqual(read(), {});
});

test('zero e um valor valido (nao volta pro padrao)', () => {
  config.__save({ delayBetweenMessagesMs: 0 });
  assert.equal(config.__load().delayBetweenMessagesMs, 0);
});

test('config de versao antiga: tira modo navegador, ML separado e contato fixo, mantem o resto', () => {
  fs.writeFileSync(file, JSON.stringify({
    ml: { monitoringUrl: 'https://envios.adminml.com/logistics/monitoring-distribution?site=MLB', useExternalBrowser: true },
    whatsapp: { url: 'https://web.whatsapp.com', mode: 'web', contactName: 'MEU OI', sendDirectToDriver: true, driverPhones: [{ name: 'A', phone: '5561999998888' }] },
    historyRetentionDays: 30
  }));
  const c = config.__load();
  assert.equal(c.whatsapp.mode, undefined);
  assert.equal(c.whatsapp.contactName, undefined);
  assert.equal(c.whatsapp.sendDirectToDriver, undefined);
  assert.equal(c.ml.useExternalBrowser, undefined);
  config.__save({ historyRetentionDays: 15 });
  assert.deepEqual(read(), {
    whatsapp: { driverPhones: [{ name: 'A', phone: '5561999998888' }] },
    historyRetentionDays: 15
  });
});
