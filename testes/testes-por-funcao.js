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
