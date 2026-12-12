// Login automatico do iChat (tela "Entrar": E-mail, Senha, "Entrar nas conversas").
// Gera o JS que roda DENTRO da pagina do iChat e devolve:
//   'logged'  -> ja esta logado (tem o botao "Conta e ajustes")
//   'filled'  -> preencheu e-mail/senha e vai clicar em "Entrar nas conversas"
//   'login'   -> esta na tela de login mas nao preencheu (allowFill=false ou campo ja digitado)
//   'none'    -> nem uma coisa nem outra (carregando etc.)
// So preenche campo vazio, e o main so libera allowFill uma vez por tentativa
// (senha errada nunca e repetida).
function buildIchatLoginScript(user, pass, allowFill) {
  const a = JSON.stringify({ user: String(user || ''), pass: String(pass || ''), allow: !!allowFill });
  return `(function (a) {
  var vis = function (e) { return !!e && e.getClientRects().length > 0; };
  if (Array.prototype.some.call(document.querySelectorAll('button[title="Conta e ajustes"]'), vis)) return 'logged';
  var email = Array.prototype.filter.call(document.querySelectorAll('input[type="email"], input[autocomplete="username"]'), vis)[0];
  var senha = Array.prototype.filter.call(document.querySelectorAll('input[type="password"]'), vis)[0];
  if (!email || !senha) return 'none';
  if (!a.allow || !a.user || !a.pass || email.value || senha.value) return 'login';
  var setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  var setVal = function (el, v) {
    el.focus();
    setter.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  setVal(email, a.user);
  setVal(senha, a.pass);
  // o botao so habilita depois que os campos tem valor: tenta por ate ~4s
  var tries = 0;
  var tick = function () {
    var btn = Array.prototype.filter.call(document.querySelectorAll('button'), function (b) {
      return vis(b) && (b.innerText || '').trim() === 'Entrar nas conversas';
    })[0];
    if (btn && !btn.disabled) { btn.click(); return; }
    if (++tries < 20) setTimeout(tick, 200);
  };
  setTimeout(tick, 200);
  return 'filled';
})(${a})`;
}

module.exports = { buildIchatLoginScript };
