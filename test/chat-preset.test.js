const test = require('node:test');
const assert = require('node:assert/strict');
const { splitTargets, fillTemplate } = require('../src/chat-preset/template');

test('splitTargets separa por ";" e ignora vazios', () => {
  assert.deepEqual(
    splitTargets('Grupo de Logística; MEU OI; 5511999999999 ;  ;'),
    ['Grupo de Logística', 'MEU OI', '5511999999999']
  );
  assert.deepEqual(splitTargets(['  a ', '', 'b']), ['a', 'b']);
  assert.deepEqual(splitTargets(''), []);
  assert.deepEqual(splitTargets(undefined), []);
});

test('fillTemplate troca todas as ocorrencias de {nome}, qualquer caixa', () => {
  assert.equal(
    fillTemplate('Olá {nome}, tudo bem? {NOME}, segue a mensagem.', 'Jardel'),
    'Olá Jardel, tudo bem? Jardel, segue a mensagem.'
  );
  assert.equal(fillTemplate('Oi {nome}!', ''), 'Oi !');
  assert.equal(fillTemplate('Sem variavel', 'X'), 'Sem variavel');
});
