const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { isMlLoginUrl, buildAutofillScript } = require('../src/ml-session');

test('tela de login: auth-meli e okta (https)', () => {
  assert.equal(isMlLoginUrl('https://auth-meli.adminml.com/oauth2/v1/authorize?client_id=x'), true);
  assert.equal(isMlLoginUrl('https://meli.okta.com/signin'), true);
  assert.equal(isMlLoginUrl('http://auth-meli.adminml.com/'), false);
  assert.equal(isMlLoginUrl('https://envios.adminml.com/logistics'), false);
  assert.equal(isMlLoginUrl('https://auth-meli.adminml.com.evil.com/'), false);
  assert.equal(isMlLoginUrl('https://evil.com/meli.okta.com'), false);
  assert.equal(isMlLoginUrl(''), false);
});

// DOM minimo pra rodar o script gerado.
function fakeDom({ withUser, withPass, userValue = '', passValue = '' }) {
  const calls = { submit: 0 };
  const btn = { getClientRects: () => [1], click: () => { calls.submit++; } };
  const form = { querySelector: () => btn };
  const mk = (value) => ({ value, form, disabled: false, readOnly: false, getClientRects: () => [1], focus() {}, dispatchEvent() {} });
  const idEl = withUser ? mk(userValue) : null;
  const pwEl = withPass ? mk(passValue) : null;
  class HTMLInputElement {}
  Object.defineProperty(HTMLInputElement.prototype, 'value', { set(v) { this._v = v; }, get() { return this._v; }, configurable: true });
  [idEl, pwEl].forEach(e => { if (e) Object.setPrototypeOf(e, HTMLInputElement.prototype), e._v = e.value; });
  const document = {
    querySelectorAll: sel => (/password/.test(sel) ? [pwEl] : [idEl]).filter(Boolean)
  };
  const timers = [];
  const ctx = { document, HTMLInputElement, Event: class { constructor(t) { this.type = t; } }, setTimeout: fn => timers.push(fn), Array, Object };
  return { ctx, idEl, pwEl, calls, flush: () => timers.forEach(f => f()) };
}

test('etapa do usuario: preenche so o usuario e clica Proximo', () => {
  const d = fakeDom({ withUser: true });
  const r = vm.runInNewContext(buildAutofillScript('joao.silva', 's3nh"a', { user: true, pass: true }), d.ctx);
  d.flush();
  assert.deepEqual([...r], ['user']);
  assert.equal(d.idEl._v, 'joao.silva');
  assert.equal(d.calls.submit, 1);
});

test('etapa da senha (depois das 2 etapas): preenche a senha com aspas', () => {
  const d = fakeDom({ withPass: true });
  const r = vm.runInNewContext(buildAutofillScript('joao', 'a"b\'c\d</script>', { user: false, pass: true }), d.ctx);
  d.flush();
  assert.deepEqual([...r], ['pass']);
  assert.equal(d.pwEl._v, 'a"b\'c\d</script>');
  assert.equal(d.calls.submit, 1);
});

test('nao repete: senha ja tentada, campo com texto ou tela sem campos', () => {
  let d = fakeDom({ withPass: true });
  assert.deepEqual([...vm.runInNewContext(buildAutofillScript('u', 'p', { user: true, pass: false }), d.ctx)], []);
  d = fakeDom({ withUser: true, userValue: 'digitado' });
  assert.deepEqual([...vm.runInNewContext(buildAutofillScript('u', 'p', { user: true, pass: true }), d.ctx)], []);
  d = fakeDom({});
  assert.deepEqual([...vm.runInNewContext(buildAutofillScript('u', 'p', { user: true, pass: true }), d.ctx)], []);
  assert.equal(d.calls.submit, 0);
});
