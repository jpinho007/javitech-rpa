// Usuario e senha do Logistics (login Okta do painel de envios do ML).
// A senha fica criptografada com o safeStorage do Electron (no Windows usa a
// DPAPI: so o mesmo usuario do Windows, nesta maquina, consegue abrir).
// Arquivo: userData/ml-credentials.json - nunca vai pro config.json nem pro git.

const { safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

let file = null;

function setDir(dir) { file = path.join(dir, 'ml-credentials.json'); }

function available() {
  try { return safeStorage.isEncryptionAvailable(); } catch (_) { return false; }
}

function readRaw() {
  if (!file || !fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return null; }
}

// { user, pass } ou null. Se a senha nao abrir (ex.: outro usuario do
// Windows), trata como "sem credenciais".
function load() {
  const raw = readRaw();
  if (!raw || !raw.user || !raw.pass || !available()) return null;
  try {
    const pass = safeStorage.decryptString(Buffer.from(raw.pass, 'base64'));
    return pass ? { user: raw.user, pass } : null;
  } catch (_) { return null; }
}

// O que a tela pode saber: so o usuario e se tem senha salva.
function info() {
  const raw = readRaw();
  return { available: available(), user: (raw && raw.user) || '', hasPassword: !!(raw && raw.pass) };
}

// pass vazio = mantem a senha ja salva (a tela nunca recebe a senha de volta).
function save(user, pass) {
  if (!available()) throw new Error('Criptografia do Windows indisponível; não é seguro salvar a senha.');
  user = String(user || '').trim();
  if (!user) throw new Error('Informe o usuário.');
  const old = readRaw();
  let encPass;
  if (pass) encPass = safeStorage.encryptString(String(pass)).toString('base64');
  else if (old && old.user && old.pass) encPass = old.pass;
  else throw new Error('Informe a senha.');
  fs.writeFileSync(file, JSON.stringify({ user, pass: encPass }), 'utf8');
  return info();
}

function clear() {
  if (file && fs.existsSync(file)) fs.unlinkSync(file);
  return info();
}

module.exports = { setDir, load, info, save, clear };
