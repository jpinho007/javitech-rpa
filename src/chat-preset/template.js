// "Grupo A; MEU OI; 61999998888 ;  ;" -> ['Grupo A', 'MEU OI', '61999998888']
function splitTargets(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(';');
  return list.map(t => String(t).trim()).filter(Boolean);
}

// Substitui {nome} (qualquer caixa) pelo nome informado.
function fillTemplate(text, name) {
  return String(text || '').replace(/{nome}/gi, name || '');
}

module.exports = { splitTargets, fillTemplate };
