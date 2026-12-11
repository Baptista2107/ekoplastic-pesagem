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
//
//  Como rodar:   node testes/arquivos-estaticos.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs   = require('node:fs');
const os   = require('node:os');

const ROOT = path.join(__dirname, '..');
const PORT = 13998, PORT_CB = 18998, PORT_HTTPS = 14998;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_estaticos_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_estaticos_${C}`);

let passou = 0, falhou = 0, servidor;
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
const ehJs = t => /^application\/javascript\b/.test(t);
const ehIndex = r => /^text\/html/.test(r.tipo) && r.corpo.includes('<!DOCTYPE html');

(async () => {
  console.log('\n=== ARQUIVOS ESTÁTICOS (.js inexistente = 404) ===');
  try {
    if (!await subir()) { ok(false, 'servidor subiu'); return; }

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
