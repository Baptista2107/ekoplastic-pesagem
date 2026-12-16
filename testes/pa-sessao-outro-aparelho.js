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

async function telaAdicionar(respostas) {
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
    document: { getElementById: () => ({ disabled: false, value: '' }) },
    window: {},
  };
  vm.createContext(ctx);
  vm.runInContext(`
    const TURNOS = { C: { nome: 'TURNO C', curto: 'C' } };
    const state = { sessaoId: 10, turno: 'C', dataLanc: '2026-11-17', maquina: 'P1', formato: '40x50', cor: 'BC',
                    fardos: 3, itens: [{ id: 'P1', fardos: 2 }], travado: false };
    function toast(m, t) { toasts.push([t, m]); }
    function renderLista() {} function atualizarBadgesPai() {} function resetSelecao() {} function atualizarPreview() {}
    function ehMil() { return false; } function kgMilDigitado() { return null; } async function checarCorIncomum() { return null; }
    function corNome(c) { return c; } function txtMil(n) { return n; }
    function itemDaEtiqueta(e) { return { id: e.id, fardos: e.qtd_sacos }; }
    ${extrair('abrirSessaoServidor')}
    ${extrair('adicionarItem')}
    this.state = state;
  `, ctx);
  await vm.runInContext('adicionarItem()', ctx);
  return ctx;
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
