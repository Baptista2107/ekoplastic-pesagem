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
//  E a parte (b), "identificar" a sobra pesada como bobina AD nova:
//   8. a regra pura (lib/sobra-ad.js): mesmo sku, consumida, saiu da
//      sacoleira nas últimas 24 h, sem refugo aberto, 20 kg ≤ novo < orig − 1;
//      várias → a que saiu por último; e o texto da pergunta
//      (public/refugo-bobina.js)
//   9. no servidor: a pesagem da sobra dá 409 sobra_de SEM imprimir nem
//      gravar etiqueta (2x seguidas, igual); outro item e peso no limite
//      imprimem normal; "Não, é nova" imprime e fica no log (repetir o mesmo
//      envio não imprime outra); "Sim" volta a sobra pela etiqueta antiga,
//      fora da sessão (o 2º toque não grava outro refugo); depois disso a
//      mesma pesagem não pergunta mais
//
//  Como rodar:   node testes/sobra-ad.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

const RB = require('../public/refugo-bobina.js');
const { acharSobraAD, acharSobrasAD, conferirConfirmacaoNova } = require('../lib/sobra-ad.js');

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

  // 8. regra pura da sobra pesada como bobina nova
  const agora = new Date('2026-12-08T18:00:00Z');
  const ha = h => new Date(agora.getTime() - h * 3600e3).toISOString();
  const cand = (id, o) => ({ id, tipo: 'outras', material_key: 'BOBINA_AD', sku: 'BOB.PT.1,52', status: 'consumida',
                             encerrada_em: ha(2), peso: 296.7, destino: 'P2', refugo_aberto: false, ...o });
  const nova = peso => ({ sku: 'BOB.PT.1,52', peso });
  let s8 = acharSobraAD([cand('O1')], nova(150), agora);
  ok(s8 && s8.sobra_de === 'O1' && s8.peso === 296.7 && s8.maquina === 'P2' && s8.encerrada_em === ha(2),
     'regra: AD do mesmo item que saiu há 2 h, 150 kg < 296,7 → sobra da O1', s8);
  ok(acharSobraAD([cand('O1')], nova(295.7), agora) === null && acharSobraAD([cand('O1')], nova(295.6), agora) !== null,
     'regra: precisa ser menor que o original − 1 kg (295,7 não, 295,6 sim)');
  ok(acharSobraAD([cand('O1')], nova(19.9), agora) === null && acharSobraAD([cand('O1')], nova(20), agora) !== null,
     'regra: abaixo de 20 kg não é bobina, 20 kg é');
  ok(acharSobraAD([cand('O1', { sku: 'BOB.PT.1,16' })], nova(150), agora) === null
     && acharSobraAD([cand('O1', { status: 'bipada' })], nova(150), agora) === null
     && acharSobraAD([cand('O1', { refugo_aberto: true })], nova(150), agora) === null
     && acharSobraAD([cand('O1', { encerrada_em: null })], nova(150), agora) === null
     && acharSobraAD([cand('O1', { tipo: 'extrusao' })], nova(150), agora) === null
     && acharSobraAD([cand('O1', { material_key: 'APARA' })], nova(150), agora) === null,
     'regra: outro item, em estoque, sobra já de volta, montada, E ou apara → não pergunta');
  ok(acharSobraAD([cand('O1', { encerrada_em: ha(24.01) })], nova(150), agora) === null
     && acharSobraAD([cand('O1', { encerrada_em: ha(23.99) })], nova(150), agora) !== null
     && acharSobraAD([cand('O1', { encerrada_em: ha(-1) })], nova(150), agora) === null,
     'regra: só o que saiu nas últimas 24 h (nem depois de agora)');
  s8 = acharSobraAD([cand('O1', { encerrada_em: ha(5) }), cand('O2', { encerrada_em: ha(1) }), cand('O3', { encerrada_em: ha(3) })],
                    nova(150), agora);
  ok(s8 && s8.sobra_de === 'O2', 'regra: várias → a que saiu por último (O2)', s8);
  // cenário do revisor: O1 saiu pelo ♻ às 08:00 (aguardando), O2 acabou pelo ✓ às 14:00
  s8 = acharSobraAD([cand('O1', { encerrada_em: ha(7), encerrada_motivo: 'refugo' }),
                     cand('O2', { encerrada_em: ha(1), encerrada_motivo: 'troca' })], nova(150), agora);
  ok(s8 && s8.sobra_de === 'O1', 'regra: a aguardando repesagem (O1, ♻ há 7 h) vem antes da que acabou pelo ✓ (O2, há 1 h)', s8);
  s8 = acharSobraAD([cand('O1', { encerrada_em: ha(7), encerrada_motivo: 'refugo' }),
                     cand('O3', { encerrada_em: ha(3), encerrada_motivo: 'refugo' }),
                     cand('O2', { encerrada_em: ha(1), encerrada_motivo: 'finalizada' })], nova(150), agora);
  ok(s8 && s8.sobra_de === 'O3', 'regra: entre as aguardando, a que saiu por último (O3)', s8);
  // lista inteira (revisor de 7938a2b): a tela mostra uma O por botão
  const l8 = acharSobrasAD([cand('O1', { encerrada_em: ha(7), encerrada_motivo: 'refugo' }),
                            cand('O3', { encerrada_em: ha(3), encerrada_motivo: 'refugo' }),
                            cand('O2', { encerrada_em: ha(1), encerrada_motivo: 'troca' }),
                            cand('O9', { sku: 'BOB.PT.1,16' })], nova(150), agora);
  ok(l8.map(x => x.sobra_de).join() === 'O3,O1,O2' && l8[0].aguardando === true && l8[2].aguardando === false,
     'regra: a lista leva todas na ordem (aguardando antes, a mais nova primeiro), sem outro item', l8);
  ok(acharSobrasAD([cand('O1')], nova(19), agora).length === 0, 'regra: lista vazia quando não serve nenhuma');
  // "Não, é nova" conferido no servidor
  const sem = () => null;
  const p8 = { sobra_de: ['O1', 'O3'], peso_bruto: 153.3 };
  ok(conferirConfirmacaoNova(p8, 153.3, l8.filter(x => x.sobra_de !== 'O2'), sem) === null,
     'confirmação: mesma pergunta, mesmo peso, nenhuma nova → pode imprimir');
  ok(conferirConfirmacaoNova(p8, 153.3, [], id => (id === 'O3' ? { peso: 150 } : null)).motivo === 'ja_voltou'
     && conferirConfirmacaoNova(p8, 153.3, [], id => (id === 'O3' ? { peso: 150 } : null)).sobra_de === 'O3',
     'confirmação: uma O perguntada voltou como sobra (outra aba) → recusa citando a O3');
  ok(conferirConfirmacaoNova(p8, 160, [], sem).motivo === 'peso_mudou' && conferirConfirmacaoNova(p8, 153.35, [], sem) === null,
     'confirmação: peso diferente do da pergunta → recusa (±0,05 kg)');
  ok(conferirConfirmacaoNova(p8, 153.3, l8, sem).motivo === 'candidata_nova'
     && conferirConfirmacaoNova(undefined, 153.3, l8, sem).motivo === 'sem_pergunta'
     && conferirConfirmacaoNova({ sobra_de: [], peso_bruto: 1 }, 1, l8, sem).motivo === 'sem_pergunta',
     'confirmação: candidata que o operador não viu, ou sem a pergunta (tela velha) → pergunta de novo');
  ok(acharSobraAD(null, nova(150), agora) === null && acharSobraAD([], nova(150), agora) === null
     && acharSobraAD([cand('O1')], { sku: 'BOB.PT.1,52', peso: 'x' }, agora) === null,
     'regra: sem candidata ou peso ilegível → null');
  const tp = RB.textoPerguntaSobra({ sobra_de: 'O0000123', peso: 296.7, maquina: 'P2', encerrada_em: '2026-12-08T17:05:00Z',
                                     peso_liquido: 150 }, agora);
  ok(tp.pergunta === 'É a sobra da O0000123 (296,7 kg, saiu da P2 às 14:05)?' && tp.sim === 'Sim, é a sobra'
     && tp.nao === 'Não, é bobina nova' && /150,0 kg/.test(tp.detalhe),
     'texto: "É a sobra da O0000123 (296,7 kg, saiu da P2 às 14:05)?" com hora da fábrica', tp);
  const tpOntem = RB.textoPerguntaSobra({ sobra_de: 'O1', peso: 300, maquina: 'P2', encerrada_em: '2026-12-07T23:30:00Z',
                                         peso_liquido: 40 }, agora);
  ok(/saiu da P2 em 07\/12 às 20:30\)\?$/.test(tpOntem.pergunta), 'texto: saída de ontem leva o dia', tpOntem.pergunta);
  const d409 = { peso_bruto: 153.3 };
  ok(!RB.pesoMudou(d409, 153.3, true) && !RB.pesoMudou(d409, 153.35, true)
     && RB.pesoMudou(d409, 153.4, true) && RB.pesoMudou(d409, 0, true) && RB.pesoMudou(d409, 153.3, false)
     && RB.pesoMudou({}, 153.3, true),
     '"Não, é nova": só imprime com o mesmo peso da pergunta e a balança estável');
  ok(tp.opcoes.length === 1 && tp.opcoes[0].id === 'O0000123' && tp.opcoes[0].texto === 'Sim, é a sobra'
     && JSON.stringify(RB.perguntaRespondida({ sobra_de: 'O0000123', peso_bruto: 153.3 })) === '{"sobra_de":["O0000123"],"peso_bruto":153.3}',
     'tela, uma candidata: um botão "Sim, é a sobra"; o "Não" leva a O perguntada e o bruto');
  const dL = { sobra_de: 'O5', peso: 240, maquina: 'P2', encerrada_em: '2026-12-08T17:05:00Z', peso_liquido: 100, peso_bruto: 102.5,
               candidatas: [{ sobra_de: 'O5', peso: 240, maquina: 'P2', encerrada_em: '2026-12-08T17:05:00Z', aguardando: true },
                            { sobra_de: 'O3', peso: 237, maquina: 'P2', encerrada_em: '2026-12-08T12:40:00Z', aguardando: true }] };
  const tL = RB.textoPerguntaSobra(dL, agora);
  ok(tL.pergunta === 'Esta bobina é a sobra de qual destas?' && tL.opcoes.map(o => o.id).join() === 'O5,O3'
     && tL.opcoes[1].texto === 'O3 · P2 · saiu às 09:40 · 237,0 kg · aguardando repesagem'
     && JSON.stringify(RB.perguntaRespondida(dL).sobra_de) === '["O5","O3"]',
     'tela, duas candidatas: um botão por O (máquina, hora, peso); o "Não" leva as duas', tL.opcoes);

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
    r = await req('POST', '/etiqueta/O9960001/bipar');
    ok(r.status === 409 && /já saiu da sacoleira P2\. Se sobrou bobina, pese em REFUGO/.test(r.body.erro || '')
       && etq('O9960001').status === 'consumida',
       'bipar no leitor do Mini PC a O que saiu: recusado, mandando pesar em REFUGO', r.body);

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

    // 5. leitor do Mini PC (com a sobra já pesada: manda ao coletor)
    r = await req('POST', '/etiqueta/O9960001/bipar');
    ok(r.status === 409 && /já voltou ao estoque como sobra \(150\.0 kg\).*coletor/.test(r.body.erro || '')
       && etq('O9960001').status === 'consumida',
       'bipar a O com a sobra já pesada: recusado, dizendo que já voltou e é pelo coletor', r.body);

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

    // 9. sobra pesada como bobina AD nova
    let sesAb;
    comBanco(db => {
      criarAD(db, 'O9960002', 9960002, 'BOB.VER.1,16', 'Verde', 237, criarSessao(db));
      sesAb = Number(db.prepare(`INSERT INTO sessoes (tipo, inicio, fornecedor) VALUES ('outras', ?, 'IKATUPLAST')`)
        .run(new Date().toISOString()).lastInsertRowid);
    });
    const nImpressas = () => { const d = path.join(TMP_LOGS, 'print-simulado'); return fs.existsSync(d) ? fs.readdirSync(d).length : 0; };
    const naSessao = () => comBanco(db => db.prepare(`SELECT id, sku, peso FROM etiquetas WHERE sessao_id = ? ORDER BY id`).all(sesAb));
    const logTxt = () => fs.readdirSync(TMP_LOGS).filter(f => f.endsWith('.log'))
      .map(f => fs.readFileSync(path.join(TMP_LOGS, f), 'utf8')).join('\n');
    r = await req('POST', '/bobinas/baixa', { id: 'O9960002', destino: 'P2', operador: 'HOZANA', turno: 'A' });
    ok(r.status === 200, 'AD 1,16 (237 kg) montada na P2', r.body);
    // o operador tocou ✓ Bobina finalizou, mas sobrou bobina
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 2, formato: '29x39', acabou: true, operador: 'HOZANA' });
    ok(r.status === 200 && etq('O9960002').encerrada_motivo === 'troca', 'AD 1,16 sai pelo ✓ Bobina finalizou', r.body);
    let imp0 = nImpressas();
    const pesagem = (tok, bruto, extra) => req('POST', '/etiquetas/outras',
      { sessao_id: sesAb, item_codigo: 'BOB.VER.1,16', peso: bruto, peso_bruto: bruto, clientToken: tok, ...(extra || {}) });
    r = await pesagem('sad-1', 102.5);
    ok(r.status === 409 && r.body.sobra_de === 'O9960002' && r.body.peso === 237 && r.body.maquina === 'P2'
       && r.body.encerrada_em === etq('O9960002').encerrada_em && r.body.peso_liquido === 100 && r.body.peso_bruto === 102.5,
       'pesagem de 102,5 − tubete 2,5 = 100 kg: 409 "sobra da O9960002" (237 kg, P2)', r.body);
    ok(nImpressas() === imp0 && naSessao().length === 0, 'nada impresso, nenhuma etiqueta na sessão', { imp: nImpressas() - imp0, s: naSessao() });
    r = await pesagem('sad-1', 102.5);
    ok(r.status === 409 && r.body.sobra_de === 'O9960002' && nImpressas() === imp0 && naSessao().length === 0,
       '2ª vez seguida: a mesma pergunta, ainda nada impresso', r.body);
    r = await pesagem('sad-2', 235.5);   // 233 kg ≥ 237 − 1? não: 233 < 236 → pergunta
    ok(r.status === 409, '233 kg (< 237 − 1) também pergunta', r.body);
    r = await pesagem('sad-3', 238.5);   // 236 kg = 237 − 1 → bobina inteira, imprime
    ok(r.status === 200 && r.body.id && !r.body.sobra_de && naSessao().length === 1,
       '236 kg (= 237 − 1, bobina inteira): imprime normal', r.body);
    r = await req('POST', '/etiquetas/outras', { sessao_id: sesAb, item_codigo: 'BOB.PT.1,16', peso: 102.5, peso_bruto: 102.5, clientToken: 'sad-4' });
    ok(r.status === 200 && r.body.id && naSessao().length === 2, 'mesmo peso de outro item (Preta 1,16): imprime normal', r.body);

    // "Não, é bobina nova": o servidor confere a pergunta respondida
    imp0 = nImpressas();
    const perg2 = { sobra_de: ['O9960002'], peso_bruto: 102.5 };
    r = await pesagem('sad-1', 102.5, { confirmar_nova: true });
    ok(r.status === 409 && r.body.sobra_de === 'O9960002' && nImpressas() === imp0 && naSessao().length === 2,
       '"Não" sem a pergunta respondida (tela velha): pergunta de novo, nada impresso', r.body);
    r = await pesagem('sad-1', 105, { confirmar_nova: true, pergunta: perg2 });
    ok(r.status === 409 && r.body.peso_mudou === true && !r.body.sobra_de && nImpressas() === imp0 && naSessao().length === 2,
       '"Não" com peso diferente do da pergunta (102,5 → 105): recusado, nada impresso', r.body);
    r = await pesagem('sad-1', 102.5, { confirmar_nova: true, pergunta: perg2 });
    const novaId = r.body && r.body.id;
    ok(r.status === 200 && novaId && naSessao().some(x => x.id === novaId && x.peso === 100) && nImpressas() === imp0 + 1,
       '"Não, é bobina nova" com a pergunta: imprime a O nova de 100 kg na sessão', r.body);
    ok(/Bobina AD NOVA BOB\.VER\.1,16 de 100 kg \(bruto 102\.5\) pesada com O9960002 perguntada\(s\) como sobra: o operador confirmou que é bobina nova/.test(logTxt()),
       'log: registrou que o operador confirmou bobina nova com a O9960002 parecida',
       (logTxt().match(/[^\n]*O9960002[^\n]*/g) || []).slice(-3));
    r = await pesagem('sad-1', 102.5);
    ok(r.status === 200 && r.body.idempotente === true && r.body.id === novaId && nImpressas() === imp0 + 1,
       'o mesmo envio de novo (rede/toque duplo): devolve a mesma O, sem pergunta e sem imprimir outra', r.body);
    comBanco(db => db.prepare(`UPDATE etiquetas SET status = 'cancelada' WHERE id = ?`).run(novaId));

    // "Sim, é a sobra"
    const antesSessao = naSessao().length;
    imp0 = nImpressas();
    const [s1, s2] = await Promise.all([
      req('POST', '/bobinas/refugo', { id: 'O9960002', peso_bruto: 102.5, sobra_reconhecida: true }),
      req('POST', '/bobinas/refugo', { id: 'O9960002', peso_bruto: 102.5, sobra_reconhecida: true }),
    ]);
    const sOk = [s1, s2].find(x => x.status === 200), sDup = [s1, s2].find(x => x.status !== 200);
    ok(sOk && sOk.body.refugo.peso === 100 && sOk.body.refugo.tara === 2.5 && sDup && sDup.body.ja_refugo === true
       && refugosDe('O9960002').length === 1,
       '"Sim, é a sobra" (2 toques): UM refugo de 100 kg (102,5 − tubete 2,5) na O9960002', [s1, s2]);
    ok(naSessao().length === antesSessao && nImpressas() === imp0 + 1 && /"O9960002"/.test(ultimoEPL()) && /" SOBRA "/.test(ultimoEPL()),
       'a sobra não entra na sessão (pedido de compra); sai só a etiqueta O9960002 com tarja SOBRA', { n: naSessao().length });
    ok(/SOBRA AD: O9960002 .* reconhecida na pesagem de bobina AD nova/.test(logTxt()), 'log: sobra reconhecida na pesagem',
       (logTxt().match(/[^\n]*SOBRA AD: O9960002[^\n]*/g) || []));
    r = await pesagem('sad-5', 102.5);
    ok(r.status === 200 && r.body.id && !r.body.sobra_de, 'com a sobra já de volta, a mesma pesagem não pergunta mais', r.body);
    // duas abas (revisor de 7938a2b): a aba B tinha a pergunta da O9960002
    // aberta; a aba A respondeu "Sim" (acima). O "Não" da B é recusado.
    imp0 = nImpressas();
    const nSes = naSessao().length;
    r = await pesagem('sad-7', 102.5, { confirmar_nova: true, pergunta: perg2 });
    ok(r.status === 409 && r.body.voltou_sobra_de === 'O9960002' && /já voltou como sobra/.test(r.body.erro || '')
       && !r.body.sobra_de && nImpressas() === imp0 && naSessao().length === nSes,
       'duas abas: "Não" depois do "Sim" da outra → recusado ("já voltou como sobra da O9960002"), nada impresso', r.body);

    // 10. cenário do revisor no servidor: O9960003 e O9960005 saem pelo ♻
    //     (as duas aguardando); depois O9960004, do mesmo item, acaba pelo ✓.
    comBanco(db => {
      const ses2 = criarSessao(db);
      criarAD(db, 'O9960003', 9960003, 'BOB.VER.1,16', 'Verde', 237, ses2);
      criarAD(db, 'O9960004', 9960004, 'BOB.VER.1,16', 'Verde', 236, ses2);
      criarAD(db, 'O9960005', 9960005, 'BOB.VER.1,16', 'Verde', 240, ses2);
    });
    const sai = async (id, refugo) => {
      await req('POST', '/bobinas/baixa', { id, destino: 'P2', operador: 'HOZANA', turno: 'A' });
      const x = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 1, formato: '29x39', operador: 'HOZANA',
                                                        ...(refugo ? { refugo: true } : { acabou: true }) });
      await sleep(20);
      return x;
    };
    r = await sai('O9960003', true);
    ok(r.status === 200 && etq('O9960003').encerrada_motivo === 'refugo', 'O9960003 sai pelo ♻ Sobrou bobina (aguardando)', r.body);
    r = await sai('O9960005', true);
    ok(r.status === 200 && etq('O9960005').encerrada_motivo === 'refugo', 'O9960005 também sai pelo ♻ (aguardando)', r.body);
    r = await sai('O9960004', false);
    ok(r.status === 200 && etq('O9960004').encerrada_em > etq('O9960005').encerrada_em, 'O9960004 acaba pelo ✓ por último', r.body);
    r = await pesagem('sad-6', 102.5);
    const cands = ((r.body && r.body.candidatas) || []).map(c => c.sobra_de).join();
    ok(r.status === 409 && cands === 'O9960005,O9960003,O9960004' && r.body.sobra_de === 'O9960005'
       && r.body.candidatas[0].aguardando === true && r.body.candidatas[2].aguardando === false,
       '409 leva a LISTA: as duas aguardando (a mais nova primeiro) e depois a que acabou pelo ✓', r.body);
    // o operador escolhe a mais antiga (O9960003) no botão dela
    r = await req('POST', '/bobinas/refugo', { id: 'O9960003', peso_bruto: 102.5, sobra_reconhecida: true });
    ok(r.status === 200 && refugosDe('O9960003').length === 1 && refugosDe('O9960005').length === 0
       && /"O9960003"/.test(ultimoEPL()), 'botão da O9960003: a sobra vai para ela (não para a O9960005), etiqueta O9960003', r.body);
    r = await pesagem('sad-8', 102.5);
    ok(r.status === 409 && r.body.candidatas.map(c => c.sobra_de).join() === 'O9960005,O9960004',
       'a O9960003 sai da lista; as outras continuam', r.body);
    // "Não" vendo só uma delas (a lista mudou sem o operador ver) → pergunta de novo
    r = await pesagem('sad-8', 102.5, { confirmar_nova: true, pergunta: { sobra_de: ['O9960005'], peso_bruto: 102.5 } });
    ok(r.status === 409 && r.body.candidatas && r.body.candidatas.length === 2,
       '"Não" sem ter visto a O9960004 na lista: pergunta de novo, com as duas', r.body);
  } catch (e) {
    falhou++; console.log('  ERRO:', e && e.stack || e);
  } finally {
    await derrubar();
  }
  console.log(`\n${passou} ok, ${falhou} falha(s)\n`);
  process.exit(falhou ? 1 : 0);
})();
