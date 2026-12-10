// ════════════════════════════════════════════════════════════════════
//  PRODUTO ACABADO: SACOLA DE MILHEIRO  (04/12/2026, Gustavo)
//  ------------------------------------------------------------------
//  A sacola cortada da bobina alta densidade sai só da P2 (38x48 ou 29x39),
//  na cor da bobina (Preta ou Verde), e vai ao estoque em MILHEIROS (pacote
//  de 1.000), não em fardo de 25 kg. O peso do milheiro ainda não se sabe:
//  o kg informado (opcional) fica guardado em peso_bruto, e peso = 0.
//
//  Prova, com banco temporário e Bling em simulação:
//   1. milheiro na P2: etiqueta P sub_tipo milheiro, SKU MILHEIRO.PRETO.38X48,
//      qtd = milheiros, peso 0, kg informado em peso_bruto
//   2. recusas: P1, cor da casa em formato de milheiro, cor de milheiro em
//      formato da casa, formato de milheiro sem milheiros, kg inválido
//   3. o fardo da casa continua igual (4 fardos = 100 kg)
//   4. o pedido do Bling: item do milheiro na variação certa, quantidade =
//      milheiros; o kg da P2 na observação só conta os fardos da casa
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13947, PORT_CB = 18947, PORT_HTTPS = 14947;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_pamil_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_pamil_${C}`);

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
const etq = id => { const db = new DatabaseSync(TMP_DB); try { return db.prepare(`SELECT * FROM etiquetas WHERE id = ?`).get(id); } finally { db.close(); } };
const nPA = () => { const db = new DatabaseSync(TMP_DB); try { return db.prepare(`SELECT COUNT(*) n FROM etiquetas WHERE tipo = 'produto-acabado'`).get().n; } finally { db.close(); } };

(async () => {
  console.log('\n=== PA: SACOLA DE MILHEIRO ===\n');
  if (!await subir()) { console.log('Servidor de teste não subiu.'); process.exit(1); }
  try {
    const sp = await req('POST', '/sessoes', { tipo: 'produto-acabado', operador: 'Teste', turno_codigo: 'A' });
    const sid = sp.body.sessao_id;
    ok(!!sid, 'sessão de PA aberta (turno A)', sp.body);

    // 1. milheiro Preta 38x48 na P2, com kg
    let r = await req('POST', '/produto-acabado/item', { sessao_id: sid, corKey: 'MILPT', formato: '38x48', maquina: 'P2', milheiros: 12, kg: '14,5' });
    const e1 = r.body && r.body.etiqueta;
    ok(r.status === 200 && e1 && e1.sub_tipo === 'milheiro' && e1.sku === 'MILHEIRO.PRETO.38X48' && e1.qtd_sacos === 12
       && Number(e1.peso) === 0 && Number(e1.peso_bruto) === 14.5 && e1.maquina === 'P2' && e1.lote === '38x48' && e1.material_nome === 'Preta',
       'milheiro Preta 38x48: 12 milheiros, peso 0, 14,5 kg guardados', r.body);
    r = await req('POST', '/produto-acabado/item', { sessao_id: sid, corKey: 'MILVER', formato: '29x39', maquina: 'P2', milheiros: 3 });
    const e2 = r.body && r.body.etiqueta;
    ok(r.status === 200 && e2 && e2.sku === 'MILHEIRO.VERDE.29X39' && e2.qtd_sacos === 3 && e2.peso_bruto == null,
       'milheiro Verde 29x39 sem kg: 3 milheiros', r.body);

    // 2. recusas, sem gravar nada
    const antes = nPA();
    const recusas = [
      [{ corKey: 'MILPT', formato: '38x48', maquina: 'P1', milheiros: 2 }, 'milheiro na P1'],
      [{ corKey: 'PT', formato: '38x48', maquina: 'P2', milheiros: 2 }, 'cor da casa (PT) em 38x48'],
      [{ corKey: 'MILVER', formato: '30x40', maquina: 'P2', milheiros: 2 }, 'cor de milheiro em 30x40'],
      [{ corKey: 'MILVER', formato: '38x48', maquina: 'P2', fardos: 2 }, 'milheiro mandado como fardos'],
      [{ corKey: 'MILVER', formato: '38x48', maquina: 'P2', milheiros: 0 }, 'zero milheiros'],
      [{ corKey: 'MILVER', formato: '38x48', maquina: 'P2', milheiros: 2, kg: 'abc' }, 'kg inválido'],
    ];
    for (const [corpo, nome] of recusas) {
      r = await req('POST', '/produto-acabado/item', { sessao_id: sid, ...corpo });
      ok(r.status === 400, `recusa: ${nome}`, r.body);
    }
    ok(nPA() === antes, 'nenhuma recusa gravou etiqueta', { antes, depois: nPA() });

    // 3. fardo da casa igual a antes
    r = await req('POST', '/produto-acabado/item', { sessao_id: sid, corKey: 'PT', formato: '30x40', maquina: 'P2', fardos: 4 });
    const e3 = r.body && r.body.etiqueta;
    ok(r.status === 200 && e3 && e3.sub_tipo === 'fardo' && e3.sku === 'PT.3040.5K' && Number(e3.peso) === 100,
       'fardo da casa: PT 30x40, 4 fardos = 100 kg', r.body);

    // 3b. P3 (10/12/2026, Gustavo): 40x50 da casa + milheiro da bobina AD
    r = await req('POST', '/produto-acabado/item', { sessao_id: sid, corKey: 'MILVER', formato: '38x48', maquina: 'P3', milheiros: 2 });
    const e4 = r.body && r.body.etiqueta;
    ok(r.status === 200 && e4 && e4.sub_tipo === 'milheiro' && e4.maquina === 'P3' && e4.sku === 'MILHEIRO.VERDE.38X48',
       'P3: milheiro Verde 38x48, 2 milheiros', r.body);
    r = await req('POST', '/produto-acabado/item', { sessao_id: sid, corKey: 'PT', formato: '40x50', maquina: 'P3', fardos: 2 });
    const e5 = r.body && r.body.etiqueta;
    ok(r.status === 200 && e5 && e5.maquina === 'P3' && Number(e5.peso) === 50, 'P3: PT 40x50, 2 fardos = 50 kg', r.body);
    const antesP3 = nPA();
    r = await req('POST', '/produto-acabado/item', { sessao_id: sid, corKey: 'PT', formato: '50x60', maquina: 'P3', fardos: 1 });
    ok(r.status === 400 && nPA() === antesP3, 'P3 recusa 50x60 (é da P1)', r.body);

    // 4. Bling (simulação): payload
    r = await req('POST', `/sessoes/${sid}/finalizar`);
    const pl = r.body && r.body.bling && r.body.bling.payload;
    const itM = pl && pl.itens.find(i => i.chave_produto === 'MILHEIRO.PRETO.38X48');
    const itV = pl && pl.itens.find(i => i.chave_produto === 'MILHEIRO.VERDE.29X39');
    const itF = pl && pl.itens.find(i => i.chave_produto === 'PT.3040.5K');
    ok(itM && itM.produto.id === 16745521141 && itM.quantidade === 12 && /12 milheiro/.test(itM.descricao_local),
       'Bling: Preta 38x48 na variação 16745521141, quantidade 12 milheiros', itM);
    ok(itV && itV.produto.id === 16745521140 && itV.quantidade === 3, 'Bling: Verde 29x39 na variação 16745521140, quantidade 3', itV);
    ok(itF && itF.quantidade === 100 && itF.produto.id === 16571276024, 'Bling: fardo da casa continua em kg (100)', itF);
    ok(pl && /PRODUÇÃO P2: 100\b/.test(pl.observacoes), 'observação: kg da P2 só com os fardos da casa (100)', pl && pl.observacoes);
    ok(pl && pl.observacoes === 'PRODUÇÃO P1: 0\nPRODUÇÃO P2: 100\nPRODUÇÃO P3: 50',
       'observação: uma linha por sacoleira, P3 com os 50 kg do 40x50', pl && pl.observacoes);
    ok(r.body && r.body.resumo && r.body.resumo.ok === true, 'resumo do PA imprime com o milheiro', r.body && r.body.resumo);
  } catch (e) {
    falhou++; console.log('  ERRO:', e && e.stack || e);
  } finally {
    try { servidor && servidor.kill('SIGKILL'); } catch (e) {}
    await sleep(500);
  }
  console.log(`\n${passou} ok, ${falhou} falha(s)\n`);
  process.exit(falhou ? 1 : 0);
})();
