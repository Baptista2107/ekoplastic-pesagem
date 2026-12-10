// ════════════════════════════════════════════════════════════════════
//  SACOLEIRA P3 × CLP (10/12/2026) — o que liga sozinho quando a VPS
//  passar a devolver a "P3" em /api/sacoleiras/agora
//
//  O CLP da P3 ainda não tem IP. Quando o leitor mandar a "SACOLEIRA 3", a
//  VPS devolve {ok, sacoleiras: {P1, P2, P3}} (painel_web/abas.py,
//  sacoleiras_agora, no bling-claude). Este teste sobe o server.js de verdade
//  com uma VPS de mentira e prova, para a P3, o que a P1/P2 já tinham:
//   1. VPS sem a P3 (como hoje): nada de alarme nem erro; a bobina 1,60 na
//      P3 sai 40x50 pela bobina. Na mesma rodada a P2 lê o comprimento.
//   2. 1ª leitura da P3 com turno aberto e bobina montada: o formato passa a
//      vir do comprimento (505 mm → 40x50), sem alarme.
//   3. "MUDOU O SETUP": na P3 (um formato só) não dispara, nem com o CLP em
//      480 mm em duas leituras; na P2, com 450 mm em duas leituras, dispara.
//   4. leitura da P3 com mais de 60 min: "atrasada" (clp_velho), comprimento
//      ignorado, formato segue 40x50 pela bobina.
//   5. "CORTANDO SEM BOBINA BIPADA" na P3: só com leitura de depois do
//      ✓ Bobina finalizou (+2 min), operando, sacos/min > 0 e não atrasada
//      (60 min, provado com o finalizou de 3 h atrás). A P3 sumindo da
//      resposta com o bipe pedido: sem alarme.
//   6. bobina AD na P3: formato fixo 38x48, o CLP (480 → 390 mm) não muda
//      nada nem dá "MUDOU O SETUP".
//   7. depois da AD, a bobina da extrusão com o CLP ainda em 480 e depois
//      em 505: 40x50 o tempo todo, sem "MUDOU O SETUP".
//   8. VPS com erro ({ok:false}) e VPS fora (conexão recusada): a tela
//      segue, sem alarme.
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const http = require('node:http');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13994, PORT_CB = 18994, PORT_HTTPS = 14994, PORT_CLP = 13988;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_p3clp_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_p3clp_${C}`);
const SENHA = '1234';

let passou = 0, falhou = 0, servidor, clpSrv;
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
// Hora LOCAL sem fuso, como o EKOSERVER grava (e a VPS devolve).
function horaLocal(segAMais) {
  return new Date(Date.now() - 3 * 3600e3 + segAMais * 1000).toISOString().slice(0, 19);
}
// VPS de mentira: o mesmo formato de sacoleiras_agora() (bling-claude).
let vpsErro = false, seq = 0;
const leituras = {
  P1: { tempo: horaLocal(0), respondeu: 1, operando: 1, comprimento_mm: 600, pistas: 4, sacos_pacote: 45, sacos_min: 380 },
  P2: { tempo: horaLocal(0), respondeu: 1, operando: 1, comprimento_mm: 505, pistas: 5, sacos_pacote: 56, sacos_min: 700 },
};
// Leitura nova (carimbo novo) numa máquina; `seg` = segundos a mais no carimbo.
function ler(maq, mm, extra, seg) {
  seq++;
  leituras[maq] = { tempo: horaLocal(seg != null ? seg : seq), respondeu: 1, operando: 1, comprimento_mm: mm,
                    pistas: 5, sacos_pacote: 50, sacos_min: 600, ...(extra || {}) };
}
async function subir() {
  clpSrv = http.createServer((q, s) => {
    s.setHeader('Content-Type', 'application/json');
    s.end(JSON.stringify(vpsErro ? { ok: false, erro: 'OperationalError: database is locked' }
                                 : { ok: true, sacoleiras: leituras }));
  }).listen(PORT_CLP);
  servidor = spawn('node', [path.join(ROOT, 'server.js')], {
    env: { ...process.env, EKO_PORT: String(PORT), EKO_PORT_CB: String(PORT_CB), EKO_PORT_HTTPS: String(PORT_HTTPS),
           EKO_DB_FILE: TMP_DB, EKO_LOG_DIR: TMP_LOGS, EKO_CLP_CACHE_MS: '1',
           TZ: 'America/Sao_Paulo', EKO_PRINT_SIMULAR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servidor.stdout.on('data', () => {});
  servidor.stderr.on('data', () => {});
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(BASE + '/healthcheck'); if (r.ok) return true; } catch (e) {}
    await sleep(200);
  }
  return false;
}
function comBanco(fn) {
  const db = new DatabaseSync(TMP_DB);
  try { return fn(db); } finally { try { db.close(); } catch (e) {} }
}
const cfg = k => comBanco(db => { const r = db.prepare(`SELECT valor FROM config WHERE chave = ?`).get(k);
                                  try { return r ? JSON.parse(r.valor) : null; } catch (e) { return r.valor; } });
function criarE(db, id, seq, largura) {
  db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, fornecedor, lote, peso, codigo, sku, status,
                                     hora_impressao, cor, largura, tipo_bobina, maquina, operador)
              VALUES (?, ?, 'extrusao', 'BOBINA', '-', '-', 450, ?, 'BOB-TESTE', 'bipada', ?, 'BRANCO', ?, 'LISA', 'E1', 'TESTE')`)
    .run(id, seq, id, new Date().toISOString(), largura);
}
function criarAD(db, id, seq, sku, cor) {
  const ses = Number(db.prepare(`INSERT INTO sessoes (tipo, inicio, fim, fornecedor, bling_status, bling_id)
                                 VALUES ('outras', ?, ?, 'IKATUPLAST', 'enviado', '99001')`)
    .run(new Date().toISOString(), new Date().toISOString()).lastInsertRowid);
  db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, material_nome, fornecedor, lote, peso, codigo, sku,
                                     status, hora_impressao, hora_bipagem, cor, sessao_id)
              VALUES (?, ?, 'outras', 'BOBINA_AD', ?, 'IKATUPLAST', '-', 300, ?, ?, 'bipada', ?, ?, ?, ?)`)
    .run(id, seq, `Bobina AD ${cor}`, id, sku, new Date().toISOString(), new Date().toISOString(), cor, ses);
}
async function abertas() {
  await sleep(15);
  const r = await req('GET', '/bobinas/abertas');
  const m = {}; for (const s of (r.body && r.body.sacoleiras) || []) m[s.sacoleira] = s;
  return { status: r.status, body: r.body, P1: m.P1, P2: m.P2, P3: m.P3 };
}
const fmt = s => (s && s.bobina && s.bobina.formato) || {};

(async () => {
  console.log('\n=== SACOLEIRA P3 × CLP (a P3 chegando na resposta da VPS) ===\n');
  if (!await subir()) { console.log('Servidor de teste não subiu.'); process.exit(1); }
  try {
    comBanco(db => {
      criarE(db, 'E9940001', 9940001, '1,60');   // P3
      criarE(db, 'E9940002', 9940002, '1,60');   // P2 (controle)
      criarE(db, 'E9940003', 9940003, '1,60');   // P3, depois da AD
      criarAD(db, 'O9940001', 9940001, 'BOB.PT.1,52', 'Preta');
      db.prepare(`INSERT INTO config(chave, valor) VALUES('vps_sacoleiras_url', ?)
                  ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`).run(`http://localhost:${PORT_CLP}/api/sacoleiras/agora`);
    });
    let r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P1', 'P2', 'P3'], operador: 'SUP' });
    ok(r.status === 200, 'turno A iniciado nas três sacoleiras', r.body);

    // ── 1. VPS sem a P3 (como hoje) ─────────────────────────────────
    let a = await abertas();
    ok(a.status === 200 && !a.body.clp_erro && a.P3 && a.P3.clp === null && !a.P3.aguardando_bipe && !a.P3.cortando_sem_bobina,
       'VPS sem a P3: /bobinas/abertas responde, P3 sem leitura e sem alarme', a.P3);
    r = await req('POST', '/bobinas/baixa', { id: 'E9940001', destino: 'P3', operador: 'HOZANA' });
    ok(r.status === 200, 'bobina 1,60 E9940001 montada na P3', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'E9940002', destino: 'P2', operador: 'GISLENE' });
    ok(r.status === 200, 'bobina 1,60 E9940002 montada na P2', r.body);
    a = await abertas();
    let f3 = fmt(a.P3);
    ok(f3.sugerido === '40x50' && !f3.pelo_comprimento && f3.comprimento_mm === null && !f3.setup_detectado
       && /só roda 40x50 na P3/.test(f3.motivo || ''),
       'P3 sem CLP: 40x50 pela bobina (só roda 40x50 na P3), sem comprimento', f3);
    ok(cfg('formato_vigente_P3') === null, 'sem CLP a P3 não arma o vigilante de setup (formato_vigente_P3 vazio)', cfg('formato_vigente_P3'));
    ok(fmt(a.P2).sugerido === '40x50' && fmt(a.P2).pelo_comprimento === true && fmt(a.P2).comprimento_mm === 505,
       'na mesma rodada a P2 lê o CLP (505 mm → 40x50)', fmt(a.P2));

    // ── 2. 1ª leitura da P3 chega com o turno aberto e bobina montada ──
    ler('P3', 505);
    a = await abertas();
    f3 = fmt(a.P3);
    ok(a.P3.clp && a.P3.clp.comprimento_mm === 505 && a.P3.clp.operando === 1,
       '1ª leitura da P3: /bobinas/abertas devolve o clp da P3 (505 mm, operando)', a.P3.clp);
    ok(f3.sugerido === '40x50' && f3.pelo_comprimento === true && f3.comprimento_mm === 505 && /comprimento 505 mm/.test(f3.motivo)
       && !f3.setup_detectado && !f3.aguardando_setup,
       '1ª leitura: o formato da P3 passa a vir do comprimento (505 mm → 40x50), sem alarme', f3);
    const vig = cfg('formato_vigente_P3');
    ok(vig && vig.etq === 'E9940001' && vig.formato === '40x50' && vig.mm === 505,
       'a P3 passa a ter o vigente da bobina (40x50 a 505 mm), igual à P1/P2', vig);
    ler('P3', 506);
    a = await abertas();
    ok(fmt(a.P3).sugerido === '40x50' && !fmt(a.P3).setup_detectado, '2ª leitura (506 mm): segue 40x50, sem alarme', fmt(a.P3));

    // ── 3. "MUDOU O SETUP": P3 (um formato) não; P2 sim ──────────────
    ler('P3', 480); a = await abertas();
    ler('P3', 480); a = await abertas();
    f3 = fmt(a.P3);
    ok(f3.sugerido === '40x50' && !f3.setup_detectado && !f3.pelo_comprimento,
       'P3 com o CLP em 480 mm em 2 leituras: segue 40x50, sem "MUDOU O SETUP" (a P3 só tem 40x50)', f3);
    ler('P2', 450); a = await abertas();
    ler('P2', 450); a = await abertas();
    ok(fmt(a.P2).setup_detectado && fmt(a.P2).setup_detectado.de === '40x50' && fmt(a.P2).setup_detectado.para === '30x45',
       'controle: a P2 com 450 mm em 2 leituras dá "MUDOU O SETUP" 40x50 → 30x45', fmt(a.P2));
    ok(!fmt(a.P3).setup_detectado, 'o setup da P2 não respinga na P3', fmt(a.P3));

    // ── 4. leitura da P3 com mais de 60 min ─────────────────────────
    ler('P3', 455, {}, -61 * 60);
    a = await abertas();
    f3 = fmt(a.P3);
    ok(f3.clp_velho === true && f3.comprimento_mm === null && !f3.pelo_comprimento && f3.sugerido === '40x50' && !f3.setup_detectado,
       'leitura da P3 de 61 min atrás: atrasada (clp_velho), comprimento ignorado, 40x50 pela bobina', f3);

    // ── 5. CORTANDO SEM BOBINA na P3 ────────────────────────────────
    ler('P3', 505, {}, 30);   // 30 s depois do finalizou: dentro da folga de 2 min
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P3', fardos: 3, soltos: 0, formato: '40x50', formato_origem: 'sugerido',
                                                 formato_proximo: '40x50', acabou: true, operador: 'HOZANA' });
    ok(r.status === 200 && r.body.formato_proximo === '40x50', '✓ Bobina finalizou na P3 (próxima 40x50)', r.body);
    a = await abertas();
    ok(a.P3.aguardando_bipe === true && a.P3.formato_proximo === '40x50' && a.P3.cortando_sem_bobina === false,
       'P3 pede o bipe; leitura de 30 s depois do finalizou (folga de 2 min) não dá alarme', a.P3);
    ler('P3', 505, { operando: 1, sacos_min: 580 }, 180);
    a = await abertas();
    ok(a.P3.cortando_sem_bobina === true, 'leitura de 3 min depois do finalizou, operando: "CORTANDO SEM BOBINA BIPADA" na P3', a.P3);
    ler('P3', 505, { operando: 0, sacos_min: 0 }, 181);
    a = await abertas();
    ok(a.P3.cortando_sem_bobina === false, 'P3 parada (operando 0): sem alarme', a.P3);
    ler('P3', 505, { operando: 1, sacos_min: 0 }, 182);
    a = await abertas();
    ok(a.P3.cortando_sem_bobina === false, 'P3 "operando" com 0 sacos/min: sem alarme', a.P3);
    // Regra dos 60 min isolada da folga de 2 min: o finalizou passa a ser de
    // 3 h atrás, então as leituras abaixo são todas de DEPOIS dele.
    comBanco(db => {
      const k = 'proxima_bobina_P3';
      const px = JSON.parse(db.prepare(`SELECT valor FROM config WHERE chave = ?`).get(k).valor);
      px.em = new Date(Date.now() - 3 * 3600e3).toISOString();
      db.prepare(`UPDATE config SET valor = ? WHERE chave = ?`).run(JSON.stringify(px), k);
    });
    ler('P3', 505, { operando: 1, sacos_min: 580 }, -59 * 60);
    a = await abertas();
    ok(a.P3.cortando_sem_bobina === true, 'finalizou de 3 h atrás, leitura de 59 min atrás, operando: alarme', a.P3);
    ler('P3', 505, { operando: 1, sacos_min: 580 }, -61 * 60);
    a = await abertas();
    ok(a.P3.cortando_sem_bobina === false, 'mesma coisa com leitura de 61 min atrás (atrasada): sem alarme', a.P3);
    delete leituras.P3;
    a = await abertas();
    ok(a.status === 200 && a.P3.aguardando_bipe === true && a.P3.cortando_sem_bobina === false && a.P3.clp === null,
       'P3 some da resposta da VPS: segue pedindo o bipe, sem alarme', a.P3);

    // ── 6. bobina AD na P3: formato fixo ────────────────────────────
    ler('P3', 480, {}, 240);
    r = await req('POST', '/bobinas/baixa', { id: 'O9940001', destino: 'P3', operador: 'HOZANA' });
    ok(r.status === 200, 'bobina AD O9940001 (1,52) montada na P3 com a próxima pedida', r.body);
    a = await abertas();
    f3 = fmt(a.P3);
    ok(a.P3.bobina_ad === true && !a.P3.aguardando_bipe && f3.sugerido === '38x48' && f3.bobina_ad === true && !f3.setup_detectado,
       'AD na P3: o bipe tira o aviso; formato fixo 38x48', a.P3);
    ler('P3', 390, {}, 241); a = await abertas();
    ler('P3', 390, {}, 242); a = await abertas();
    f3 = fmt(a.P3);
    ok(f3.sugerido === '38x48' && !f3.setup_detectado && !f3.aguardando_setup,
       'AD na P3 com o CLP em 390 mm em 2 leituras: segue 38x48, sem "MUDOU O SETUP"', f3);

    // ── 7. extrusão depois da AD, CLP ainda no comprimento da AD ─────
    ler('P3', 480, {}, 243);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P3', fardos: 4, formato: '38x48', formato_origem: 'sugerido',
                                                 formato_proximo: '40x50', acabou: true, operador: 'HOZANA' });
    ok(r.status === 200, 'AD finalizada na P3 (4 milheiros), próxima 40x50', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'E9940003', destino: 'P3', operador: 'HOZANA' });
    ok(r.status === 200, 'bobina 1,60 E9940003 montada na P3', r.body);
    ler('P3', 480, {}, 244);
    a = await abertas();
    f3 = fmt(a.P3);
    ok(f3.sugerido === '40x50' && !f3.setup_detectado, 'CLP ainda em 480 mm (ajuste da AD): 40x50 escolhido, sem alarme', f3);
    ler('P3', 505, {}, 245); a = await abertas();
    ler('P3', 505, {}, 246); a = await abertas();
    f3 = fmt(a.P3);
    ok(f3.sugerido === '40x50' && f3.pelo_comprimento === true && !f3.setup_detectado && !f3.escolhido,
       'a máquina chega em 505 mm: 40x50 pelo comprimento, sem "MUDOU O SETUP"', f3);

    // ── 8. VPS fora ─────────────────────────────────────────────────
    vpsErro = true;
    a = await abertas();
    ok(a.status === 200 && a.body.clp_erro && a.P3.clp === null && fmt(a.P3).sugerido === '40x50' && !fmt(a.P3).setup_detectado,
       'VPS com erro: tela segue (clp_erro), P3 em 40x50 pela bobina, sem alarme', { erro: a.body.clp_erro, f: fmt(a.P3) });
    vpsErro = false;
    // VPS fora de verdade: conexão recusada (o catch de clpSacoleiras).
    await new Promise(res => clpSrv.close(res)); clpSrv = null;
    a = await abertas();
    ok(a.status === 200 && a.body.clp_erro && a.P3.clp === null && fmt(a.P3).sugerido === '40x50' && !fmt(a.P3).setup_detectado,
       'VPS fora (conexão recusada): tela segue (clp_erro), P3 em 40x50 pela bobina, sem alarme', { erro: a.body.clp_erro, f: fmt(a.P3) });
  } catch (e) {
    falhou++; console.log('  ERRO:', e && e.stack || e);
  } finally {
    try { servidor && servidor.kill('SIGKILL'); } catch (e) {}
    try { clpSrv && clpSrv.close(); } catch (e) {}
    await sleep(500);
    for (const p of [TMP_DB, TMP_DB + '-wal', TMP_DB + '-shm', TMP_LOGS])
      try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) {}
  }
  console.log(`\n${passou} ok, ${falhou} falha(s)\n`);
  process.exit(falhou ? 1 : 0);
})();
