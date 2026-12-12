// ==UserScript==
// @name         iChat - Robô de Insucessos (EcoExpress)
// @namespace    ichatauto
// @version      1.4
// @description  Trata automaticamente os insucessos (!) de todos os motoristas: Enviar ao Comprador -> Print -> grupo CGB.
// @match        https://ichat.impactasistemas.com.br/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  if (window.__roboInsucessos) return;
  window.__roboInsucessos = true;

  // ===================== CONFIG =====================
  // Grupo que recebe o print. No Javitech RPA vem da tela Configurações (window.__roboConfig).
  const GRUPO_PADRAO = 'CGB - Eco Express - SMR1';
  const grupo = () => ((window.__roboConfig && window.__roboConfig.grupo) || GRUPO_PADRAO).trim();
  // Dentro do Javitech RPA o painel e o relatorio ficam no app: aqui so os
  // passos (window.__robo). No Tampermonkey, continua com o painel flutuante.
  const NO_APP = !!(window.__roboConfig && window.__roboConfig.app);
  const LOG_KEY = 'robo_insucessos_log_v1';
  // Motivos que NÃO recebem mensagem (o robô pula). Basta o começo do texto, sem diferença de maiúsculas/acentos.
  const MOTIVOS_IGNORADOS = ['Faltando', 'Endereço Não Visitado'];
  // Tipos de endereço que NÃO recebem mensagem (ícone do card / campo "Tipo" do modal)
  const TIPOS_IGNORADOS = ['Place'];
  const T = { curto: 8000, medio: 15000, longo: 40000 }; // timeouts (ms)

  // ===================== ESTADO =====================
  let rodando = false;
  let pararPedido = false;
  class Parado extends Error {}
  class Pular extends Error {} // caso que não deve receber mensagem (não é erro)

  // ===================== UTIL =====================
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const vis = e => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const txt = e => (e && e.innerText || '').trim();
  const checar = () => { if (pararPedido) throw new Parado('Parado pelo usuário'); };

  async function esperar(fn, timeout, oque) {
    const fim = Date.now() + timeout;
    while (Date.now() < fim) {
      checar();
      const r = fn();
      if (r) return r;
      await sleep(250);
    }
    throw new Error('Tempo esgotado esperando: ' + oque);
  }

  function overlays() {
    return [...document.querySelectorAll('div')].filter(d =>
      /\bfixed\b/.test(d.className) && /\binset-0\b/.test(d.className) && vis(d) && !d.closest('#robo-painel'));
  }
  function topo() {
    return overlays().sort((a, b) => (parseInt(getComputedStyle(a).zIndex) || 0) - (parseInt(getComputedStyle(b).zIndex) || 0)).pop() || null;
  }
  const btnsTopo = () => { const t = topo(); return t ? [...t.querySelectorAll('button, [role="button"]')].filter(vis) : []; };
  const btnTexto = (s) => btnsTopo().find(b => txt(b) === s);
  const btnComeca = (s) => btnsTopo().find(b => txt(b).startsWith(s));
  // ⋮ do CABEÇALHO da conversa. Cada mensagem também tem um botão title="Menu", mas com classe "absolute" (fica colado no balão).
  const btnMenuCabecalho = () => btnsTopo().find(b => b.title === 'Menu' && !/\babsolute\b/.test(b.className));
  const btnTitulo = (s) => btnsTopo().filter(b => b.title === s).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];

  async function clicar(el) {
    checar();
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const old = el.style.outline;
    el.style.outline = '3px solid #f59e0b';
    await sleep(250);
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', o));
    el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', o));
    el.dispatchEvent(new MouseEvent('mouseup', o));
    el.dispatchEvent(new MouseEvent('click', o));
    el.style.outline = old;
  }

  // O painel lateral "Rota do motorista" fecha junto com o Esc — reabre se precisar
  const painelRotaAberto = () => [...document.querySelectorAll('h3')].some(h => vis(h) && /rota do motorista/i.test(h.textContent));
  async function garantirPainelRota() {
    if (painelRotaAberto()) return;
    const cab = [...document.querySelectorAll('div[title="Ver dados do contato"], button[title="Ver dados do contato"]')]
      .find(e => vis(e) && !e.closest('div.fixed') && !e.closest('#robo-painel'));
    if (!cab) throw new Error('Não achei o cabeçalho da conversa para abrir a rota');
    await clicar(cab);
    await esperar(painelRotaAberto, T.curto, 'painel "Rota do motorista"');
    await sleep(800);
  }

  async function fecharTudo() {
    // 1º tenta o botão "Fechar" da janela de cima (não mexe no painel lateral)
    for (let i = 0; i < 3 && overlays().length; i++) {
      const f = btnTexto('Fechar');
      if (!f) break;
      await clicar(f); await sleep(700);
    }
    for (let i = 0; i < 6 && overlays().length; i++) {
      const alvo = document.activeElement || document.body;
      alvo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
      await sleep(600);
      if (overlays().length && i >= 2) {
        const ov = topo();
        const r = ov.getBoundingClientRect();
        const o = { bubbles: true, cancelable: true, view: window, clientX: r.x + 5, clientY: r.y + r.height - 5 };
        ov.dispatchEvent(new MouseEvent('mousedown', o));
        ov.dispatchEvent(new MouseEvent('mouseup', o));
        ov.dispatchEvent(new MouseEvent('click', o));
        await sleep(600);
      }
    }
    if (overlays().length) throw new Error('Não consegui fechar as janelas abertas');
  }

  // ===================== LEITURA DA TELA =====================
  function motoristas() {
    return [...document.querySelectorAll('div.card-rota-motorista')].map(c => {
      const sub = txt(c.querySelector('.route-card-sub'));
      const rota = (sub.match(/R\s*(\d+)/) || [])[1] || '';
      const falhas = parseInt((sub.match(/(\d+)\s*Falhas?/) || [])[1] || '0', 10);
      const nome = txt(c.querySelector('.route-card-name'));
      return { el: c, rota, falhas, nome };
    }).filter(m => m.rota);
  }
  const ehPendente = c => [...c.querySelectorAll('span')].some(s => s.textContent.trim() === '!');
  const ehTratado = c => !!c.querySelector('[title="1ª mensagem enviada"]');
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  // compara pelo começo nos dois sentidos, porque o iChat às vezes corta o motivo ("Endereço Não Visitad")
  const motivoIgnorado = m => { const a = norm(m); return !!a && MOTIVOS_IGNORADOS.some(x => { const b = norm(x); return a.startsWith(b) || (a.length >= 8 && b.startsWith(a)); }); };
  const tipoIgnorado = t => TIPOS_IGNORADOS.some(x => norm(x) === norm(t));
  // motivo pelo qual o card é pulado sem abrir (ou '' se deve ser tratado)
  function motivoPulo(d) {
    if (tipoIgnorado(d.tipo)) return 'Tipo ' + d.tipo;
    if (motivoIgnorado(d.motivo)) return 'Motivo ' + d.motivo;
    return '';
  }
  function cardsPendentes(incluirIgnorados) {
    return [...document.querySelectorAll('button.bg-red-100')].filter(c => vis(c) && ehPendente(c) && !c.closest('#robo-painel') &&
      (incluirIgnorados || !motivoPulo(dadosCard(c))));
  }
  function dadosCard(c) {
    const linhas = c.innerText.split('\n').map(s => s.trim()).filter(Boolean);
    const parada = /^\d+$/.test(linhas[0]) ? linhas[0] : '';
    const cliente = linhas.find(l => l !== parada && l !== '!' && !/^\d+$/.test(l) && !/pacote/i.test(l)) || '';
    const det = linhas.find(l => /pacote/i.test(l)) || '';
    const motivo = (det.split(' - ')[1] || '').trim();
    const icone = c.querySelector('span[title]'); // 1º ícone = tipo (Residencial / Comercial / Place)
    const tipo = icone ? icone.title : '';
    return { parada, cliente, motivo, tipo, chave: parada + '|' + cliente };
  }
  function acharCard(chave) {
    return [...document.querySelectorAll('button.bg-red-100')].find(c => dadosCard(c).chave === chave);
  }
  const assinaturaRota = () => [...document.querySelectorAll('button.bg-red-100')].map(c => dadosCard(c).chave).join(';');

  async function abrirMotorista(rota) {
    await fecharTudo();
    const m = motoristas().find(x => x.rota === rota);
    if (!m) throw new Error('Motorista da rota ' + rota + ' sumiu da lista');
    const antes = assinaturaRota();
    await clicar(m.el.querySelector('.route-card-name') || m.el);
    // espera o painel da rota trocar (ou estabilizar, se for o mesmo motorista)
    const fim = Date.now() + 6000;
    while (Date.now() < fim && assinaturaRota() === antes) { checar(); await sleep(250); }
    await sleep(1200);
    await garantirPainelRota();
    return m;
  }

  // ===================== LOG / RELATÓRIO =====================
  function lerLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch (e) { return []; } }
  function gravarLog(reg) {
    if (NO_APP) return;
    const l = lerLog(); l.push(reg);
    try { localStorage.setItem(LOG_KEY, JSON.stringify(l.slice(-2000))); } catch (e) {}
    atualizarPainel();
  }
  const agora = () => new Date().toLocaleString('pt-BR');

  // ===================== FLUXO DE 1 CLIENTE =====================
  async function tratarCliente(card, mot) {
    const d = dadosCard(card);
    const reg = { quando: agora(), motorista: mot.nome, rota: mot.rota, parada: d.parada, cliente: d.cliente, motivo: d.motivo, pacote: '', status: 'erro', detalhe: '', conferido: 'não' };
    status(`${mot.nome} · parada ${d.parada} · ${d.cliente}`);
    try {
      // 1. abrir insucesso
      await clicar(card);
      const enviar = await esperar(() => btnTexto('Enviar ao Comprador') || (btnMenuCabecalho() && 'CONVERSA'), T.curto, 'modal de Insucesso');
      if (enviar === 'CONVERSA') throw new Error('Abriu a conversa direto (cliente já tratado?) — pulado');
      // trava: só envia se o modal tiver mensagem pronta (o texto carrega um pouco depois do modal abrir)
      const msgPronta = () => { const t = topo(); return t && [...t.querySelectorAll('textarea')].some(i => (i.value || '').trim().length >= 20); };
      const naoWhats = () => { const t = topo(); return t && /n[aã]o [eé] whatsapp/i.test(t.innerText); };
      const tipoModal = () => { const t = topo(); return t ? ((t.innerText.match(/\bTipo\s*\n\s*([^\n]+)/) || [])[1] || '').trim() : ''; };
      try { await esperar(() => msgPronta() || naoWhats() || tipoIgnorado(tipoModal()), T.curto, 'mensagem do modal'); }
      catch (e) { if (e instanceof Parado) throw e; }
      await sleep(600); // deixa o aviso de WhatsApp aparecer, se houver
      if (naoWhats()) throw new Pular('Este número não é WhatsApp');
      if (tipoIgnorado(tipoModal())) throw new Pular('Tipo ' + tipoModal());
      if (!msgPronta()) throw new Pular('Sem modelo de mensagem para este caso');
      if (enviar.disabled) throw new Pular('Botão "Enviar ao Comprador" desativado pelo iChat');
      // 2. enviar ao comprador
      await clicar(enviar);
      await esperar(() => !btnTexto('Enviar ao Comprador') && btnMenuCabecalho(), T.medio, 'conversa do comprador abrir');
      reg.etapa = 'mensagem enviada';
      await sleep(1000);
      // 3. a conversa abre com a BUSCA ativa (nº do pacote) -> fechar no X primeiro
      const xBusca = btnTitulo('Fechar busca');
      if (xBusca) { await clicar(xBusca); await esperar(() => !btnTitulo('Fechar busca'), T.curto, 'busca fechar'); await sleep(600); }
      // 4. menu ⋮ do cabeçalho -> Print de Conversa (até 3 tentativas)
      let opPrint = null;
      for (let t = 1; t <= 3 && !opPrint; t++) {
        const menu = await esperar(btnMenuCabecalho, T.curto, 'menu ⋮ do cabeçalho');
        await clicar(menu);
        try { opPrint = await esperar(() => btnTexto('Print de Conversa'), 4000, 'opção Print de Conversa'); }
        catch (e) { if (e instanceof Parado) throw e; await sleep(1500); }
      }
      if (!opPrint) throw new Error('MENSAGEM ENVIADA, mas o PRINT NÃO FOI (menu ⋮ não abriu) — mandar o print à mão');
      reg.etapa = 'mensagem enviada';
      await clicar(opPrint);
      // 5. áudio -> Não (se perguntar)
      let prox = await esperar(() => btnTexto('Não') || btnTexto('Tirar print') || btnTexto('Recortar'), T.medio, 'pergunta de áudio / recorte');
      if (txt(prox) === 'Não') {
        await clicar(prox);
        prox = await esperar(() => btnTexto('Tirar print') || btnTexto('Recortar'), T.medio, 'botão Tirar print / Recortar');
      }
      // 5b. (novo no iChat) "Clique na mensagem que deve ficar no rodapé do print":
      // a última mensagem já vem marcada -> só clicar em "Tirar print"
      if (txt(prox) === 'Tirar print') await clicar(prox);
      // 6. recortar
      await clicar(await esperar(() => btnTexto('Recortar'), T.medio, 'botão Recortar'));
      // 7. (novo no iChat) o motorista da rota já vem marcado -> desmarcar tudo que não for o grupo
      await esperar(() => btnComeca('Grupos'), T.medio, 'janela de envio do print');
      for (let i = 0; i < 5; i++) {
        const marcado = btnsTopo().find(b => /bg-wa-green\/15/.test(b.className) && txt(b) !== grupo());
        if (!marcado) break;
        await clicar(marcado); await sleep(500);
      }
      // 7b. aba grupos + grupo CGB
      await clicar(await esperar(() => btnComeca('Grupos'), T.medio, 'aba Grupos'));
      await clicar(await esperar(() => btnTexto(grupo()), T.curto, 'grupo ' + grupo()));
      await sleep(500);
      const selecionados = btnsTopo().filter(b => /bg-wa-green\/15/.test(b.className)).map(txt);
      if (selecionados.length !== 1 || selecionados[0] !== grupo()) throw new Error('Seleção inesperada (' + selecionados.join(', ') + ') — NÃO enviado');
      const leg = [...topo().querySelectorAll('textarea, input')].find(i => /Legenda/i.test(i.placeholder || ''));
      reg.pacote = ((leg && leg.value || '').match(/Pacote\s*(\d+)/) || [])[1] || '';
      // 8. enviar (botão com title="Enviar" — nunca o microfone)
      await clicar(await esperar(() => btnTitulo('Enviar'), T.curto, 'botão Enviar'));
      await esperar(() => topo() && /Print enviado para/.test(topo().innerText) && btnTexto('Fechar'), T.longo, 'confirmação "Print enviado"');
      reg.detalhe = (topo().innerText.match(/Print enviado para[^\n]*/) || [''])[0];
      await clicar(btnTexto('Fechar'));
      await sleep(600);
      reg.status = 'ok';
    } catch (e) {
      if (e instanceof Parado) { reg.status = 'parado'; reg.detalhe = e.message; gravarLog(reg); e.reg = reg; throw e; }
      reg.detalhe = e.message;
      if (reg.etapa === 'mensagem enviada' && !/PRINT N/.test(reg.detalhe)) reg.detalhe = 'MENSAGEM ENVIADA, mas o print falhou: ' + reg.detalhe + ' — mandar o print à mão';
      if (e instanceof Pular) {
        reg.status = 'pulado'; reg.conferido = '-';
        try { await fecharTudo(); await garantirPainelRota(); } catch (e2) { reg.detalhe += ' | ' + e2.message; }
        delete reg.etapa; gravarLog(reg); return reg;
      }
    }
    delete reg.etapa;
    try { await fecharTudo(); await garantirPainelRota(); } catch (e) { reg.detalhe += ' | ' + e.message; }
    // 9. conferência: o card precisa ter virado ✓ e perdido o "!"
    // o iChat leva alguns segundos para atualizar o card -> espera até 12s pelo ✓
    const virouCheck = () => { const c = acharCard(d.chave); return c && ehTratado(c) && !ehPendente(c); };
    try { await esperar(virouCheck, 20000, 'card virar ✓'); reg.conferido = 'sim ✓'; }
    catch (e) {
      if (e instanceof Parado) { reg.conferido = 'não conferido (parado)'; gravarLog(reg); e.reg = reg; throw e; }
      reg.conferido = acharCard(d.chave) ? 'NÃO (ainda com !)' : 'card não encontrado';
    }
    gravarLog(reg);
    return reg;
  }

  // ===================== EXECUÇÃO =====================
  async function executar(modo) { // modo: 'todos' | 'um' | 'simular'
    if (rodando) return;
    rodando = true; pararPedido = false; atualizarPainel();
    const pulados = new Set();
    let ok = 0, erros = 0, puladosN = 0, achados = [];
    const resumo = () => `${ok} ok, ${puladosN} pulados, ${erros} com problema`;
    try {
      if (modo === 'um') { // teste: 1º pendente do motorista que está aberto na tela
        await fecharTudo();
        await garantirPainelRota();
        const pend = cardsPendentes();
        if (!pend.length) throw new Error('Abra um motorista que tenha cliente com "!" (fora dos motivos ignorados) e clique de novo');
        const nomes = motoristas();
        const mot = nomes.find(m => [...document.querySelectorAll('span, h1, h2, div')].some(e =>
          e.children.length === 0 && e.textContent.trim() === m.nome && !e.closest('.card-rota-motorista') && !e.closest('#robo-painel'))) || { nome: '?', rota: '?' };
        const reg = await tratarCliente(pend[0], mot);
        throw new Parado(`Teste: ${reg.cliente} → ${reg.status === 'ok' ? 'enviado' : reg.status === 'pulado' ? 'PULADO' : 'FALHOU'} · card ✓: ${reg.conferido}${reg.status !== 'ok' ? ' · ' + reg.detalhe : ''}`);
      }
      const rotas = motoristas().filter(m => m.falhas > 0).map(m => m.rota);
      status(`${rotas.length} motoristas com falhas`);
      for (const rota of rotas) {
        checar();
        const mot = await abrirMotorista(rota);
        for (let guarda = 0; guarda < 60; guarda++) {
          checar();
          if (modo === 'simular') {
            cardsPendentes(true).forEach(c => { const d = dadosCard(c); const pq = motivoPulo(d); achados.push(`${mot.nome} (R ${rota}) · parada ${d.parada} · ${d.cliente} · ${d.motivo}${pq ? ' (ignorado: ' + pq + ')' : ''}`); });
            break;
          }
          const pend = cardsPendentes().filter(c => !pulados.has(rota + '#' + dadosCard(c).chave));
          if (!pend.length) break;
          const chave = rota + '#' + dadosCard(pend[0]).chave;
          const reg = await tratarCliente(pend[0], mot);
          if (reg.status === 'ok' && reg.conferido.startsWith('sim')) ok++;
          else if (reg.status === 'pulado') { puladosN++; pulados.add(chave); }
          else { erros++; pulados.add(chave); }
          status(resumo());
          await sleep(1500);
          await abrirMotorista(rota); // recarrega a rota do mesmo motorista
        }
      }
      status(modo === 'simular' ? `Simulação: ${achados.length} pendentes` : `Concluído: ${resumo()}`);
    } catch (e) {
      status((e instanceof Parado ? '⏹ ' : '⚠ ') + e.message + (modo === 'todos' ? ` (${resumo()})` : ''));
    } finally {
      rodando = false; atualizarPainel();
      if (modo === 'simular') mostrarSimulacao(achados);
    }
  }

  // ===================== API PARA O APP =====================
  if (NO_APP) {
    // Cada passo devolve { ok, v } / { ok: false, erro } / { parado: true, v }.
    const passo = fn => async (...args) => {
      try { return { ok: true, v: await fn(...args) }; }
      catch (e) {
        if (e instanceof Parado) return { ok: false, parado: true, erro: e.message, v: e.reg || null };
        return { ok: false, erro: (e && e.message) || String(e) };
      }
    };
    window.__robo = {
      versao: '1.4',
      parar() { pararPedido = true; return true; },
      preparar: passo(async () => { pararPedido = false; await fecharTudo(); return true; }),
      motoristas: passo(async () => motoristas().map(m => ({ rota: m.rota, nome: m.nome, falhas: m.falhas }))),
      abrir: passo(async rota => { pararPedido = false; const m = await abrirMotorista(rota); return { rota: m.rota, nome: m.nome }; }),
      pendentes: passo(async incluirIgnorados => cardsPendentes(incluirIgnorados).map(c => {
        const d = dadosCard(c);
        return { ...d, pulo: motivoPulo(d) };
      })),
      tratar: passo(async (chave, mot) => {
        const c = acharCard(chave);
        if (!c) throw new Error('O cliente sumiu da lista do motorista');
        return tratarCliente(c, mot);
      })
    };
    // Parado no meio de um cliente: o app grava o que ja tinha acontecido.
    const tratarOrig = window.__robo.tratar;
    window.__robo.tratar = async (chave, mot) => {
      const r = await tratarOrig(chave, mot);
      if (r.parado && r.v) return { ok: true, v: r.v };
      return r;
    };
    return;
  }

  // ===================== PAINEL =====================
  const css = `
  #robo-painel{position:fixed;left:12px;bottom:12px;z-index:2147483000;background:#111b21;color:#e9edef;border:1px solid #2a3942;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.35);font:13px/1.35 system-ui,Segoe UI,sans-serif;width:320px}
  #robo-painel header{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;cursor:pointer;font-weight:600}
  #robo-painel .corpo{padding:0 12px 12px}
  #robo-painel button{border:0;border-radius:8px;padding:7px 10px;font:inherit;font-weight:600;cursor:pointer;margin:3px 3px 0 0}
  #robo-painel .verde{background:#00a884;color:#fff}#robo-painel .cinza{background:#2a3942;color:#e9edef}#robo-painel .vermelho{background:#dc2626;color:#fff}
  #robo-painel button:disabled{opacity:.45;cursor:not-allowed}
  #robo-status{margin-top:8px;padding:6px 8px;background:#0b141a;border-radius:6px;min-height:18px;word-break:break-word}
  #robo-rel{position:fixed;inset:5vh 5vw;z-index:2147483001;background:#fff;color:#111;border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.4);display:flex;flex-direction:column;font:13px system-ui,Segoe UI,sans-serif}
  #robo-rel .top{display:flex;gap:8px;align-items:center;padding:12px 16px;border-bottom:1px solid #e5e7eb}
  #robo-rel .top b{flex:1;font-size:15px}
  #robo-rel button{border:0;border-radius:8px;padding:7px 12px;font:inherit;font-weight:600;cursor:pointer;background:#e5e7eb}
  #robo-rel .scroll{overflow:auto;flex:1}
  #robo-rel table{border-collapse:collapse;width:100%}
  #robo-rel th,#robo-rel td{border-bottom:1px solid #eee;padding:6px 8px;text-align:left;white-space:nowrap}
  #robo-rel th{position:sticky;top:0;background:#f9fafb}
  #robo-rel tr.erro td{background:#fef2f2}
  #robo-rel tr.pulo td{background:#f3f4f6;color:#6b7280}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const p = document.createElement('div');
  p.id = 'robo-painel';
  p.innerHTML = `
    <header><span>🤖 Robô de Insucessos</span><span id="robo-min">–</span></header>
    <div class="corpo">
      <button class="verde" data-a="todos">▶ Tratar todos</button>
      <button class="cinza" data-a="um">1 cliente (teste)</button>
      <button class="cinza" data-a="simular">🔍 Simular</button>
      <button class="vermelho" data-a="parar">⏹ Parar</button>
      <button class="cinza" data-a="rel">📋 Relatório (<span id="robo-n">0</span>)</button>
      <div id="robo-status">Pronto.</div>
    </div>`;
  document.body.appendChild(p);
  p.querySelector('header').onclick = () => {
    const c = p.querySelector('.corpo'); const min = c.style.display !== 'none';
    c.style.display = min ? 'none' : ''; p.querySelector('#robo-min').textContent = min ? '+' : '–';
  };
  p.querySelector('.corpo').addEventListener('click', e => {
    const a = e.target.closest('button')?.dataset.a; if (!a) return;
    if (a === 'parar') { pararPedido = true; status('Parando após o passo atual…'); return; }
    if (a === 'rel') return mostrarRelatorio();
    if (a === 'todos' && !confirm('Tratar TODOS os insucessos (!) de TODOS os motoristas?\nIsso envia mensagens aos compradores e prints ao grupo ' + grupo() + '.')) return;
    executar(a);
  });

  function status(s) { const el = document.getElementById('robo-status'); if (el) el.textContent = s; console.log('[Robô]', s); }
  function atualizarPainel() {
    p.querySelectorAll('button[data-a]').forEach(b => { const a = b.dataset.a; b.disabled = (a === 'parar') ? !rodando : (rodando && a !== 'rel'); });
    const n = document.getElementById('robo-n'); if (n) n.textContent = lerLog().length;
  }
  atualizarPainel();

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function janela(titulo, html, extra) {
    document.getElementById('robo-rel')?.remove();
    const r = document.createElement('div'); r.id = 'robo-rel';
    r.innerHTML = `<div class="top"><b>${esc(titulo)}</b>${extra || ''}<button data-x="fechar">Fechar</button></div><div class="scroll">${html}</div>`;
    r.addEventListener('click', e => {
      const x = e.target.closest('button')?.dataset.x;
      if (x === 'fechar') r.remove();
      if (x === 'csv') baixarCSV();
      if (x === 'limpar' && confirm('Apagar o histórico do relatório?')) { try { localStorage.removeItem(LOG_KEY); } catch (e) {} r.remove(); atualizarPainel(); }
    });
    document.body.appendChild(r);
  }
  const COLS = [['quando', 'Quando'], ['motorista', 'Motorista'], ['rota', 'Rota'], ['parada', 'Parada'], ['cliente', 'Cliente'], ['motivo', 'Motivo'], ['pacote', 'Pacote'], ['status', 'Status'], ['conferido', 'Card ✓?'], ['detalhe', 'Detalhe']];
  function mostrarRelatorio() {
    const l = lerLog().slice().reverse();
    const ehOk = r => r.status === 'ok' && String(r.conferido).startsWith('sim');
    const ok = l.filter(ehOk).length, pul = l.filter(r => r.status === 'pulado').length;
    const linhas = l.map(r => `<tr class="${ehOk(r) ? '' : r.status === 'pulado' ? 'pulo' : 'erro'}">${COLS.map(([k]) => `<td>${esc(r[k])}</td>`).join('')}</tr>`).join('');
    janela(`Relatório — ${l.length} registros · ${ok} ok · ${pul} pulados · ${l.length - ok - pul} com problema (vermelho)`,
      `<table><thead><tr>${COLS.map(([, t]) => `<th>${t}</th>`).join('')}</tr></thead><tbody>${linhas || '<tr><td>Nada ainda.</td></tr>'}</tbody></table>`,
      `<button data-x="csv">⬇ Baixar planilha (CSV)</button><button data-x="limpar">Limpar</button>`);
  }
  function mostrarSimulacao(itens) {
    const porMotivo = {};
    itens.forEach(i => { const m = i.split(' · ').pop() || '?'; porMotivo[m] = (porMotivo[m] || 0) + 1; });
    const resumo = Object.entries(porMotivo).sort((a, b) => b[1] - a[1]).map(([m, n]) => `<b>${n}</b> ${esc(m)}`).join(' &nbsp;·&nbsp; ');
    const ign = itens.filter(i => i.includes('(ignorado')).length;
    janela(`Simulação — ${itens.length - ign} serão tratados · ${ign} ignorados pelo motivo (nada foi enviado)`,
      `<div style="padding:10px 16px;background:#f9fafb;border-bottom:1px solid #eee">${resumo}</div>` +
      `<table><tbody>${itens.map(i => `<tr><td>${esc(i)}</td></tr>`).join('') || '<tr><td>Nenhum pendente 🎉</td></tr>'}</tbody></table>`);
  }
  function baixarCSV() {
    const l = lerLog();
    const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = '﻿' + [COLS.map(([, t]) => q(t)).join(';'), ...l.map(r => COLS.map(([k]) => q(k === 'pacote' || k === 'rota' ? (r[k] ? '\t' + r[k] : '') : r[k])).join(';'))].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'insucessos_' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click();
  }
})();
