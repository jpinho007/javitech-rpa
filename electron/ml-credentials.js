// Usuario e senha do Logistics (login Okta do painel de envios do ML).
// Arquivo: userData/ml-credentials.json (senha criptografada, ver credentials.js).
module.exports = require('./credentials').createStore('ml-credentials.json');
