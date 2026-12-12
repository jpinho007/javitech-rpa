const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { buildIchatLoginScript } = require('../src/ichat/login');

// DOM minimo da tela "Entrar" do iChat.
function fakeDom({ logged = false, login = true, emailValue = '', passValue = '' } = {}) {
  class HTMLInputElement {}
  Object.defineProperty(HTMLInputElement.prototype, 'value', { set(v) { this._v = v; }, get() { return this._v; }, configurable: true });
  const mkInput = v => { const e = Object.create(HTMLInputElement.prototype); e._v = v; e.getClientRects = () => [1]; e.focus = () => {}; e.dispatchEvent = () => {}; return e; };
  const email = mkInput(emailValue), senha = mkInput(passValue);
  const btn = { innerText: 'Entrar nas conversas', disabled: false, clicks: 0, getClientRects: () => [1], click() { this.clicks++; } };
  const conta = { getClientRects: () => [1] };
  const document = {
    querySelectorAll: sel => {
      if (sel.includes('Conta e ajustes')) return logged ? [conta] : [];
      if (!login) return [];
      if (sel.includes('email')) return [email];
      if (sel.includes('password')) return [senha];
      if (sel === 'button') return [btn];
      return [];
    }
  };
  const timers = [];
  const ctx = { document, HTMLInputElement, Event: class {}, Array, Object, setTimeout: fn => timers.push(fn) };
  const flush = () => { while (timers.length) timers.shift()(); };
  return { ctx, email, senha, btn, flush };
}

const run = (d, ...args) => vm.runInNewContext(buildIchatLoginScript(...args), d.ctx);

test('tela de login vazia: preenche e-mail e senha e clica em Entrar', () => {
  const d = fakeDom();
  assert.equal(run(d, 'eu@empresa.com.br', 'se"nh\'a', true), 'filled');
  d.flush();
  assert.equal(d.email._v, 'eu@empresa.com.br');
  assert.equal(d.senha._v, 'se"nh\'a');
  assert.equal(d.btn.clicks, 1);
});

test('ja logado / sem permissao / campo digitado: nao mexe', () => {
  assert.equal(run(fakeDom({ logged: true }), 'u', 'p', true), 'logged');
  let d = fakeDom();
  assert.equal(run(d, 'u', 'p', false), 'login');
  assert.equal(d.email._v, '');
  d = fakeDom({ emailValue: 'digitado' });
  assert.equal(run(d, 'u', 'p', true), 'login');
  assert.equal(run(fakeDom({ login: false }), 'u', 'p', true), 'none');
});
