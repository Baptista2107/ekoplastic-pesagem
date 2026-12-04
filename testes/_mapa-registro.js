// ════════════════════════════════════════════════════════════════════
//  MEDIDOR DO MAPA "arquivo → testes" (04/12/2026) — ver tools/mapa-testes.js
//
//  Carregado por NODE_OPTIONS=--require em TODO processo node de um teste
//  medido (o próprio arquivo de teste, o server.js que ele sobe e qualquer
//  outro node que esses chamem — herdam o ambiente). Só faz algo com
//  EKO_MAPA_REGISTRO (pasta do teste) e EKO_MAPA_RAIZ (raiz do repositório)
//  no ambiente; quem põe é o testes/rodar-todos.js, e só quando o pre-push
//  pede o mapa. Fora disso (Mini PC, npm test, RODAR-TESTES.bat) nem carrega.
//
//  Anota, num arquivo por processo (abertos-<pid>.txt):
//    A <caminho>  arquivo do repositório que o processo abriu, leu, consultou
//                 (stat/exists) ou TENTOU abrir — páginas public/*, json, .bat.
//                 A leitura que o próprio require faz do .js NÃO conta: o .js
//                 carregado aparece na cobertura do V8, por função.
//    D <pasta>    pasta listada (readdir): arquivo novo/apagado nela conta
//    C <pasta>    pasta copiada ou listada recursiva: tudo abaixo dela conta
//    P <programa> programa que não é node chamado pelo processo (só registro)
//
//  E garante a cobertura do V8 (NODE_V8_COVERAGE, gravada pelo node na saída
//  normal e no process.exit) também quando o teste derruba o servidor com
//  SIGKILL (20 testes fazem isso, para simular queda): antes de mandar o
//  SIGKILL para um filho medido, pede SIGUSR2 → o filho grava a cobertura
//  (v8.takeCoverage) e avisa → aí sim o SIGKILL sai. O filho continua morrendo
//  de SIGKILL, sem fechar banco nem nada (o mesmo de sempre), só uns ms
//  depois. SIGTERM/SIGINT não são tocados: o server.js já sai com
//  process.exit no SIGTERM (a cobertura sai junto) e pôr ouvinte de sinal em
//  quem não tem mudaria como ele morre.
//  Processo medido que sai sem cobertura (morto por fora, travou): o
//  rodar-todos vê (vivo-<pid> sem coverage-<pid>-*.json) e o teste fica
//  "incompleto" no mapa — roda sempre.
// ════════════════════════════════════════════════════════════════════
'use strict';
const DIR  = process.env.EKO_MAPA_REGISTRO;
const RAIZ = process.env.EKO_MAPA_RAIZ;

if (DIR && RAIZ && !global.__ekoMapaRegistro) {
  global.__ekoMapaRegistro = true;
  const fs = require('node:fs');
  const path = require('node:path');
  const v8 = require('node:v8');
  const cp = require('node:child_process');
  const Module = require('node:module');

  // funções originais: o medidor nunca se mede
  const o = { appendFileSync: fs.appendFileSync, writeFileSync: fs.writeFileSync,
              existsSync: fs.existsSync, unlinkSync: fs.unlinkSync };
  const ARQ = path.join(DIR, `abertos-${process.pid}.txt`);
  const raizes = [path.resolve(RAIZ) + path.sep];
  try { const r = fs.realpathSync(RAIZ) + path.sep; if (r !== raizes[0]) raizes.push(r); } catch (e) {}
  const vistos = new Set();

  function anotar(tipo, alvo) {
    let p;
    try {
      if (typeof alvo === 'string') p = alvo;
      else if (alvo instanceof URL) { if (alvo.protocol !== 'file:') return; p = require('node:url').fileURLToPath(alvo); }
      else if (Buffer.isBuffer(alvo)) p = alvo.toString();
      else return;                                   // descritor numérico etc.
      p = path.resolve(p);
      let rel = null;
      for (const r of raizes) if ((p + path.sep).startsWith(r)) { rel = path.relative(r.slice(0, -1), p); break; }
      if (rel === null) return;
      rel = rel.split(path.sep).join('/');
      if (rel === '' ) rel = '.';
      if (rel.startsWith('node_modules/') || rel.startsWith('.git/') || rel === '.git') return;
      const linha = `${tipo} ${rel}`;
      if (vistos.has(linha)) return;
      vistos.add(linha);
      o.appendFileSync(ARQ, linha + '\n');
    } catch (e) { /* o medidor nunca derruba o teste */ }
  }

  // ── leituras do arquivo do repositório ──
  // A leitura do .js pelo carregador do require é pulada UMA vez por
  // arquivo carregado (o carregador lê o arquivo logo antes de compilar).
  let pularLeitura = null;
  for (const ext of ['.js', '.cjs']) {
    const orig = Module._extensions[ext];
    if (typeof orig !== 'function') continue;
    Module._extensions[ext] = function (mod, filename) {
      pularLeitura = filename;
      try { return orig.apply(this, arguments); } finally { pularLeitura = null; }
    };
  }
  function embrulhar(obj, nome, tipo, opcoesNoArg) {
    const orig = obj[nome];
    if (typeof orig !== 'function') return;
    obj[nome] = function (alvo) {
      if (pularLeitura !== null && typeof alvo === 'string' && alvo === pularLeitura) pularLeitura = null;
      else {
        let t = tipo;
        if (opcoesNoArg !== undefined) {
          const op = arguments[opcoesNoArg];
          if (op && typeof op === 'object' && op.recursive) t = 'C';
        }
        anotar(t, alvo);
      }
      return orig.apply(this, arguments);
    };
  }
  for (const n of ['readFileSync', 'readFile', 'createReadStream', 'openSync', 'open',
                   'existsSync', 'exists', 'statSync', 'stat', 'lstatSync', 'lstat',
                   'accessSync', 'access'])
    embrulhar(fs, n, 'A');
  for (const n of ['readdirSync', 'readdir', 'opendirSync', 'opendir']) embrulhar(fs, n, 'D', 1);
  embrulhar(fs, 'cpSync', 'C');
  embrulhar(fs, 'cp', 'C');
  embrulhar(fs, 'copyFileSync', 'A');
  embrulhar(fs, 'copyFile', 'A');
  if (fs.promises) {
    for (const n of ['readFile', 'open', 'stat', 'lstat', 'access', 'copyFile'])
      embrulhar(fs.promises, n, 'A');
    for (const n of ['readdir', 'opendir']) embrulhar(fs.promises, n, 'D', 1);
    embrulhar(fs.promises, 'cp', 'C');
  }

  // ── processos filhos: anota o programa; garante que o filho herde a
  //    medição mesmo se o teste passar um env próprio sem ela ──
  const VARS = ['EKO_MAPA_REGISTRO', 'EKO_MAPA_RAIZ', 'NODE_V8_COVERAGE', 'NODE_OPTIONS'];
  function ajustarEnv(op) {
    if (!op || typeof op !== 'object' || !op.env || typeof op.env !== 'object') return op;
    if ('NODE_V8_COVERAGE' in op.env) return op;    // já medido (ou outro medidor)
    const env = { ...op.env };
    for (const k of VARS) if (process.env[k] !== undefined) env[k] = process.env[k];
    return { ...op, env };
  }
  function anotarPrograma(prog, args) {
    try {
      const nome = path.basename(String(prog));
      if (/^node(\.exe)?$/.test(nome) || String(prog) === process.execPath) return;
      const linha = `P ${nome} ${(Array.isArray(args) ? args : []).join(' ')}`.slice(0, 300).replace(/\n/g, ' ');
      if (vistos.has(linha)) return;
      vistos.add(linha);
      o.appendFileSync(ARQ, linha + '\n');
    } catch (e) {}
  }
  // posição do objeto de opções em cada função
  function trocar(nome, idxOpcoes) {
    const orig = cp[nome];
    if (typeof orig !== 'function') return;
    cp[nome] = function () {
      const a = Array.from(arguments);
      let i = idxOpcoes(a);
      if (i >= 0) a[i] = ajustarEnv(a[i]);
      if (nome === 'exec' || nome === 'execSync') anotarPrograma('sh', ['-c', a[0]]);
      else if (nome !== 'fork') anotarPrograma(a[0], Array.isArray(a[1]) ? a[1] : []);
      return orig.apply(this, a);
    };
  }
  const posArgsOps = a => (Array.isArray(a[1]) ? (a[2] && typeof a[2] === 'object' ? 2 : -1)
                                               : (a[1] && typeof a[1] === 'object' ? 1 : -1));
  for (const n of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']) trocar(n, posArgsOps);
  for (const n of ['exec', 'execSync']) trocar(n, a => (a[1] && typeof a[1] === 'object' ? 1 : -1));

  // ── este processo é medido: marca e atende o pedido de cobertura ──
  // o ouvinte ANTES do vivo-<pid>: quem vê o vivo- pode mandar SIGUSR2 já,
  // e sem ouvinte o SIGUSR2 mata o processo (revisor de 04/12)
  process.on('SIGUSR2', () => {
    try { v8.takeCoverage(); } catch (e) {}
    try { o.writeFileSync(path.join(DIR, `ok-${process.pid}`), '1'); } catch (e) {}
  });
  try { o.writeFileSync(path.join(DIR, `vivo-${process.pid}`), process.argv.slice(1).join(' ')); } catch (e) {}

  // ── SIGKILL num filho medido: antes, pedir a cobertura (até 3 s) ──
  const espera = new Int32Array(new SharedArrayBuffer(4));
  function pedirCobertura(pid) {
    try {
      if (!pid || !o.existsSync(path.join(DIR, `vivo-${pid}`))) return;
      const ok = path.join(DIR, `ok-${pid}`);
      try { o.unlinkSync(ok); } catch (e) {}
      processKill.call(process, pid, 'SIGUSR2');
      const fim = Date.now() + 3000;
      while (Date.now() < fim && !o.existsSync(ok)) Atomics.wait(espera, 0, 0, 20);
    } catch (e) {}
  }
  const ehKill = s => s === 'SIGKILL' || s === 9;
  const killOrig = cp.ChildProcess.prototype.kill;
  cp.ChildProcess.prototype.kill = function (sinal) {
    if (ehKill(sinal) && this.exitCode === null && this.signalCode === null) pedirCobertura(this.pid);
    return killOrig.apply(this, arguments);
  };
  const processKill = process.kill;
  process.kill = function (pid, sinal) {
    if (ehKill(sinal) && pid !== process.pid) pedirCobertura(pid);
    return processKill.apply(process, arguments);
  };
}
