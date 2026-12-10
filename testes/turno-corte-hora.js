// ════════════════════════════════════════════════════════════════════
//  TURNO DO CORTE QUE PASSOU DA HORA  (17/11/2026, Gustavo)
//  ------------------------------------------------------------------
//  Em 17/11 o Turno C ficou aberto até 08:20, e as bobinas do A entraram
//  nele. Agora o coletor avisa (card piscando + aviso na bipagem) quando o
//  turno aberto passa da hora de fim (A 18h, EXTRA 22h, C 6h) com 15 min de
//  folga. Não fecha nada sozinho.
//
//  O que este teste prova:
//   1. a regra pura (lib/turno-corte-hora.js): fim de cada turno, virada da
//      meia-noite, folga de 15 min, turno fechado / desconhecido / início
//      ilegível sem aviso, os encerramentos REAIS medidos de 05 a 17/11
//      sem aviso, e turno aberto depois da própria hora de fim avisando já
//   1b. o texto (public/turno-atrasado.js): por sacoleira, escapado, "há …"
//      com os minutos do Mini PC
//   2. no servidor real: GET /bobinas/turno-corte manda `atrasado` no turno C
//      aberto anteontem às 22h e null no turno recém-aberto (não depende da
//      hora em que roda)
//   3. a tela usa o `atrasado` (card e bipagem) — conferência do HTML
//
//  Como rodar:   node testes/turno-corte-hora.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

process.env.TZ = 'America/Sao_Paulo';   // antes do 1º Date: a regra é em hora local
const H = require('../lib/turno-corte-hora');
const T = require('../public/turno-atrasado.js');

const ROOT = path.join(__dirname, '..');
const PORT = 13971, PORT_CB = 18971, PORT_HTTPS = 14971;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_tch_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_tch_${C}`);
const SENHA = '1234';
let passou = 0, falhou = 0, servidor;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', JSON.stringify(extra).slice(0, 400)); }
}
// hora local de São Paulo (-03:00) → ISO UTC, como o Mini PC grava
const L = s => new Date(s + '-03:00').toISOString();

function regraPura() {
  console.log('\n— 1. regra pura —');
  const fim = (t, ini) => { const f = H.fimPrevistoTurnoCorte(t, L(ini)); return f && f.toISOString(); };
  ok(fim('A', '2026-11-17T06:00:00') === L('2026-11-17T18:00:00'), 'A aberto às 06:00 acaba às 18:00 do mesmo dia');
  ok(fim('EXTRA', '2026-11-16T18:22:24') === L('2026-11-16T22:00:00'), 'EXTRA aberto às 18:22 acaba às 22:00');
  ok(fim('C', '2026-11-16T22:01:32') === L('2026-11-17T06:00:00'), 'C aberto às 22:01 acaba às 06:00 do DIA SEGUINTE');
  ok(fim('C', '2026-11-06T20:35:14') === L('2026-11-07T06:00:00'), 'C aberto cedo (20:35) também acaba às 06:00 seguinte');
  ok(fim('C', '2026-11-17T00:30:00') === L('2026-11-17T06:00:00'), 'C aberto depois da meia-noite acaba às 06:00 do MESMO dia');
  ok(H.fimPrevistoTurnoCorte('X', L('2026-11-17T06:00:00')) === null, 'turno desconhecido: sem hora de fim');
  ok(H.fimPrevistoTurnoCorte('A', 'lixo') === null && H.fimPrevistoTurnoCorte('A', null) === null,
     'início ilegível ou vazio: sem hora de fim');

  // O caso de 17/11: C aberto 16/11 22:01, ninguém encerrou.
  const c17 = { turno: 'C', inicio: L('2026-11-16T22:01:32'), fim: null };
  ok(H.turnoCorteAtrasado(c17, L('2026-11-17T06:14:00')) === null, 'C às 06:14 (14 min depois): ainda sem aviso (folga 15)');
  const a = H.turnoCorteAtrasado(c17, L('2026-11-17T06:15:00'));
  ok(a && a.minutos === 15 && a.fim_previsto === L('2026-11-17T06:00:00'), 'C às 06:15: AVISA, passou 15 min das 06:00', a);
  const a2 = H.turnoCorteAtrasado(c17, L('2026-11-17T08:20:00'));
  ok(a2 && a2.minutos === 140, 'C às 08:20 (a correção de 17/11): 140 min de atraso', a2);
  ok(H.turnoCorteAtrasado({ ...c17, fim: L('2026-11-17T08:20:00') }, L('2026-11-17T09:00:00')) === null,
     'turno já encerrado: nunca avisa');
  ok(H.turnoCorteAtrasado(null) === null && H.turnoCorteAtrasado({ turno: 'Z', inicio: c17.inicio }, L('2026-11-18T00:00:00')) === null,
     'sem turno ou turno desconhecido: sem aviso');
  ok(H.turnoCorteAtrasado({ turno: 'A', inicio: L('2026-11-17T06:00:00') }, L('2026-11-17T11:00:00')) === null,
     'A no meio do turno: sem aviso');
  ok(a && a.fim_hora === '06:00' && a2.fim_hora === '06:00', 'manda a hora de fim já escrita (relógio do Mini PC): 06:00', a);

  // Revisor 17/11: turno aberto DEPOIS da própria hora de fim ficava ~24 h sem aviso.
  const depois = [['C', '2026-11-17T06:05:00', '2026-11-17T06:20:00', '06:00'],
                  ['A', '2026-11-17T18:20:00', '2026-11-17T18:35:00', '18:00'],
                  ['EXTRA', '2026-11-17T22:05:00', '2026-11-17T22:20:00', '22:00']];
  for (const [tn, ini, ag, h] of depois) {
    const x = H.turnoCorteAtrasado({ turno: tn, inicio: L(ini) }, L(ag));
    ok(x && x.fim_hora === h && x.fim_previsto === L(ini.slice(0, 11) + h + ':00'),
       `${tn} aberto às ${ini.slice(11, 16)} (depois da hora de fim): avisa já, fim ${h} do mesmo dia`, x);
  }
  ok(fim('C', '2026-11-16T18:00:00') === L('2026-11-17T06:00:00'), 'C aberto às 18:00 (dia sem EXTRA, 12 h) acaba às 06:00 seguinte');
  ok(fim('EXTRA', '2026-11-16T17:50:00') === L('2026-11-16T22:00:00'), 'EXTRA aberto 17:50 acaba às 22:00');
  ok(fim('A', '2026-11-17T05:00:00') === L('2026-11-17T18:00:00'), 'A aberto às 05:00 acaba às 18:00');

  // Encerramentos REAIS (turnos_corte da VPS, 05-17/11/2026): nenhum normal teria visto o aviso.
  const reais = [
    ['A', '2026-11-05T06:00:53', '2026-11-05T17:57:40'], ['A', '2026-11-10T05:59:11', '2026-11-10T17:55:25'],
    ['A', '2026-11-16T05:54:07', '2026-11-16T17:54:50'], ['A', '2026-11-13T05:59:58', '2026-11-13T16:01:19'],
    ['EXTRA', '2026-11-09T18:07:23', '2026-11-09T22:01:58'], ['EXTRA', '2026-11-12T18:24:39', '2026-11-12T21:59:33'],
    ['C', '2026-11-04T22:03:41', '2026-11-05T06:00:25'], ['C', '2026-11-06T20:35:14', '2026-11-07T06:04:18'],
    ['C', '2026-11-13T21:59:34', '2026-11-14T05:56:58'],
  ];
  const avisariam = reais.filter(([t, i, f]) => H.turnoCorteAtrasado({ turno: t, inicio: L(i), fim: null }, L(f)));
  ok(avisariam.length === 0, `os ${reais.length} encerramentos normais medidos não veem o aviso`, avisariam);
  ok(H.turnoCorteAtrasado({ turno: 'EXTRA', inicio: L('2026-11-11T18:11:47') }, L('2026-11-11T22:21:49')) !== null,
     'o EXTRA de 11/11 encerrado às 22:21 (o mais atrasado medido) veria o aviso');

  // Encerrar e já iniciar o próximo (07/12/2026): sugestão pela hora local
  const sug = s => H.proximoTurnoSugerido(new Date(L(s)));
  ok(sug('2026-12-07T05:56:58') === 'A' && sug('2026-12-07T06:04:18') === 'A' && sug('2026-12-07T09:59:00') === 'A',
     'fim do C (05:56, 06:04, até 09:59) → sugere A');
  ok(sug('2026-12-07T21:59:33') === 'C' && sug('2026-12-07T22:21:49') === 'C' && sug('2026-12-07T23:59:00') === 'C',
     'fim do EXTRA (21:59, 22:21, até 23:59) → sugere C');
  ok(sug('2026-12-07T17:54:50') === null && sug('2026-12-11T16:01:19') === null && sug('2026-12-07T20:59:00') === null,
     'fim do A (17:54, sexta 16:01, até 20:59) → null: o supervisor escolhe EXTRA ou C');
  ok(sug('2026-12-07T12:00:00') === '' && sug('2026-12-07T02:00:00') === '' && sug('2026-12-07T04:59:00') === '',
     'fora da hora de troca (12:00, 02:00, 04:59) → nenhum');
}

function texto() {
  console.log('\n— 1b. texto do aviso (public/turno-atrasado.js) —');
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const turnos = [{ codigo: 'A', label: 'Turno A' }, { codigo: 'C', label: 'Turno C' }, { codigo: 'EXTRA', label: 'Extra' }];
  const at = (m) => ({ fim_previsto: 'x', fim_hora: '06:00', minutos: m });
  const tc = { turnos, sacoleiras: [{ sacoleira: 'P1', turno: { turno: 'C', atrasado: at(140) } },
                                    { sacoleira: 'P2', turno: { turno: 'C', atrasado: at(139) } }] };
  ok(T.textoTurnoAtrasado(tc, esc) === 'TURNO C PASSOU DAS 06:00 NA P1 E P2 (há 2h 20min)', 'as duas no C: uma frase, o maior atraso',
     T.textoTurnoAtrasado(tc, esc));
  const tc3 = { turnos, sacoleiras: [...tc.sacoleiras, { sacoleira: 'P3', turno: { turno: 'C', atrasado: at(30) } }] };
  ok(T.textoTurnoAtrasado(tc3, esc) === 'TURNO C PASSOU DAS 06:00 NA P1, P2 E P3 (há 2h 20min)', 'as três no C (P3, 10/12): "P1, P2 E P3"',
     T.textoTurnoAtrasado(tc3, esc));
  const so1 = { turnos, sacoleiras: [{ sacoleira: 'P1', turno: { turno: 'C', atrasado: at(20) } },
                                     { sacoleira: 'P2', turno: { turno: 'A', atrasado: null } }] };
  ok(T.textoTurnoAtrasado(so1, esc) === 'TURNO C PASSOU DAS 06:00 NA P1 (há 20 min)', 'só a P1 atrasada: o texto diz P1', T.textoTurnoAtrasado(so1, esc));
  ok(T.textoTurnoAtrasado(so1, esc, ['P2']) === '', 'bipagem só com a P2 livre: sem aviso (revisor 17/11)');
  ok(T.textoTurnoAtrasado(so1, esc, ['P1', 'P2']).includes('NA P1'), 'bipagem com a P1 livre: avisa da P1');
  ok(T.textoTurnoAtrasado({ turnos, sacoleiras: [{ sacoleira: 'P1', turno: null }, { sacoleira: 'P2', turno: { turno: 'A' } }] }, esc) === '',
     'ninguém atrasado: texto vazio');
  ok(T.textoTurnoAtrasado(null, esc) === '' && T.textoTurnoAtrasado({}, esc) === '', 'resposta estranha do servidor: texto vazio');
  const hostil = { turnos: [{ codigo: 'C', label: '<img onerror=x>' }],
                   sacoleiras: [{ sacoleira: 'P1<b>', turno: { turno: 'C', atrasado: { fim_hora: '<i>', minutos: 30 } } }] };
  const th = T.textoTurnoAtrasado(hostil, esc);
  ok(!/<(img|b|i)\b/i.test(th), 'texto de fora sai escapado', th);
  ok(T.haMin(0) === 'há 0 min' && T.haMin(60) === 'há 1h' && T.haMin(605) === 'há 10h 05min' && T.haMin(-5) === 'há 0 min',
     'há quanto: min, 1h, 10h 05min, negativo vira 0');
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
           EKO_DB_FILE: TMP_DB, EKO_LOG_DIR: TMP_LOGS, TZ: 'America/Sao_Paulo', EKO_PRINT_SIMULAR: '1' },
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

async function noServidor() {
  console.log('\n— 2. GET /bobinas/turno-corte no servidor real —');
  if (!await subir()) { ok(false, 'servidor de teste subiu'); return; }
  try {
    // Nada aqui depende da hora em que o teste roda (revisor 17/11: o pre-push
    // roda a qualquer hora). P1: C aberto 3 DIAS ATRÁS às 22:00 → fim anteontem 06:00:
    // mais de 24 h de atraso a qualquer hora (com anteontem, de 00:00 a 05:59 dava
    // 18-24 h — revisor de 2b57b59). P2: o turno CERTO para a hora de agora, aberto agora → nunca atrasado.
    const h = new Date().getHours();
    const turnoAgora = h < 6 ? 'C' : h < 18 ? 'A' : h < 22 ? 'EXTRA' : 'C';
    let r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'C', maquinas: ['P1'], operador: 'SUP' });
    ok(r.status === 200, 'turno C iniciado na P1', r.body);
    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: turnoAgora, maquinas: ['P2'], operador: 'SUP' });
    ok(r.status === 200, `turno ${turnoAgora} (o da hora de agora) iniciado na P2`, r.body);
    const ini22 = new Date(); ini22.setDate(ini22.getDate() - 3); ini22.setHours(22, 0, 0, 0);
    comBanco(db => db.prepare(`UPDATE turnos_corte SET inicio = ? WHERE maquina = 'P1' AND fim IS NULL`).run(ini22.toISOString()));
    r = await req('GET', '/bobinas/turno-corte');
    const p1 = r.body.sacoleiras.find(s => s.sacoleira === 'P1').turno;
    const p2 = r.body.sacoleiras.find(s => s.sacoleira === 'P2').turno;
    const fimEsperado = H.fimPrevistoTurnoCorte('C', ini22.toISOString());
    ok(p1.atrasado && p1.atrasado.fim_previsto === fimEsperado.toISOString() && p1.atrasado.fim_hora === '06:00'
       && p1.atrasado.minutos >= 24 * 60, 'C da P1 aberto 3 dias atrás às 22:00: atrasado mais de 24 h, fim 06:00', p1);
    ok(p1.id && p1.turno === 'C' && p1.inicio === ini22.toISOString(), 'o resto do turno segue igual na resposta', p1);
    ok(p2.atrasado === null, `${turnoAgora} da P2 recém-aberto: sem aviso`, p2);
    // Encerrado não aparece mais como turno aberto.
    r = await req('POST', '/bobinas/turno-corte/encerrar', { senha: SENHA, maquinas: ['P1'] });
    ok(r.status === 200, 'encerrar o C da P1 (sem bobina montada)', r.body);
    r = await req('GET', '/bobinas/turno-corte');
    ok(r.body.sacoleiras.find(s => s.sacoleira === 'P1').turno === null, 'depois de encerrar: P1 sem turno, sem aviso');

    // ── 2b. encerrar e JÁ iniciar o próximo (07/12/2026) ──
    console.log('\n— 2b. encerrar e já iniciar o próximo —');
    ok('proximo_sugerido' in r.body && [null, '', 'A', 'C'].includes(r.body.proximo_sugerido),
       'GET /bobinas/turno-corte manda proximo_sugerido', r.body.proximo_sugerido);
    const abertosP2 = () => comBanco(db => db.prepare(`SELECT * FROM turnos_corte WHERE maquina = 'P2' AND fim IS NULL`).all());
    const nP2 = () => comBanco(db => db.prepare(`SELECT COUNT(*) n FROM turnos_corte WHERE maquina = 'P2'`).get().n);
    let aberto = abertosP2()[0];
    const base = { senha: SENHA, maquinas: ['P2'], operador: 'SUP' };
    r = await req('POST', '/bobinas/turno-corte/encerrar', { ...base, proximo: 'X', turnos_ids: [aberto.id] });
    ok(r.status === 400 && abertosP2().length === 1 && abertosP2()[0].id === aberto.id, 'próximo inválido → 400 e nada muda', r.body);
    r = await req('POST', '/bobinas/turno-corte/encerrar', { ...base, proximo: 'C' });
    ok(r.status === 409 && r.body.turno_mudou && abertosP2()[0].id === aberto.id,
       'próximo sem dizer quais turnos a tela viu → 409 e nada muda', r.body);
    r = await req('POST', '/bobinas/turno-corte/encerrar', { ...base, senha: '9999', proximo: 'C', turnos_ids: [aberto.id] });
    ok(r.status === 401 && abertosP2()[0].id === aberto.id, 'senha errada com próximo → 401 e nada muda', r.body);
    const n0 = nP2();
    const pedido = { ...base, proximo: 'C', turnos_ids: [aberto.id] };
    r = await req('POST', '/bobinas/turno-corte/encerrar', pedido);
    const velho = comBanco(db => db.prepare(`SELECT * FROM turnos_corte WHERE id = ?`).get(aberto.id));
    let novos = abertosP2();
    ok(r.status === 200 && r.body.iniciado && r.body.iniciado.turno === 'C' && r.body.iniciado.maquinas.join() === 'P2',
       'encerrar com próximo C → 200 e a resposta diz o que iniciou', r.body);
    ok(novos.length === 1 && novos[0].turno === 'C' && novos[0].inicio === velho.fim && velho.fim_motivo === 'troca'
       && novos[0].aberto_por === 'SUP' && nP2() === n0 + 1,
       'o turno velho fecha como TROCA e o C abre com a MESMA hora (sem vão), um turno a mais só', { velho, novos });
    r = await req('POST', '/bobinas/turno-corte/encerrar', pedido);
    ok(r.status === 409 && r.body.turno_mudou && abertosP2().length === 1 && abertosP2()[0].id === novos[0].id && nP2() === n0 + 1,
       'o MESMO pedido de novo (toque duplo) → 409, não fecha o C que acabou de abrir', r.body);
    // dois iguais AO MESMO TEMPO
    aberto = abertosP2()[0];
    const doisJuntos = { ...base, proximo: 'A', turnos_ids: [aberto.id] };
    const [a1, a2] = await Promise.all([req('POST', '/bobinas/turno-corte/encerrar', doisJuntos),
                                        req('POST', '/bobinas/turno-corte/encerrar', doisJuntos)]);
    novos = abertosP2();
    ok([a1.status, a2.status].sort().join() === '200,409' && novos.length === 1 && novos[0].turno === 'A' && nP2() === n0 + 2,
       'dois pedidos iguais ao mesmo tempo → um 200 e um 409; um turno A aberto só', [a1.status, a2.status, novos]);
    // sem próximo: como antes (fica fora de turno)
    r = await req('POST', '/bobinas/turno-corte/encerrar', { ...base, proximo: '', turnos_ids: [novos[0].id] });
    ok(r.status === 200 && !r.body.iniciado && abertosP2().length === 0, 'próximo "Nenhum" → só encerra, P2 fora de turno', r.body);
    ok(comBanco(db => db.prepare(`SELECT fim_motivo FROM turnos_corte WHERE id = ?`).get(novos[0].id)).fim_motivo === 'encerrado',
       '"Nenhum" grava o motivo de sempre (encerrado)');

    // ── 2c. revisor de 50d84f6: bobina montada, tela velha com "Nenhum" ──
    console.log('\n— 2c. bobina montada e tela velha —');
    comBanco(db => db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, fornecedor, lote, peso, codigo, sku, status,
        hora_impressao, cor, largura, tipo_bobina, maquina, operador)
      VALUES ('E9971001', 9971001, 'extrusao', 'BOBINA', '-', '-', 400, 'E9971001', 'BOB-TESTE', 'bipada', ?, 'BRANCO', '1,60', 'LISA', 'E1', 'TESTE')`)
      .run(new Date().toISOString()));
    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P1', 'P2'], operador: 'SUP' });
    r = await req('POST', '/bobinas/baixa', { id: 'E9971001', destino: 'P1', operador: 'CARINE' });
    ok(r.status === 200, 'bobina montada na P1', r.body);
    const idsA = comBanco(db => db.prepare(`SELECT id FROM turnos_corte WHERE fim IS NULL ORDER BY id`).all().map(x => x.id));
    // ids em TEXTO; primeiro sem os fardos → 409 precisa_fardos; de novo com os fardos e os MESMOS turnos_ids → 200
    const enc = { senha: SENHA, maquinas: ['P1', 'P2'], operador: 'SUP', proximo: 'EXTRA', turnos_ids: idsA.map(String) };
    r = await req('POST', '/bobinas/turno-corte/encerrar', enc);
    ok(r.status === 409 && r.body.precisa_fardos, 'com bobina montada: 409 pedindo os fardos (nada muda)', r.body);
    r = await req('POST', '/bobinas/turno-corte/encerrar', { ...enc, parciais: { P1: { fardos: 6 } } });
    ok(r.status === 200 && r.body.iniciado && r.body.iniciado.turno === 'EXTRA', 'de novo com os fardos e os mesmos turnos_ids (texto) → 200', r.body);
    const partes = comBanco(db => db.prepare(`SELECT turno_corte_id, fardos FROM bobina_parciais WHERE etiqueta_id = 'E9971001'`).all());
    const p1A = Math.min(...idsA);   // a P1 abriu primeiro (iniciar P1,P2)
    ok(partes.length === 1 && partes[0].turno_corte_id === p1A && partes[0].fardos === 6,
       'a parte de 6 fardos fica no turno A que FECHOU, não no EXTRA que abriu', { partes, p1A });
    r = await req('GET', '/bobinas/do-turno?fechado=1');
    const resumoP1 = r.body.sacoleiras.find(s => s.sacoleira === 'P1');
    ok(resumoP1 && resumoP1.turno && resumoP1.turno.id === p1A && resumoP1.turno.turno === 'A',
       'o resumo do turno fechado (o que a tela mostra) é o A, mesmo com o EXTRA aberto na mesma hora', resumoP1 && resumoP1.turno);
    // tela VELHA (viu os A) manda "Nenhum" com os turnos_ids de antes → 409, não fecha o EXTRA nem grava a parte de novo
    const idsExtra = comBanco(db => db.prepare(`SELECT id FROM turnos_corte WHERE fim IS NULL ORDER BY id`).all().map(x => x.id));
    r = await req('POST', '/bobinas/turno-corte/encerrar', { senha: SENHA, maquinas: ['P1', 'P2'], operador: 'SUP',
                                                              proximo: '', turnos_ids: idsA, parciais: { P1: { fardos: 6 } } });
    const abertosDepois = comBanco(db => db.prepare(`SELECT id FROM turnos_corte WHERE fim IS NULL ORDER BY id`).all().map(x => x.id));
    const partesDepois = comBanco(db => db.prepare(`SELECT COUNT(*) n FROM bobina_parciais WHERE etiqueta_id = 'E9971001'`).get().n);
    ok(r.status === 409 && r.body.turno_mudou && abertosDepois.join() === idsExtra.join() && partesDepois === 1,
       'tela velha com "Nenhum" e turnos_ids de antes → 409; o EXTRA segue aberto e a parte não dobra', { s: r.status, abertosDepois, partesDepois });
  } finally {
    try { servidor && servidor.kill('SIGKILL'); } catch (e) {}
    await sleep(700);
    for (const f of [TMP_DB, TMP_DB + '-wal', TMP_DB + '-shm']) { try { fs.unlinkSync(f); } catch (e) {} }
    try { fs.rmSync(TMP_LOGS, { recursive: true, force: true }); } catch (e) {}
  }
}

function naTela() {
  console.log('\n— 3. a tela usa o atrasado —');
  const html = fs.readFileSync(path.join(ROOT, 'public', 'retirada-bobinas.html'), 'utf8');
  ok(/<script src="\/turno-atrasado\.js"><\/script>/.test(html) && /window\.textoTurnoAtrasado\(TC, esc, so\)/.test(html),
     'a tela carrega /turno-atrasado.js e monta o aviso com ele');
  ok(/avisoTurnoAtrasado\(livres\.length\?livres:comTurno\)/.test(html) &&
     /const livres=comTurno\.filter\(p=>!\(ABERTAS\.find/.test(html), 'a bipagem só olha as sacoleiras livres (onde dá para montar)');
  ok(/\(atraso\?' atrasado':''\)/.test(html) && /\.tc\.atrasado\{[^}]*animation:tc-pisca/.test(html), 'card do turno fica vermelho piscando');
  ok(/ENCERRE O TURNO/.test(html), 'card diz ENCERRE O TURNO');
  ok(/\(atrasoBip\?'<div class="l-atraso">/.test(html), 'a bipagem mostra o aviso antes de escolher a sacoleira');
  // encerrar e já iniciar o próximo (07/12/2026)
  ok(/JÁ INICIAR O PRÓXIMO TURNO/.test(html) && /id="md-proximo"/.test(html) && /data-p="">Nenhum</.test(html),
     'o Encerrar mostra "JÁ INICIAR O PRÓXIMO TURNO" com os turnos e "Nenhum"');
  ok(/TC\.proximo_sugerido/.test(html) && /Toque no próximo turno \(ou Nenhum\)/.test(html),
     'a sugestão vem do servidor; sem sugestão, o supervisor tem de tocar');
  ok(/proximo:proximo\|\|'', turnos_ids:turnosVistos/.test(html), 'o pedido leva o próximo e os turnos que a tela viu abertos');
  const corpoEncerrar = html.slice(html.indexOf('function turnoCorte('), html.indexOf('async function mostrarResumoTurno('));
  ok(corpoEncerrar.length > 100 && !/\{\s*\.\.\.|,\s*\.\.\.\(/.test(corpoEncerrar),
     'sem "..." em objeto no turnoCorte (Chrome do TC60 não conferido)');
}

(async () => {
  console.log('\n=== TURNO DO CORTE QUE PASSOU DA HORA ===');
  regraPura();
  texto();
  await noServidor();
  naTela();
  console.log(`\n  ${passou} passaram, ${falhou} falharam\n`);
  process.exit(falhou ? 1 : 0);
})();
