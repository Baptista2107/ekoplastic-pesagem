// ════════════════════════════════════════════════════════════════════
//  RODA TODOS OS TESTES — portão do ENVIAR-ATUALIZACAO.bat e do npm test
//  Cada arquivo testes/<nome>.js (menos os _auxiliares) sobe o server.js
//  real com banco temporário, Bling e impressão simulados. Roda um por vez
//  (portas de teste fixas) e mostra a saída de cada um.
//
//  Como rodar:   node testes/rodar-todos.js            (todos)
//                node testes/rodar-todos.js a.js b.js  (só estes — o pre-push,
//                quando a mudança é de uma área: tools/mapa-testes.js)
//  Saída:        código 0 se todos passaram, 1 se algum falhou, 2 nome de
//                teste que não existe, 3 a área passou mas a CONFERÊNCIA
//                mandou rodar a suíte inteira (só com EKO_MAPA_CONFERIR)
//
//  Mapa dos testes por função (04/12/2026, só o pre-push pede):
//    EKO_MAPA_GRAVAR=<pasta>    suíte INTEIRA medida (cobertura do V8 +
//                               testes/_mapa-registro.js); 100% verde na pasta
//                               do commit (as mesmas condições da marca de
//                               aprovado) → grava o mapa do commit na pasta.
//    EKO_MAPA_CONFERIR=<plano>  rodada da ÁREA medida; verde → confere que os
//                               trechos mudados rodaram (senão sai com 3).
// ════════════════════════════════════════════════════════════════════

const { spawnSync } = require('node:child_process');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

// 16/11/2026 (VPS): teste roda ATRÁS da produção — CPU nice 19 e disco ionice
// best-effort 7. Na VPS a carga passou de 6-10 à tarde com 3 suítes juntas e
// a produção (painel e crons com nice 0, extrusao_viva com Nice=10) disputava
// núcleo com teste. Os arquivos de teste, o server.js que cada um sobe e o
// Chrome dos testes de navegador são filhos deste processo e herdam. Disco:
// o sda da VPS usa o escalonador `none`, que ignora ionice — hoje a parte de
// disco não muda nada; fica para o dia em que o disco ou o escalonador mudar.
// Só Linux: no Mini PC (Windows) nada muda. Prova: testes/prioridade-baixa.js.
if (process.platform === 'linux') {
  try { os.setPriority(19); } catch { /* sem permissão: segue na prioridade atual */ }
  spawnSync('ionice', ['-c2', '-n7', '-p', String(process.pid)], { stdio: 'ignore', timeout: 10000 });
}
const aprovados = require('./_aprovados');   // marca "já passou nesta árvore" (16/11/2026)

const todos = fs.readdirSync(__dirname)
  .filter(f => f.endsWith('.js') && !f.startsWith('_') && f !== path.basename(__filename))
  .sort((a, b) => (a === 'piso-testes.js' ? -1 : b === 'piso-testes.js' ? 1 : a.localeCompare(b)));

// Só estes (o pre-push com a área escolhida): nome que não existe é erro,
// nunca "rodou zero e passou".
const pedidos = process.argv.slice(2);
const parcial = pedidos.length > 0;
for (const f of pedidos) {
  if (!todos.includes(f)) { console.error(`teste não existe: testes/${f}`); process.exit(2); }
}
const arquivos = parcial ? todos.filter(f => pedidos.includes(f)) : todos;

// Só quando o pre-push pede (pasta temporária do commit): fotografia da pasta
// ANTES de rodar — a marca só vale se estava limpa e continua igual no fim
// (ver testes/_aprovados.js). Fora do pre-push nem chama o git.
// Rodada parcial NUNCA grava a marca: ela quer dizer "a suíte INTEIRA passou".
const pedido = parcial ? (aprovados.tirarPedidoDoHook(), '') : aprovados.tirarPedidoDoHook();
const mapaGravar = parcial ? '' : (process.env.EKO_MAPA_GRAVAR || '');
const mapaConferir = parcial ? (process.env.EKO_MAPA_CONFERIR || '') : '';
delete process.env.EKO_MAPA_GRAVAR; delete process.env.EKO_MAPA_CONFERIR;   // os testes não herdam
if (pedido) aprovados.limparVencidas();
const inicio = pedido ? aprovados.estado() : null;
const ROOT = path.join(__dirname, '..');
const mapa = (mapaGravar || mapaConferir) ? require('../tools/mapa-testes.js') : null;
const versionados = mapa ? mapa.versionados(ROOT) : null;
const medidos = [];

const falhas = [];
for (const f of arquivos) {
  console.log(`\n▶ ${f}`);
  const med = mapa ? mapa.prepararMedicao(ROOT, f) : null;
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(__dirname, f)],
    { stdio: 'inherit', timeout: 5 * 60 * 1000, ...(med ? { env: med.env } : {}) });
  if (r.status !== 0) falhas.push(`${f} (código ${r.status === null ? 'tempo esgotado' : r.status})`);
  if (med) medidos.push(mapa.digerir(med, (Date.now() - t0) / 1000, versionados));
}

console.log('\n═══════════════════════════════════════════════════');
console.log(` ${arquivos.length - falhas.length} de ${arquivos.length} arquivos de teste passaram`);
for (const f of falhas) console.log(`   ✗ ${f}`);
if (!falhas.length && pedido) {
  if (aprovados.gravar(pedido, inicio, aprovados.estado()))
    console.log(' marca de aprovado gravada para esta árvore (o pre-push não repete por 24 h)');
  else
    console.log(' marca de aprovado NÃO gravada (pasta com arquivo não commitado ou ignorado, mudou durante a suíte, ou não deu para gravar)');
}
if (!falhas.length && mapaGravar) {
  let feito = null;
  try {
    if (aprovados.pastaEraOCommit(pedido, inicio, aprovados.estado()))
      feito = mapa.gravarMapa(mapaGravar, mapa.montarMapa(medidos, { commit: inicio.head, raiz: ROOT, arquivosVersionados: versionados }));
  } catch (e) { console.log(` mapa dos testes: erro ao gravar (${e.message})`); }
  const inc = medidos.filter(d => d.incompleto.length).map(d => d.teste);
  if (feito) console.log(` mapa dos testes refeito no ${inicio.head.slice(0, 7)} (o próximo push roda só a área mexida)` +
                         (inc.length ? `; medição incompleta em ${inc.join(', ')} (rodam sempre)` : ''));
  else console.log(' mapa dos testes NÃO refeito (pasta diferente do commit)');
}
let conferencia = null;
if (!falhas.length && mapaConferir) {
  try { conferencia = mapa.conferir(ROOT, JSON.parse(fs.readFileSync(mapaConferir, 'utf8')), medidos); }
  catch (e) { conferencia = { ok: false, motivo: `erro na conferência: ${e.message}` }; }
  console.log(conferencia.ok ? ' conferência: os trechos mudados rodaram nos testes escolhidos'
                             : ` conferência: ${conferencia.motivo} → rodar a suíte inteira`);
}
console.log('═══════════════════════════════════════════════════');
process.exit(falhas.length ? 1 : (conferencia && !conferencia.ok ? 3 : 0));
