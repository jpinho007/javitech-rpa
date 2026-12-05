const test = require('node:test');
const assert = require('node:assert/strict');
const { isMlLoggedInUrl } = require('../src/ml-session');

test('logado: dentro do painel de envios', () => {
  assert.equal(isMlLoggedInUrl('https://envios.adminml.com/logistics/monitoring-distribution?site=MLB'), true);
  assert.equal(isMlLoggedInUrl('https://envios.adminml.com/logistics/monitoring-distribution/detail/123?site=MLB'), true);
});

test('nao logado: tela de login, Okta, vazio ou outro site', () => {
  assert.equal(isMlLoggedInUrl('https://auth-meli.adminml.com/login?x=1'), false);
  assert.equal(isMlLoggedInUrl('https://meli.okta.com/app/xyz'), false);
  assert.equal(isMlLoggedInUrl(''), false);
  assert.equal(isMlLoggedInUrl('about:blank'), false);
  assert.equal(isMlLoggedInUrl('https://envios.adminml.com.evil.com/logistics'), false);
  assert.equal(isMlLoggedInUrl('http://envios.adminml.com/logistics'), false);
});
