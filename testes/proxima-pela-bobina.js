// ════════════════════════════════════════════════════════════════════
//  FORMATO DA PRÓXIMA PELA BOBINA (10/12/2026, Gustavo)
//  ------------------------------------------------------------------
//  "deixa normal, que quando bipa sabe qual o formato pela bobina e já
//  entrega os formatos disponíveis". Na P3 (um formato só, 40x50) o
//  ✓ finalizou não pergunta mais o formato da próxima: o pedido de bipe fica
//  sem formato e a bobina bipada decide — a da extrusão sai 40x50, a AD sai
//  no formato da largura dela. Na P1 e na P2 (vários formatos) nada muda.
//
//  O que este teste prova (server.js de verdade, banco temporário, VPS de
//  mentira que ainda não traz a P3, como hoje):
//   1. /bobinas/abertas: P3 com proximo_pela_bobina; P1 e P2 sem
//   2. P3, extrusão finalizada SEM formato_proximo: pede o bipe (BIPE A
//      PRÓXIMA), sem formato escolhido
//   3. bipou a AD 1,16: 29x39 pela largura, o aviso sai; desfazer devolve o
//      pedido de bipe, e o bipe de novo volta a dar 29x39
//   4. AD finalizada SEM formato_proximo: pede o bipe de novo
//   5. bipou a extrusão 1,60: 40x50 sozinha, sem "escolhido"/setup
//   6. extrusão → extrusão sem formato_proximo: 40x50 de novo
//   7. tela antiga da P3 (manda 40x50) continua aceita; 30x45 na P3 é recusado
//   8. P2: sem formato_proximo NÃO pede bipe (como antes); com 30x45 pede e a
//      bobina nova entra 30x45 escolhida; P1 idem com o formato dela
//   9. revisor de 8a64097: refugo na P3 sem formato_proximo não pede bipe;
//      AD fora do catálogo (sem formato) entrando pelo pedido e desfeita
//      devolve o pedido; com o CLP da P3 chegando, o "CORTANDO SEM BOBINA"
//      vale no pedido sem formato e o bipe com a máquina em 480 mm entra
//      40x50 pela bobina, sem "escolhido pelo operador"
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const http = require('node:http');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13972, PORT_CB = 18972, PORT_HTTPS = 14972, PORT_CLP = 13973;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_pxbob_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_pxbob_${C}`);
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
function horaLocal(segAMais) {
  return new Date(Date.now() - 3 * 3600e3 + segAMais * 1000).toISOString().slice(0, 19);
}
// VPS de mentira, sem a P3 (o CLP dela ainda não tem IP).
const leituras = {
  P1: { tempo: horaLocal(0), respondeu: 1, operando: 1, comprimento_mm: 600, pistas: 4, sacos_pacote: 45, sacos_min: 380 },
  P2: { tempo: horaLocal(0), respondeu: 1, operando: 1, comprimento_mm: 505, pistas: 5, sacos_pacote: 56, sacos_min: 700 },
};
async function subir() {
  clpSrv = http.createServer((q, s) => {
    s.setHeader('Content-Type', 'application/json');
    s.end(JSON.stringify({ ok: true, sacoleiras: leituras }));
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
              VALUES (?, ?, 'outras', 'BOBINA_AD', ?, 'IKATUPLAST', '-', 240, ?, ?, 'bipada', ?, ?, ?, ?)`)
    .run(id, seq, `Bobina AD ${cor}`, id, sku, new Date().toISOString(), new Date().toISOString(), cor, ses);
}
async function abertas() {
  await sleep(15);
  const r = await req('GET', '/bobinas/abertas');
  const m = {}; for (const s of (r.body && r.body.sacoleiras) || []) m[s.sacoleira] = s;
  return { status: r.status, body: r.body, P1: m.P1, P2: m.P2, P3: m.P3 };
}
const fmt = s => (s && s.bobina && s.bobina.formato) || {};
// ✓ finalizou como a tela nova manda na P3: sem formato_proximo.
const finalizarP3 = (fardos, formato) => req('POST', '/bobinas/finalizar',
  { sacoleira: 'P3', fardos, soltos: 0, formato, formato_origem: 'sugerido', formato_proximo: null, acabou: true, operador: 'HOZANA' });
const baixa = (id, destino) => req('POST', '/bobinas/baixa', { id, destino, operador: 'HOZANA' });

(async () => {
  console.log('\n=== FORMATO DA PRÓXIMA PELA BOBINA (P3 não pergunta; P1/P2 como antes) ===\n');
  if (!await subir()) { console.log('Servidor de teste não subiu.'); process.exit(1); }
  try {
    comBanco(db => {
      criarE(db, 'E9972001', 9972001, '1,60');   // P3, a primeira
      criarAD(db, 'O9972001', 9972001, 'BOB.VER.1,16', 'Verde');   // P3, AD 1,16 → 29x39
      criarE(db, 'E9972002', 9972002, '1,60');   // P3, depois da AD
      criarE(db, 'E9972003', 9972003, '1,60');   // P3, extrusão → extrusão
      criarE(db, 'E9972004', 9972004, '1,60');   // P3, tela antiga
      criarE(db, 'E9972011', 9972011, '1,60');   // P2
      criarE(db, 'E9972012', 9972012, '1,60');   // P2, próxima escolhida
      criarE(db, 'E9972021', 9972021, '1,60');   // P1
      criarE(db, 'E9972022', 9972022, '1,60');   // P1, próxima escolhida
      criarAD(db, 'O9972099', 9972099, 'BOB.XX.9,99', 'Cinza');   // AD fora do catálogo
      criarE(db, 'E9972031', 9972031, '1,60');   // P3, com o CLP chegando
      db.prepare(`INSERT INTO config(chave, valor) VALUES('vps_sacoleiras_url', ?)
                  ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`).run(`http://localhost:${PORT_CLP}/api/sacoleiras/agora`);
    });
    let r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P1', 'P2', 'P3'], operador: 'SUP' });
    ok(r.status === 200, 'turno A iniciado nas três sacoleiras', r.body);

    // ── 1. quem pergunta e quem não ─────────────────────────────────
    let a = await abertas();
    ok(a.P3 && a.P3.proximo_pela_bobina === true && a.P2 && a.P2.proximo_pela_bobina === false
       && a.P1 && a.P1.proximo_pela_bobina === false,
       '/bobinas/abertas: P3 não pergunta a próxima (pela bobina); P1 e P2 perguntam',
       { P1: a.P1 && a.P1.proximo_pela_bobina, P2: a.P2 && a.P2.proximo_pela_bobina, P3: a.P3 && a.P3.proximo_pela_bobina });

    // ── 2. P3: extrusão finalizada sem formato_proximo ──────────────
    r = await baixa('E9972001', 'P3');
    ok(r.status === 200, 'E9972001 (1,60) montada na P3', r.body);
    a = await abertas();
    ok(fmt(a.P3).sugerido === '40x50', 'P3 corta 40x50 pela bobina', fmt(a.P3));
    r = await finalizarP3(3, '40x50');
    ok(r.status === 200 && r.body.formato_proximo === null && r.body.proximo_pela_bobina === true,
       '✓ finalizou na P3 sem formato_proximo: aceito, próxima pela bobina', r.body);
    a = await abertas();
    ok(a.P3.aguardando_bipe === true && a.P3.formato_proximo === null && !a.P3.bobina,
       'P3 vazia pedindo o bipe (BIPE A PRÓXIMA), sem formato escolhido', a.P3);
    const px = cfg('proxima_bobina_P3');
    ok(px && px.formato === null && px.de === 'E9972001', 'pedido de bipe gravado sem formato (proxima_bobina_P3)', px);

    // ── 3. AD 1,16 bipada: 29x39 pela largura ───────────────────────
    r = await baixa('O9972001', 'P3');
    ok(r.status === 200, 'AD 1,16 O9972001 montada na P3', r.body);
    a = await abertas();
    let f3 = fmt(a.P3);
    ok(!a.P3.aguardando_bipe && a.P3.bobina_ad === true && f3.sugerido === '29x39' && f3.bobina_ad === true
       && !f3.setup_detectado && !f3.aguardando_setup,
       'o bipe tira o aviso; AD 1,16 na P3 sai 29x39, sem pergunta', { bipe: a.P3.aguardando_bipe, f: f3 });
    ok(cfg('proxima_bobina_P3') === null, 'pedido de bipe consumido', cfg('proxima_bobina_P3'));
    let vig = cfg('formato_vigente_P3');
    ok(vig && vig.etq === 'O9972001' && vig.formato === '29x39' && vig.proxima && vig.proxima.de === 'E9972001',
       'vigente da AD no formato dela, guardando o pedido para o desfazer', vig);
    r = await req('POST', '/bobinas/desfazer', { id: 'O9972001', senha: SENHA, operador: 'SUP' });
    ok(r.status === 200, 'desfazer a AD recém-montada', r.body);
    a = await abertas();
    ok(a.P3.aguardando_bipe === true && a.P3.formato_proximo === null,
       'desfazer devolve o "BIPE A PRÓXIMA" da P3, ainda pela bobina', a.P3);
    r = await baixa('O9972001', 'P3');
    a = await abertas();
    ok(r.status === 200 && fmt(a.P3).sugerido === '29x39' && !a.P3.aguardando_bipe,
       'bipou a AD de novo: 29x39', { r: r.body, f: fmt(a.P3) });

    // ── 4. AD finalizada sem formato_proximo ────────────────────────
    r = await finalizarP3(4, '29x39');
    ok(r.status === 200 && r.body.proximo_pela_bobina === true, 'AD finalizada na P3 (4 milheiros), sem formato_proximo', r.body);
    a = await abertas();
    ok(a.P3.aguardando_bipe === true && a.P3.formato_proximo === null, 'depois da AD a P3 pede o bipe, pela bobina', a.P3);

    // ── 5. extrusão depois da AD: 40x50 sozinha ─────────────────────
    r = await baixa('E9972002', 'P3');
    ok(r.status === 200, 'E9972002 (1,60) montada na P3 depois da AD', r.body);
    a = await abertas();
    f3 = fmt(a.P3);
    ok(!a.P3.aguardando_bipe && !a.P3.bobina_ad && f3.sugerido === '40x50' && !f3.setup_detectado && !f3.aguardando_setup
       && !f3.escolhido && !/escolhido/.test(f3.motivo || ''),
       'extrusão depois da AD: 40x50 sem toque, sem alarme e sem "escolhido pelo operador"', { bipe: a.P3.aguardando_bipe, f: f3 });
    vig = cfg('formato_vigente_P3');
    ok(vig && vig.etq === 'E9972002' && vig.formato === '40x50' && !vig.escolhido && vig.proxima,
       'vigente da extrusão em 40x50, sem "escolhido", guardando o pedido', vig);

    // ── 6. extrusão → extrusão ──────────────────────────────────────
    r = await finalizarP3(2, '40x50');
    ok(r.status === 200, 'E9972002 finalizada na P3 sem formato_proximo', r.body);
    r = await baixa('E9972003', 'P3');
    a = await abertas();
    ok(r.status === 200 && fmt(a.P3).sugerido === '40x50' && !a.P3.aguardando_bipe,
       'extrusão seguinte na P3: 40x50 sem toque', fmt(a.P3));

    // ── 7. tela antiga (manda 40x50) e formato que não é da P3 ──────
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P3', fardos: 1, soltos: 0, formato: '40x50',
                                                 formato_proximo: '30x45', acabou: true, operador: 'HOZANA' });
    ok(r.status === 400, 'P3 com formato_proximo 30x45: recusado (não é da P3)', r.body);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P3', fardos: 1, soltos: 0, formato: '40x50',
                                                 formato_proximo: '40x50', acabou: true, operador: 'HOZANA' });
    a = await abertas();
    ok(r.status === 200 && r.body.formato_proximo === '40x50' && a.P3.aguardando_bipe === true && a.P3.formato_proximo === '40x50',
       'tela antiga da P3 (manda 40x50): segue aceita como antes', { r: r.body, P3: a.P3 });
    r = await baixa('E9972004', 'P3');
    a = await abertas();
    ok(r.status === 200 && fmt(a.P3).sugerido === '40x50', 'bipou depois da tela antiga: 40x50', fmt(a.P3));

    // ── 8. P2 e P1: como antes ──────────────────────────────────────
    r = await baixa('E9972011', 'P2');
    ok(r.status === 200, 'E9972011 montada na P2', r.body);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 2, soltos: 0, formato: '40x50',
                                                 formato_proximo: null, acabou: true, operador: 'GISLENE' });
    a = await abertas();
    ok(r.status === 200 && !r.body.proximo_pela_bobina && !a.P2.aguardando_bipe && cfg('proxima_bobina_P2') === null,
       'P2 sem formato_proximo: NÃO vira "pela bobina" nem pede bipe (como antes)', { r: r.body, P2: a.P2 });
    r = await baixa('E9972012', 'P2');
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 2, soltos: 0, formato: '40x50',
                                                 formato_proximo: '30x45', acabou: true, operador: 'GISLENE' });
    a = await abertas();
    ok(r.status === 200 && a.P2.aguardando_bipe === true && a.P2.formato_proximo === '30x45',
       'P2 com 30x45 escolhido: pede o bipe e "vai cortar 30x45"', a.P2);
    comBanco(db => criarE(db, 'E9972013', 9972013, '1,60'));
    r = await baixa('E9972013', 'P2');
    a = await abertas();
    ok(r.status === 200 && fmt(a.P2).sugerido === '30x45' && fmt(a.P2).escolhido === true,
       'P2: a bobina nova entra no formato escolhido (30x45), CLP ainda em 505', fmt(a.P2));

    r = await baixa('E9972021', 'P1');
    ok(r.status === 200, 'E9972021 montada na P1', r.body);
    const fP1 = fmt((await abertas()).P1).sugerido;
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P1', fardos: 2, soltos: 0, formato: fP1,
                                                 formato_proximo: null, acabou: true, operador: 'CARINE' });
    a = await abertas();
    ok(r.status === 200 && !a.P1.aguardando_bipe && cfg('proxima_bobina_P1') === null,
       'P1 sem formato_proximo: não pede bipe (como antes)', { r: r.body, P1: a.P1 });

    // ── 9. revisor de 8a64097 ───────────────────────────────────────
    // P3 está com a E9972004 montada (seção 7).
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P3', fardos: 1, soltos: 0, formato: '40x50',
                                                 formato_proximo: null, refugo: true, operador: 'HOZANA' });
    a = await abertas();
    ok(r.status === 200 && r.body.refugo === true && !a.P3.aguardando_bipe && cfg('proxima_bobina_P3') === null,
       'P3: refugo sem formato_proximo não pede bipe', { r: r.body, P3: a.P3 });
    // pedido sem formato e uma AD que não está no catálogo (sem formato)
    comBanco(db => db.prepare(`INSERT INTO config(chave, valor) VALUES('proxima_bobina_P3', ?)
                               ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`)
      .run(JSON.stringify({ formato: null, de: 'E9972004', em: new Date().toISOString() })));
    r = await baixa('O9972099', 'P3');
    if (r.status === 200) {
      r = await req('POST', '/bobinas/desfazer', { id: 'O9972099', senha: SENHA, operador: 'SUP' });
      a = await abertas();
      ok(r.status === 200 && a.P3.aguardando_bipe === true && a.P3.formato_proximo === null,
         'AD sem formato entrou pelo pedido e foi desfeita: o pedido de bipe volta', { r: r.body, P3: a.P3 });
    } else {
      a = await abertas();
      ok(a.P3.aguardando_bipe === true, `AD fora do catálogo recusada (${r.status}): o pedido de bipe fica`, { r: r.body, P3: a.P3 });
    }
    // CLP da P3 chegando, pedido sem formato
    leituras.P3 = { tempo: horaLocal(180), respondeu: 1, operando: 1, comprimento_mm: 480, pistas: 5, sacos_pacote: 50, sacos_min: 600 };
    a = await abertas();
    ok(a.P3.aguardando_bipe === true && a.P3.formato_proximo === null && a.P3.cortando_sem_bobina === true,
       'CLP da P3 operando 3 min depois do pedido sem formato: "CORTANDO SEM BOBINA BIPADA"', a.P3);
    r = await baixa('E9972031', 'P3');
    a = await abertas();
    f3 = fmt(a.P3);
    ok(r.status === 200 && f3.sugerido === '40x50' && !f3.escolhido && !f3.setup_detectado && !/escolhido/.test(f3.motivo || ''),
       'bipe com a P3 em 480 mm: 40x50 pela bobina, sem "escolhido" nem setup', f3);
    leituras.P3 = { ...leituras.P3, tempo: horaLocal(181), comprimento_mm: 505 };
    a = await abertas();
    leituras.P3 = { ...leituras.P3, tempo: horaLocal(182), comprimento_mm: 505 };
    a = await abertas();
    f3 = fmt(a.P3);
    ok(f3.sugerido === '40x50' && f3.pelo_comprimento === true && !f3.setup_detectado && !f3.escolhido,
       'a P3 chega em 505 mm: 40x50 pelo comprimento, sem alarme', f3);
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
