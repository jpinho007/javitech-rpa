const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizePhone, parseTarget, normalizeName,
  parseDriverPhones, formatDriverPhones, findDriverPhone
} = require('../src/wa/targets');

test('normalizePhone: formatos brasileiros comuns', () => {
  assert.equal(normalizePhone('(61) 99999-8888'), '5561999998888');
  assert.equal(normalizePhone('+55 61 99999-8888'), '5561999998888');
  assert.equal(normalizePhone('061999998888'), '5561999998888');
  assert.equal(normalizePhone('6133334444'), '556133334444'); // fixo, 10 digitos
  assert.equal(normalizePhone('5561999998888'), '5561999998888');
});

test('normalizePhone: invalidos viram null', () => {
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone(null), null);
  assert.equal(normalizePhone('12345'), null);
  assert.equal(normalizePhone('abc'), null);
});

test('parseTarget: telefone, nome de grupo e JID', () => {
  assert.deepEqual(parseTarget('61 99999-8888'), { kind: 'phone', phone: '5561999998888' });
  assert.deepEqual(parseTarget('  Grupo de Logística '), { kind: 'name', name: 'Grupo de Logística' });
  assert.deepEqual(parseTarget('MEU OI'), { kind: 'name', name: 'MEU OI' });
  assert.deepEqual(parseTarget('120363000000000000@g.us'), { kind: 'jid', jid: '120363000000000000@g.us' });
  assert.equal(parseTarget('   '), null);
  // numero curto demais nao vira telefone: fica como nome (e vai falhar com msg clara)
  assert.equal(parseTarget('1234').kind, 'name');
});

test('normalizeName ignora acento, caixa e espacos', () => {
  assert.equal(normalizeName('  JOSÉ   da  Silva '), 'jose da silva');
  assert.equal(normalizeName('João'), normalizeName('joao'));
});

test('parseDriverPhones: separadores ; = e TAB, comentarios e erros', () => {
  const { entries, errors } = parseDriverPhones([
    '# comentario',
    'João da Silva; (61) 99999-8888',
    '',
    'Maria Oliveira = 61988887777',
    'Pedro\t+55 61 97777-6666',
    'Sem separador 61999998888',
    'Carlos; 123'
  ].join('\n'));
  assert.deepEqual(entries, [
    { name: 'João da Silva', phone: '5561999998888' },
    { name: 'Maria Oliveira', phone: '5561988887777' },
    { name: 'Pedro', phone: '5561977776666' }
  ]);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /Linha 6/);
  assert.match(errors[1], /Linha 7.*inválido/);
});

test('formatDriverPhones + parseDriverPhones fazem ida e volta', () => {
  const entries = [{ name: 'Ana Souza', phone: '5561999998888' }];
  assert.deepEqual(parseDriverPhones(formatDriverPhones(entries)).entries, entries);
});

test('findDriverPhone casa nome do ML com cadastro (sem acento/caixa)', () => {
  const entries = [{ name: 'José da Silva', phone: '5561999998888' }];
  assert.equal(findDriverPhone(entries, 'JOSE DA SILVA'), '5561999998888');
  assert.equal(findDriverPhone(entries, 'José'), null); // nome parcial nao casa
  assert.equal(findDriverPhone(entries, ''), null);
  assert.equal(findDriverPhone(undefined, 'José da Silva'), null);
});

const { phoneFromJid, matchContactByName, resolveDriverPhone } = require('../src/wa/targets');

test('phoneFromJid so aceita JID de telefone', () => {
  assert.equal(phoneFromJid('5561999998888@s.whatsapp.net'), '5561999998888');
  assert.equal(phoneFromJid('5561999998888:12@s.whatsapp.net'), '5561999998888');
  assert.equal(phoneFromJid('120363000000000000@g.us'), null);
  assert.equal(phoneFromJid('123456789@lid'), null);
  assert.equal(phoneFromJid(undefined), null);
});

test('matchContactByName: unico, ambiguo e inexistente', () => {
  const contacts = [
    { name: 'José da Silva', phone: '5561999998888' },
    { name: 'Lucas Lima', phone: '5561911111111' },
    { name: 'lucas lima', phone: '5561922222222' },
    { name: 'Ana', phone: '5561933333333' },
    { name: 'ANA', phone: '5561933333333' } // mesmo numero duplicado nao e ambiguo
  ];
  assert.deepEqual(matchContactByName(contacts, 'JOSE DA SILVA'), { phone: '5561999998888' });
  assert.deepEqual(matchContactByName(contacts, 'Lucas Lima'), { ambiguous: 2 });
  assert.deepEqual(matchContactByName(contacts, 'Ana'), { phone: '5561933333333' });
  assert.equal(matchContactByName(contacts, 'José'), null);
});

test('resolveDriverPhone: cadastro tem prioridade sobre contatos', () => {
  const drivers = [{ name: 'José da Silva', phone: '5561900000000' }];
  const contacts = [
    { name: 'José da Silva', phone: '5561999998888' },
    { name: 'Maria Souza', phone: '5561977776666' }
  ];
  assert.deepEqual(resolveDriverPhone(drivers, contacts, 'JOSÉ DA SILVA'), { phone: '5561900000000', source: 'cadastro' });
  assert.deepEqual(resolveDriverPhone(drivers, contacts, 'maria souza'), { phone: '5561977776666', source: 'contatos' });
  const miss = resolveDriverPhone(drivers, contacts, 'Pedro');
  assert.equal(miss.phone, null);
  assert.match(miss.reason, /sem telefone/);
});

const { mergeDrivers } = require('../src/wa/targets');

test('mergeDrivers substitui pelo nome e ordena', () => {
  const out = mergeDrivers(
    [{ name: 'Maria Souza', phone: '1' }, { name: 'José', phone: '2' }],
    [{ name: 'MARIA SOUZA', phone: '3' }, { name: 'Ana', phone: '4' }]
  );
  assert.deepEqual(out, [
    { name: 'Ana', phone: '4' },
    { name: 'José', phone: '2' },
    { name: 'MARIA SOUZA', phone: '3' }
  ]);
});
