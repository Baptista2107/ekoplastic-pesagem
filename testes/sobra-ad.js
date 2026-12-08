// ════════════════════════════════════════════════════════════════════
//  SOBRA DA BOBINA ALTA DENSIDADE  (08/12/2026, Gustavo)
//  ------------------------------------------------------------------
//  "A bobina AD que sobra tem de voltar normal igual as outras": sai da
//  sacoleira pelo ♻ Sobrou bobina (o refugo:true da extrusão), é repesada em
//  Outras pesagens → REFUGO com a etiqueta O antiga (desconta o TUBETE do
//  catálogo, mínimo 20 kg), sai a mesma etiqueta no layout da AD e ela pode
//  montar de novo na P2. Nada vai ao Bling.
//
//  O que este teste prova, com banco temporário e impressão simulada:
//   1. a lógica da janela de refugo (public/refugo-bobina.js): E e O, tubete,
//      mínimo de 20 kg só na AD
//   2. a AD sai da P2 como sobra, aparece em AGUARDANDO REPESAGEM e não monta
//      de novo sem repesar
//   3. a repesagem desconta o tubete (3,3 kg na 1,52), recusa < 20 kg, não
//      muda o peso da etiqueta, e o clique duplo grava UM refugo só
//   4. a etiqueta reimpressa é a da AD (tarja SOBRA, peso novo, peso original)
//   5. o leitor do Mini PC continua recusando a O que saiu, mandando ao REFUGO
//   6. a AD monta de novo na P2 (2ª montagem) e os milheiros somam
//   7. a bobina E segue igual: eixo pela largura, sem mínimo de 20 kg,
//      etiqueta da extrusão com tarja REFUGO
//
//  Como rodar:   node testes/sobra-ad.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

const RB = require('../public/refugo-bobina.js');

const ROOT = path.join(__dirname, '..');
const PORT = 13968, PORT_CB = 18968, PORT_HTTPS = 14968;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_sad_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_sad_${C}`);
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
async function derrubar() {
  try { servidor && servidor.kill('SIGKILL'); } catch (e) {}
  await sleep(700);
}
function comBanco(fn) {
  const db = new DatabaseSync(TMP_DB);
  try { return fn(db); } finally { try { db.close(); } catch (e) {} }
}
const etq = id => comBanco(db => db.prepare(`SELECT * FROM etiquetas WHERE id = ?`).get(id));
const refugosDe = id => comBanco(db => db.prepare(`SELECT * FROM bobina_refugos WHERE etiqueta_id = ? ORDER BY id`).all(id));
// O último EPL que a impressão simulada gravou (logs/print-simulado/).
function ultimoEPL() {
  const dir = path.join(TMP_LOGS, 'print-simulado');
  if (!fs.existsSync(dir)) return '';
  const fs_ = fs.readdirSync(dir).map(f => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => a.t - b.t || a.f.localeCompare(b.f));
  return fs_.length ? fs.readFileSync(path.join(dir, fs_[fs_.length - 1].f), 'utf8') : '';
}
function criarSessao(db) {
  const agora = new Date().toISOString();
  const r = db.prepare(`INSERT INTO sessoes (tipo, inicio, fim, fornecedor, bling_status, bling_id)
                        VALUES ('outras', ?, ?, 'IKATUPLAST', 'enviado', '99001')`).run(agora, agora);
  return Number(r.lastInsertRowid);
}
function criarAD(db, id, seq, sku, cor, peso, sessao) {
  db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, material_nome, fornecedor, lote, peso, codigo, sku,
                                     status, hora_impressao, hora_bipagem, cor, sessao_id)
              VALUES (?, ?, 'outras', 'BOBINA_AD', ?, 'IKATUPLAST', '-', ?, ?, ?, 'bipada', ?, ?, ?, ?)`)
    .run(id, seq, `Bobina AD ${cor} ${sku.slice(-4)}`, peso, id, sku, new Date().toISOString(),
         new Date().toISOString(), cor, sessao);
}
function criarE(db, id, seq, peso) {
  db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, fornecedor, lote, peso, codigo, sku, status,
                                     hora_impressao, cor, largura, tipo_bobina, maquina, operador)
              VALUES (?, ?, 'extrusao', 'BOBINA', '-', '-', ?, ?, 'BOB-TESTE', 'bipada', ?, 'PRETA', '1,60', 'LISA', 'E1', 'TESTE')`)
    .run(id, seq, peso, id, new Date().toISOString());
}
async function p(maq) {
  const r = await req('GET', '/bobinas/abertas');
  return r.body.sacoleiras.find(s => s.sacoleira === maq);
}

(async () => {
  console.log('\n=== SOBRA DA BOBINA ALTA DENSIDADE ===\n');

  // 1. lógica da janela de refugo
  ok(RB.lerIdRefugo('o9960001').id === 'O9960001' && RB.lerIdRefugo('o9960001').ok
     && RB.lerIdRefugo('1234').id === 'E0001234' && RB.lerIdRefugo('1234').ok
     && !RB.lerIdRefugo('R0001234').ok && !RB.lerIdRefugo('').ok,
     'janela: aceita E e O (só dígitos vira E), recusa R e vazio');
  const bAD = { id: 'O9960001', bobina_ad: true, tara_eixo: 3.3, peso: 296.7, destino: 'P2', fardos: 3 };
  const bE  = { id: 'E9960001', bobina_ad: false, tara_eixo: 8, peso: 480, destino: 'P1', fardos: 1 };
  ok(RB.taraDoRefugo(bAD).nome === 'tubete' && RB.taraDoRefugo(bE).nome === 'eixo'
     && RB.liquidoRefugo(bAD, 153.3) === 150 && RB.liquidoRefugo(bE, 5) === 0,
     'janela: AD desconta tubete, E desconta eixo, nunca negativo');
  ok(!RB.podeRegistrar(bAD, 19.9) && RB.podeRegistrar(bAD, 20) && RB.podeRegistrar(bE, 0.1) && !RB.podeRegistrar(bE, 0)
     && !RB.podeRegistrar(null, 100),
     'janela: AD só com 20 kg líquidos; E com qualquer peso acima de zero');
  ok(/milheiro/.test(RB.linhaBobina(bAD)) && !/extrusão/.test(RB.linhaBobina(bAD))
     && RB.linhaBobina(bE) === 'Peso na extrusão: 480.0 kg · saiu da Sacoleira P1 · 1 fardo(s)',
     'janela: AD em milheiros sem "extrusão"; texto da E igual ao de antes', [RB.linhaBobina(bAD), RB.linhaBobina(bE)]);

  if (!await subir()) { console.log('Servidor de teste não subiu.'); process.exit(1); }
  try {
    comBanco(db => {
      const ses = criarSessao(db);
      criarAD(db, 'O9960001', 9960001, 'BOB.PT.1,52', 'Preta', 296.7, ses);
      criarE(db, 'E9960001', 9960001, 480);
      db.prepare(`INSERT INTO config(chave, valor) VALUES('vps_sacoleiras_url', 'http://127.0.0.1:9/api')
                  ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`).run();
    });
    let r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P1', 'P2'], operador: 'SUP' });
    ok(r.status === 200, 'turno A iniciado na P1 e na P2', r.body);

    // 2. AD sai da P2 como sobra
    r = await req('POST', '/bobinas/baixa', { id: 'O9960001', destino: 'P2', operador: 'HOZANA', turno: 'A' });
    ok(r.status === 200 && r.body.bling === false, 'AD montada na P2, sem Bling', r.body);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 3, formato: '38x48', refugo: true, operador: 'HOZANA' });
    let e = etq('O9960001');
    ok(r.status === 200 && r.body.refugo === true && r.body.pacotes_total === 3
       && e.encerrada_motivo === 'refugo' && e.status === 'consumida' && e.pacotes === 3 && e.peso === 296.7,
       '♻ Sobrou bobina: a AD sai da P2 com 3 milheiros, motivo refugo, peso intacto', { r: r.body, e });
    r = await req('GET', '/bobinas/refugos');
    const ag = (r.body.aguardando || []).find(x => x.id === 'O9960001');
    ok(ag && ag.bobina_ad === true && ag.destino === 'P2' && ag.largura === '1,52',
       'AGUARDANDO REPESAGEM mostra a AD (bobina_ad, P2, 1,52)', r.body.aguardando);
    r = await req('GET', '/bobinas/O9960001');
    ok(r.status === 200 && r.body.bobina.tara_eixo === 3.3 && !r.body.bobina.refugo && r.body.bling === false,
       'consulta da O: tara do tubete 3,3 kg, sem refugo ainda', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'O9960001', destino: 'P2', operador: 'HOZANA', turno: 'A' });
    ok(r.status === 409 && r.body.ja_baixada === true, 'sem repesar, a AD não monta de novo', r.body);

    // 3. repesagem
    r = await req('POST', '/bobinas/refugo', { id: 'O9960001', peso_bruto: 22 });
    ok(r.status === 400 && /20 kg/.test(r.body.erro || '') && refugosDe('O9960001').length === 0,
       'balança 22 − tubete 3,3 = 18,7 kg: recusado (mínimo 20 kg), nada gravado', r.body);
    const [r1, r2] = await Promise.all([
      req('POST', '/bobinas/refugo', { id: 'O9960001', peso_bruto: 153.3, operador: 'BRUNO' }),
      req('POST', '/bobinas/refugo', { id: 'O9960001', peso_bruto: 153.3, operador: 'BRUNO' }),
    ]);
    const okR = [r1, r2].find(x => x.status === 200), dupR = [r1, r2].find(x => x.status !== 200);
    ok(okR && dupR && dupR.status === 409 && dupR.body.ja_refugo === true && refugosDe('O9960001').length === 1,
       'clique duplo: um 200 e um 409 "já está no estoque", UM refugo gravado', [r1, r2]);
    ok(okR && okR.body.refugo.peso === 150 && okR.body.refugo.tara === 3.3 && okR.body.etiqueta_impressa === true,
       'repesada: 153,3 − tubete 3,3 = 150,0 kg, etiqueta impressa', okR && okR.body);
    e = etq('O9960001');
    ok(e.peso === 296.7 && e.status === 'consumida' && !e.bling_pedido_id, 'etiqueta O: peso 296,7 intacto, sem pedido no Bling', e);

    // 4. etiqueta da AD
    const epl = ultimoEPL();
    ok(/BOBINA ALTA DENSIDADE/.test(epl) && /" SOBRA "/.test(epl) && /"150\.0 KG"/.test(epl)
       && /ORIG\. 296,7 KG/.test(epl) && /"O9960001"/.test(epl) && !/TIPO DA BOBINA/.test(epl) && !/E9960001/.test(epl),
       'etiqueta: layout da AD, tarja SOBRA, 150,0 kg, original 296,7, código O9960001', epl.slice(0, 900));
    r = await req('GET', '/bobinas/refugos');
    ok(!(r.body.aguardando || []).some(x => x.id === 'O9960001') && r.body.refugos.some(x => x.etiqueta_id === 'O9960001'),
       'saiu do AGUARDANDO e entrou nos refugos de hoje', r.body);
    r = await req('POST', `/bobinas/refugo/${okR.body.refugo.id}/etiqueta`);
    ok(r.status === 200 && /BOBINA ALTA DENSIDADE/.test(ultimoEPL()), 'botão 🖨 reimprime no layout da AD', r.body);

    // 5. leitor do Mini PC
    r = await req('POST', '/etiqueta/O9960001/bipar');
    ok(r.status === 409 && /REFUGO/.test(r.body.erro || '') && etq('O9960001').status === 'consumida',
       'bipar a O no leitor do Mini PC: recusado, mandando ao REFUGO', r.body);

    // 6. 2ª montagem na P2
    r = await req('POST', '/bobinas/baixa', { id: 'O9960001', destino: 'P2', operador: 'CARINE', turno: 'A' });
    ok(r.status === 200 && r.body.reaproveitada === true && r.body.bling === false, 'AD repesada monta de novo na P2', r.body);
    let s = await p('P2');
    ok(s.bobina && s.bobina.id === 'O9960001' && s.bobina.pacotes_parciais === 0 && s.bobina_ad === true
       && s.bobina.formato.sugerido === '38x48',
       'P2: a AD de novo, 2ª montagem começa do zero, 38x48', s);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 4, formato: '38x48', acabou: true, operador: 'CARINE' });
    e = etq('O9960001');
    const rfs = refugosDe('O9960001');
    const partes = comBanco(db => db.prepare(`SELECT maquina, pacotes, momento FROM bobina_parciais WHERE etiqueta_id = 'O9960001' ORDER BY id`).all());
    ok(r.status === 200 && r.body.pacotes_total === 7 && e.pacotes === 7 && e.fardos === 7 && e.encerrada_motivo === 'troca',
       '2ª montagem acaba com 4 milheiros: bobina com 7 no total', { r: r.body, e });
    ok(rfs.length === 1 && rfs[0].reaproveitado_destino === 'P2' && rfs[0].pacotes_antes === 3
       && partes.length === 2 && partes[0].pacotes === 3 && partes[1].pacotes === 4,
       'no banco: 1 refugo reaproveitado na P2 (3 antes) e 2 partes (3 + 4)', { rfs, partes });
    r = await req('POST', '/bobinas/refugo', { id: 'O9960001', peso_bruto: 50 });
    ok(r.status === 200 && r.body.refugo.peso === 46.7, 'pode sobrar de novo depois da 2ª montagem (50 − 3,3 = 46,7)', r.body);

    // 7. bobina E igual a antes
    r = await req('POST', '/bobinas/baixa', { id: 'E9960001', destino: 'P1', operador: 'GISLENE', turno: 'A' });
    ok(r.status === 200, 'E montada na P1', r.body);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P1', fardos: 1, refugo: true, operador: 'GISLENE' });
    ok(r.status === 200 && r.body.refugo === true && r.body.pacotes_total === 5, 'E sai como REFUGO com 1 fardo', r.body);
    r = await req('GET', '/bobinas/refugos');
    const agE = (r.body.aguardando || []).find(x => x.id === 'E9960001');
    ok(agE && agE.bobina_ad === false, 'E no AGUARDANDO, sem bobina_ad', r.body.aguardando);
    r = await req('GET', '/bobinas/E9960001');
    ok(r.body.bobina.tara_eixo === 8 && r.body.bobina.bobina_ad === false, 'consulta da E: eixo 8 kg (1,60)', r.body);
    r = await req('POST', '/bobinas/refugo', { id: '9960001', peso_bruto: 20 });
    ok(r.status === 200 && r.body.refugo.peso === 12 && r.body.refugo.tara === 8 && r.body.refugo.etiqueta_id === 'E9960001',
       'E: 20 − eixo 8 = 12 kg aceito (sem mínimo de 20 kg); só dígitos vira E', r.body);
    const eplE = ultimoEPL();
    ok(/TIPO DA BOBINA/.test(eplE) && /" REFUGO "/.test(eplE) && /"E9960001"/.test(eplE) && !/ALTA DENSIDADE/.test(eplE),
       'etiqueta da E: layout da extrusão com tarja REFUGO', eplE.slice(0, 600));
  } catch (e) {
    falhou++; console.log('  ERRO:', e && e.stack || e);
  } finally {
    await derrubar();
  }
  console.log(`\n${passou} ok, ${falhou} falha(s)\n`);
  process.exit(falhou ? 1 : 0);
})();
