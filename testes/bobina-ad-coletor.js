// ════════════════════════════════════════════════════════════════════
//  BOBINA ALTA DENSIDADE NO COLETOR DAS SACOLEIRAS  (04/12/2026, Gustavo)
//  ------------------------------------------------------------------
//  A bobina AD é comprada (IKATUPLAST) e pesada em Outras pesagens: a
//  etiqueta é O, tipo 'outras', material_key BOBINA_AD. Ela roda SÓ na P2
//  e conta MILHEIROS (pacote de 1.000), sem fardo de 25 kg nem soltos. Formato FIXO pela bobina (1,52 → 38x48,
//  1,16 → 29x39), sem Bling na baixa e sem troca de formato. A sobra volta
//  pelo refugo desde 08/12/2026: testada em testes/sobra-ad.js.
//
//  O que este teste prova, com banco temporário e sem CLP:
//   1. a consulta aceita a O e devolve largura/tipo da bobina AD, sem Bling
//   2. a pesagem ainda não enviada ao Bling não deixa montar (409)
//   3. a baixa monta na P2: consumida, destino, largura gravada, sem pedido
//   4. a P2 mostra a AD montada, formato 38x48 fixo, e os formatos da máquina
//      à parte (para a próxima bobina)
//   5. a P2 com a AD fica ocupada para uma bobina E
//   6. trocar formato da AD é recusado, sem gravar nada
//   7. bipar a O de novo no leitor do Mini PC não a devolve ao estoque
//   8. fim de turno e ✓ Bobina finalizou: as partes ficam em 38x48 mesmo
//      com a tela mandando outro formato; a próxima fica no formato da máquina
//   9. o histórico do turno mostra a AD
//  10. a sessão de Outras pesagens continua contando a AD consumida
//  11. desfazer devolve a AD ao estoque; o inventário de bobinas a aceita
//  12. AD bipada depois de um ✓ Bobina finalizou com a próxima escolhida:
//      corta o formato dela, não o escolhido
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13938, PORT_CB = 18938, PORT_HTTPS = 14938;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_adc_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_adc_${C}`);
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
// Sessão de Outras pesagens; fechada = finalizada e enviada ao Bling.
function criarSessao(db, fechada) {
  const r = db.prepare(`INSERT INTO sessoes (tipo, inicio, fim, fornecedor, bling_status, bling_id)
                        VALUES ('outras', ?, ?, 'IKATUPLAST', ?, ?)`)
    .run(new Date().toISOString(), fechada ? new Date().toISOString() : null,
         fechada ? 'enviado' : null, fechada ? '99001' : null);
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
  console.log('\n=== BOBINA ALTA DENSIDADE NO COLETOR ===\n');
  if (!await subir()) { console.log('Servidor de teste não subiu.'); process.exit(1); }
  let sesFechada, sesAberta;
  try {
    comBanco(db => {
      sesFechada = criarSessao(db, true);
      sesAberta  = criarSessao(db, false);
      criarAD(db, 'O9970001', 9970001, 'BOB.PT.1,52', 'Preta', 296.7, sesFechada);
      criarAD(db, 'O9970002', 9970002, 'BOB.VER.1,16', 'Verde', 239, sesAberta);
      criarAD(db, 'O9970003', 9970003, 'BOB.VER.1,16', 'Verde', 237, sesFechada);
      criarAD(db, 'O9970004', 9970004, 'BOB.VER.1,52', 'Verde', 312.7, sesFechada);
      // apara da mesma sessão, para o recálculo do total (item 10)
      db.prepare(`INSERT INTO etiquetas (id, seq, tipo, material_key, material_nome, fornecedor, lote, peso, codigo, sku,
                                         status, hora_impressao, cor, sessao_id)
                  VALUES ('O9970009', 9970009, 'outras', 'APARA', 'Apara Preta', 'IKATUPLAST', '-', 10, 'O9970009',
                          'APARA.PRETA', 'bipada', ?, 'Preta', ?)`).run(new Date().toISOString(), sesFechada);
      criarE(db, 'E9970001', 9970001, 480);
      db.prepare(`INSERT INTO config(chave, valor) VALUES('vps_sacoleiras_url', 'http://127.0.0.1:9/api')
                  ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`).run();
      // Bling da baixa LIGADO: a AD não pode ir mesmo assim.
      db.prepare(`INSERT INTO config(chave, valor) VALUES('baixa_bobina_bling', '1')
                  ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor`).run();
    });

    // 1. consulta
    let r = await req('GET', '/bobinas/O9970001');
    ok(r.status === 200 && r.body.bobina.bobina_ad === true && r.body.bobina.largura === '1,52'
       && r.body.bobina.tipo_bobina === 'ALTA DENSIDADE' && r.body.bling === false && !r.body.bobina.refugo,
       'consulta da O: bobina AD 1,52, ALTA DENSIDADE, sem Bling', r.body);

    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'A', maquinas: ['P1', 'P2'], operador: 'SUP' });
    ok(r.status === 200, 'turno A iniciado na P1 e na P2', r.body);

    // 2. pesagem aberta
    r = await req('POST', '/bobinas/baixa', { id: 'O9970002', destino: 'P2', operador: 'HOZANA', turno: 'A' });
    ok(r.status === 409 && r.body.pesagem_aberta === true && etq('O9970002').status === 'bipada',
       'pesagem ainda não enviada ao Bling: não monta, continua em estoque', r.body);

    // 3. baixa na P2 (com Bling da baixa ligado, a AD não gera pedido)
    r = await req('POST', '/bobinas/baixa', { id: 'O9970001', destino: 'P2', operador: 'HOZANA', turno: 'A' });
    const e1 = etq('O9970001');
    ok(r.status === 200 && r.body.bling === false && r.body.pedido === null && r.body.modo === 'sem_bling',
       'baixa da AD na P2 sem pedido no Bling', r.body);
    ok(e1.status === 'consumida' && e1.destino === 'P2' && e1.baixa_operador === 'HOZANA' && e1.largura === '1,52'
       && e1.tipo_bobina === 'ALTA DENSIDADE' && !e1.bling_pedido_id && !e1.encerrada_em,
       'etiqueta: consumida na P2, largura e tipo gravados, aberta', e1);
    // Daqui em diante o Bling da baixa volta ao padrão (desligado): a bobina E
    // de teste não tem produto no mapa do Bling.
    comBanco(db => db.prepare(`UPDATE config SET valor = '0' WHERE chave = 'baixa_bobina_bling'`).run());

    // 4. a P2 mostra a AD
    let s = await p('P2');
    ok(s.bobina && s.bobina.id === 'O9970001' && s.bobina_ad === true && s.bobina.formato.sugerido === '38x48'
       && JSON.stringify(s.permitidos) === '["38x48"]' && s.formatos_maquina.includes('30x40')
       && !s.formatos_maquina.includes('38x48'),
       'P2: AD montada cortando 38x48 fixo; formatos da máquina à parte', s);

    // 5. ocupada para uma E
    r = await req('POST', '/bobinas/baixa', { id: 'E9970001', destino: 'P2', operador: 'HOZANA', turno: 'A' });
    ok(r.status === 409 && r.body.ocupada === true && etq('E9970001').status === 'bipada',
       'P2 com a AD montada recusa uma bobina E', r.body);

    // mensagens da API em milheiros (revisor 04/12)
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', formato: '38x48' });
    ok(r.status === 400 && /quantos milheiros/.test(r.body.erro || ''), 'finalizar a AD sem quantidade: pede milheiros', r.body);

    // 6. trocar formato (o refugo da AD virou "♻ Sobrou bobina" em 08/12: testes/sobra-ad.js)
    r = await req('POST', '/bobinas/trocar-formato', { sacoleira: 'P2', fardos: 1, soltos: 0, formato: '38x48', formato_novo: '30x40' });
    const nPartes = () => comBanco(db => db.prepare(`SELECT COUNT(*) n FROM bobina_parciais WHERE etiqueta_id = 'O9970001'`).get().n);
    ok(r.status === 400 && nPartes() === 0, 'trocar formato da AD é recusado, nada gravado', r.body);

    // 7. bipe no leitor do Mini PC
    r = await req('POST', '/etiqueta/O9970001/bipar');
    ok(r.status === 409 && etq('O9970001').status === 'consumida' && etq('O9970001').destino === 'P2',
       'bipar a O montada no Mini PC não a volta ao estoque', r.body);

    // 8. fim de turno (tela manda 30x40: vale o da bobina) e ✓ Bobina finalizou
    r = await req('POST', '/bobinas/turno-corte/encerrar', { senha: SENHA, maquinas: ['P2'], operador: 'SUP',
                                                             parciais: { P2: { fardos: 3, soltos: 2, formato: '30x40' } } });
    ok(r.status === 200, 'turno encerrado com 3 milheiros da AD (soltos ignorados)', r.body);
    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'C', maquinas: ['P2'], operador: 'SUP' });
    ok(r.status === 200, 'turno C iniciado na P2', r.body);
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 4, soltos: 0, formato: '30x40',
                                                 acabou: true, formato_proximo: '30x40' });
    ok(r.status === 200 && r.body.formato_proximo === '30x40', '✓ Bobina finalizou: próxima no 30x40 (formato da P2)', r.body);
    const partes = comBanco(db => db.prepare(`SELECT id, formato, fardos, pacotes, soltos_fim, momento FROM bobina_parciais
                                               WHERE etiqueta_id = 'O9970001' ORDER BY id`).all());
    const e1f = etq('O9970001');
    ok(partes.length === 2 && partes.every(x => x.formato === '38x48' && (x.soltos_fim || 0) === 0)
       && partes[0].pacotes === 3 && partes[0].fardos === 3 && partes[1].pacotes === 4 && partes[1].fardos === 4,
       'partes em 38x48 em milheiros: 3 no turno A, 4 no C, sem soltos', partes);
    ok(e1f.encerrada_em && e1f.encerrada_motivo === 'troca' && e1f.formato_cortado === '38x48'
       && e1f.pacotes === 7 && e1f.fardos === 7,
       'AD encerrada como acabou, 38x48, 7 milheiros no total (fardos = milheiros)', e1f);
    r = await req('POST', '/bobinas/parcial/editar', { parte_id: partes[0].id, fardos: 'x' });
    ok(r.status === 400 && /^Milheiros deve/.test(r.body.erro || ''), 'corrigir a parte da AD com valor inválido: fala em milheiros', r.body);
    // corrigir a parte do turno A: 5 milheiros (soltos mandados são ignorados)
    r = await req('POST', '/bobinas/parcial/editar', { parte_id: partes[0].id, fardos: 5, soltos: 3 });
    const pc0 = comBanco(db => db.prepare(`SELECT fardos, pacotes, soltos_fim FROM bobina_parciais WHERE id = ?`).get(partes[0].id));
    ok(r.status === 200 && pc0.pacotes === 5 && pc0.fardos === 5 && (pc0.soltos_fim || 0) === 0
       && etq('O9970001').pacotes === 9 && etq('O9970001').fardos === 9,
       'corrigir a parte da AD: 5 milheiros, bobina com 9', { r: r.body, pc0, e: etq('O9970001') });
    s = await p('P2');
    ok(!s.bobina && s.aguardando_bipe === true && s.formato_proximo === '30x40', 'P2 vazia pedindo a próxima em 30x40', s);
    r = await req('POST', '/bobinas/baixa', { id: 'E9970001', destino: 'P2', operador: 'HOZANA', turno: 'C' });
    s = await p('P2');
    ok(r.status === 200 && s.bobina.id === 'E9970001' && !s.bobina_ad && s.permitidos.includes('30x40')
       && s.bobina.soltos_inicio === 0,
       'E montada depois da AD: formatos da máquina, sem herdar soltos da AD', s);

    // textos da AD em milheiros: recusa do desfazer e log do servidor
    r = await req('POST', '/bobinas/desfazer', { id: 'O9970001', operador: 'HOZANA' });
    ok(r.status === 409 && /9 milheiros/.test(r.body.erro || '') && !/fardo/.test(r.body.erro || ''),
       'desfazer a AD usada: recusa dizendo "9 milheiros", não fardos', r.body);
    const fs = require('node:fs');
    const logTxt = fs.readdirSync(TMP_LOGS).filter(f => f.endsWith('.log')).map(f => fs.readFileSync(path.join(TMP_LOGS, f), 'utf8')).join('\n');
    ok(/O9970001 finalizada com 4 milheiros neste trecho .* total 7 milheiros/.test(logTxt)
       && /Milheiros corrigidos no resumo: O9970001 .*3 → 5 milheiro\(s\)/.test(logTxt),
       'log do servidor: AD em milheiros (finalizada e corrigida)',
       (logTxt.match(/O9970001[^\n]*/g) || []).slice(-4));

    // 9. histórico do turno (o C, que a AD atravessou)
    r = await req('GET', '/bobinas/do-turno');
    const hist = ((r.body.sacoleiras || []).find(x => x.sacoleira === 'P2') || {}).bobinas || [];
    const hAD = hist.find(b => b.id === 'O9970001');
    const p2h = (r.body.sacoleiras || []).find(x => x.sacoleira === 'P2') || {};
    ok(hAD && hAD.largura === '1,52' && hAD.bobina_ad === true && hAD.rendimento_pct === null
       && p2h.milheiros_turno === 4 && p2h.pacotes_turno === 0,
       'histórico do turno da P2: AD com 4 milheiros, fora dos pacotes/kg do turno', { hAD, mil: p2h.milheiros_turno, pc: p2h.pacotes_turno });

    // 10. sessão de Outras pesagens: cancelar a apara recalcula o total, e a AD consumida continua nele
    await req('POST', '/etiqueta/O9970009/cancelar');
    const ses = comBanco(db => db.prepare(`SELECT total_kg, total_etiquetas FROM sessoes WHERE id = ?`).get(sesFechada));
    ok(Math.abs(Number(ses.total_kg) - (296.7 + 237 + 312.7)) < 0.01 && ses.total_etiquetas === 3,
       'total da pesagem conta a AD que foi para a sacoleira (296,7 + 237 + 312,7 kg)', ses);

    // 12. AD bipada depois de um ✓ Bobina finalizou que escolheu 30x45 para
    //     a próxima: a AD não herda o 30x45, corta o dela
    r = await req('POST', '/bobinas/finalizar', { sacoleira: 'P2', fardos: 2, soltos: 0, formato: '30x40',
                                                 acabou: true, formato_proximo: '30x45' });
    ok(r.status === 200 && (await p('P2')).formato_proximo === '30x45', 'E finalizada pedindo a próxima em 30x45', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'O9970004', destino: 'P2', operador: 'HOZANA', turno: 'C' });
    s = await p('P2');
    ok(r.status === 200 && s.bobina && s.bobina.id === 'O9970004' && s.bobina.formato.sugerido === '38x48'
       && !s.bobina.formato.escolhido && !s.aguardando_bipe,
       'AD bipada no lugar da próxima: corta 38x48, não o 30x45 escolhido', s.bobina && s.bobina.formato);

    // 11. só P2, desfazer e inventário
    r = await req('POST', '/bobinas/baixa', { id: 'O9970003', destino: 'P1', operador: 'CARINE', turno: 'A' });
    ok(r.status === 400 && etq('O9970003').status === 'bipada' && !(await p('P1')).bobina,
       'AD na P1 é recusada (só roda na P2 e na P3), continua em estoque', r.body);
    r = await req('POST', '/bobinas/desfazer', { id: 'O9970004', operador: 'HOZANA' });
    ok(r.status === 200 && etq('O9970004').status === 'bipada', 'desfazer a AD 1,52 da P2 (sem milheiros)', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'O9970003', destino: 'P2', operador: 'CARINE', turno: 'C' });
    ok(r.status === 200 && etq('O9970003').destino === 'P2', 'AD 1,16 montada na P2', r.body);
    s = await p('P2');
    ok(s.bobina && s.bobina.formato.sugerido === '29x39', 'P2: AD 1,16 cortando 29x39', s.bobina && s.bobina.formato);
    r = await req('GET', '/bobinas/do-turno');
    const hP2 = ((r.body.sacoleiras || []).find(x => x.sacoleira === 'P2') || {}).bobinas || [];
    ok(hP2.some(b => b.id === 'O9970003'), 'histórico do turno da P2 mostra a AD recém-montada (sem milheiros ainda)', hP2.map(b => b.id));
    r = await req('POST', '/bobinas/turno-corte/encerrar', { senha: SENHA, maquinas: ['P2'], operador: 'SUP' });
    ok(r.status === 409 && r.body.precisa_fardos === true && /quantos milheiros/.test(r.body.erro || '')
       && r.body.bobinas.some(b => b.id === 'O9970003' && b.bobina_ad === true),
       'encerrar turno sem a quantidade da AD: pede milheiros', r.body);
    r = await req('POST', '/bobinas/desfazer', { id: 'O9970003', operador: 'CARINE' });
    const e3 = etq('O9970003');
    ok(r.status === 200 && e3.status === 'bipada' && !e3.destino && !(await p('P2')).bobina,
       'desfazer devolve a AD ao estoque e a P2 fica vazia', r.body);

    // 13. P3 (10/12/2026, Gustavo): a AD também roda na P3
    ok((await p('P3')).aceita_ad === true && (await p('P2')).aceita_ad === true && (await p('P1')).aceita_ad === false,
       'aceita_ad: P2 e P3 sim, P1 não');
    r = await req('POST', '/bobinas/turno-corte/iniciar', { senha: SENHA, turno: 'C', maquinas: ['P3'], operador: 'SUP' });
    ok(r.status === 200, 'turno C iniciado na P3', r.body);
    r = await req('POST', '/bobinas/baixa', { id: 'O9970003', destino: 'P3', operador: 'CARINE', turno: 'C' });
    s = await p('P3');
    ok(r.status === 200 && etq('O9970003').destino === 'P3' && s.bobina && s.bobina.id === 'O9970003'
       && s.bobina_ad === true && s.bobina.formato.sugerido === '29x39',
       'AD 1,16 montada na P3 cortando 29x39', { r: r.body, s });
    r = await req('POST', '/bobinas/desfazer', { id: 'O9970003', operador: 'CARINE' });
    ok(r.status === 200 && etq('O9970003').status === 'bipada' && !(await p('P3')).bobina,
       'desfazer devolve a AD da P3 ao estoque', r.body);

    r = await req('POST', '/bobinas/inventario/abrir', { operador: 'SUP' });
    r = await req('POST', '/bobinas/inventario/ler', { id: 'O9970003', operador: 'SUP' });
    ok(r.status === 200 && r.body.situacao === 'estoque' && r.body.bobina.largura === '1,16',
       'inventário de bobinas aceita a AD (em estoque)', r.body);
  } catch (e) {
    falhou++; console.log('  ERRO:', e && e.stack || e);
  } finally {
    await derrubar();
  }
  console.log(`\n${passou} ok, ${falhou} falha(s)\n`);
  process.exit(falhou ? 1 : 0);
})();
