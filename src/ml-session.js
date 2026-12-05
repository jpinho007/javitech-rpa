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

module.exports = { isMlLoggedInUrl };
