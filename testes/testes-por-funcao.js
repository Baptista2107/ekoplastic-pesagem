// ════════════════════════════════════════════════════════════════════
//  TESTES POR FUNÇÃO NO PUSH (04/12/2026) — tools/mapa-testes.js,
//  testes/_mapa-registro.js, testes/rodar-todos.js e tools/hooks/pre-push
//
//  Parte 1 — a ESCOLHA, com mapa montado à mão:
//   - mudança dentro de função executada por 2 testes → só os 2;
//   - topo do módulo → todos os que carregam o arquivo;
//   - função que ninguém executou → todos os que carregam;
//   - html → quem abriu; html que ninguém abriu → suíte inteira;
//   - infraestrutura → suíte inteira; teste mudado → ele mesmo;
//   - só documentação → nada; escolha > 60% → suíte inteira;
//   - o único teste que usava foi apagado → suíte inteira (nunca vazio);
//   - mapa ausente, com mais de 24 h, de outro node, ou de commit fora do histórico → suíte inteira;
//   - conferência: trecho que virou topo de módulo / função não executada → reprova.
//  Parte 2 — DE PONTA A PONTA num repositório de mentira, com o hook, o
//  rodar-todos, o medidor e o mapa REAIS (cobertura do V8 de verdade,
//  inclusive de um filho node morto com SIGKILL):
//   - 1º push: suíte inteira, grava o mapa (fora da árvore, no .git);
//   - mexer dentro de f → "testes da ÁREA: 2 de 5", só os que executam f;
//   - mexer em g (só executada num filho morto com SIGKILL) → quem tem o filho;
//   - html → só quem abriu; topo do módulo → os 3 que carregam;
//   - rodada da área NÃO grava a marca de aprovado;
//   - infraestrutura → suíte inteira, e a suíte inteira verde refaz o mapa;
//   - teste da área vermelho → push recusado;
//   - a conferência pede a suíte inteira depois de a área sujar a pasta →
//     a suíte roda numa pasta nova e verde refaz o mapa e a marca;
//   - commit que mexe no tools/mapa-testes.js → o hook (bash) manda a suíte
//     inteira sem perguntar ao código novo.
//  Só na VPS (Linux): o pre-push é bash.
// ════════════════════════════════════════════════════════════════════
const { spawnSync, execFileSync } = require('node:child_process');
const fs   = require('node:fs');
const os   = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const M = require('../tools/mapa-testes.js');

let passou = 0, falhou = 0;
function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', String(typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(-1500)); }
}
const igual = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

// ── Parte 1: o núcleo da escolha ────────────────────────────────────
console.log('\n[1] escolha com mapa montado à mão');
// lib/a.js na versão do mapa (posições do V8 = posições neste texto)
const A_JS = [
  "const X = 1;",                       // 1  topo
  "function f(n) {",                    // 2
  "  return n + X;",                    // 3  dentro de f
  "}",                                  // 4
  "function g() {",                     // 5
  "  const h = () => 2;",               // 6  h dentro de g
  "  return h();",                      // 7
  "}",                                  // 8
  "function morta() { return 0; }",     // 9  ninguém executa
  "module.exports = { f, g, morta };",  // 10 topo
  ""].join('\n');
const pos = (linha, col = 0) => A_JS.split('\n').slice(0, linha - 1).reduce((s, l) => s + l.length + 1, 0) + col;
const fimLinha = linha => pos(linha) + A_JS.split('\n')[linha - 1].length;
const funcs = [
  [0, A_JS.length],                     // 0 topo
  [pos(2), fimLinha(4)],                // 1 f
  [pos(5), fimLinha(8)],                // 2 g
  [pos(6, 12), pos(6, 19)],             // 3 h
  [pos(9), fimLinha(9)],                // 4 morta
];
const lista = ['t1.js', 't2.js', 't3.js', 't4.js', 't5.js', 't6.js', 't7.js', 't8.js', 't9.js', 't10.js'];
function mapaBase() {
  return {
    versao: 1, commit: 'c'.repeat(40), medido_em: new Date().toISOString(), lista,
    testes: Object.fromEntries(lista.map((t, i) => [t, { i, s: 10 + i }])),
    arquivos: { 'lib/a.js': { blob: null, topo: 0, funcs,
      exec: [[0, 1, 2, 3], [0, 1], [2], [2], []], carregado: [0, 1, 2, 3] } },
    abertos: { 'public/p.html': [4], 'docs/lido.md': [5] },
    mencionados: { 'ATUALIZAR.bat': [6], 'testes/t9.js': [7] }, listados: {}, copiados: {},
  };
}
const todos = lista.slice();
function esc(mudancas, mapa = mapaBase(), testesTopo = todos) {
  return M.escolherNucleo({ mapa, mudancas, testesTopo, textoVelho: () => A_JS });
}
const mudJs = (...pedacos) => [{ p: 'lib/a.js', status: 'M', pedacos: pedacos.map(([a, b]) => ({ velho: [a, b], novo: [a, b] })) }];

let r = esc(mudJs([3, 1]));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js']), 'mudança dentro de f (executada por t1 e t2) → só t1 e t2', r);
ok(r.conferir.length === 1 && r.conferir[0].p === 'lib/a.js', 'e o trecho vai para a conferência', r.conferir);
r = esc(mudJs([7, 1]));
ok(!r.tudo && igual(r.testes, ['t3.js']), 'mudança em g → só quem executou g (t3)', r);
r = esc(mudJs([6, 1]));
ok(!r.tudo && igual(r.testes, ['t3.js']), 'linha de h, dentro de g → a mais interna (h) → t3', r);
r = esc(mudJs([1, 1]));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']), 'topo do módulo (constante) → os 4 que carregam', r);
ok(r.conferir.length === 0, 'topo do módulo não vai para a conferência por função', r.conferir);
r = esc(mudJs([4, 0]));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']), 'linha nova ENTRE f e g (depois do "}") → topo → os 4', r);
r = esc(mudJs([3, 0]));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js']), 'linha nova antes do "}" de f → dentro de f → t1 e t2', r);
r = esc(mudJs([3, 3]));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js']), 'pedaço das linhas 3-5 (corpo e "}" de f, cabeçalho de g) → cada linha na sua função → t1, t2 e t3', r);
r = esc(mudJs([9, 1]));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']), 'função que nenhum teste executou → os 4 que carregam', r);
r = esc([{ p: 'public/p.html', status: 'M', pedacos: [] }]);
ok(!r.tudo && igual(r.testes, ['t5.js']), 'html → só quem abriu (t5)', r);
r = esc([{ p: 'ATUALIZAR.bat', status: 'M', pedacos: [] }]);
ok(!r.tudo && igual(r.testes, ['t7.js']), '.bat citado no texto do teste → quem cita (t7)', r);
r = esc([{ p: 'public/outra.html', status: 'M', pedacos: [] }]);
ok(!!r.tudo && /nenhum teste/.test(r.tudo), 'html que nenhum teste abriu → suíte inteira', r);
r = esc([{ p: 'lib/novo.js', status: 'A', pedacos: [] }]);
ok(!!r.tudo && /pode ser novo/.test(r.tudo), '.js novo (nenhum teste carregou) → suíte inteira', r);
for (const infra of ['testes/rodar-todos.js', 'testes/_aprovados.js', 'testes/_mapa-registro.js', 'tools/hooks/pre-push',
                     'tools/mapa-testes.js', 'package.json', 'package-lock.json', 'testes/dados/guia-exemplo.pdf',
                     'node_modules/serialport/package.json'])
  ok(/infraestrutura/.test(esc([{ p: infra, status: 'M', pedacos: [] }]).tudo || ''), `infraestrutura (${infra}) → suíte inteira`);
r = esc([{ p: 'testes/t9.js', status: 'M', pedacos: [] }]);
ok(!r.tudo && igual(r.testes, ['t8.js', 't9.js']), 'teste mudado → ele mesmo E quem cita/abre o arquivo dele (t8)', r);
r = esc([{ p: 'docs/decisoes/x.md', status: 'A', pedacos: [] }, { p: 'docs/pop/img/a.png', status: 'M', pedacos: [] },
         { p: 'testes/navegador/tela.py', status: 'M', pedacos: [] }]);
ok(!r.tudo && r.testes.length === 0, 'só documentação, imagem e teste de navegador em Python → nada', r);
r = esc([{ p: 'docs/lido.md', status: 'M', pedacos: [] }]);
ok(!r.tudo && igual(r.testes, ['t6.js']), 'documento que um teste LÊ → esse teste', r);
r = esc([...mudJs([1, 1]), { p: 'public/p.html', status: 'M', pedacos: [] }, { p: 'ATUALIZAR.bat', status: 'M', pedacos: [] }]);
ok(!r.tudo && r.testes.length === 6, 'escolha de 6 de 10 (60%) → ainda é área', r);
r = esc([...mudJs([1, 1]), { p: 'public/p.html', status: 'M', pedacos: [] }, { p: 'ATUALIZAR.bat', status: 'M', pedacos: [] },
         { p: 'docs/lido.md', status: 'M', pedacos: [] }]);
ok(!!r.tudo && /60%/.test(r.tudo), 'escolha de 7 de 10 → suíte inteira (mais de 60%)', r);
r = esc(mudJs([7, 1]), mapaBase(), todos.filter(t => t !== 't3.js'));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't4.js']), 'o único teste que executava g foi apagado → volta para todos que carregam', r);
r = esc(mudJs([7, 1]), mapaBase(), todos.filter(t => !['t1.js', 't2.js', 't3.js', 't4.js'].includes(t)));
ok(!!r.tudo, 'e se nenhum que carregava existe mais → suíte inteira, nunca escolha vazia', r);
const comIncompleto = mapaBase(); comIncompleto.testes['t10.js'].incompleto = ['123 node x'];
r = esc(mudJs([3, 1]), comIncompleto);
ok(!r.tudo && igual(r.testes, ['t1.js', 't10.js', 't2.js']), 'teste com medição incompleta entra sempre junto', r);
// pasta LISTADA ou COPIADA por um teste não conta como "usou o arquivo":
// o carregador do node resolve módulo e lê package.json sem passar pelo fs
// público — um rotas/package.json {"type":"module"} ou um lib/x sem extensão
// (que passa na frente do lib/x.js no require) quebra o servidor inteiro
// (revisor de 04/12)
const listada = () => { const m = mapaBase(); m.listados = { lib: [8], rotas: [8], docs: [8] }; m.copiados = { lib: [9] }; return m; };
r = esc([{ p: 'rotas/package.json', status: 'A', pedacos: [] }], listada());
ok(!!r.tudo && /nenhum teste/.test(r.tudo), 'arquivo NOVO numa pasta que um teste só lista (rotas/package.json) → suíte inteira', r);
r = esc([{ p: 'lib/x', status: 'A', pedacos: [] }], listada());
ok(!!r.tudo && /nenhum teste/.test(r.tudo), 'arquivo novo numa pasta que um teste lista e outro copia (lib/x) → suíte inteira', r);
r = esc(mudJs([3, 1]), listada());
ok(!r.tudo && igual(r.testes, ['t1.js', 't10.js', 't2.js']), 'mas quem copia a pasta continua entrando junto (lib/a.js mudado → t1, t2 e t10)', r);
r = esc([{ p: 'docs/novo.md', status: 'A', pedacos: [] }], listada());
ok(!r.tudo && igual(r.testes, ['t9.js']), 'documento novo numa pasta listada → quem lista, sem suíte inteira', r);
{ const m = mapaBase(); m.abertos['lib/a.js'] = [5];        // alguém também LÊ o lib/a.js como texto
  r = esc([{ p: 'lib/a.js', status: 'M', pedacos: [] }], m);
  ok(!!r.tudo && /não li os trechos/.test(r.tudo),
     '.js mudado sem nenhum pedaço lido do diff (cor do git, só permissão) → suíte inteira, mesmo com quem o abre como texto', r); }
r = esc([{ p: 'lib/a.js', status: 'D', pedacos: [] }]);
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']), '.js apagado → todos que o carregavam', r);

console.log('\n[1b] medição: cobertura que não deu para ler');
{
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'eko_dig_'));
  const cov = path.join(pasta, 'cov'), reg = path.join(pasta, 'reg');
  fs.mkdirSync(cov); fs.mkdirSync(reg);
  fs.writeFileSync(path.join(reg, 'vivo-4242'), 'server.js');
  fs.writeFileSync(path.join(cov, 'coverage-4242-1-0.json'), '{"result":[{"url":"file:///x/lib/a.js","functions":[');   // pela metade
  const d = M.digerir({ pasta, cov, reg, raiz: ROOT, teste: 'nao-existe.js' }, 1, new Map());
  ok(d.incompleto.length === 1 && /^4242 /.test(d.incompleto[0]),
     'processo cuja cobertura estava sendo gravada (JSON pela metade) → teste "incompleto" (roda sempre)', d.incompleto);
}
{ // o SIGUSR2 (v8.takeCoverage) grava um arquivo e ZERA os contadores: um
  // arquivo bom e o final pela metade, do mesmo pid, ainda é medição incompleta
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'eko_dig_'));
  const cov = path.join(pasta, 'cov'), reg = path.join(pasta, 'reg');
  fs.mkdirSync(cov); fs.mkdirSync(reg);
  fs.writeFileSync(path.join(reg, 'vivo-4343'), 'server.js');
  fs.writeFileSync(path.join(cov, 'coverage-4343-1-0.json'), '{"result":[]}');
  fs.writeFileSync(path.join(cov, 'coverage-4343-2-0.json'), '{"result":[{"url":"file:///x/lib/a.js","functions":[');
  const d = M.digerir({ pasta, cov, reg, raiz: ROOT, teste: 'nao-existe.js' }, 1, new Map());
  ok(d.incompleto.length === 1 && /^4343 /.test(d.incompleto[0]),
     'mesmo pid com um arquivo de cobertura bom e outro pela metade → "incompleto"', d.incompleto);
}

console.log('\n[1b] declaração nova no topo (opção A, Gustavo 07/12)');
// A_JS com: f chamando uma função NOVA declarada entre f e g, e exportada
const A_NOVO = [
  "const X = 1;",                       // 1
  "function f(n) {",                    // 2
  "  return nova(n) + X;",              // 3  (era "return n + X;")
  "}",                                  // 4
  "// soma zero, de propósito",         // 5  novo
  "function nova(n) {",                 // 6  novo
  "  return n;",                        // 7  novo
  "}",                                  // 8  novo
  "function g() {",                     // 9
  "  const h = () => 2;",               // 10
  "  return h();",                      // 11
  "}",                                  // 12
  "function morta() { return 0; }",     // 13
  "module.exports = { f, g, morta, nova };",  // 14
  ""].join('\n');
const escN = (mudancas, novo, velho = A_JS) => M.escolherNucleo({ mapa: mapaBase(), mudancas, testesTopo: todos,
  textoVelho: () => velho, textoNovo: () => novo });
const pd = (v, n) => ({ velho: v, novo: n });
const mud = (...pds) => [{ p: 'lib/a.js', status: 'M', pedacos: pds }];
// diff -U0 de A_JS → A_NOVO: linha 3 trocada; 4 linhas inseridas depois da 4; linha 10 trocada
const P_F = pd([3, 1], [3, 1]), P_NOVA = pd([4, 0], [5, 4]), P_EXP = pd([10, 1], [14, 1]);
r = escN(mud(P_F, P_NOVA, P_EXP), A_NOVO);
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js']),
   'função nova no topo + nome novo no module.exports + f passa a chamá-la → só quem executa f (t1, t2), não os 4 que carregam', r);
ok(r.conferir.some(c => c.declaracao && c.novo[0] === 5 && c.novo[1] === 4),
   '… e a função nova vai para a conferência (tem de ser executada pela rodada)', r.conferir);
ok(r.motivos.some(m => /função nova nova/.test(m)) && r.motivos.some(m => /nome novo na lista nova/.test(m)),
   '… e o motivo diz que foi declaração nova', r.motivos);
r = escN(mud(P_NOVA, P_EXP), A_NOVO.replace('return nova(n) + X;', 'return n + X;'));
ok(!!r.tudo && /declaração nova sem mudança em quem a usa/.test(r.tudo),
   'função nova que ninguém passou a chamar (só ela e o export mudaram) → suíte inteira', r);
const A_REPETIDA = A_NOVO.replace('function nova(n) {', 'function g(n) {').replace(', nova };', ' };');
r = escN(mud(P_F, P_NOVA), A_REPETIDA);
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']),
   'função "nova" com nome que JÁ existe (g repetida: a última vence) → topo → os 4 que carregam', r);
r = escN(mud(P_F, P_NOVA), A_NOVO.replace('function nova(n) {', 'const Y = 2;\nfunction nova(n) {'));
ok(!r.tudo && r.conferir.some(c => c.declaracao),
   'constante no topo junto da função nova: a escolha aceita, quem barra é a conferência (abaixo)', r);
r = escN(mud(pd([1, 1], [1, 1])), A_NOVO.replace('const X = 1;', 'const X = 2;'));
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']), 'constante do topo mudada, com textoNovo → continua topo (os 4)', r);
// lista de nomes: exports e require
const EXP_V = "module.exports = { f, g, morta };", EXP_N = "module.exports = { f, g, morta, nova };";
ok(igual(M.listaNova(A_JS, A_JS.replace(EXP_V, EXP_N) + 'function nova() {}\n', pd([10, 1], [10, 1])) || [], ['nova']), 'listaNova: nome acrescentado no module.exports (e declarado no arquivo)');
ok(M.listaNova(A_JS, A_JS.replace(EXP_V, "module.exports = { f, g, morta, X };"), pd([10, 1], [10, 1])) === null,
   'listaNova: exportar nome que já existe no arquivo (X) → não é declaração nova');
ok(M.listaNova(A_JS, A_JS.replace(EXP_V, "module.exports = { f, g };"), pd([10, 1], [10, 1])) === null,
   'listaNova: tirar nome da lista → não é declaração nova');
ok(M.listaNova(A_JS, A_JS.replace(EXP_V, "module.exports = { f, g, morta, nova: f };"), pd([10, 1], [10, 1])) === null,
   'listaNova: chave com valor → não é declaração nova');
const REQ = ["const { a, b } = require('./x');", "function u() { return a() + b(); }", ""].join('\n');
ok(igual(M.listaNova(REQ, REQ.replace('{ a, b }', '{ a, b, c }'), pd([1, 1], [1, 1])) || [], ['c']),
   'listaNova: nome acrescentado no const {…} = require(…)');
ok(M.listaNova(REQ, REQ.replace("{ a, b } = require('./x')", "{ a, b, c } = require('./y')"), pd([1, 1], [1, 1])) === null,
   'listaNova: trocou o módulo do require → não é declaração nova');
const ARR = ["const LISTA = [a, b];", ""].join('\n');
ok(M.listaNova(ARR, ARR.replace('[a, b]', '[a, b, c]'), pd([1, 1], [1, 1])) === null,
   'listaNova: nome acrescentado num ARRAY (muda dado) → não é declaração nova');
const EXP_ML = ["function a() {}", "module.exports = {", "  a,", "  b,", "};", ""].join('\n');
ok(igual(M.listaNova(EXP_ML, EXP_ML.replace('  b,\n', '  b,\n  c,\n') + 'const c = 3;\n', pd([4, 0], [5, 1])) || [], ['c']),
   'listaNova: module.exports em várias linhas, linha nova no meio');
// pedaço misto (o git junta a linha de f com a função nova): velho [3,1] → novo [3,5]
const A_MISTO = A_NOVO;   // mesmo texto; só o recorte do diff muda
r = escN(mud(pd([3, 1], [3, 6]), P_EXP), A_MISTO);
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js']), 'pedaço misto (f + função nova) → quem executa f (t1, t2)', r);
r = escN(mud(pd([3, 1], [3, 6])), A_REPETIDA);
ok(!r.tudo && igual(r.testes, ['t1.js', 't2.js', 't3.js', 't4.js']),
   'pedaço misto que declara função com nome que JÁ existe (g) → os 4 que carregam', r);
// revisor de ab01092 (07/12)
// A: nome novo só no module.exports (digitado errado, ou a função ficou fora do commit) → a
//    rodada tem de CARREGAR o arquivo; o lib/b.js mudado sozinho não basta
{
  const mapaAB = mapaBase();
  mapaAB.arquivos['lib/b.js'] = { blob: null, topo: 0, funcs: [[0, 40], [0, 30]], exec: [[9], [9]], carregado: [9] };
  const textoB = 'function fb() { return 1; }\nmodule.exports = { fb };\n';
  const r2 = M.escolherNucleo({ mapa: mapaAB, testesTopo: todos,
    mudancas: [{ p: 'lib/a.js', status: 'M', pedacos: [pd([10, 1], [10, 1])] },
               { p: 'lib/b.js', status: 'M', pedacos: [pd([1, 1], [1, 1])] }],
    textoVelho: p => p === 'lib/b.js' ? textoB : A_JS,
    textoNovo: p => p === 'lib/b.js' ? textoB.replace('return 1', 'return 2') : A_JS.replace(EXP_V, "module.exports = { f, g, morta, nvoa };") });
  ok(!r2.tudo && ['t1.js', 't2.js', 't3.js', 't4.js'].every(t => r2.testes.includes(t)),
     'A: nome novo só no exports (sem declaração) + outra mudança em lib/b.js → rodam TODOS que carregam lib/a.js', r2);
  // declarado no arquivo (função nova junto) → isento, e a conferência exige a carga
  const r3 = M.escolherNucleo({ mapa: mapaAB, testesTopo: todos,
    mudancas: [{ p: 'lib/a.js', status: 'M', pedacos: [pd([10, 1], [10, 1])] },
               { p: 'lib/b.js', status: 'M', pedacos: [pd([1, 1], [1, 1])] }],
    textoVelho: p => p === 'lib/b.js' ? textoB : A_JS,
    textoNovo: p => p === 'lib/b.js' ? textoB.replace('return 1', 'return 2')
                                      : A_JS.replace(EXP_V, "module.exports = { f, g, morta, nova };") + 'const nova = 1;\n' });
  ok(!r3.tudo && r3.conferir.some(c => c.p === 'lib/a.js' && c.carregado),
     'A: nome novo no exports, declarado → a conferência exige que a rodada CARREGUE lib/a.js', r3);
}
// C: function na coluna 0 como ARGUMENTO de uma chamada no topo não é declaração
const REG_V = ["registrar(", "  f,", ");", "function f() { return 1; }", ""].join('\n');
const REG_N = REG_V.replace('  f,\n', '  f,\nfunction bloqueia(req) {\n  return 0;\n}\n');
ok(M.funcaoNova(REG_V, REG_N, pd([2, 0], [3, 3])) === null, 'C: function na coluna 0 dentro de registrar( … ) (argumento) → não é declaração nova');
// D: função inserida ANTES do 'use strict' desliga o modo estrito do arquivo
const STR_V = ["'use strict';", "function f(o) { o.x = 1; }", ""].join('\n');
const STR_N = "function nova() {}\n" + STR_V;
ok(M.funcaoNova(STR_V, STR_N, pd([0, 0], [1, 1])) === null, "D: inserção antes do 'use strict' → não é declaração nova");
ok(igual(M.funcaoNova(STR_V, STR_V.replace("'use strict';\n", "'use strict';\nfunction nova() {}\n"), pd([1, 0], [2, 1])) || [], ['nova']),
   "D: depois do 'use strict' continua valendo");
// 2º passe do revisor (a076a84)
// C: depois de "if (cond)" sem chave ou de um rótulo, o ";" também cabia → a função vira o corpo do if
{
  const IFV = ["if (process.env.X)", "fazer();", "function f() { return 1; }", ""].join('\n');
  const IFN = IFV.replace('if (process.env.X)\n', 'if (process.env.X)\nfunction nova() {}\n');
  ok(M.funcaoNova(IFV, IFN, pd([1, 0], [2, 1])) === null, 'C: função logo depois de "if (cond)" sem chave → não é declaração nova');
  const ROV = ["volta:", "for (;;) break volta;", ""].join('\n');
  const RON = ROV.replace('volta:\n', 'volta:\nfunction nova() {}\n');
  ok(M.funcaoNova(ROV, RON, pd([1, 0], [2, 1])) === null, 'C: função logo depois de um rótulo → não é declaração nova');
}
// D: cabeçalho de comentário ou comentário na mesma linha do 'use strict'
for (const [nome, cab] of [['/* */ em várias linhas', '/*\n * cabeçalho\n */\n'], ['/** */ numa linha', '/** x */\n'], ['nada', '']]) {
  const v = cab + "'use strict';\nfunction f(o) { o.x = 1; }\n";
  ok(M.funcaoNova(v, 'function nova() {}\n' + v, pd([0, 0], [1, 1])) === null, `D: inserção antes do cabeçalho (${nome}) e do 'use strict' → não`);
}
{
  const v = "'use strict' // comentário\nfunction f(o) { o.x = 1; }\n";
  ok(M.funcaoNova(v, 'function nova() {}\n' + v, pd([0, 0], [1, 1])) === null, "D: 'use strict' com comentário na mesma linha → inserção antes dele não vale");
  ok(igual(M.funcaoNova(v, v.replace('\nfunction f', '\nfunction nova() {}\nfunction f'), pd([1, 0], [2, 1])) || [], ['nova']),
     "D: depois do 'use strict' // comentário continua valendo");
}
// A (reforço): nome novo no module.exports que não está declarado no arquivo → não é "nome novo na lista"
ok(M.listaNova(A_JS, A_JS.replace(EXP_V, "module.exports = { f, g, morta, nvoa };"), pd([10, 1], [10, 1])) === null,
   'A: nome novo no exports sem declaração no arquivo (nvoa) → não vale como lista nova');
// B: "// …" logo depois de uma linha de FORA do pedaço que termina em "\" (string continuada) é código
{
  const t = ["var s = 'abc\\", "// isto é texto da string'; topo();", ""].join('\n');
  ok(M.linhasDeCodigo(t, 2, 1).length === 1, 'B: linha depois de "\\" no fim (fora do pedaço) conta como código', M.linhasDeCodigo(t, 2, 1));
}
// 3º passe do revisor (f6d168d): "$" não é letra para \b
ok(M.listaNova(A_JS, A_JS.replace(EXP_V, "module.exports = { f, g, morta, nova };") + 'const nova$x = 1;\n', pd([10, 1], [10, 1])) === null,
   'A: "nova$x" declarado não conta como "nova" declarado');
// casos LEGÍTIMOS em arquivos reais seguem isentos (se a prova de posição ou o
// modo estrito passarem a recusar o comum, o ganho some calado)
for (const [arq, depoisDe] of [['lib/bobinas.js', /^}$/m], ['lib/turno-corte-hora.js', /^'use strict';?$/m]]) {
  const real = fs.readFileSync(path.join(__dirname, '..', arq), 'utf8');
  const m = depoisDe.exec(real);
  const linha = real.slice(0, m.index).split('\n').length;          // linha do "}" / 'use strict'
  const ls = real.split('\n');
  const novo = [...ls.slice(0, linha), 'function novaFumaca(x) {', '  return x;', '}', ...ls.slice(linha)].join('\n');
  ok(igual(M.funcaoNova(real, novo, pd([linha, 0], [linha + 1, 3])) || [], ['novaFumaca']),
     `fumaça: função nova num arquivo real (${arq}) continua isenta`);
}
{
  const SB = "#!/usr/bin/env node\nfunction f() { return 1; }\n";
  ok(igual(M.funcaoNova(SB, SB + 'function nova() {}\n', pd([2, 0], [3, 1])) || [], ['nova']), 'shebang: função nova no fim continua isenta');
  const CR = "function f() {\r\n  return 1;\r\n}\r\n";
  ok(igual(M.funcaoNova(CR, CR + 'function nova() {}\r\n', pd([3, 0], [4, 1])) || [], ['nova']), 'CRLF: função nova no fim continua isenta');
}
// B: linha com crase não é comentário (fecha template e roda código no topo)
{
  const t1 = ["function nova() { return `", "// x`; } globalThis.EFEITO = 1;", ""].join('\n');
  ok(M.linhasDeCodigo(t1, 1, 2).length === 2, 'B: "// x`; } código" depois de um template aberto conta como código', M.linhasDeCodigo(t1, 1, 2));
  const t2 = ["function nova() { return `", "/* estilo", "`; } topo();", ""].join('\n');
  const l3 = t2.indexOf('`; } topo();');
  ok(M.linhasDeCodigo(t2, 1, 3).some(([a, b]) => a === l3 && b === l3 + '`; } topo();'.length),
     'B: "/*" dentro de template não engole o "`; } topo();" seguinte (essa linha conta como código)', M.linhasDeCodigo(t2, 1, 3));
  const t3 = ["// comentário de verdade", "/* bloco", "   de verdade */", "function x() {}", ""].join('\n');
  ok(M.linhasDeCodigo(t3, 1, 4).length === 1, 'B: comentário de verdade (// e /* */ em várias linhas) segue pulado', M.linhasDeCodigo(t3, 1, 4));
}
ok(M.funcaoNova(A_JS, A_NOVO, pd([4, 1], [5, 4])) === null, 'funcaoNova: só inserção pura (trocou linha velha → não)');
ok(igual(M.funcaoNova(A_JS, A_NOVO, P_NOVA) || [], ['nova']), 'funcaoNova: acha o nome da função nova');

console.log('\n[2] conferência depois da área');
const dig = (exec) => [{ arquivos: { 'lib/a.js': funcs.map(([a, b], i) => [a, b, exec.includes(i) ? 1 : 0]) } }];
const tmpConf = fs.mkdtempSync(path.join(os.tmpdir(), 'eko_conf_'));
fs.mkdirSync(path.join(tmpConf, 'lib')); fs.writeFileSync(path.join(tmpConf, 'lib/a.js'), A_JS);
let c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', novo: [3, 1] }] }, dig([0, 1]));
ok(c.ok, 'trecho em f e a rodada executou f → passa', c);
c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', novo: [3, 1] }] }, dig([0, 2]));
ok(!c.ok, 'trecho em f e a rodada NÃO executou f → suíte inteira', c);
c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', novo: [1, 1] }] }, dig([0, 1, 2]));
ok(!c.ok && /fora de função/.test(c.motivo), 'trecho que na versão nova caiu no topo do módulo → suíte inteira', c);
c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', novo: [3, 1] }] }, [{ arquivos: {} }]);
ok(!c.ok, 'arquivo nem carregado pela rodada → suíte inteira', c);
{ // declaração nova (opção A): cada linha de código do trecho dentro de função executada
  const confN = (texto, exec, novo = [5, 4]) => {
    const ls = texto.split('\n');
    const p0 = (l, c = 0) => ls.slice(0, l - 1).reduce((s, x) => s + x.length + 1, 0) + c;
    const fimL = l => p0(l) + ls[l - 1].length;
    const ini = n => ls.findIndex(l => l.startsWith(`function ${n}`)) + 1;
    const fim = n => { let i = ini(n); while (ls[i - 1] !== '}' && !ls[i - 1].endsWith('}')) i++; return i; };
    const fs_ = [[0, texto.length], [p0(ini('f')), fimL(fim('f'))], [p0(ini('nova')), fimL(fim('nova'))]];
    fs.writeFileSync(path.join(tmpConf, 'lib/a.js'), texto);
    return M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', novo, declaracao: true }] },
      [{ arquivos: { 'lib/a.js': fs_.map(([a, b], i) => [a, b, exec.includes(i) ? 1 : 0]) } }]);
  };
  c = confN(A_NOVO, [0, 1, 2]);
  ok(c.ok, 'declaração nova: comentário + função nova executada pela rodada → passa', c);
  c = confN(A_NOVO, [0, 1]);
  ok(!c.ok && /não foi executada/.test(c.motivo), 'declaração nova que a rodada NÃO executou → suíte inteira', c);
  c = confN(A_NOVO.replace('function nova(n) {', 'const Y = 2;\nfunction nova(n) {'), [0, 1, 2], [5, 5]);
  ok(!c.ok && /fora de função/.test(c.motivo), 'constante no topo junto da função nova → fora de função → suíte inteira', c);
  c = confN(A_NOVO.replace('// soma zero, de propósito', '/* soma */ nova(1);'), [0, 1, 2]);
  ok(!c.ok && /fora de função/.test(c.motivo), 'chamada no topo depois de um /* */ na mesma linha → suíte inteira', c);
  c = confN(A_NOVO, [0, 1, 2], [5, 1]);
  ok(!c.ok && /sem código/.test(c.motivo), 'trecho de declaração só com comentário → suíte inteira', c);
  c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', novo: [3, 6] }] },
    [{ arquivos: { 'lib/a.js': (() => { const ls = A_NOVO.split('\n'); const p0 = l => ls.slice(0, l - 1).reduce((s, x) => s + x.length + 1, 0);
      return [[0, A_NOVO.length, 1], [p0(2), p0(5) - 1, 1], [p0(6), p0(9) - 1, 1]]; })() } }]);
  ok(c.ok, 'pedaço misto: o comentário entre f e a função nova não conta como código no topo', c);
  // nome novo na lista (A, revisor de ab01092): basta a rodada CARREGAR o arquivo
  c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', carregado: true }] }, [{ arquivos: {} }]);
  ok(!c.ok && /nem foi carregado/.test(c.motivo), 'nome novo na lista e a rodada NÃO carregou o arquivo → suíte inteira', c);
  c = M.conferir(tmpConf, { conferir: [{ p: 'lib/a.js', carregado: true }] }, [{ arquivos: { 'lib/a.js': [[0, A_NOVO.length, 1]] } }]);
  ok(c.ok, 'nome novo na lista e a rodada carregou o arquivo → passa', c);
}
fs.rmSync(tmpConf, { recursive: true, force: true });

// ── Parte 2: de ponta a ponta ───────────────────────────────────────
if (process.platform !== 'linux') {
  console.log('\n  parte 2 pulada: o pre-push só roda na VPS (Linux)');
  fim();
}
console.log('\n[3] de ponta a ponta: hook, rodar-todos, medidor e mapa reais');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'eko_porfuncao_'));
const repo = path.join(base, 'repo'), orig = path.join(base, 'origin.git'), marcas = path.join(base, 'marcas');
const log = path.join(base, 'rodou.log');
const env = { EKO_TESTES_APROVADOS: marcas, EKO_FALSO_LOG: log, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
for (const [k, v] of Object.entries(process.env))
  if (!k.startsWith('GIT_') && !k.startsWith('EKO_') && !(k in env)) env[k] = v;
const sh = (cmd, args, cwd = repo) => {
  const x = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 240000 });
  return { rc: x.status, out: (x.stdout || '') + (x.stderr || '') };
};
const g = (...a) => sh('git', a);
const escrever = (f, s) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), s); };
const ler = f => fs.readFileSync(path.join(repo, f), 'utf8');
function commit(msg) { g('add', '-A'); const x = g('-c', 'commit.gpgsign=false', 'commit', '-q', '-m', msg); if (x.rc) throw new Error(x.out); }
const push = () => g('push', 'origin', 'HEAD:refs/heads/main');
const rodaram = () => { const t = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : []; fs.rmSync(log, { force: true }); return [...new Set(t.filter(Boolean))].sort(); };
const mapas = () => { const d = path.join(repo, '.git', 'eko-mapa-testes'); return fs.existsSync(d) ? fs.readdirSync(d).filter(f => f.endsWith('.json')) : []; };
const nMarcas = () => fs.existsSync(marcas) ? fs.readdirSync(marcas).filter(f => !f.startsWith('.')).length : 0;

try {
  for (const f of ['tools/hooks/pre-push', 'tools/mapa-testes.js', 'testes/rodar-todos.js', 'testes/_aprovados.js', 'testes/_mapa-registro.js'])
    escrever(f, fs.readFileSync(path.join(ROOT, f), 'utf8'));
  fs.chmodSync(path.join(repo, 'tools/hooks/pre-push'), 0o755);
  escrever('lib/a.js', [
    "const BASE = 1;",
    "function f(n) {",
    "  return n + BASE;",
    "}",
    "function g() {",
    "  return 'g';",
    "}",
    "module.exports = { f, g };", ""].join('\n'));
  escrever('public/p.html', '<p>v1</p>\n');
  escrever('package-lock.json', '{"lockfileVersion":3}\n');
  escrever('.gitignore', 'sujeira/\n');
  const marca = n => `require('fs').appendFileSync(process.env.EKO_FALSO_LOG, '${n}\\n');\n`;
  // t1 e t2 executam f; t3 executa g só num FILHO node morto com SIGKILL;
  // t4 só abre o html; t5 só lê o tools/mapa-testes.js como texto.
  // t1 deixa um arquivo IGNORADO na pasta (como o server.js deixa cert/ e backups/)
  escrever('testes/t1.js', marca('t1') + "const fs=require('fs');fs.mkdirSync(__dirname+'/../sujeira',{recursive:true});" +
                           "fs.writeFileSync(__dirname+'/../sujeira/x','1');" +
                           "const a=require('../lib/a');process.exit(a.f(1)===2?0:1);\n");
  escrever('testes/t2.js', marca('t2') + "const a=require('../lib/a');process.exit(a.f(2)===3?0:1);\n");
  escrever('testes/t3.js', marca('t3') + [
    "const {spawn}=require('child_process');const path=require('path');",
    "const c=spawn(process.execPath,['-e',\"const a=require(\"+JSON.stringify(path.join(__dirname,'../lib/a'))+\");if(a.g()==='g')console.log('pronto');setInterval(()=>{},1000)\"],{stdio:['ignore','pipe','inherit']});",
    "c.stdout.on('data',d=>{if(/pronto/.test(d)){c.kill('SIGKILL');c.on('exit',()=>process.exit(0));}});",
    "setTimeout(()=>process.exit(1),20000);", ""].join('\n'));
  escrever('testes/t4.js', marca('t4') + "const h=require('fs').readFileSync(__dirname+'/../public/p.html','utf8');process.exit(/<p>/.test(h)?0:1);\n");
  escrever('testes/t5.js', marca('t5') + "process.exit(require('fs').readFileSync(__dirname+'/../tools/mapa-testes.js','utf8').length>0?0:1);\n");
  sh('git', ['init', '-q', '--bare', orig], base);
  g('init', '-q', '-b', 'main');
  g('config', 'user.name', 'teste'); g('config', 'user.email', 'teste@teste');
  g('config', 'core.hooksPath', 'tools/hooks');
  g('config', 'color.ui', 'always');            // o diff lido pela escolha não pode vir com cor
  g('remote', 'add', 'origin', orig);
  commit('c1');

  let x = push();
  ok(x.rc === 0 && /suíte INTEIRA \(sem base para comparar\)/.test(x.out) && /testando/.test(x.out),
     '1º push (ramo novo sem origin/main: não dá para ver se a infraestrutura mudou): suíte inteira, e diz por quê', x.out);
  ok(igual(rodaram(), ['t1', 't2', 't3', 't4', 't5']), '… rodou os 5');
  ok(mapas().length === 1 && /mapa dos testes refeito/.test(x.out), '… e gravou o mapa dentro do .git (fora da árvore)', x.out);
  const mapa1 = JSON.parse(fs.readFileSync(path.join(repo, '.git/eko-mapa-testes', mapas()[0]), 'utf8'));
  ok(!Object.values(mapa1.testes).some(t => t.incompleto), 'cobertura completa, inclusive do filho morto com SIGKILL', mapa1.testes);

  // cada cenário parte de um mapa novo: mudança de infraestrutura → suíte inteira → mapa refeito
  let nInfra = 0;
  const mapaNovo = () => {
    escrever('testes/_aprovados.js', ler('testes/_aprovados.js') + `// ${++nInfra}\n`); commit(`infra ${nInfra}`);
    const y = push(); rodaram();
    if (y.rc !== 0 || !/mapa dos testes refeito/.test(y.out)) throw new Error('mapa não refeito: ' + y.out);
  };

  escrever('lib/a.js', ler('lib/a.js').replace('return n + BASE;', 'return n + BASE; // mexido'));
  commit('f mexida'); const marcasAntes = nMarcas();
  x = push();
  ok(x.rc === 0 && /testes da ÁREA: 2 de 5 \(lib\/a\.js:2/.test(x.out), 'mexer dentro de f → "testes da ÁREA: 2 de 5", numa linha', x.out);
  ok(igual(rodaram(), ['t1', 't2']), '… e rodou só t1 e t2');
  ok(nMarcas() === marcasAntes, 'rodada da área NÃO grava a marca de "já aprovado"');
  ok(/conferência: os trechos mudados rodaram/.test(x.out), '… e a conferência passou', x.out);

  escrever('lib/a.js', ler('lib/a.js').replace("return 'g';", "return 'g'; // mexido"));
  commit('g mexida');
  x = push();
  ok(x.rc === 0 && /ÁREA: 3 de 5/.test(x.out) && igual(rodaram(), ['t1', 't2', 't3']),
     'push seguinte, mexendo em g: a área ACUMULA desde o mapa (f e g → t1, t2, t3)', x.out);

  mapaNovo();
  escrever('lib/a.js', ler('lib/a.js').replace("return 'g'; // mexido", "return 'g'; // de novo"));
  commit('g mexida com mapa novo');
  x = push();
  ok(x.rc === 0 && /ÁREA: 1 de 5/.test(x.out) && igual(rodaram(), ['t3']),
     'mexer em g (só o filho morto com SIGKILL executa) → só t3', x.out);

  mapaNovo();
  escrever('public/p.html', '<p>v2</p>\n'); commit('html');
  x = push();
  ok(x.rc === 0 && /ÁREA: 1 de 5/.test(x.out) && igual(rodaram(), ['t4']), 'html → só quem abriu (t4)', x.out);

  mapaNovo();
  escrever('lib/a.js', ler('lib/a.js').replace('const BASE = 1;', 'const BASE = 1; // topo'));
  commit('topo');
  x = push();
  ok(x.rc === 0 && /ÁREA: 3 de 5/.test(x.out) && igual(rodaram(), ['t1', 't2', 't3']), 'topo do módulo → os 3 que carregam', x.out);

  // opção A com o V8 de verdade: função nova no topo + f passa a chamá-la
  // (o git costuma juntar a linha mexida de f e a função nova num pedaço só)
  const aAntesDaOpcaoA = ler('lib/a.js');
  mapaNovo();
  escrever('lib/a.js', ler('lib/a.js')
    .replace('return n + BASE; // mexido', 'return dobro(n) - n + BASE;')
    .replace("function g() {", "// função nova, chamada por f\nfunction dobro(n) {\n  return 2 * n;\n}\nfunction g() {")
    .replace('module.exports = { f, g };', 'module.exports = { f, g, dobro };'));
  commit('função nova');
  x = push();
  ok(x.rc === 0 && /ÁREA: 2 de 5/.test(x.out) && igual(rodaram(), ['t1', 't2']),
     'função nova no topo + f chamando (V8 real) → só t1 e t2, não os 3 que carregam', x.out);
  ok(/conferência: os trechos mudados rodaram/.test(x.out), '… e a conferência passou (o V8 viu a função nova executada)', x.out);

  mapaNovo();
  escrever('lib/a.js', ler('lib/a.js').replace("function g() {", "function triplo(n) {\n  return 3 * n;\n}\nfunction g() {")
    .replace('return dobro(n) - n + BASE;', 'return dobro(n) - n + BASE; // f mexida, sem chamar triplo'));
  commit('função nova que ninguém chama');
  x = push();
  ok(x.rc === 0 && /a conferência pediu/.test(x.out),
     'função nova que a rodada não executou (V8 real) → a conferência pede a suíte inteira', x.out);
  rodaram();
  escrever('lib/a.js', aAntesDaOpcaoA); commit('volta o lib/a.js de antes da opção A');

  mapaNovo();
  escrever('lib/a.js', ler('lib/a.js').replace('return n + BASE; // mexido', 'return n + BASE + 1;'));
  commit('f quebrada');
  x = push();
  ok(x.rc !== 0 && /push RECUSADO: testes da area falharam/.test(x.out), 'teste da área vermelho → push recusado', x.out);
  ok(igual(rodaram(), ['t1', 't2']), '… e só a área rodou');
  escrever('lib/a.js', ler('lib/a.js').replace('return n + BASE + 1;', 'return n + BASE;'));
  commit('f consertada'); push(); rodaram();

  // a conferência manda a suíte inteira (rc 3) DEPOIS de a área ter rodado
  // e sujado a pasta temporária com arquivo ignorado: a suíte inteira tem de
  // rodar numa pasta NOVA do commit, e verde regrava o mapa e a marca
  mapaNovo();
  escrever('lib/a.js', ler('lib/a.js').replace('  return n + BASE;', '  const nunca = () => {\n    return 0;\n  };\n  return n + BASE;'));
  commit('f com função que ninguém chama'); const marcasRc3 = nMarcas(); const mapasRc3 = mapas();
  x = push();
  const headRc3 = g('rev-parse', 'HEAD').out.trim();
  ok(x.rc === 0 && /ÁREA: 2 de 5/.test(x.out) && /a conferência pediu/.test(x.out),
     'trecho novo dentro de função que a área não executou → a conferência pede a suíte inteira', x.out);
  ok(igual(rodaram(), ['t1', 't2', 't3', 't4', 't5']), '… e a suíte inteira rodou');
  ok(/mapa dos testes refeito/.test(x.out) && mapas().includes(`${headRc3}.json`) && !mapasRc3.includes(`${headRc3}.json`),
     '… numa pasta nova do commit: verde, REFAZ o mapa (a área tinha deixado arquivo ignorado na pasta)', x.out);
  ok(nMarcas() === marcasRc3 + 1, '… e grava a marca de "já aprovado"', x.out);

  // o código que escolhe vem do commit que sobe: se esse commit mexe na
  // infraestrutura, quem decide é o hook (bash), não o código novo
  escrever('tools/mapa-testes.js', ler('tools/mapa-testes.js').replace('if (ehInfra(p)) return TUDO(', 'if (ehInfra(p) && false) return TUDO('));
  commit('mapa-testes.js que não reconhece infraestrutura');
  x = push();
  ok(x.rc === 0 && /suíte INTEIRA \(mudou a infraestrutura dos testes desde [0-9a-f]{7}: tools\/mapa-testes\.js\)/.test(x.out),
     'commit que estraga a regra de infraestrutura do mapa-testes.js → o hook manda a suíte inteira assim mesmo', x.out);
  ok(igual(rodaram(), ['t1', 't2', 't3', 't4', 't5']), '… rodou os 5');
  escrever('tools/mapa-testes.js', ler('tools/mapa-testes.js').replace('if (ehInfra(p) && false) return TUDO(', 'if (ehInfra(p)) return TUDO('));
  commit('mapa-testes.js de volta'); push(); rodaram();

  // a marca de "já aprovado" também é perguntada ao código do commit que
  // sobe: se o push mexe na infraestrutura, o bash nem pergunta
  escrever('testes/_aprovados.js', ler('testes/_aprovados.js').replace('const quando = jaAprovado(commit);', 'const quando = new Date();'));
  commit('_aprovados.js que aprova qualquer árvore');
  x = push();
  ok(x.rc === 0 && !/ja aprovado/.test(x.out) && /suíte INTEIRA \(mudou a infraestrutura dos testes desde [0-9a-f]{7}: testes\/_aprovados\.js\)/.test(x.out),
     'commit que estraga o _aprovados.js → não pergunta "já aprovado", roda a suíte inteira', x.out);
  ok(igual(rodaram(), ['t1', 't2', 't3', 't4', 't5']), '… rodou os 5');
  escrever('testes/_aprovados.js', ler('testes/_aprovados.js').replace('const quando = new Date();', 'const quando = jaAprovado(commit);'));
  commit('_aprovados.js de volta'); push(); rodaram();

  escrever('testes/rodar-todos.js', ler('testes/rodar-todos.js') + '\n// mexido\n'); commit('infra');
  const antes = mapas();
  x = push();
  ok(x.rc === 0 && /suíte INTEIRA \(mudou a infraestrutura dos testes desde [0-9a-f]{7}: testes\/rodar-todos\.js\)/.test(x.out),
     'infraestrutura → suíte inteira, e diz por quê', x.out);
  ok(igual(rodaram(), ['t1', 't2', 't3', 't4', 't5']), '… rodou os 5');
  const head = g('rev-parse', 'HEAD').out.trim();
  ok(mapas().includes(`${head}.json`) && !antes.includes(`${head}.json`), 'suíte inteira verde REFAZ o mapa no commit novo', mapas());
  ok(mapas().length === 5, `guarda só os 5 mapas mais novos (há ${mapas().length})`, mapas());

  // qual mapa vale: ausente, velho, de commit fora do histórico
  const dirMapas = path.join(repo, '.git', 'eko-mapa-testes');
  let am = M.acharMapa(repo, path.join(base, 'nao-existe'), head);
  ok(!am.mapa && /sem mapa/.test(am.motivo), 'sem mapa → suíte inteira (sem mapa)', am);
  const velho = path.join(base, 'velho'); fs.mkdirSync(velho);
  const mv = JSON.parse(fs.readFileSync(path.join(dirMapas, `${head}.json`), 'utf8'));
  fs.writeFileSync(path.join(velho, `${head}.json`), JSON.stringify({ ...mv, medido_em: new Date(Date.now() - 25 * 3600000).toISOString() }));
  am = M.acharMapa(repo, velho, head);
  ok(!am.mapa && /mais de 24 h/.test(am.motivo), 'mapa com 25 h → suíte inteira (teste de data/hora roda ao menos 1x por dia, como a marca)', am);
  fs.writeFileSync(path.join(velho, `${head}.json`), JSON.stringify({ ...mv, medido_em: new Date(Date.now() - 23 * 3600000).toISOString() }));
  am = M.acharMapa(repo, velho, head);
  ok(am.mapa && am.mapa.commit === head, 'mapa com 23 h ainda vale', am.motivo);
  const outroNode = path.join(base, 'outro-node'); fs.mkdirSync(outroNode);
  fs.writeFileSync(path.join(outroNode, `${head}.json`), JSON.stringify({ ...mv, node: 'v0.0.1' }));
  am = M.acharMapa(repo, outroNode, head);
  ok(!am.mapa && /outro node/.test(am.motivo), 'mapa medido com outra versão do node → suíte inteira', am);
  g('checkout', '-q', '--orphan', 'solto'); commit('commit solto');
  const solto = g('rev-parse', 'HEAD').out.trim();
  g('checkout', '-q', 'main');
  const fora = path.join(base, 'fora'); fs.mkdirSync(fora);
  fs.writeFileSync(path.join(fora, `${solto}.json`), JSON.stringify({ ...mv, commit: solto }));
  am = M.acharMapa(repo, fora, head);
  ok(!am.mapa && /fora do histórico/.test(am.motivo), 'mapa de commit fora do histórico → suíte inteira', am);
  am = M.acharMapa(repo, dirMapas, head);
  ok(am.mapa && am.mapa.commit === head, 'o mapa do próprio commit vale', am.motivo);

  escrever('lib/a.js', ler('lib/a.js').replace("return 'g'; // de novo", "return 'g';")); commit('g de novo');
  x = push();
  ok(x.rc === 0 && new RegExp(`mapa de ${head.slice(0, 7)}`).test(x.out) && igual(rodaram(), ['t3']),
     'o push seguinte usa o mapa novo', x.out);
} catch (e) {
  ok(false, 'erro montando o repositório de mentira', e.stack);
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}
fim();

function fim() {
  console.log(`\n ${passou} passaram, ${falhou} falharam`);
  process.exit(falhou ? 1 : 0);
}
