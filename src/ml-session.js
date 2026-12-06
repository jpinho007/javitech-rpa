// Descobre, pela URL da aba do Mercado Livre, se o usuario ja esta logado.
// Logado = esta dentro do painel de envios (envios.adminml.com/logistics...).
// Enquanto estiver na tela de login (auth-meli / Okta) ou carregando, nao.
function isMlLoggedInUrl(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (_) { return false; }
  return u.protocol === 'https:'
    && /(^|\.)envios\.adminml\.com$/i.test(u.hostname)
    && /^\/logistics(\/|$)/i.test(u.pathname);
}

// Tela de login do painel de envios: Okta do ML (auth-meli.adminml.com)
// ou um dominio okta.com. So nessas paginas o app preenche usuario/senha.
function isMlLoginUrl(url) {
  let u;
  try { u = new URL(String(url || '')); } catch (_) { return false; }
  return u.protocol === 'https:'
    && /^(auth-meli\.adminml\.com|[a-z0-9-]+\.okta\.com)$/i.test(u.hostname);
}

// JS que roda DENTRO da tela de login e preenche o que estiver visivel:
// - campo de usuario ("Username", name=identifier) se allow.user;
// - campo de senha (type=password) se allow.pass.
// So mexe em campo vazio e so clica no botao de envio do proprio formulario.
// Nunca toca na verificacao em duas etapas (codigo/aprovacao no celular):
// esses campos nao sao type=password nem identifier.
// Devolve a lista do que preencheu, ex: ['user'] ou ['pass'] ou [].
function buildAutofillScript(user, pass, allow) {
  const args = JSON.stringify({
    user: String(user || ''),
    pass: String(pass || ''),
    allowUser: !!(allow && allow.user),
    allowPass: !!(allow && allow.pass)
  });
  return `(function (a) {
  var vis = function (e) { return !!e && e.getClientRects().length > 0 && !e.disabled && !e.readOnly; };
  var first = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)).filter(vis)[0] || null; };
  var setVal = function (el, v) {
    var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  var done = [], form = null;
  var idEl = first('input[name="identifier"], input[name="username"], input#okta-signin-username');
  var pwEl = first('input[type="password"]');
  if (idEl && a.allowUser && a.user && !idEl.value) { setVal(idEl, a.user); done.push('user'); form = idEl.form; }
  if (pwEl && a.allowPass && a.pass && !pwEl.value) { setVal(pwEl, a.pass); done.push('pass'); form = pwEl.form || form; }
  if (done.length && form) {
    setTimeout(function () {
      var btn = form.querySelector('input[type="submit"], button[type="submit"]');
      if (btn && vis(btn)) btn.click();
      else if (form.requestSubmit) form.requestSubmit();
    }, 400);
  }
  return done;
})(${args})`;
}

module.exports = { isMlLoggedInUrl, isMlLoginUrl, buildAutofillScript };
