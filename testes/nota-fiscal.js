// ════════════════════════════════════════════════════════════════════
//  NÚMERO DA NOTA FISCAL NO RECEBIMENTO  (04/12/2026, Gustavo)
//  ------------------------------------------------------------------
//  Desenho do Gustavo: o operador digita o número da nota no Mini PC
//  antes de pesar. A nota vai ao Bling (observacoesInternas do pedido de
//  compra) e sai na etiqueta de resumo. O painel da VPS reimprime o resumo
//  pela rota de 2ª via.
//
//   [1] Regra do número (servidor e tela iguais): zeros/pontos da DANFE
//       caem, letra não passa, 10 algarismos não passa, "sem nota".
//   [2] Teclado na tela: apagar, limpar, teto de 9 algarismos.
//   [3] Sessão abre com a nota; nota inválida = 400 e nada abre.
//   [4] Finalizar: pedido de COMPRA com observacoesInternas "NF 12345" e
//       o resumo impresso com "NF 12345" no topo.
//   [5] Depois do Bling a nota não muda (409); antes muda e repetir não
//       estraga nada.
//   [6] SEM NOTA vai como "SEM NOTA"; sessão sem nota (antiga) não manda
//       o campo; retorno nunca manda.
//   [7] 2ª via: sessão aberta 409; finalizada imprime o mesmo resumo com
//       "2a VIA" e sem "PARCIAL".
//
//  Como rodar:   node testes/nota-fiscal.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs   = require('node:fs');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13976, PORT_CB = 18976;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const DB1  = path.join(os.tmpdir(), `eko_nf_${C}.db`);
const LOGS = path.join(os.tmpdir(), `eko_nf_${C}`);
const TOK  = path.join(os.tmpdir(), `eko_nf_tok_${C}.json`);

let passou = 0, falhou = 0, servidor = null, fake, portaFake = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', JSON.stringify(extra).slice(0, 600)); }
}
function comBanco(fn) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(DB1);
  try { return fn(db); } finally { db.close(); }
}
async function req(metodo, rota, corpo) {
  const opc = { method: metodo, headers: {} };
  if (corpo !== undefined) { opc.body = JSON.stringify(corpo); opc.headers['Content-Type'] = 'application/json'; }
  const r = await fetch(BASE + rota, opc);
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, body: j };
}

// Bling de mentira: registra os pedidos mandados.
const pedidos = [];
function subirFake() {
  return new Promise(resolve => {
    fake = http.createServer((r, res) => {
      let corpo = '';
      r.on('data', c => corpo += c);
      r.on('end', () => {
        const responder = (st, obj) => { res.writeHead(st, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
        if (r.url.startsWith('/Api/v3/oauth/token'))
          return responder(200, { access_token: 'tok', refresh_token: 'refresh-fake', expires_in: 21600 });
        if (r.method === 'POST' && r.url.startsWith('/Api/v3/pedidos/')) {
          let b = {}; try { b = JSON.parse(corpo); } catch (e) {}
          pedidos.push({ rota: r.url, corpo: b });
          return responder(201, { data: { id: 900000 + pedidos.length } });
        }
        return responder(200, { data: [] });
      });
    });
    fake.listen(0, '127.0.0.1', () => { portaFake = fake.address().port; resolve(); });
  });
}
async function subir() {
  fs.writeFileSync(TOK, JSON.stringify({ accessToken: 'tok', refreshToken: 'refresh-fake', expiresAt: Date.now() + 3600e3 }));
  servidor = spawn('node', [path.join(ROOT, 'server.js')], {
    env: { ...process.env, EKO_PORT: String(PORT), EKO_PORT_CB: String(PORT_CB),
           EKO_DB_FILE: DB1, EKO_LOG_DIR: LOGS, EKO_TOKEN_FILE: TOK,
           TZ: 'America/Sao_Paulo', EKO_PRINT_SIMULAR: '1', EKO_BLING_INSEGURO: '1',
           BLING_CLIENT_ID: 'id-teste', BLING_CLIENT_SECRET: 'segredo-teste' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servidor.stdout.on('data', () => {}); servidor.stderr.on('data', () => {});
  for (let i = 0; i < 75; i++) {
    try { const r = await fetch(BASE + '/healthcheck'); if (r.ok) return; } catch (e) {}
    await sleep(200);
  }
  throw new Error('servidor não subiu');
}

// EPL dos resumos que o servidor "imprimiu" (EKO_PRINT_SIMULAR grava em logs/print-simulado/).
function resumosImpressos() {
  const dir = path.join(LOGS, 'print-simulado');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().map(f => fs.readFileSync(path.join(dir, f), 'utf8'))
    .filter(t => t.includes('RESUMO RECEBIMENTO'));
}
async function esperarResumos(n) {
  for (let i = 0; i < 40; i++) { const r = resumosImpressos(); if (r.length >= n) return r; await sleep(100); }
  return resumosImpressos();
}

// Um recebimento com 2 bags bipados; devolve o id da sessão.
async function recebimento(corpoSessao) {
  const s = await req('POST', '/sessoes', { tipo: 'recebimento', operador: 'Teste', fornecedor: 'Cedro', ...corpoSessao });
  if (s.status !== 200) return { s };
  const sid = s.body.sessao_id;
  for (let i = 0; i < 2; i++) {
    const r = await req('POST', '/etiquetas', {
      clientToken: `nf-${C}-${sid}-${i}`, tipo: 'recebimento',
      materialKey: 'GBD', materialNomeEt: 'BAIXA DENSIDADE', cor: 'Canela',
      fornecedor: 'Cedro', peso: 900 + i, lote: 'L1', codigo: 'CAN1',
      sku: 'GBD.CAN.CED | 900 | LL1', sessao_id: sid,
    });
    await req('POST', `/etiquetas/${r.body.id}/bipar`);
  }
  return { s, sid };
}
async function finalizar(sid) {
  pedidos.length = 0;
  const fim = await req('POST', `/sessoes/${sid}/finalizar`);
  return { fim, pedido: pedidos.find(x => x.rota.startsWith('/Api/v3/pedidos/compras')) };
}

(async () => {
  try {
    console.log('\n═══════════════════════════════════════════════════');
    console.log(' NÚMERO DA NOTA FISCAL NO RECEBIMENTO');
    console.log('═══════════════════════════════════════════════════\n');

    console.log('[1] Regra do número — servidor e tela dão o mesmo resultado');
    const srv = require('../lib/nota-fiscal');
    const tela = require('../public/nota-fiscal');
    const casos = [
      ['12345', '12345'], ['000.012.345', '12345'], [' 987 654 ', '987654'], ['123-456', '123456'],
      ['999999999', '999999999'], ['sem nota', 'SEM NOTA'], ['SEM_NOTA', 'SEM NOTA'],
      ['1234567890', null], ['12a45', null], ['', null], ['000', null], [null, null],
    ];
    for (const [ent, esperado] of casos) {
      const a = srv.normalizarNotaFiscal(ent), b = tela.normalizar(ent);
      ok((esperado === null ? !a.ok : a.nota === esperado) && JSON.stringify(a) === JSON.stringify(b),
         `${JSON.stringify(ent)} → ${esperado === null ? 'recusa' : esperado} (servidor = tela)`, { a, b });
    }
    ok(srv.textoNotaFiscal('12345') === 'NF 12345' && srv.textoNotaFiscal('SEM NOTA') === 'SEM NOTA' && srv.textoNotaFiscal(null) === '',
       'texto: "NF 12345" / "SEM NOTA" / vazio sem nota');
    ok(tela.rotulo('1234567') === 'NF 1.234.567' && tela.rotulo('SEM NOTA') === 'SEM NOTA', 'faixa da tela: "NF 1.234.567"');

    console.log('\n[2] Teclado na tela');
    let v = '';
    for (const t of ['1', '2', '3']) v = tela.aplicarTecla(v, t);
    ok(v === '123', '1 2 3 → "123"', v);
    ok(tela.aplicarTecla(v, 'apagar') === '12', 'apagar tira o último');
    ok(tela.aplicarTecla(v, 'limpar') === '', 'limpar zera');
    ok(tela.aplicarTecla('123456789', '1') === '123456789', '10º algarismo não entra');
    ok(tela.aplicarTecla('12', 'x') === '12' && tela.aplicarTecla('', 'apagar') === '', 'tecla estranha e apagar no vazio não quebram');

    await subirFake();
    await subir();
    await req('POST', '/config', { bling_simular: '0', bling_host_api: 'localhost:' + portaFake, bling_host_oauth: 'localhost:' + portaFake,
                                   mapa_fornecedor_bling: JSON.stringify({ Cedro: 17830214554 }) });

    console.log('\n[3] Sessão abre com a nota');
    const ruim = await req('POST', '/sessoes', { tipo: 'recebimento', fornecedor: 'Cedro', nota_fiscal: '12a45' });
    ok(ruim.status === 400 && /algarismos/.test(ruim.body && ruim.body.erro), 'nota com letra: 400 e não abre', ruim);
    const r1 = await recebimento({ nota_fiscal: '000.012.345' });
    ok(r1.s.status === 200, 'abre com "000.012.345"', r1.s.body);
    const ab = await req('GET', `/sessoes/${r1.sid}`);
    ok(ab.body.sessao.nota_fiscal === '12345', 'gravou "12345" na sessão', ab.body.sessao);

    console.log('\n[4] Finalizar: nota no Bling e no resumo');
    const antes = resumosImpressos().length;
    const f1 = await finalizar(r1.sid);
    ok(f1.fim.status === 200 && f1.fim.body.bling && f1.fim.body.bling.ok, 'finaliza e vai ao Bling', f1.fim.body);
    ok(f1.pedido && f1.pedido.corpo.observacoesInternas === 'NF 12345', 'pedido de compra com observacoesInternas "NF 12345"', f1.pedido && f1.pedido.corpo);
    ok(f1.pedido && /TOTAL:/.test(f1.pedido.corpo.observacoes || '') && !/NF/.test(f1.pedido.corpo.observacoes || ''),
       'observacoes (a que a VPS lê) continua igual, sem a nota', f1.pedido && f1.pedido.corpo.observacoes);
    const res1 = await esperarResumos(antes + 1);
    const epl1 = res1[res1.length - 1] || '';
    ok(/A\d+,24,0,4,1,1,N,"NF 12345"/.test(epl1), 'resumo impresso com "NF 12345" no topo', epl1.slice(0, 400));

    console.log('\n[5] Correção da nota');
    const r2 = await recebimento({ nota_fiscal: '111' });
    const c1 = await req('POST', `/sessoes/${r2.sid}/nota-fiscal`, { nota_fiscal: '222' });
    const c2 = await req('POST', `/sessoes/${r2.sid}/nota-fiscal`, { nota_fiscal: '222' });
    ok(c1.status === 200 && c2.status === 200 && c2.body.nota_fiscal === '222', 'corrige 111 → 222; repetir dá o mesmo', [c1.body, c2.body]);
    const cRuim = await req('POST', `/sessoes/${r2.sid}/nota-fiscal`, { nota_fiscal: 'abc' });
    ok(cRuim.status === 400, 'correção inválida: 400', cRuim.body);
    const f2 = await finalizar(r2.sid);
    ok(f2.pedido && f2.pedido.corpo.observacoesInternas === 'NF 222', 'vai ao Bling com a corrigida "NF 222"', f2.pedido && f2.pedido.corpo);
    const depois = await req('POST', `/sessoes/${r2.sid}/nota-fiscal`, { nota_fiscal: '333' });
    ok(depois.status === 409, 'depois do Bling: 409, a nota não muda', depois.body);
    ok((await req('GET', `/sessoes/${r2.sid}`)).body.sessao.nota_fiscal === '222', 'continua "222" no banco');

    console.log('\n[6] SEM NOTA, sessão antiga e retorno');
    const r3 = await recebimento({ nota_fiscal: 'SEM NOTA' });
    const f3 = await finalizar(r3.sid);
    ok(f3.pedido && f3.pedido.corpo.observacoesInternas === 'SEM NOTA', 'SEM NOTA vai como "SEM NOTA"', f3.pedido && f3.pedido.corpo);
    const r4 = await recebimento({});
    const f4 = await finalizar(r4.sid);
    ok(f4.pedido && !('observacoesInternas' in f4.pedido.corpo), 'sessão sem nota (de antes): o campo não vai', f4.pedido && f4.pedido.corpo);
    const ret = await req('POST', '/sessoes', { tipo: 'retorno', operador: 'Teste', nota_fiscal: '555' });
    await req('POST', '/retorno/aditivo', { sessao_id: ret.body.sessao_id, materialKey: 'PIG', cor: 'Preto', fornecedor: 'Karina', qtd_sacos: 1 });
    ok((await req('GET', `/sessoes/${ret.body.sessao_id}`)).body.sessao.nota_fiscal == null, 'retorno não grava nota');
    const fr = await finalizar(ret.body.sessao_id);
    ok(fr.pedido && !('observacoesInternas' in fr.pedido.corpo), 'retorno não manda observacoesInternas', fr.pedido && fr.pedido.corpo);
    const nfRet = await req('POST', `/sessoes/${ret.body.sessao_id}/nota-fiscal`, { nota_fiscal: '1' });
    ok(nfRet.status === 400, 'rota da nota recusa retorno', nfRet.body);

    console.log('\n[7] 2ª via do resumo');
    const r5 = await recebimento({ nota_fiscal: '4321' });
    const aberta = await req('POST', `/sessoes/${r5.sid}/reimprimir-resumo`);
    ok(aberta.status === 409, 'sessão aberta: 409', aberta.body);
    await finalizar(r5.sid);
    const n0 = resumosImpressos().length;
    const via2 = await req('POST', `/sessoes/${r5.sid}/reimprimir-resumo`);
    ok(via2.status === 200 && via2.body.segunda_via, 'finalizada: imprime a 2ª via', via2.body);
    const res2 = await esperarResumos(n0 + 1);
    const epl2 = res2[res2.length - 1] || '';
    ok(/"NF 4321"/.test(epl2) && /2a VIA/.test(epl2) && !/PARCIAL/.test(epl2), '2ª via com "NF 4321", "2a VIA" e sem PARCIAL', epl2.slice(0, 400));
    ok((await req('POST', '/sessoes/99999999/reimprimir-resumo')).status === 404, 'sessão que não existe: 404');
    const viaRet = await req('POST', `/sessoes/${ret.body.sessao_id}/reimprimir-resumo`);
    ok(viaRet.status === 400, '2ª via de retorno: 400 (só recebimento)', viaRet.body);
    // 2ª via de carga antiga sai com a data da CARGA, não a de hoje.
    comBanco(db => db.prepare(`UPDATE sessoes SET fim = '2026-11-27T21:05:00.000Z' WHERE id = ?`).run(r5.sid));
    const n1 = resumosImpressos().length;
    await req('POST', `/sessoes/${r5.sid}/reimprimir-resumo`);
    const res3 = await esperarResumos(n1 + 1);
    const epl3 = res3[res3.length - 1] || '';
    ok(/"27\/11\/2026 18:05 {3}Pag 1\/1 {3}2a VIA"/.test(epl3), '2ª via com a data da carga (27/11/2026 18:05)', (epl3.match(/A30,120[^\n]*/) || [])[0]);

    console.log('\n[8] Chave de acesso (código de barras da DANFE)');
    const CH = '35261151254159000173550010013529061354290170';   // NF 1.352.906 da Karina, nov/2026
    const lc = srv.lerChave(CH);
    ok(lc.ok && lc.nota === '1352906' && lc.cnpj === '51254159000173' && lc.uf === '35' && lc.aamm === '2611' && lc.serie === '1',
       'chave real: NF 1352906, CNPJ 51254159000173, SP, nov/26, série 1', lc);
    ok(tela.lerChave('3526 1151 2541 5900 0173 5500 1001 3529 0613 5429 0170').ok, 'com os espaços da DANFE também lê');
    const curta = tela.lerChave(CH.slice(0, 36) + CH.slice(40));
    ok(!curta.ok && curta.pareceChave && /40 algarismos/.test(curta.erro), 'faltando 4 algarismos: recusa e diz quantos', curta);
    const dvErrado = tela.lerChave(CH.slice(0, 43) + '1');
    ok(!dvErrado.ok && /dígito verificador/.test(dvErrado.erro), 'dígito verificador errado: recusa', dvErrado);
    const troca = tela.lerChave(CH.slice(0, 30) + '9' + CH.slice(31));
    ok(!troca.ok && troca.pareceChave, 'um algarismo trocado no meio: recusa', troca);
    const base65 = CH.slice(0, 20) + '65' + CH.slice(22, 43);
    const nfce = tela.lerChave(base65 + tela.dvChave(base65));
    ok(!nfce.ok && /modelo 65/.test(nfce.erro), 'NFC-e (modelo 65): recusa', nfce);
    ok(!tela.lerChave('R0001234').pareceChave && !tela.lerChave('12345').pareceChave, 'etiqueta e número curto não são chave');

    const r6 = await recebimento({ nota_fiscal: '1352906', nota_chave: CH });
    ok(r6.s.status === 200, 'abre com nota + chave', r6.s.body);
    const s6 = (await req('GET', `/sessoes/${r6.sid}`)).body.sessao;
    ok(s6.nota_fiscal === '1352906' && s6.nota_chave === CH, 'gravou nota e chave', s6);
    const outra = await req('POST', '/sessoes', { tipo: 'recebimento', fornecedor: 'Cedro', nota_fiscal: '999', nota_chave: CH });
    ok(outra.status === 400 && /1352906/.test(outra.body.erro), 'chave de outra nota: 400', outra.body);
    const f6 = await finalizar(r6.sid);
    ok(f6.pedido && f6.pedido.corpo.observacoesInternas === `NF 1352906 · CHAVE ${CH}`, 'Bling: "NF 1352906 · CHAVE …"', f6.pedido && f6.pedido.corpo);
    const r7 = await recebimento({ nota_fiscal: '1352906', nota_chave: CH });
    await req('POST', `/sessoes/${r7.sid}/nota-fiscal`, { nota_fiscal: '1352907' });
    const s7 = (await req('GET', `/sessoes/${r7.sid}`)).body.sessao;
    ok(s7.nota_fiscal === '1352907' && s7.nota_chave === null, 'corrigiu digitando: a chave antiga sai', s7);
    await req('POST', `/sessoes/${r7.sid}/cancelar`);
    const canc = await req('POST', `/sessoes/${r7.sid}/nota-fiscal`, { nota_fiscal: '1' });
    ok(canc.status === 409 && canc.body.sessao_fechada, 'sessão cancelada: 409 com sessao_fechada', canc.body);

    console.log('\n[9] Etiqueta: NF não encosta no "PARCIAL"');
    const r8 = await recebimento({ nota_fiscal: '123456789' });
    const n2 = resumosImpressos().length;
    await req('POST', `/sessoes/${r8.sid}/relatorio-atual`);
    const res4 = await esperarResumos(n2 + 1);
    const epl4 = res4[res4.length - 1] || '';
    const mx = epl4.match(/A(\d+),24,0,4,1,1,N,"NF 123456789"/);
    ok(/RESUMO RECEBIMENTO - PARCIAL/.test(epl4) && mx && Number(mx[1]) >= 30 + 28 * 16 && Number(mx[1]) + 12 * 16 <= 780,
       'NF começa depois do fim do título PARCIAL (≥478) e cabe na etiqueta (≤780)', mx && mx[0]);
    await req('POST', `/sessoes/${r8.sid}/cancelar`);

    console.log('\n[10] Revisão do ad181c6: chave sem número, chave de outra nota, formatos');
    const r9 = await recebimento({ nota_chave: CH });
    const s9 = r9.sid && (await req('GET', `/sessoes/${r9.sid}`)).body.sessao;
    ok(s9 && s9.nota_fiscal === '1352906' && s9.nota_chave === CH, 'só a chave: o número sai dela', s9 || r9.s.body);
    if (r9.sid) {
      const outraNf = await req('POST', `/sessoes/${r9.sid}/nota-fiscal`, { nota_fiscal: '5', nota_chave: CH });
      ok(outraNf.status === 400 && /1352906/.test(outraNf.body.erro), '/nota-fiscal com chave de outra nota: 400', outraNf.body);
      await req('POST', `/sessoes/${r9.sid}/cancelar`);
    }
    const soChaveRuim = await req('POST', '/sessoes', { tipo: 'recebimento', fornecedor: 'Cedro', nota_chave: CH.slice(0, 43) + '1' });
    ok(soChaveRuim.status === 400 && /verificador/.test(soChaveRuim.body.erro), 'só a chave, com DV errado: 400', soChaveRuim.body);
    ok(/45 algarismos/.test(tela.lerChave(CH + '0').erro || ''), '45 algarismos: recusa e diz quantos');
    ok(!tela.lerChave(']C0' + CH).ok && !tela.lerChave(']C0' + CH).pareceChave, 'prefixo do leitor (]C0): não é chave');
    const zero = CH.slice(0, 25) + '000000000' + CH.slice(34, 43);
    ok(/número de nota/.test(tela.lerChave(zero + tela.dvChave(zero)).erro || ''), 'chave com número 000000000: recusa');
  } catch (e) {
    falhou++;
    console.error('\n\x1b[31mERRO NO TESTE:\x1b[0m', e.stack || e.message);
  } finally {
    console.log('\n═══════════════════════════════════════════════════');
    console.log(` RESULTADO: ${passou} passou, ${falhou} falhou`);
    console.log('═══════════════════════════════════════════════════\n');
    try { servidor && servidor.kill('SIGKILL'); } catch (e) {}
    try { fake && fake.close(); } catch (e) {}
    for (const f of [DB1, DB1 + '-wal', DB1 + '-shm', TOK]) { try { fs.rmSync(f, { force: true }); } catch (e) {} }
    try { fs.rmSync(LOGS, { recursive: true, force: true }); } catch (e) {}
    setTimeout(() => process.exit(falhou ? 1 : 0), 200);
  }
})();
