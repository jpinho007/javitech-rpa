// Funcoes puras pra interpretar destinos de mensagem e telefones.
// Usadas pelo modo "conexao direta" (Baileys), onde o envio eh por
// numero/JID e nao pelo nome que aparece na tela do WhatsApp Web.

// Normaliza um telefone pro formato internacional so com digitos.
// Numeros brasileiros sem DDI (10 ou 11 digitos, com DDD) ganham o 55.
//   "(61) 99999-8888"   -> "5561999998888"
//   "+55 61 99999-8888" -> "5561999998888"
//   "061999998888"      -> "5561999998888"
// Retorna null se nao parecer um telefone valido.
function normalizePhone(raw) {
  let d = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (!d) return null;
  d = d.replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  if (d.length < 12 || d.length > 15) return null;
  return d;
}

// "MEU OI" -> nome; "61 99999-8888" -> telefone; "123@g.us" -> JID cru.
function parseTarget(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return null;
  if (/^[\w.:-]+@(s\.whatsapp\.net|g\.us|lid)$/i.test(s)) return { kind: 'jid', jid: s };
  if (/^[\d\s()+\-.]+$/.test(s)) {
    const phone = normalizePhone(s);
    if (phone) return { kind: 'phone', phone };
  }
  return { kind: 'name', name: s };
}

// Comparacao de nomes tolerante a acentos, caixa e espacos extras.
// "JOSÉ  da Silva" e "jose da silva" sao iguais.
function normalizeName(name) {
  return String(name == null ? '' : name)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

// Le o texto "Nome do motorista; telefone" (um por linha). Aceita ";", "="
// ou TAB como separador. Linhas vazias e comecando com # sao ignoradas.
function parseDriverPhones(text) {
  const entries = [];
  const errors = [];
  const lines = String(text || '').split(/\r?\n/);
  lines.forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const m = t.match(/^(.+?)\s*[;=\t]\s*([^;=\t]+)$/);
    if (!m) { errors.push(`Linha ${i + 1}: use "Nome; telefone"`); return; }
    const name = m[1].trim();
    const phone = normalizePhone(m[2]);
    if (!phone) { errors.push(`Linha ${i + 1}: telefone inválido "${m[2].trim()}"`); return; }
    entries.push({ name, phone });
  });
  return { entries, errors };
}

function formatDriverPhones(entries) {
  return (entries || []).map(e => `${e.name}; ${e.phone}`).join('\n');
}

function findDriverPhone(entries, driverName) {
  const target = normalizeName(driverName);
  if (!target) return null;
  const hit = (entries || []).find(e => normalizeName(e.name) === target);
  return hit ? hit.phone : null;
}

module.exports = {
  normalizePhone,
  parseTarget,
  normalizeName,
  parseDriverPhones,
  formatDriverPhones,
  findDriverPhone
};
