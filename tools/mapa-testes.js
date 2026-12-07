// ════════════════════════════════════════════════════════════════════
//  TESTES POR FUNÇÃO NO PUSH (04/12/2026) — pedido do Gustavo:
//  "modulariza isso aqui pq não tem pq rodar tudo pra uma alteração simples,
//   somente por bloco" — sem perder qualidade: na dúvida, roda tudo.
//  Decisão completa: docs/decisoes/2026-12-04-testes-por-funcao-pesagem.md
//
//  MAPA (medido numa suíte inteira verde do pre-push, no commit que subiu):
//  para cada arquivo de teste, que funções do sistema ele executou (cobertura
//  do V8 de todos os processos node do teste, inclusive o server.js), que
//  arquivos .js carregou e que arquivos do repositório abriu/listou/copiou ou
//  cita no próprio texto (testes/_mapa-registro.js). Fica FORA da árvore,
//  junto do .git comum: <git-common-dir>/eko-mapa-testes/<commit>.json.
//
//  ESCOLHA (pre-push): diff do commit do mapa até o commit que sobe. Diff
//  desde o MAPA e não desde o remoto: um push que fez G passar a chamar F,
//  seguido de outro que mexe só em F, continua rodando quem executa G.
//    - trecho mudado dentro de função → quem executou a função MAIS INTERNA
//      (na versão do mapa) que contém o trecho;
//    - topo do módulo, função que ninguém executou ou que o V8 não viu →
//      todos os testes que carregaram o arquivo;
//    - arquivo aberto/citado (html, json, .bat) → quem abriu/citou;
//    - teste mudado → ele mesmo e quem abre/cita o arquivo dele; teste
//      apagado → só quem abre/cita;
//    - SUÍTE INTEIRA: sem mapa, mapa com mais de 24 h ou medido com outro
//      node, mapa de commit fora
//      do histórico, infraestrutura dos testes, arquivo que nenhum teste usou
//      (pode ser novo), escolha vazia para código, escolha > 60% dos testes;
//    - nada: documentação/imagens/testes de navegador em Python que nenhum
//      teste usa.
//  CONFERÊNCIA (depois da rodada da área, medida também): cada trecho que foi
//  escolhido por função tem de cair, na versão NOVA, dentro de função que a
//  rodada executou. Se não (o trecho virou topo de módulo, a função deixou de
//  ser chamada por esses testes) → suíte inteira.
//
//  Linha de comando (o pre-push usa a primeira):
//    node tools/mapa-testes.js escolher --topo <sha> [--base <sha>] --mapas <pasta> --plano <arq>
//         imprime 3 linhas: AREA|TUDO / a mensagem / os arquivos de teste
//    node tools/mapa-testes.js simular --mapa <arq.json> --topo <sha> [--desde <sha>] [--commit-do-mapa <sha>]
//         a mesma escolha, para medir (sem prazo nem ancestralidade)
// ════════════════════════════════════════════════════════════════════
'use strict';
const { execFileSync } = require('node:child_process');
const vm   = require('node:vm');
const fs   = require('node:fs');
const os   = require('node:os');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const VERSAO = 1;
// 24 h, o mesmo da marca de "já aprovado" (testes/_aprovados.js): teste que
// depende de data/hora roda pelo menos uma vez por dia (era 7 dias no c73fbf9;
// revisor de 04/12)
const PRAZO_HORAS = 24;
const LIMITE_FRACAO = 0.6;
const MANTER_MAPAS = 5;

// ── classificação dos caminhos ─────────────────────────────────────
// Infraestrutura: mudou → suíte inteira (o medidor, o executor, o hook, as
// dependências e os dados dos testes podem mudar o resultado de qualquer um).
function ehInfra(p) {
  return p === 'testes/rodar-todos.js' || /^testes\/_[^/]*$/.test(p) ||
         p.startsWith('tools/hooks/') || p === 'tools/mapa-testes.js' ||
         p === 'package.json' || p === 'package-lock.json' ||
         p.startsWith('testes/dados/') || p.startsWith('node_modules/') ||
         p === '.gitignore' || p === '.gitattributes';
}
// Arquivo de teste da suíte (o rodar-todos roda testes/<nome>.js, menos _*).
function ehTeste(p) { return /^testes\/[^/_][^/]*\.js$/.test(p) && p !== 'testes/rodar-todos.js'; }
// Fora da suíte: mudou e NENHUM teste abriu/citou → não há o que rodar.
// Qualquer outro arquivo que nenhum teste usou → suíte inteira.
function foraDaSuite(p) {
  return /\.(md|png|jpe?g|gif|webp|svg|ico|bmp|pdf|xlsx|docx)$/i.test(p) ||
         p.startsWith('docs/') || p.startsWith('testes/navegador/') ||
         p.startsWith('android/') || p.startsWith('Claude outputs/');
}

// ── git ────────────────────────────────────────────────────────────
function git(cwd, args, opcoes = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('GIT_')) env[k] = v;
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.quotePath=false', ...args],
    { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60000,
      stdio: ['ignore', 'pipe', 'ignore'], ...opcoes });
}
function gitOk(cwd, args) { try { git(cwd, args); return true; } catch (e) { return false; } }

// ── texto → posições (o V8 conta em unidades do texto JS, sem BOM) ──
function semBOM(t) { return t.charCodeAt(0) === 0xFEFF ? t.slice(1) : t; }
function iniciosDeLinha(t) {
  const r = [0];
  for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) r.push(i + 1);
  return r;
}
// Trechos [ini, fim) de um pedaço do diff, na versão dada:
// linhas inicio..inicio+qtd-1 (1-based); qtd 0 = inserção DEPOIS da linha
// `inicio` → o ponto é a quebra de linha que fecha a linha `inicio`.
function trechos(texto, inicio, qtd) {
  const ls = iniciosDeLinha(texto);
  const fimLinha = n => (n < ls.length ? ls[n] - 1 : texto.length);   // n 1-based → posição do \n
  if (qtd === 0) {
    const p = inicio <= 0 ? 0 : Math.min(fimLinha(inicio), texto.length);
    return [[p, p]];
  }
  const r = [];
  for (let n = inicio; n < inicio + qtd; n++) {
    const a = ls[n - 1] !== undefined ? ls[n - 1] : texto.length;
    const b = fimLinha(n);
    const linha = texto.slice(a, b);
    const m = linha.match(/\S/);
    if (!m) { r.push([a, a]); continue; }
    const ini = a + m.index;
    const fim = a + linha.replace(/\s+$/, '').length;
    r.push([ini, fim]);
  }
  return r;
}
// Função mais interna que contém [ini, fim) — sem contar o topo do módulo.
// funcs: [[ini, fim, ...], ...]; topo: índice do topo ou -1. Devolve índice ou -1.
function maisInterna(funcs, topo, ini, fim) {
  let melhor = -1, tam = Infinity;
  for (let i = 0; i < funcs.length; i++) {
    if (i === topo) continue;
    const [a, b] = funcs[i];
    const contem = ini === fim ? (a <= ini && ini < b) : (a <= ini && fim <= b);
    if (contem && b - a < tam) { melhor = i; tam = b - a; }
  }
  return melhor;
}

// ── DECLARAÇÃO NOVA NO TOPO (opção A, Gustavo 07/12/2026) ───────────
// Função nova declarada no topo, ou nome novo na lista do module.exports ou
// do `const {…} = require(…)`, não manda "todos que carregam o arquivo":
// quem chama a função nova também mudou e é escolhido pela própria mudança.
// As travas que seguram a regra:
//   - nome novo que já aparece no arquivo (declaração repetida, sombra de
//     nome usado) → volta a ser topo;
//   - função nova: só inserção pura (o diff não troca linha velha); a
//     conferência depois da rodada exige que CADA linha de código do trecho
//     novo caia dentro de função que a rodada executou (constante no topo,
//     chamada no topo, função que ninguém chamou → suíte inteira);
//   - lista de nomes: o comando inteiro (velho e novo) tem de ser SÓ
//     `module.exports = { a, b }` ou `const { a, b } = require('x')` com o
//     mesmo módulo; a única diferença é nome acrescentado (array, objeto com
//     valor, comentário → topo);
//   - nada escolhido além das declarações novas → suíte inteira.
const IDENT = '[A-Za-z_$][\\w$]*';
const linhasDe = (t, ini, qtd) => t.split('\n').slice(ini - 1, ini - 1 + qtd);
const usaNome = (texto, nome) =>
  new RegExp(`(?<![\\w$])${nome.replace(/\$/g, '\\$')}(?![\\w$])`).test(texto);

// Linhas de CÓDIGO (sem branco nem comentário inteiro) de um trecho: [[ini, fim)]
// A leitura é por linha e não entende string/template: linha com crase (ou
// depois de linha terminada em "\") é SEMPRE código e não liga nem segura o
// "bloco" — "// x`; } topo();" fecha um template e roda no topo (revisor de ab01092).
function linhasDeCodigo(texto, inicio, qtd) {
  const r = [];
  let bloco = false;
  // a linha de ANTES do trecho também conta: "abc\" fora dele continua a string
  let anterior = inicio > 1 ? (texto.split('\n')[inicio - 2] || '') : '';
  const lin = trechos(texto, inicio, qtd);
  for (const [a, b] of lin) {
    const t = texto.slice(a, b);
    const suspeita = t.includes('`') || /\\$/.test(anterior);
    anterior = t;
    if (!t) continue;                                   // linha em branco
    if (suspeita) { bloco = false; r.push([a, b]); continue; }
    if (bloco) { if (t.includes('*/')) { bloco = false; if (!t.endsWith('*/')) r.push([a, b]); } continue; }
    if (t.startsWith('//')) continue;
    if (t.startsWith('/*')) {
      if (!t.includes('*/', 2)) { bloco = true; continue; }
      if (t.endsWith('*/') && t.indexOf('*/', 2) === t.length - 2) continue;
    }
    r.push([a, b]);
  }
  return r;
}

// Linha que começa uma declaração de função na coluna 0 (o nome vem no grupo 1).
const RE_DECL_FUNCAO = new RegExp(`^(?:async\\s+)?function\\s*\\*?\\s*(${IDENT})\\s*\\(`);
const PARAMS_CJS = ['exports', 'require', 'module', '__filename', '__dirname'];
// O pedaço inserido está em posição de COMANDO? Com ";" logo antes e logo
// depois, o módulo continua compilando só se ele não estava no meio de uma
// expressão (argumento de chamada, item de array — revisor de ab01092).
function emPosicaoDeComando(novo, pd) {
  const ls = novo.split('\n');
  const i = pd.novo[0] - 1, n = pd.novo[1];
  // antes: uma declaração "let" (não cabe depois de "if (x)" sem chave nem
  // de rótulo, onde o ";" cabia — 2º passe do revisor); depois: ";"
  const comPontos = [...ls.slice(0, i), 'let __eko_sentinela__;', ...ls.slice(i, i + n), ';', ...ls.slice(i + n)].join('\n');
  try { vm.compileFunction(comPontos, PARAMS_CJS); return true; } catch (e) { return false; }
}
// O arquivo roda em modo estrito? Pergunta à própria engine (qualquer
// cabeçalho, comentário na linha do 'use strict' etc.): "with" só compila fora
// do modo estrito. null = nem compila.
function modoEstrito(texto) {
  try { vm.compileFunction(texto, PARAMS_CJS); } catch (e) { return null; }
  try { vm.compileFunction(texto + '\n;with ({}) {}', PARAMS_CJS); return false; } catch (e) { return true; }
}
// Funções novas inseridas no topo: devolve os nomes, ou null se não é o caso.
function funcaoNova(velho, novo, pd) {
  if (pd.velho[1] !== 0 || pd.novo[1] === 0) return null;
  const nomes = [];
  for (const l of linhasDe(novo, pd.novo[0], pd.novo[1])) {
    const m = l.match(RE_DECL_FUNCAO);
    if (m) nomes.push(m[1]);
  }
  if (!nomes.length || new Set(nomes).size !== nomes.length) return null;
  if (nomes.some(n => usaNome(velho, n))) return null;
  if (!emPosicaoDeComando(novo, pd)) return null;
  // inserida antes do 'use strict', a diretiva deixa de valer no arquivo inteiro
  if (modoEstrito(velho) !== modoEstrito(novo)) return null;
  return nomes;
}

// Nome acrescentado na lista do module.exports / const {…} = require(…).
const RE_EXPORTS = new RegExp(`^module\\.exports\\s*=\\s*\\{([\\s\\w$,]*)\\}\\s*;?$`);
const RE_REQUIRE = new RegExp(`^(?:const|let|var)\\s*\\{([\\s\\w$,]*)\\}\\s*=\\s*require\\(\\s*('[^'\\n]+'|"[^"\\n]+")\\s*\\)\\s*;?$`);
function nomesDaLista(s) {
  let m = s.match(RE_EXPORTS);
  if (m) return { tipo: 'exports', nomes: m[1].split(',').map(x => x.trim()) };
  m = s.match(RE_REQUIRE);
  if (m) return { tipo: `require ${m[2]}`, nomes: m[1].split(',').map(x => x.trim()) };
  return null;
}
function nomeNaLista(velho, pd) {
  const lv = velho.split('\n');
  const [vi, vq] = pd.velho;
  // comando que contém o pedaço: começa na linha da coluna 0 acima e vai até
  // a primeira linha que termina em ";" (no máximo 40 linhas). Inserção pura
  // (vq 0) é DEPOIS da linha vi.
  if (vi < 1) return null;
  let h = vi;
  while (h > 1 && !/^\S/.test(lv[h - 1])) h--;
  if (!/^\S/.test(lv[h - 1] || '') || /^[})\]]/.test(lv[h - 1])) return null;
  let e = h;
  while (e <= lv.length && !/;\s*$/.test(lv[e - 1]) && e - h < 40) e++;
  if (e > lv.length || !/;\s*$/.test(lv[e - 1])) return null;
  const fimPd = vq === 0 ? vi : vi + vq - 1;
  if (vi < h || fimPd > e || (vq === 0 && vi === e)) return null;   // pedaço dentro do comando
  return { h, e };
}
function listaNova(velho, novo, pd) {
  const c = nomeNaLista(velho, pd);
  if (!c) return null;
  const lv = velho.split('\n');
  const [vi, vq] = pd.velho;
  const antes = vq === 0 ? lv.slice(c.h - 1, vi) : lv.slice(c.h - 1, vi - 1);
  const depois = vq === 0 ? lv.slice(vi, c.e) : lv.slice(vi - 1 + vq, c.e);
  const sVelho = lv.slice(c.h - 1, c.e).join('\n');
  const sNovo = [...antes, ...linhasDe(novo, pd.novo[0], pd.novo[1]), ...depois].join('\n');
  const a = nomesDaLista(sVelho), b = nomesDaLista(sNovo);
  if (!a || !b || a.tipo !== b.tipo) return null;
  const limpa = l => l.filter((x, i) => x || i !== l.length - 1);   // vírgula no fim
  const va = limpa(a.nomes), nb = limpa(b.nomes);
  const ident = new RegExp(`^${IDENT}$`);
  if (!va.every(n => ident.test(n)) || !nb.every(n => ident.test(n))) return null;
  if (new Set(nb).size !== nb.length) return null;
  if (!va.every(n => nb.includes(n))) return null;           // tirou nome → topo
  const novos = nb.filter(n => !va.includes(n));
  if (!novos.length || novos.some(n => usaNome(velho, n))) return null;
  // no exports, o nome novo tem de estar DECLARADO no arquivo (função, const,
  // let, var ou class na coluna 0); senão a carga quebra e um teste com
  // try { require } engoliria o erro (2º passe do revisor)
  if (b.tipo === 'exports') {
    const declarado = n => new RegExp(`^(?:(?:async\\s+)?function\\s*\\*?\\s*${n.replace(/\$/g, '\\$')}\\s*\\(|(?:const|let|var|class)\\s+${n.replace(/\$/g, '\\$')}(?![\\w$]))`, 'm').test(novo);
    if (!novos.every(declarado)) return null;
  }
  return novos;
}

// ── MEDIÇÃO (chamada pelo testes/rodar-todos.js) ───────────────────
function prepararMedicao(raiz, teste) {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'eko_mapa_'));
  const cov = path.join(pasta, 'cov'), reg = path.join(pasta, 'reg');
  fs.mkdirSync(cov); fs.mkdirSync(reg);
  const registro = path.join(raiz, 'testes', '_mapa-registro.js');
  // tira um medidor herdado (suíte dentro da suíte, no teste do próprio hook)
  const herdado = (process.env.NODE_OPTIONS || '')
    .replace(/--require(=|\s+)("[^"]*_mapa-registro\.js"|\S*_mapa-registro\.js)/g, '').trim();
  const env = { ...process.env,
    NODE_V8_COVERAGE: cov, EKO_MAPA_REGISTRO: reg, EKO_MAPA_RAIZ: raiz,
    NODE_OPTIONS: `${herdado} --require "${registro}"`.trim() };
  return { pasta, cov, reg, raiz, teste, env };
}

function versionados(raiz) {
  const r = new Map();
  try {
    for (const l of git(raiz, ['ls-files', '-s', '-z']).split('\0')) {
      const m = l.match(/^\d+ ([0-9a-f]+) \d+\t(.+)$/);
      if (m && !m[2].startsWith('node_modules/')) r.set(m[2], m[1]);
    }
  } catch (e) {}
  return r;
}

// Resume a medição de UM arquivo de teste e apaga o bruto.
function digerir(med, segundos, arquivosVersionados) {
  const { pasta, cov, reg, raiz, teste } = med;
  const raizes = [path.resolve(raiz)];
  try { const r = fs.realpathSync(raiz); if (r !== raizes[0]) raizes.push(r); } catch (e) {}
  const rel = abs => {
    for (const r of raizes) if (abs.startsWith(r + path.sep)) return path.relative(r, abs).split(path.sep).join('/');
    return null;
  };
  const d = { teste, s: Math.round(segundos * 10) / 10, incompleto: [], programas: [],
              arquivos: {}, A: [], D: [], C: [], M: [] };
  const pidsComCobertura = new Set(), pidsIlegiveis = new Set();
  for (const f of fs.readdirSync(cov)) {
    const m = f.match(/^coverage-(\d+)-/);
    if (!m) continue;
    let j;
    // JSON que não deu para ler (o processo ainda gravava): o pid conta como
    // SEM cobertura, mesmo com outro arquivo bom (o SIGUSR2 grava um e zera
    // os contadores) → o teste vira "incompleto" e roda sempre (revisores de 04/12)
    try { j = JSON.parse(fs.readFileSync(path.join(cov, f), 'utf8')); } catch (e) { pidsIlegiveis.add(m[1]); continue; }
    pidsComCobertura.add(m[1]);
    for (const s of j.result || []) {
      if (!s.url || !s.url.startsWith('file://')) continue;
      let r;
      try { r = rel(fileURLToPath(s.url)); } catch (e) { continue; }
      if (!r || r.startsWith('node_modules/') || r.startsWith('testes/')) continue;
      const fx = d.arquivos[r] || (d.arquivos[r] = {});
      for (const fn of s.functions || []) {
        const g = fn.ranges && fn.ranges[0];
        if (!g) continue;
        const k = `${g.startOffset}:${g.endOffset}`;
        fx[k] = (fx[k] || 0) | (g.count > 0 ? 1 : 0);
      }
    }
  }
  const A = new Set(), D = new Set(), C = new Set(), P = new Set();
  for (const f of fs.readdirSync(reg)) {
    let m = f.match(/^vivo-(\d+)$/);
    if (m) {
      if (!pidsComCobertura.has(m[1]) || pidsIlegiveis.has(m[1])) {
        let cmd = ''; try { cmd = fs.readFileSync(path.join(reg, f), 'utf8'); } catch (e) {}
        d.incompleto.push(`${m[1]} ${cmd}`.slice(0, 200));
      }
      continue;
    }
    if (!/^abertos-\d+\.txt$/.test(f)) continue;
    for (const l of fs.readFileSync(path.join(reg, f), 'utf8').split('\n')) {
      const t = l.slice(0, 1), v = l.slice(2);
      if (!v) continue;
      if (t === 'A') A.add(v); else if (t === 'D') D.add(v); else if (t === 'C') C.add(v); else if (t === 'P') P.add(v);
    }
  }
  // Texto do próprio teste: arquivo do repositório citado pelo nome. Vale
  // para o que o teste NÃO carregou como código (um .js carregado já está na
  // cobertura, por função): páginas, .bat, script rodado por outro programa.
  let texto = '';
  try { texto = fs.readFileSync(path.join(raiz, 'testes', teste), 'utf8'); } catch (e) {}
  const M = new Set();
  for (const p of (arquivosVersionados || new Map()).keys()) {
    if (p === `testes/${teste}`) continue;
    const base = p.split('/').pop();
    let achou = texto.includes(p);
    if (!achou && base.length >= 5 && base.includes('.')) {
      let i = -1;
      while ((i = texto.indexOf(base, i + 1)) >= 0) {
        const antes = texto[i - 1] || ' ', depois = texto[i + base.length] || ' ';
        if (!/[\w.-]/.test(antes) && !/\w/.test(depois)) { achou = true; break; }
      }
    }
    if (achou && !(p.endsWith('.js') && d.arquivos[p])) M.add(p);
  }
  d.A = [...A].sort(); d.D = [...D].sort(); d.C = [...C].sort(); d.M = [...M].sort();
  d.programas = [...P].sort();
  for (const [r, fx] of Object.entries(d.arquivos))
    d.arquivos[r] = Object.entries(fx).map(([k, e]) => { const [a, b] = k.split(':').map(Number); return [a, b, e]; });
  try { fs.rmSync(pasta, { recursive: true, force: true }); } catch (e) {}
  return d;
}

// Junta os resumos dos testes no mapa do commit.
function montarMapa(digests, { commit, raiz, arquivosVersionados }) {
  const testes = digests.map(d => d.teste);
  const mapa = { versao: VERSAO, commit, medido_em: new Date().toISOString(), node: process.version,
                 testes: {}, arquivos: {}, abertos: {}, mencionados: {}, listados: {}, copiados: {} };
  const junta = (alvo, chave, ti) => { (alvo[chave] || (alvo[chave] = [])).includes(ti) || alvo[chave].push(ti); };
  digests.forEach((d, ti) => {
    mapa.testes[d.teste] = { i: ti, s: d.s };
    if (d.incompleto.length) mapa.testes[d.teste].incompleto = d.incompleto;
    if (d.programas.length) mapa.testes[d.teste].programas = d.programas;
    for (const p of d.A) junta(mapa.abertos, p, ti);
    for (const p of d.M) junta(mapa.mencionados, p, ti);
    for (const p of d.D) junta(mapa.listados, p, ti);
    for (const p of d.C) junta(mapa.copiados, p, ti);
  });
  // funções por arquivo: união das vistas em qualquer processo
  const porArq = {};
  digests.forEach((d, ti) => {
    for (const [r, fs_] of Object.entries(d.arquivos)) {
      const a = porArq[r] || (porArq[r] = { idx: new Map(), funcs: [], exec: [], carregado: new Set() });
      a.carregado.add(ti);
      for (const [ini, fim, e] of fs_) {
        const k = `${ini}:${fim}`;
        let i = a.idx.get(k);
        if (i === undefined) { i = a.funcs.length; a.idx.set(k, i); a.funcs.push([ini, fim]); a.exec.push(new Set()); }
        if (e) a.exec[i].add(ti);
      }
    }
  });
  for (const [r, a] of Object.entries(porArq)) {
    let tam = -1;
    try { tam = semBOM(fs.readFileSync(path.join(raiz, r), 'utf8')).length; } catch (e) {}
    const topo = a.funcs.findIndex(([ini, fim]) => ini === 0 && fim >= tam);
    mapa.arquivos[r] = { blob: (arquivosVersionados && arquivosVersionados.get(r)) || null,
                         topo, funcs: a.funcs, exec: a.exec.map(s => [...s].sort((x, y) => x - y)),
                         carregado: [...a.carregado].sort((x, y) => x - y) };
  }
  mapa.lista = testes;
  return mapa;
}

function gravarMapa(pasta, mapa) {
  fs.mkdirSync(pasta, { recursive: true });
  const destino = path.join(pasta, `${mapa.commit}.json`);
  const tmp = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(mapa));
  fs.renameSync(tmp, destino);
  // guarda só os mais novos (ramos diferentes podem usar mapas diferentes)
  const todos = fs.readdirSync(pasta).filter(f => /^[0-9a-f]{40}\.json$/.test(f))
    .map(f => ({ f, t: fs.statSync(path.join(pasta, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of todos.slice(MANTER_MAPAS)) { try { fs.rmSync(path.join(pasta, f)); } catch (e) {} }
  return destino;
}

// ── ESCOLHA ────────────────────────────────────────────────────────
// Núcleo sem git, para os testes: recebe as mudanças já lidas.
//   mudancas: [{ p, status: 'A'|'M'|'D', pedacos: [{velho:[ini,qtd], novo:[ini,qtd]}] }]
//   textoVelho(p): texto do arquivo na versão do MAPA
//   testesTopo: nomes dos arquivos de teste que existem no commit que sobe
// Devolve { tudo: motivo|null, testes: [...], motivos: [...], conferir: [...] }
function escolherNucleo({ mapa, mudancas, textoVelho, textoNovo, testesTopo }) {
  const nome = i => mapa.lista[i];
  const existe = new Set(testesTopo);
  const escolhidos = new Set();
  const motivos = [];
  const conferir = [];
  const declaracoes = [];                 // opção A: declarações novas que não escolheram ninguém
  const TUDO = motivo => ({ tudo: motivo, testes: [], motivos, conferir: [] });
  const add = (lista, porque) => {
    const ok = (lista || []).map(nome).filter(t => existe.has(t));
    for (const t of ok) escolhidos.add(t);
    if (porque) motivos.push(porque);
    return ok.length;
  };
  const copiadoPor = p => {
    const r = [];
    for (const [dir, ts] of Object.entries(mapa.copiados || {}))
      if (dir === '.' || p === dir || p.startsWith(dir + '/')) r.push(...ts);
    return r;
  };

  for (const m of mudancas) {
    const p = m.p;
    if (ehInfra(p)) return TUDO(`mudou a infraestrutura dos testes: ${p}`);
    if (ehTeste(p)) {
      const t = p.slice('testes/'.length);
      if (existe.has(t)) { escolhidos.add(t); motivos.push(t); }
      // outro teste que abre ou cita este arquivo (lê o texto dele) também
      add([...(mapa.abertos[p] || []), ...(mapa.mencionados[p] || []), ...copiadoPor(p)], null);
      continue;
    }
    // usos do arquivo inteiro: abriu ou citou. Quem copiou a pasta (e, para
    // arquivo novo ou apagado, quem a listou) entra JUNTO, mas não conta como
    // "usou": o carregador do node resolve módulo e lê package.json sem passar
    // pelo fs público, então um arquivo novo que só caiu numa pasta listada
    // (rotas/package.json, lib/x sem extensão) segue para a suíte inteira
    // (revisor de 04/12)
    const usos = [...(mapa.abertos[p] || []), ...(mapa.mencionados[p] || [])];
    const junto = copiadoPor(p);
    if (m.status !== 'M') junto.push(...(mapa.listados[path.posix.dirname(p)] || []));
    add(junto, null);
    const arq = mapa.arquivos[p];
    let nUsos = add(usos, null);
    if (arq) {
      if (m.status === 'M' && p.endsWith('.js') && !m.pedacos.length)
        return TUDO(`${p}: mudou mas não li os trechos do diff`);
      if (m.status !== 'M' || !p.endsWith('.js')) {
        nUsos += add(arq.carregado, `${p} (arquivo inteiro)`);
      } else {
        let texto;
        try { texto = semBOM(textoVelho(p)); } catch (e) { return TUDO(`não li ${p} na versão do mapa`); }
        // versão que sobe (null = sem textoNovo ou ilegível → regra antiga)
        let textoN = null;
        if (textoNovo) { try { textoN = semBOM(textoNovo(p)); } catch (e) { textoN = null; } }
        const vistos = new Set();
        let isentos = 0;
        for (const pd of m.pedacos) {
          // opção A: o pedaço inteiro está no topo e só declara nome novo
          if (textoN !== null && trechos(texto, pd.velho[0], pd.velho[1])
                .every(([ini, fim]) => maisInterna(arq.funcs, arq.topo, ini, fim) < 0)) {
            const fn = funcaoNova(texto, textoN, pd);
            const lista = fn ? null : listaNova(texto, textoN, pd);
            if (fn || lista) {
              isentos++;
              declaracoes.push(`${p}: ${fn ? 'função nova' : 'nome novo na lista'} ${(fn || lista).join(', ')}`);
              // função: cada linha executada; lista: a rodada tem de CARREGAR o
              // arquivo (nome que não existe quebra a carga — revisor de ab01092)
              conferir.push(fn ? { p, novo: pd.novo, declaracao: true } : { p, carregado: true });
              continue;
            }
          }
          let porFuncao = true;
          // função declarada no topo com nome que JÁ existe no arquivo (a última
          // vence: muda quem chama a antiga) → todos que carregam, mesmo num
          // pedaço que começou dentro de outra função
          if (textoN !== null) {
            const decl = linhas => linhas.map(l => (l.match(RE_DECL_FUNCAO) || [])[1]).filter(Boolean);
            const antes = new Set(decl(linhasDe(texto, pd.velho[0], pd.velho[1])));
            const rep = decl(linhasDe(textoN, pd.novo[0], pd.novo[1])).filter(n => !antes.has(n) && usaNome(texto, n));
            if (rep.length) {
              porFuncao = false;
              const k = `${p}#topo`;
              if (!vistos.has(k)) { vistos.add(k); nUsos += add(arq.carregado, `${p} (função com nome que já existe: ${rep.join(', ')})`); }
            }
          }
          for (const [ini, fim] of trechos(texto, pd.velho[0], pd.velho[1])) {
            const f = maisInterna(arq.funcs, arq.topo, ini, fim);
            const quem = f >= 0 ? arq.exec[f] : [];
            if (f < 0 || !quem.length) {
              porFuncao = false;
              const k = `${p}#topo`;
              if (!vistos.has(k)) { vistos.add(k);
                nUsos += add(arq.carregado, `${p} (${f < 0 ? 'topo do módulo' : 'função que nenhum teste executou'})`); }
            } else {
              const k = `${p}#${f}`;
              const n = add(quem, vistos.has(k) ? null : `${p}:${linhaDe(texto, arq.funcs[f][0])}`);
              vistos.add(k);
              if (!n) porFuncao = false, nUsos += add(arq.carregado, null);
              else nUsos += n;
            }
          }
          if (porFuncao) conferir.push({ p, novo: pd.novo });
        }
        if (isentos && isentos === m.pedacos.length && !nUsos) continue;   // só declarações novas
      }
      if (!nUsos) return TUDO(`${p}: os testes que o usavam não existem mais`);
      continue;
    }
    if (nUsos) { motivos.push(`${p} (aberto/citado)`); continue; }
    if (usos.length) return TUDO(`${p}: os testes que o usavam não existem mais`);
    if (foraDaSuite(p)) continue;
    return TUDO(`${p}: nenhum teste da suíte usou este arquivo (pode ser novo)`);
  }
  // teste com medição incompleta (processo morto sem gravar cobertura): sempre
  for (const [t, info] of Object.entries(mapa.testes))
    if (info.incompleto && existe.has(t) && escolhidos.size) escolhidos.add(t);
  const testes = [...escolhidos].sort();
  if (declaracoes.length && !testes.length)
    return TUDO(`declaração nova sem mudança em quem a usa (${declaracoes.join('; ')})`);
  if (declaracoes.length) motivos.push(...declaracoes.map(d => `${d} (quem chama)`));
  if (testes.length > LIMITE_FRACAO * testesTopo.length)
    return TUDO(`a área pega ${testes.length} de ${testesTopo.length} testes (mais de 60%)`);
  return { tudo: null, testes, motivos, conferir };
}
function linhaDe(texto, pos) { let n = 1; for (let i = 0; i < pos; i++) if (texto.charCodeAt(i) === 10) n++; return n; }

// Lê as mudanças de `de` até `ate` pelo git.
function lerMudancas(raiz, de, ate) {
  const out = git(raiz, ['diff', '--no-color', '--no-renames', '--no-ext-diff', '--name-status', '-z', de, ate]).split('\0');
  const r = [];
  for (let i = 0; i + 1 < out.length; i += 2) {
    if (!out[i]) break;
    r.push({ p: out[i + 1], status: out[i][0] === 'A' ? 'A' : out[i][0] === 'D' ? 'D' : 'M', pedacos: [] });
  }
  for (const m of r) {
    if (m.status !== 'M' || !m.p.endsWith('.js')) continue;
    const d = git(raiz, ['diff', '--no-color', '--no-renames', '--no-ext-diff', '-U0', de, ate, '--', m.p]);
    for (const l of d.split('\n')) {
      const h = l.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (h) m.pedacos.push({ velho: [+h[1], h[2] === undefined ? 1 : +h[2]],
                              novo:  [+h[3], h[4] === undefined ? 1 : +h[4]] });
    }
  }
  return r;
}

function testesDoCommit(raiz, ate) {
  return git(raiz, ['ls-tree', '--name-only', `${ate}:testes`]).split('\n')
    .filter(f => f.endsWith('.js') && !f.startsWith('_') && f !== 'rodar-todos.js');
}

// Mapa mais novo cujo commit é ancestral do topo (ou o motivo de não ter).
function acharMapa(raiz, pasta, topo, agora = Date.now()) {
  let arqs = [];
  try { arqs = fs.readdirSync(pasta).filter(f => /^[0-9a-f]{40}\.json$/.test(f)); } catch (e) {}
  if (!arqs.length) return { motivo: 'sem mapa dos testes ainda' };
  const lidos = [];
  for (const f of arqs) {
    try { const m = JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')); if (m.versao === VERSAO) lidos.push(m); } catch (e) {}
  }
  lidos.sort((a, b) => Date.parse(b.medido_em) - Date.parse(a.medido_em));
  let motivo = 'sem mapa dos testes ainda';
  for (const m of lidos) {
    const horas = (agora - Date.parse(m.medido_em)) / 3600000;
    if (!(horas <= PRAZO_HORAS)) { motivo = `mapa dos testes com mais de ${PRAZO_HORAS} h`; continue; }
    // node diferente: o node:sqlite e o fetch mudam com ele (a marca de
    // aprovado também confere) — o mapa não diz nada sobre o node novo
    if (m.node !== process.version) { motivo = `mapa dos testes medido com outro node (${m.node}, agora ${process.version})`; continue; }
    if (!gitOk(raiz, ['merge-base', '--is-ancestor', m.commit, topo])) {
      motivo = 'mapa dos testes de um commit fora do histórico deste push'; continue;
    }
    return { mapa: m };
  }
  return { motivo };
}

function escolher(raiz, { topo, mapa, desde }) {
  const de = mapa.commit;
  const mudancas = lerMudancas(raiz, de, topo);
  // --desde (só para MEDIR "o push deste commit logo depois de um mapa no
  // pai"): pedaços do diff desde outro commit. Arquivo que mudou entre o mapa
  // e esse commit tem as linhas traduzidas para a versão do mapa pelo diff
  // mapa→desde (linha que caiu num trecho mudado vira o trecho inteiro do
  // mapa). O hook não usa: lá o diff é sempre desde o mapa.
  if (desde) {
    const mud2 = lerMudancas(raiz, desde, topo);
    for (const m of mud2) {
      if (m.status !== 'M' || !m.p.endsWith('.js')) continue;
      let igual = false;
      try { igual = git(raiz, ['rev-parse', `${desde}:${m.p}`]).trim() === git(raiz, ['rev-parse', `${de}:${m.p}`]).trim(); } catch (e) {}
      if (igual) continue;
      const md = (lerMudancas(raiz, de, desde).find(x => x.p === m.p) || { pedacos: [] }).pedacos;
      const traduz = L => {           // linha de `desde` → [ini, qtd] no mapa
        let desloc = 0;
        for (const h of md) {
          const [a, b] = h.velho, [c, d] = h.novo;
          const fimNovo = d === 0 ? c : c + d - 1;
          if (d > 0 && L >= c && L <= fimNovo) return [a, b];
          if (L > fimNovo || (d === 0 && L > c)) desloc += b - d; else break;
        }
        return [L + desloc, 1];
      };
      m.pedacos = m.pedacos.map(pd => {
        const [s, q] = pd.velho;
        if (q === 0) { const [a, b] = s === 0 ? [0, 0] : traduz(s); return { velho: [a, b === 1 ? 0 : b], novo: pd.novo }; }
        let ini = Infinity, fim = -Infinity;
        for (let L = s; L < s + q; L++) {
          const [a, b] = traduz(L);
          ini = Math.min(ini, a); fim = Math.max(fim, b === 0 ? a : a + b - 1);
        }
        return { velho: [ini, Math.max(fim - ini + 1, 0)], novo: pd.novo };
      });
    }
    mudancas.length = 0; mudancas.push(...mud2);
  }
  const testesTopo = testesDoCommit(raiz, topo);
  for (const m of mudancas) {
    const a = mapa.arquivos[m.p];
    if (a && a.blob && m.status === 'M') {
      let b = null; try { b = git(raiz, ['rev-parse', `${de}:${m.p}`]).trim(); } catch (e) {}
      if (b !== a.blob) return { tudo: `o mapa não bate com ${m.p} no commit ${de.slice(0, 7)}`,
                                 testes: [], motivos: [], conferir: [], total: testesTopo.length };
    }
  }
  const r = escolherNucleo({ mapa, mudancas, testesTopo,
    textoVelho: p => git(raiz, ['show', `${de}:${p}`]),
    textoNovo: p => git(raiz, ['show', `${topo}:${p}`]) });
  r.total = testesTopo.length;
  r.segundos = r.testes.reduce((s, t) => s + ((mapa.testes[t] || {}).s || 0), 0);
  return r;
}

// ── CONFERÊNCIA depois da rodada da área ───────────────────────────
// plano.conferir: [{ p, novo: [ini, qtd] }] na versão que subiu (a pasta).
function conferir(raiz, plano, digests) {
  const porArq = {};
  for (const d of digests) for (const [r, fs_] of Object.entries(d.arquivos)) {
    const a = porArq[r] || (porArq[r] = new Map());
    for (const [ini, fim, e] of fs_) { const k = `${ini}:${fim}`; a.set(k, (a.get(k) || 0) | e); }
  }
  for (const c of plano.conferir || []) {
    const a = porArq[c.p];
    if (!a) return { ok: false, motivo: `${c.p} nem foi carregado pelos testes escolhidos` };
    if (c.carregado) continue;                      // nome novo na lista: carregar já prova
    let texto;
    try { texto = semBOM(fs.readFileSync(path.join(raiz, c.p), 'utf8')); } catch (e) { return { ok: false, motivo: `não li ${c.p}` }; }
    const funcs = [...a.keys()].map(k => k.split(':').map(Number));
    const exec = [...a.values()];
    const topo = funcs.findIndex(([ini, fim]) => ini === 0 && fim >= texto.length);
    // toda linha de CÓDIGO dentro de função executada; branco e comentário
    // não têm comportamento (07/12: o git junta "f mexida" + "função nova com
    // comentário em cima" num pedaço só, e o comentário no topo pedia a suíte)
    const linhas = linhasDeCodigo(texto, c.novo[0], c.novo[1]);
    if (c.declaracao && !linhas.length) return { ok: false, motivo: `${c.p}: declaração nova sem código` };
    for (const [ini, fim] of linhas) {
      const f = maisInterna(funcs, topo, ini, fim);
      if (f < 0) return { ok: false, motivo: `${c.p}:${linhaDe(texto, ini)} ficou fora de função` };
      if (!exec[f]) return { ok: false, motivo: `${c.p}:${linhaDe(texto, funcs[f][0])} não foi executada pelos testes escolhidos` };
    }
  }
  return { ok: true };
}

module.exports = { prepararMedicao, digerir, montarMapa, gravarMapa, versionados, escolherNucleo,
                   escolher, acharMapa, conferir, trechos, maisInterna, ehInfra, ehTeste, foraDaSuite,
                   linhasDeCodigo, funcaoNova, listaNova,
                   PRAZO_HORAS, LIMITE_FRACAO };

// ── linha de comando ──
function opcoes(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[++i];
  return o;
}
const fmtTempo = s => (s >= 90 ? `~${Math.round(s / 60)} min` : `~${Math.round(s)} s`);
if (require.main === module) {
  const [cmd, ...resto] = process.argv.slice(2);
  const o = opcoes(resto);
  const raiz = path.join(__dirname, '..');
  if (cmd === 'escolher' && o.topo && o.mapas && o.plano) {
    const tudo = motivo => { console.log('TUDO'); console.log(`[pre-push] suíte INTEIRA (${motivo})`); console.log(''); };
    const achado = acharMapa(raiz, o.mapas, o.topo);
    if (!achado.mapa) { tudo(achado.motivo); process.exit(0); }
    let r;
    try { r = escolher(raiz, { topo: o.topo, mapa: achado.mapa }); }
    catch (e) { tudo(`a escolha falhou: ${String(e.message).split('\n')[0]}`); process.exit(0); }
    if (r.tudo) { tudo(r.tudo); process.exit(0); }
    fs.writeFileSync(o.plano, JSON.stringify({ mapa: achado.mapa.commit, topo: o.topo, conferir: r.conferir, testes: r.testes }));
    const base = o.base ? ` desde ${o.base.slice(0, 7)}` : '';
    const motivo = r.testes.length
      ? `${r.motivos.slice(0, 4).join(', ')}${r.motivos.length > 4 ? `, +${r.motivos.length - 4}` : ''}; mapa de ${achado.mapa.commit.slice(0, 7)}${base}; ${fmtTempo(r.segundos)}`
      : `nada que algum teste use mudou${base}`;
    console.log('AREA');
    console.log(`[pre-push] testes da ÁREA: ${r.testes.length} de ${r.total} (${motivo})`);
    console.log(r.testes.join(' '));
    process.exit(0);
  }
  if (cmd === 'simular' && o.mapa && o.topo) {
    const mapa = JSON.parse(fs.readFileSync(o.mapa, 'utf8'));
    if (o['commit-do-mapa']) mapa.commit = o['commit-do-mapa'];
    const r = escolher(raiz, { topo: o.topo, mapa, desde: o.desde });
    const total = Object.values(mapa.testes).reduce((s, t) => s + t.s, 0);
    console.log(JSON.stringify({ topo: o.topo.slice(0, 7), tudo: r.tudo, n: r.tudo ? r.total : r.testes.length,
      de: r.total, segundos: r.tudo ? Math.round(total) : Math.round(r.segundos), testes: r.testes, motivos: r.motivos }));
    process.exit(0);
  }
  console.error('uso: node tools/mapa-testes.js escolher --topo <sha> [--base <sha>] --mapas <pasta> --plano <arq>\n' +
                '     node tools/mapa-testes.js simular --mapa <arq.json> --topo <sha> [--desde <sha>] [--commit-do-mapa <sha>]');
  process.exit(2);
}
