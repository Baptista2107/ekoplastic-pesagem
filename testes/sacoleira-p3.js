// ════════════════════════════════════════════════════════════════════
//  SACOLEIRA P3 (10/12/2026, Gustavo) — o que a 3ª máquina muda no coletor
//
//  A P3 corta 40x50 (bobina da extrusão) e milheiro da bobina AD. Testa,
//  com o server.js de verdade e banco temporário:
//   1. "P3" vale como destino; "P4" é recusado (baixa e finalizar)
//   2. trava de largura: bobina 1,75 (só 35x45) não monta na P3; 1,60 monta;
//      na P2 a 1,75 continua montando como antes
//   3. encerrar P1/P2 e já iniciar o próximo: abre só na P1/P2 (a P3 sem
//      turno espera o Iniciar, como sempre foi)
//   4. resumo do turno fechado (?fechado=1): turno antigo da P3 não entra
//      no resumo do encerramento de P1/P2
//   5. a P3 tem um formato só: formatos_maquina = ['40x50']
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13993, PORT_CB = 18993, PORT_HTTPS = 14993;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_p3_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_p3_${C}`);
const SENHA = '1234';

let passou = 0, falhou = 0, servidor;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', JSON.stringify(extra).slice(0, 600)); }
}
async function req(metodo, rota, corpo) {
  const opc = { method: metodo, headers: {} };
  if (corpo !== undefined) { opc.body = JSON.stringify(corpo); opc.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(BASE + rota, opc);
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}
async function subir() {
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
const etq = id => comBanco(db => db.prepare(`SELECT * FROM etiquetas WHERE id = ?`).get(id));
function criarE(db, id, seq, largura) {
  db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, fornecedor, lote, peso, codigo, sku, status,
                                     hora_impressao, cor, largura, tipo_bobina, maquina, operador)
              VALUES (?, ?, 'extrusao', 'BOBINA', '-', '-', 400, ?, 'BOB-TESTE', 'bipada', ?, 'BRANCO', ?, 'LISA', 'E1', 'TESTE')`)
    .run(id, seq, id, new Date().toISOString(), largura);
}
async function p(maq) {
  const r = await req('GET', '/bobinas/abertas');
  return r.body.sacoleiras.find(s => s.sacoleira === maq);
}
const turnosAbertos = async () => (await req('GET', '/bobinas/turno-corte')).body.sacoleiras;

(async () => {
  console.log('\n=== SACOLEIRA P3 NO COLETOR ===\n');
  if (!await subir()) { console.log('Servidor de teste não subiu.'); process.exit(1); }
  try {
    comBanco(db => {
      criarE(db, 'E9930001', 9930001, '1,75');
      criarE(db, 'E9930002', 9930002, '1,60');
      criarE(db, 'E9930003', 9930003, '1,75');
      criarE(db, 'E9930004', 9930004, '1,60');
      db.prepare(`INSERT INTO config(chave, valor) VALUES('vps_sacoleiras_url', 'http://127.0.0.1:9/api')
                  ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`).run();
    });

    // 5. P3 com um formato só; aparece nas listas
    let s3 = await p('P3');
    ok(s3 && JSON.stringify(s3.formatos_maquina) === '["40x50"]' && s3.aceita_ad === true,
       'P3 nas sacoleiras: formatos_maquina só 40x50, aceita AD', s3);

    // P3 roda um turno A e fecha sozinha (ex.: parou à tarde)
    let r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P3'], operador: 'SUP' });
    ok(r.status === 200, 'turno A iniciado só na P3', r.body);
    let t = await turnosAbertos();
    r = await req('POST', '/bobinas/turno-corte/encerrar', { senha: SENHA, maquinas: ['P3'], operador: 'SUP' });
    ok(r.status === 200, 'turno A da P3 encerrado (sem próximo)', r.body);
    await sleep(20);

    // P1 e P2 no turno A
    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P1', 'P2'], operador: 'SUP' });
    ok(r.status === 200, 'turno A iniciado na P1 e na P2', r.body);

    // 1. destino P4 recusado
    r = await req('POST', '/bobinas/baixa', { id: 'E9930002', destino: 'P4', operador: 'HOZANA', turno: 'A' });
    ok(r.status === 400 && etq('E9930002').status === 'bipada', 'destino P4 é recusado, bobina fica em estoque', r.body);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P4', fardos: 1 });
    ok(r.status === 400, 'finalizar na P4 é recusado', r.body);

    // 3. encerrar P1/P2 e já iniciar o C: a P3 (sem turno) entra junto
    t = await turnosAbertos();
    const ids = t.filter(x => x.turno).map(x => x.turno.id);
    r = await req('POST', '/bobinas/turno-corte/encerrar', { senha: SENHA, maquinas: ['P1', 'P2'], operador: 'SUP',
                                                             proximo: 'C', turnos_ids: ids });
    ok(r.status === 200 && r.body.iniciado && JSON.stringify(r.body.iniciado.maquinas) === '["P1","P2"]',
       'encerrar P1/P2 com próximo C: o C abre na P1 e na P2', r.body);

    // 4. resumo do encerramento: só P1 e P2 (a P3 fechou o A dela antes)
    r = await req('GET', '/bobinas/do-turno?fechado=1');
    const comT = r.body.sacoleiras.filter(x => x.turno).map(x => x.sacoleira);
    ok(JSON.stringify(comT) === '["P1","P2"]', 'resumo do turno fechado: P1 e P2, sem o turno antigo da P3', r.body.sacoleiras.map(x => [x.sacoleira, x.turno && x.turno.fim]));

    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'C', maquinas: ['P3'], operador: 'SUP' });
    t = await turnosAbertos();
    ok(r.status === 200 && t.every(x => x.turno && x.turno.turno === 'C'), 'Iniciar põe a P3 no C: as três no turno C',
       t.map(x => [x.sacoleira, x.turno && x.turno.turno]));

    // 2. trava de largura
    r = await req('POST', '/bobinas/baixa', { id: 'E9930001', destino: 'P3', operador: 'HOZANA', turno: 'C' });
    ok(r.status === 400 && r.body.largura_nao_serve === true && /só corta 40x50/.test(r.body.erro || '')
       && etq('E9930001').status === 'bipada' && !(await p('P3')).bobina,
       'bobina 1,75 (35x45) recusada na P3, fica em estoque', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'E9930002', destino: 'P3', operador: 'HOZANA', turno: 'C' });
    s3 = await p('P3');
    ok(r.status === 200 && etq('E9930002').destino === 'P3' && s3.bobina && s3.bobina.id === 'E9930002',
       'bobina 1,60 monta na P3', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'E9930003', destino: 'P2', operador: 'HOZANA', turno: 'C' });
    ok(r.status === 200 && etq('E9930003').destino === 'P2', 'na P2 a 1,75 monta como antes (trava só na P3)', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'E9930004', destino: 'P1', operador: 'HOZANA', turno: 'C' });
    ok(r.status === 200 && etq('E9930004').destino === 'P1', 'na P1 a 1,60 monta como antes', r.body);
  } catch (e) {
    falhou++; console.log('  ERRO:', e && e.stack || e);
  } finally {
    try { servidor && servidor.kill('SIGKILL'); } catch (e) {}
    await sleep(500);
  }
  console.log(`\n${passou} ok, ${falhou} falha(s)\n`);
  process.exit(falhou ? 1 : 0);
})();
