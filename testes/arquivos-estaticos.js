// ════════════════════════════════════════════════════════════════════
//  ARQUIVOS ESTÁTICOS: .js que não existe é 404, não a tela inicial
//  (correção 11/12/2026)
//  ------------------------------------------------------------------
//  Antes, qualquer caminho que não existia em public/ recebia o index.html
//  com 200 (fallback "SPA"). Para um <script src="/fardos.js"> que faltasse,
//  o navegador recebia HTML no lugar do JS: erro de sintaxe confuso e nenhum
//  404 para quem diagnostica. Agora .js inexistente → 404; o resto do
//  fallback (caminho sem .js) continua servindo a tela inicial.
//
//  Prova, com o server.js real e banco temporário:
//   1. /fardos.js: 200, MIME de JS, sem cache (no-store); com ?v= também
//   2. /naoexiste.js e /vendor/naoexiste.js: 404, não o index.html
//   3. caminho sem extensão que não existe: continua a tela inicial (200 html)
//   4. todo <script src="/..."> local das telas de public/ responde 200 com
//      MIME de JS — nenhuma tela dependia do fallback para carregar script
//   5. (revisor 11/12) /x.JS (maiúsculo) também é 404; o aviso do 404 no log
//      tem teto: caminho cortado em 200 caracteres e no máximo 10 linhas por
//      minuto (o resto só conta: "+K suprimidas") — um pedido em loop não
//      enche o disco do Mini PC
//  O servidor sobe em portas LIVRES sorteadas, e o subir() confere que o
//  processo filho continua vivo: com a porta ocupada (outra worktree), o
//  filho morreria e o teste falaria com o servidor alheio (verde falso).
//
//  Como rodar:   node testes/arquivos-estaticos.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const net  = require('node:net');
const path = require('node:path');
const fs   = require('node:fs');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
let PORT, PORT_CB, PORT_HTTPS, BASE;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_estaticos_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_estaticos_${C}`);

let passou = 0, falhou = 0, servidor, saiu = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', JSON.stringify(extra).slice(0, 400)); }
}
async function get(rota) {
  const r = await fetch(BASE + rota);
  const corpo = await r.text();
  return { status: r.status, tipo: r.headers.get('content-type') || '', cache: r.headers.get('cache-control') || '', corpo };
}
// Porta livre agora (o sistema escolhe); o servidor não aceita porta 0 por
// env (parseInt('0') || 3000), então sorteia aqui e confere o filho vivo.
function portaLivre() {
  return new Promise((ok, erro) => {
    const s = net.createServer().once('error', erro);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
  });
}
const vivo = () => saiu === null && servidor && servidor.exitCode === null && servidor.signalCode === null;
async function subir() {
  PORT = await portaLivre(); PORT_CB = await portaLivre(); PORT_HTTPS = await portaLivre();
  BASE = `http://127.0.0.1:${PORT}`;
  servidor = spawn('node', [path.join(ROOT, 'server.js')], {
    env: { ...process.env, EKO_PORT: String(PORT), EKO_PORT_CB: String(PORT_CB), EKO_PORT_HTTPS: String(PORT_HTTPS),
           EKO_DB_FILE: TMP_DB, EKO_LOG_DIR: TMP_LOGS, TZ: 'America/Sao_Paulo', EKO_PRINT_SIMULAR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Só pergunta ao /healthcheck depois que o NOSSO filho disse que escutou
  // na porta (o server.js imprime "HTTP: http://localhost:<porta>" no
  // callback do listen). Porta tomada → o filho sai com EADDRINUSE e o
  // subir() devolve false, em vez de falar com o servidor de outro.
  let saida = '';
  servidor.stdout.on('data', d => { if (saida.length < 20000) saida += d; });
  servidor.stderr.on('data', () => {});
  servidor.on('exit', (c, sig) => { saiu = sig || c; });
  const escutando = () => saida.includes(`http://localhost:${PORT}`);
  for (let i = 0; i < 75 && vivo(); i++) {
    if (escutando()) {
      try { const r = await fetch(BASE + '/healthcheck'); if (r.ok) return vivo(); } catch (e) {}
    }
    await sleep(200);
  }
  return false;
}
const linhasDoLog = () => {
  try { return fs.readdirSync(TMP_LOGS).filter(f => f.endsWith('.log'))
          .flatMap(f => fs.readFileSync(path.join(TMP_LOGS, f), 'utf8').split('\n')); }
  catch (e) { return []; }
};
const ehJs = t => /^application\/javascript\b/.test(t);
const ehIndex = r => /^text\/html/.test(r.tipo) && r.corpo.includes('<!DOCTYPE html');

(async () => {
  console.log('\n=== ARQUIVOS ESTÁTICOS (.js inexistente = 404) ===');
  try {
    // 0. o teto do aviso, sem servidor (relógio na mão)
    console.log('\n— 0. teto do aviso no log (relógio parado) —');
    const { avisoComTeto } = require('../lib/http.js');
    ok(typeof avisoComTeto === 'function', 'lib/http.js tem o avisoComTeto');
    if (typeof avisoComTeto === 'function') {
    let t = 60000 * 1000;
    const av = avisoComTeto(3, () => t);
    const saidas = [];
    for (let i = 0; i < 7; i++) saidas.push(av('a' + i));
    ok(JSON.stringify(saidas) === JSON.stringify([['a0'], ['a1'], ['a2'], [], [], [], []]),
       'até 3 por minuto; o resto só conta', saidas);
    t += 60000;
    ok(JSON.stringify(av('b0')) === JSON.stringify(['+4 avisos iguais suprimidos (teto de 3 por minuto)', 'b0']),
       'no minuto seguinte: 1 linha com as suprimidas, depois o aviso', av);
    ok(JSON.stringify([av('b1'), av('b2'), av('b3')]) === JSON.stringify([['b1'], ['b2'], []]), 'o teto vale de novo no minuto novo');
    t += 5 * 60000;
    ok(JSON.stringify(av('c0')) === JSON.stringify(['+1 avisos iguais suprimidos (teto de 3 por minuto)', 'c0']),
       'pausa longa: as suprimidas saem no próximo aviso');
    ok(JSON.stringify(av('c1')) === JSON.stringify(['c1']), 'sem suprimidas: só o aviso');
    }

    if (!await subir()) { ok(false, 'servidor subiu (o filho, vivo)', { saiu }); return; }
    ok(vivo(), `o servidor que responde é o filho deste teste (porta ${PORT})`);

    console.log('\n— 1. script que existe —');
    let r = await get('/fardos.js');
    ok(r.status === 200, '/fardos.js: 200', r.status);
    ok(ehJs(r.tipo), '/fardos.js: MIME de JS', r.tipo);
    ok(/no-store/.test(r.cache), '/fardos.js: sem cache (no-store)', r.cache);
    ok(r.corpo.includes('EkoFardos'), '/fardos.js: é o módulo, não a tela inicial');
    r = await get('/fardos.js?v=123');
    ok(r.status === 200 && ehJs(r.tipo), '/fardos.js?v=123: 200 com MIME de JS', [r.status, r.tipo]);

    console.log('\n— 2. script que não existe —');
    for (const rota of ['/naoexiste.js', '/vendor/naoexiste.js', '/naoexiste.js?v=1']) {
      r = await get(rota);
      ok(r.status === 404, `${rota}: 404`, r.status);
      ok(!ehIndex(r), `${rota}: não devolve a tela inicial no lugar do script`, r.tipo);
    }

    console.log('\n— 3. o resto do fallback continua —');
    r = await get('/alguma-tela-que-nao-existe');
    ok(r.status === 200 && ehIndex(r), 'caminho sem .js que não existe: a tela inicial, como antes', [r.status, r.tipo]);
    r = await get('/');
    ok(r.status === 200 && ehIndex(r), '/: a tela inicial', [r.status, r.tipo]);

    console.log('\n— 5. maiúsculo e o teto do log (revisor 11/12) —');
    r = await get('/naoexiste.JS');
    ok(r.status === 404 && !ehIndex(r), '/naoexiste.JS (maiúsculo): 404, não a tela inicial', [r.status, r.tipo]);
    const longo = 'x'.repeat(3000);
    for (let i = 0; i < 40; i++) {
      r = await get(`/loop-${i}-${longo}.js`);
      if (r.status !== 404) { ok(false, 'pedido em loop: 404', r.status); break; }
    }
    await sleep(300);
    const avisos = linhasDoLog().filter(l => l.includes('/loop-'));
    // 40 pedidos com teto de 10/min: no máximo 10 + 10 (se virar o minuto no meio)
    ok(avisos.length >= 1 && avisos.length <= 20, `40 pedidos em loop → ${avisos.length} linhas no log (teto 10/min)`, avisos.length);
    const maior = Math.max(0, ...avisos.map(l => l.length));
    ok(maior > 0 && maior <= 400, `linha do aviso cortada (maior: ${maior} caracteres)`, maior);
    ok(avisos.every(l => l.includes('…')), 'caminho longo marcado como cortado (…)');
    ok(vivo(), 'o filho continua vivo no fim');

    console.log('\n— 4. todo script local das telas existe —');
    const pub = path.join(ROOT, 'public');
    const srcs = new Set();
    for (const f of fs.readdirSync(pub).filter(f => f.endsWith('.html'))) {
      const html = fs.readFileSync(path.join(pub, f), 'utf8');
      for (const m of html.matchAll(/<script[^>]*\bsrc=["'](\/[^"'?#]+\.js)[^"']*["']/g)) srcs.add(m[1]);
    }
    ok(srcs.size >= 10, `achou os scripts das telas (${srcs.size})`, [...srcs]);
    for (const s of [...srcs].sort()) {
      r = await get(s);
      ok(r.status === 200 && ehJs(r.tipo), `${s}: 200 com MIME de JS`, [r.status, r.tipo]);
    }
  } catch (e) {
    ok(false, 'erro inesperado: ' + e.message);
  } finally {
    if (servidor) servidor.kill();
    await sleep(300);
    for (const f of [TMP_DB, TMP_DB + '-wal', TMP_DB + '-shm']) { try { fs.unlinkSync(f); } catch (e) {} }
    try { fs.rmSync(TMP_LOGS, { recursive: true, force: true }); } catch (e) {}
    console.log(`\n  ${passou} passaram, ${falhou} falharam\n`);
    process.exit(falhou ? 1 : 0);
  }
})();
