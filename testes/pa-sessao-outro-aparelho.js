// ════════════════════════════════════════════════════════════════════
//  PRODUTO ACABADO: SESSÃO DE OUTRO APARELHO (16/12/2026)
//  ------------------------------------------------------------------
//  Caso 18/11 08:22: o Adnilson abriu a sessão do turno C (33330) às
//  08:21:34; às 08:22:02 o Bruno abriu a tela do PA em outro aparelho e o
//  restaurarSessaoAberta CANCELOU a sessão (vazia). O servidor aceitou os 4
//  itens na sessão cancelada e o Finalizar deu "Sessão já finalizada": o
//  turno C de 17/11 não foi ao Bling. Dois defeitos, dois consertos:
//    [1] servidor: /produto-acabado/item em sessão fechada (cancelada ou
//        finalizada) → 409 sessao_fechada, nada gravado;
//    [2] tela: sessão vazia RECENTE (≤ 30 min) não é órfã — não cancela;
//    [3] tela: recebeu 409 sessao_fechada → zera a lista, abre outra sessão
//        do mesmo turno e data e repete o item UMA vez.
//    [4] servidor: cancelar com { se_vazia: true } recusa sessão com item
//        ativo (revisor de c38cb92: B com lista velha cancelava os itens de A);
//    [5] tela: cancelamento automático manda se_vazia; recusado, fica na
//        sessão e relê os itens; [6] 409 de sessão CANCELADA com itens na lista
//        diz quais etiquetas lançar de novo; [7] sessão sem turno: erro claro.
//  [1] sobe o server.js real com banco temporário; [2] e [3] rodam as
//  funções da tela no Node (vm), com fetch falso.
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs   = require('node:fs');
const os   = require('node:os');
const vm   = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PORT = 13988, PORT_CB = 18988;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_pao_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_pao_${C}`);
const TMP_TOK  = path.join(os.tmpdir(), `eko_pao_tok_${C}.json`);

let passou = 0, falhou = 0, servidor;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', JSON.stringify(extra).slice(0, 700)); }
}
async function req(metodo, rota, corpo) {
  const opc = { method: metodo, headers: {} };
  if (corpo !== undefined) { opc.body = JSON.stringify(corpo); opc.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(BASE + rota, opc);
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}
const contar = (sql, ...p) => {
  const db = new DatabaseSync(TMP_DB);
  try { return db.prepare(sql).get(...p).n; } finally { db.close(); }
};
async function subirServidor() {
  fs.writeFileSync(TMP_TOK, JSON.stringify({ accessToken: 'tok', refreshToken: 'r', expiresAt: Date.now() + 3600e3 }));
  servidor = spawn('node', [path.join(ROOT, 'server.js')], {
    env: { ...process.env, EKO_PORT: String(PORT), EKO_PORT_CB: String(PORT_CB),
           EKO_DB_FILE: TMP_DB, EKO_LOG_DIR: TMP_LOGS, EKO_TOKEN_FILE: TMP_TOK,
           TZ: 'America/Sao_Paulo', EKO_PRINT_SIMULAR: '1', EKO_BLING_INSEGURO: '1',
           BLING_CLIENT_ID: 'id-teste', BLING_CLIENT_SECRET: 'segredo-teste' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servidor.stdout.on('data', () => {});
  servidor.stderr.on('data', () => {});
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(BASE + '/healthcheck'); if (r.ok) return; } catch (e) {}
    await sleep(200);
  }
  throw new Error('servidor não subiu');
}
const sessaoPA = () => req('POST', '/sessoes', { tipo: 'produto-acabado', turno_codigo: 'C', fornecedor: 'TURNO C',
                                                 data_lancamento: '2026-11-17' }).then(r => r.body.sessao_id);
const item = s => req('POST', '/produto-acabado/item', { sessao_id: s, corKey: 'BC', formato: '40x50', maquina: 'P1', fardos: 3 });

// ── funções da tela, direto do HTML ──────────────────────────────────
const html = fs.readFileSync(path.join(ROOT, 'public', 'produto-acabado.html'), 'utf8');
function extrair(nome) {
  const ini = html.search(new RegExp(`(async )?function ${nome}\\(`));
  if (ini < 0) throw new Error(`função ${nome} não encontrada no HTML`);
  return html.slice(ini, html.indexOf('\n}', ini) + 2);
}
function constante(nome) {
  const m = html.match(new RegExp(`^const ${nome} = [^;]+;`, 'm'));
  if (!m) throw new Error(`const ${nome} não encontrada no HTML`);
  return m[0];
}

async function telaAdicionar(respostas, { esperar = true, itens = [{ id: 'P1', fardos: 2 }] } = {}) {
  // fetch falso: cada chamada leva a próxima resposta da fila de sua rota
  const chamadas = [];
  const fila = JSON.parse(JSON.stringify(respostas));
  const ctx = {
    URL_BASE: '', chamadas, toasts: [],
    fetch: async (url, opc) => {
      const corpo = opc && opc.body ? JSON.parse(opc.body) : null;
      chamadas.push({ url, corpo });
      const r = (fila[url] || []).shift();
      if (!r) throw new Error('chamada inesperada: ' + url);
      return { status: r.status, ok: r.status < 400, json: async () => r.body };
    },
    document: { getElementById: id => domFalso(ctxEls, id) },
    window: {},
  };
  const ctxEls = {};
  vm.createContext(ctx);
  vm.runInContext(`
    const TURNOS = { C: { nome: 'TURNO C', curto: 'C' } };
    const state = { sessaoId: 10, turno: 'C', dataLanc: '2026-11-17', maquina: 'P1', formato: '40x50', cor: 'BC',
                    fardos: 3, itens: ${JSON.stringify(itens)}, travado: false };
    function toast(m, t) { toasts.push([t, m]); }
    function renderLista() {} function atualizarBadgesPai() {} function resetSelecao() {} function atualizarPreview() {}
    function ehMil() { return false; } function kgMilDigitado() { return null; } async function checarCorIncomum() { return null; }
    function corNome(c) { return c; } function txtMil(n) { return n; }
    function itemDaEtiqueta(e) { return { id: e.id, fardos: e.qtd_sacos }; }
    ${extrair('abrirSessaoServidor')}
    ${extrair('fecharModalEnvio')}
    ${extrair('avisarRelancar')}
    ${extrair('adicionarItem')}
    this.state = state;
  `, ctx);
  ctx.els = ctxEls;
  ctx.fim = vm.runInContext('adicionarItem()', ctx);
  if (esperar) await ctx.fim;
  return ctx;
}
// elemento falso: classList, innerHTML/textContent e disabled guardados por id
function domFalso(els, id) {
  if (!els[id]) {
    const cl = new Set();
    els[id] = { id, disabled: false, value: '', innerHTML: '', textContent: '',
                classList: { add: c => cl.add(c), remove: c => cl.delete(c), contains: c => cl.has(c) } };
  }
  return els[id];
}

(async () => {
  try {
    console.log('\n═══════════════════════════════════════════════════');
    console.log(' PRODUTO ACABADO: SESSÃO DE OUTRO APARELHO');
    console.log('═══════════════════════════════════════════════════\n');

    console.log('[1] Servidor: item em sessão fechada é recusado');
    await subirServidor();
    const sCan = await sessaoPA();
    const can = await req('POST', `/sessoes/${sCan}/cancelar`);
    ok(can.status === 200, 'sessão vazia cancelada (o que o outro aparelho fazia)', can.body);
    const i1 = await item(sCan);
    ok(i1.status === 409 && i1.body && i1.body.sessao_fechada === true && i1.body.sessao_id === sCan,
       'item na sessão CANCELADA → 409 sessao_fechada', i1);
    ok(contar(`SELECT COUNT(*) n FROM etiquetas WHERE sessao_id = ?`, sCan) === 0, 'nada gravado na cancelada');
    const sFin = await sessaoPA();
    const i2 = await item(sFin);
    ok(i2.status === 200 && i2.body.etiqueta, 'item na sessão aberta entra', i2.body);
    const fin = await req('POST', `/sessoes/${sFin}/finalizar`);
    ok(fin.status === 200, 'sessão finalizada', fin.body);
    const i3 = await item(sFin);
    ok(i3.status === 409 && i3.body.sessao_fechada === true, 'item na sessão FINALIZADA → 409 sessao_fechada', i3);
    ok(contar(`SELECT COUNT(*) n FROM etiquetas WHERE sessao_id = ?`, sFin) === 1, 'a finalizada continua com 1 item');

    console.log('\n[2] Tela: sessão vazia recente não é órfã');
    const ctxO = { Date };
    vm.createContext(ctxO);
    vm.runInContext(constante('ORFA_MIN') + '\n' + extrair('sessaoOrfa'), ctxO);
    const agora = Date.parse('2026-11-18T11:22:02.000Z');
    const orfa = s => vm.runInContext(`sessaoOrfa(${JSON.stringify(s)}, ${agora})`, ctxO);
    ok(orfa({ inicio: '2026-11-18T11:21:34.000Z', etiquetas: [] }) === false,
       'vazia aberta há 28 s (o caso de 18/11) → não cancela');
    ok(orfa({ inicio: '2026-11-18T10:00:00.000Z', etiquetas: [] }) === true, 'vazia há 1h22 → órfã, cancela');
    ok(orfa({ inicio: '2026-11-18T10:00:00.000Z', etiquetas: [{ id: 'P1' }] }) === false, 'com item → nunca órfã');
    ok(orfa({ inicio: null, etiquetas: [] }) === true, 'sem data de início → órfã (como antes)');

    console.log('\n[3] Tela: 409 sessao_fechada → abre outra sessão e repete uma vez');
    const ctx = await telaAdicionar({
      '/produto-acabado/item': [
        { status: 409, body: { ok: false, erro: 'A sessão #10 já foi cancelada', sessao_fechada: true, sessao_id: 10 } },
        { status: 200, body: { ok: true, etiqueta: { id: 'P9', qtd_sacos: 3 } } }],
      '/sessoes': [{ status: 200, body: { ok: true, sessao_id: 11 } }],
    });
    const st = ctx.state, ch = ctx.chamadas;
    ok(ch.length === 3 && ch[1].url === '/sessoes' && ch[1].corpo.turno_codigo === 'C'
       && ch[1].corpo.data_lancamento === '2026-11-17', 'abriu sessão nova do MESMO turno e data', ch);
    ok(ch[2].corpo.sessao_id === 11, 'repetiu o item na sessão nova', ch[2]);
    ok(st.sessaoId === 11, 'a tela passa a usar a sessão nova', st.sessaoId);
    ok(st.itens.length === 1 && st.itens[0].id === 'P9', 'a lista da sessão fechada foi zerada; só o item novo', st.itens);
    ok(ctx.toasts.some(([t, m]) => t === 'warn' && /fechada em outro aparelho/.test(m)), 'avisa o operador', ctx.toasts);

    const ctx2 = await telaAdicionar({
      '/produto-acabado/item': [
        { status: 409, body: { ok: false, erro: 'x', sessao_fechada: true, sessao_id: 10 } },
        { status: 409, body: { ok: false, erro: 'A sessão #11 já foi cancelada', sessao_fechada: true, sessao_id: 11 } }],
      '/sessoes': [{ status: 200, body: { ok: true, sessao_id: 11 } }],
    });
    ok(ctx2.chamadas.length === 3, 'repete só UMA vez (não fica em laço)', ctx2.chamadas);
    ok(ctx2.toasts.some(([t]) => t === 'error'), 'na 2ª recusa mostra o erro', ctx2.toasts);

    // ── Revisor de c38cb92: sessão CANCELADA COM ITENS (16/12/2026) ──────
    // A e B na mesma sessão; B remove o último item que vê (lista velha) e o
    // cancelarSessaoSeVazia dele cancelava a sessão, levando junto os itens
    // que A lançou (etiqueta já no fardo, fora do Bling, ninguém via).
    console.log('\n[4] Servidor: cancelamento "se vazia" não cancela sessão com item');
    const sAB = await sessaoPA();
    const iA = await item(sAB);
    ok(iA.status === 200, 'aparelho A lança um item', iA.body);
    const cv = await req('POST', `/sessoes/${sAB}/cancelar`, { se_vazia: true });
    ok(cv.status === 409 && cv.body && cv.body.sessao_com_itens === true && cv.body.itens === 1,
       'B pede cancelar "se vazia" com item de A → 409 sessao_com_itens', cv);
    ok(contar(`SELECT COUNT(*) n FROM sessoes WHERE id = ? AND fim IS NULL`, sAB) === 1, 'a sessão continua aberta');
    ok(contar(`SELECT COUNT(*) n FROM etiquetas WHERE sessao_id = ? AND status = 'bipada'`, sAB) === 1,
       'o item de A continua ativo');
    const sVz = await sessaoPA();
    const cv2 = await req('POST', `/sessoes/${sVz}/cancelar`, { se_vazia: true });
    ok(cv2.status === 200, 'vazia de verdade → cancela', cv2.body);
    const sMan = await sessaoPA();
    await item(sMan);
    const cm = await req('POST', `/sessoes/${sMan}/cancelar`);
    ok(cm.status === 200, 'cancelar SEM o indicador (manual) segue como antes', cm.body);
    const i4 = await item(sMan);
    ok(i4.status === 409 && i4.body.como === 'cancelada', '409 do item diz que foi CANCELADA', i4.body);
    ok(i3.body.como === 'finalizada', '409 do item diz que foi FINALIZADA', i3.body);

    console.log('\n[5] Tela: cancelarSessaoSeVazia recusado → não larga a sessão');
    const ctx5 = { URL_BASE: '', chamadas: [], toasts: [], resets: 0 };
    ctx5.fetch = async (url, opc) => {
      ctx5.chamadas.push({ url, corpo: opc && opc.body ? JSON.parse(opc.body) : null });
      if (url.endsWith('/cancelar'))
        return { status: 409, ok: false, json: async () => ({ ok: false, erro: 'tem item', sessao_com_itens: true, itens: 1 }) };
      if (url.startsWith('/sessoes/abertas'))
        return { status: 200, ok: true, json: async () => ({ ok: true, sessoes: [
          { id: 20, etiquetas: [{ id: 'P7', qtd_sacos: 4 }] }] }) };
      throw new Error('chamada inesperada: ' + url);
    };
    vm.createContext(ctx5);
    vm.runInContext(`
      const state = { sessaoId: 20, itens: [] };
      function toast(m, t) { toasts.push([t, m]); }
      function renderLista() {} function atualizarBadgesPai() {}
      function resetSessao() { resets++; state.sessaoId = null; }
      function itemDaEtiqueta(e) { return { id: e.id, fardos: e.qtd_sacos }; }
      ${constante('SE_VAZIA')}
      ${extrair('recarregarItensDaSessao')}
      ${extrair('cancelarSessaoSeVazia')}
      this.state = state;
    `, ctx5);
    await vm.runInContext('cancelarSessaoSeVazia()', ctx5);
    ok(ctx5.chamadas[0].corpo && ctx5.chamadas[0].corpo.se_vazia === true, 'pede cancelar com o indicador se_vazia', ctx5.chamadas);
    ok(ctx5.resets === 0 && ctx5.state.sessaoId === 20, 'recusado: a tela continua na sessão', ctx5.state);
    ok(ctx5.state.itens.length === 1 && ctx5.state.itens[0].id === 'P7', 'recarrega os itens lançados no outro aparelho', ctx5.state.itens);
    ok(ctx5.toasts.some(([t, m]) => /outro aparelho/.test(m)), 'avisa o operador', ctx5.toasts);
    ok(/\/cancelar`, SE_VAZIA\)/.test(extrair('iniciarSessao')) && /\/cancelar`, SE_VAZIA\)/.test(extrair('restaurarSessaoAberta')),
       'os outros 2 cancelamentos automáticos também mandam se_vazia');

    console.log('\n[6] Tela: 409 de sessão CANCELADA com itens na lista → janela com quais relançar');
    // Revisor de 1d6c756: toast de 30 s sumia (e passava por baixo das janelas)
    // e a lista zerava — as etiquetas nunca eram relançadas. Agora é janela que
    // só fecha no "OK, vou lançar de novo".
    const ctx6 = await telaAdicionar({
      '/produto-acabado/item': [
        { status: 409, body: { ok: false, erro: 'A sessão #10 já foi cancelada', sessao_fechada: true, sessao_id: 10, como: 'cancelada' } },
        { status: 200, body: { ok: true, etiqueta: { id: 'P9', qtd_sacos: 3 } } }],
      '/sessoes': [{ status: 200, body: { ok: true, sessao_id: 11 } }],
    }, { esperar: false, itens: [{ id: 'P0001224', maquina: 'P1', nome: 'Branca', formato: '40x50', fardos: 2 }] });
    // "Confirmar lançamento" aberta (FINALIZAR tocado com o Adicionar a caminho)
    domFalso(ctx6.els, 'modal-confirmar-envio').classList.add('on');
    await sleep(50);
    const jan = ctx6.els['modal-relancar'];
    ok(!ctx6.els['modal-confirmar-envio'].classList.contains('on'),
       'fecha a "Confirmar lançamento" (que mostrava os itens cancelados)');
    ok(/1 item/.test((ctx6.els['relancar-total'] || {}).textContent || ''),
       'o total de itens aparece junto do botão OK', ctx6.els['relancar-total']);
    ok(jan && jan.classList.contains('on'), 'abre a janela (não um aviso que some)', jan);
    ok(jan && /P0001224/.test(ctx6.els['relancar-lista'].innerHTML), 'a janela lista a etiqueta a lançar de novo',
       ctx6.els['relancar-lista'] && ctx6.els['relancar-lista'].innerHTML);
    await sleep(50);
    ok(jan && jan.classList.contains('on'), 'a janela continua aberta enquanto ninguém toca OK');
    ok(typeof ctx6.window._okRelancar === 'function', 'tem o botão "OK, vou lançar de novo"');
    ok(ctx6.chamadas.length === 1, 'nada é repetido antes do OK (nem sessão nova, nem item)', ctx6.chamadas);
    ctx6.window._okRelancar();
    await ctx6.fim;
    ok(!jan.classList.contains('on'), 'fecha no OK');
    ok(ctx6.chamadas.length === 3 && ctx6.state.sessaoId === 11, 'e segue: abre outra sessão e repete o item atual', ctx6.chamadas);
    ok(!ctx6.toasts.some(([t, m]) => /de novo/.test(m)), 'não usa mais o aviso que some', ctx6.toasts);
    ok(/z-index:\s*1100/.test(html.match(/#modal-relancar[^{]*\{[^}]*\}/) ? html.match(/#modal-relancar[^{]*\{[^}]*\}/)[0] : ''),
       'a janela fica por cima das outras janelas (z-index acima de 1000)');

    console.log('\n[8] Servidor: corpo ilegível no cancelar → 400, não cancela sem conferir');
    const sBad = await sessaoPA();
    await item(sBad);
    const rBad = await fetch(BASE + `/sessoes/${sBad}/cancelar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"se_vazia": tr' });
    ok(rBad.status === 400, 'corpo quebrado → 400', rBad.status);
    ok(contar(`SELECT COUNT(*) n FROM sessoes WHERE id = ? AND fim IS NULL`, sBad) === 1, 'a sessão continua aberta');

    console.log('\n[9] Tela: ✕ travado durante o Adicionar; item novo não duplica');
    const ctx9 = { URL_BASE: '', chamadas: [], toasts: [] };
    ctx9.fetch = async (url) => { ctx9.chamadas.push(url); return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
    vm.createContext(ctx9);
    vm.runInContext(`
      const state = { sessaoId: 20, travado: true, itens: [{ id: 'P5' }] };
      function toast(m, t) { toasts.push([t, m]); } function renderLista() {} function atualizarBadgesPai() {} async function cancelarSessaoSeVazia() {}
      ${extrair('removerItem')}
      this.state = state;
    `, ctx9);
    await vm.runInContext(`removerItem('P5')`, ctx9);
    ok(ctx9.chamadas.length === 0 && ctx9.state.itens.length === 1, 'com Adicionar a caminho, o ✕ não faz nada', ctx9.chamadas);
    ok(ctx9.toasts.some(([t, m]) => /espere/i.test(m)), 'e diz para esperar o item entrar', ctx9.toasts);
    const ctxD = await telaAdicionar({
      '/produto-acabado/item': [{ status: 200, body: { ok: true, etiqueta: { id: 'P9', qtd_sacos: 3 } } }],
    }, { itens: [{ id: 'P9', fardos: 3 }] });
    ok(ctxD.state.itens.filter(i => i.id === 'P9').length === 1, 'etiqueta que já está na lista não entra de novo', ctxD.state.itens);

    console.log('\n[10] Tela: FINALIZAR e "Confirmar e enviar" esperam o Adicionar a caminho');
    // Revisor de d794a93: FINALIZAR com Adicionar a caminho → 409 cancelada abria
    // o "Lance de novo" por cima da "Confirmar lançamento" com os itens velhos;
    // depois do OK o "Confirmar e enviar" finalizava a sessão nova com 1 item.
    const ctx10 = { URL_BASE: '', chamadas: [], toasts: [] };
    ctx10.fetch = async (url) => { ctx10.chamadas.push(url); return { status: 200, ok: true, json: async () => ({ ok: true }) }; };
    ctx10.document = { getElementById: id => domFalso(ctx10.els, id) };
    ctx10.els = {};
    vm.createContext(ctx10);
    vm.runInContext(`
      const TURNOS = { C: { nome: 'TURNO C' } };
      const state = { sessaoId: 11, turno: 'C', dataLanc: '2026-11-17', travado: true, itens: [{ id: 'P9', fardos: 3 }] };
      function toast(m, t) { toasts.push([t, m]); } function fmtDataBR(d) { return d; } function corBolinha() { return ''; }
      function txtMil(n) { return n; } function fmtKg(k) { return k; } function totaisLista() { return ''; }
      function resetSessao() {} function atualizarResumo() {}
      ${extrair('finalizar')}
      ${extrair('fecharModalEnvio')}
      ${extrair('confirmarEnvioBling')}
      this.state = state;
    `, ctx10);
    vm.runInContext('finalizar()', ctx10);
    ok(!domFalso(ctx10.els, 'modal-confirmar-envio').classList.contains('on'), 'FINALIZAR com Adicionar a caminho não abre o resumo');
    await vm.runInContext('confirmarEnvioBling()', ctx10);
    ok(ctx10.chamadas.length === 0, '"Confirmar e enviar" com Adicionar a caminho não finaliza', ctx10.chamadas);

    console.log('\n[7] Tela: sessão sem turno não quebra com TypeError');
    const ctx7 = { URL_BASE: '', fetch: async () => { throw new Error('não devia chamar'); }, window: {} };
    vm.createContext(ctx7);
    vm.runInContext(`const TURNOS = { C: { nome: 'TURNO C' } }; ${extrair('abrirSessaoServidor')}`, ctx7);
    let msg7 = '';
    try { await vm.runInContext('abrirSessaoServidor(null, "2026-11-17")', ctx7); } catch (e) { msg7 = e.message; }
    ok(/turno/i.test(msg7) && !/Cannot read/.test(msg7), 'erro claro pedindo o turno', msg7);
  } catch (e) {
    falhou++; console.log('  \x1b[31m✗ ERRO\x1b[0m', e.stack || e.message);
  } finally {
    if (servidor) servidor.kill('SIGKILL');
    for (const f of [TMP_DB, TMP_DB + '-wal', TMP_DB + '-shm', TMP_TOK]) { try { fs.unlinkSync(f); } catch (e) {} }
    try { fs.rmSync(TMP_LOGS, { recursive: true, force: true }); } catch (e) {}
    console.log(`\n ${passou} passaram, ${falhou} falharam`);
    process.exit(falhou ? 1 : 0);
  }
})();
