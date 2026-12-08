// ════════════════════════════════════════════════════════════════════
//  TELA RECARREGA SOZINHA QUANDO O MINI PC MUDA DE VERSÃO  (08/12/2026)
//  ------------------------------------------------------------------
//  Em 07/12 o "Encerrar + próximo turno" foi ao ar às 09:45 e as 3 viradas
//  seguintes vieram da tela ANTIGA (sem `proximo`): o coletor ficou com a
//  página aberta desde antes da atualização. Gustavo 08/12: "1 e 2 ok".
//
//  O que este teste prova:
//   1. a regra pura (public/versao-tela.js, deveRecarregar): só recarrega
//      com versão conhecida e diferente, tela livre e ninguém mexendo há 20 s
//   2. a vigia (vigiarVersaoTela) com relógio, rede e tela falsos: 1ª leitura
//      vira a base; versão nova com a tela ocupada ESPERA e recarrega quando
//      ela fica livre; recarrega uma vez só; rede fora não recarrega;
//      ocupada() que quebra conta como ocupada; tela que acende confere já
//   3. no servidor real: GET /sistema/versao devolve o commit no ar (o mesmo
//      do /healthcheck), sem senha
//   4. o coletor carrega o script e liga a vigia com o que é "ocupado" nele
//
//  Como rodar:   node testes/versao-tela.js
// ════════════════════════════════════════════════════════════════════
const { spawn } = require('node:child_process');
const fs   = require('node:fs');
const path = require('node:path');
const os   = require('node:os');

const V = require('../public/versao-tela.js');

const ROOT = path.join(__dirname, '..');
const PORT = 13943, PORT_CB = 18943, PORT_HTTPS = 14943;
const BASE = `http://localhost:${PORT}`;
const C = Date.now();
const TMP_DB   = path.join(os.tmpdir(), `eko_vt_${C}.db`);
const TMP_LOGS = path.join(os.tmpdir(), `eko_vt_${C}`);
let passou = 0, falhou = 0, servidor;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function ok(cond, msg, extra) {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${msg}`); }
  else { falhou++; console.log(`  \x1b[31m✗\x1b[0m ${msg}`);
         if (extra !== undefined) console.log('      →', JSON.stringify(extra).slice(0, 400)); }
}

function regraPura() {
  console.log('\n— 1. regra pura —');
  const R = V.deveRecarregar;
  ok(R('aaa', 'bbb', false, 60000) === true, 'versão mudou, tela livre, parada há 60 s → recarrega');
  ok(R('aaa', 'aaa', false, 60000) === false, 'mesma versão → não');
  ok(R('aaa', 'bbb', true, 60000) === false, 'tela ocupada (janela aberta, enviando) → não');
  ok(R('aaa', 'bbb', false, 5000) === false, 'alguém tocou há 5 s → não');
  ok(R('aaa', 'bbb', false, V.OCIOSO_MIN_MS) === true, `parada exatamente ${V.OCIOSO_MIN_MS / 1000} s → recarrega`);
  ok(R(null, 'bbb', false, 60000) === false && R('aaa', null, false, 60000) === false && R('', '', false, 60000) === false,
     'sem versão conhecida (servidor sem git, rede fora) → nunca');
  ok(R('aaa', 'bbb', false, 1000, 0) === true, 'tempo parado mínimo pode ser trocado (0 = não espera)');
}

// Tela falsa: guarda os ouvintes para o teste disparar toque e visibilidade.
function telaFalsa() {
  const ouv = {};
  return {
    hidden: false,
    addEventListener(ev, fn) { (ouv[ev] = ouv[ev] || []).push(fn); },
    disparar(ev) { (ouv[ev] || []).forEach(fn => fn()); },
  };
}

async function vigia() {
  console.log('\n— 2. a vigia, com relógio, rede e tela falsos —');
  let t = 1000000, versao = 'v1', redeFora = false, ocupada = false, recargas = 0, buscas = 0;
  const doc = telaFalsa();
  const g = V.vigiarVersaoTela({
    intervaloMs: 3600000,                         // o teste chama conferir() na mão
    agora: () => t,
    buscar: async () => { buscas++; if (redeFora) throw new Error('rede'); return versao; },
    recarregar: () => { recargas++; },
    ocupada: () => ocupada,
    documento: doc,
  });
  await sleep(0); await sleep(0);
  ok(g.base() === 'v1' && buscas === 1, '1ª leitura (ao ligar) vira a versão desta tela', { base: g.base(), buscas });

  t += 60000;
  ok(await g.conferir() === false && recargas === 0, 'mesma versão depois de 1 min → não recarrega');

  versao = 'v2'; ocupada = true; t += 60000;
  ok(await g.conferir() === false && recargas === 0, 'versão nova com a tela OCUPADA → espera');

  ocupada = false; doc.disparar('pointerdown'); t += 5000;
  ok(await g.conferir() === false && recargas === 0, 'livre, mas tocaram há 5 s → espera');

  t += 20000;
  ok(await g.conferir() === true && recargas === 1, 'livre e parada há 25 s → RECARREGA');
  t += 60000;
  ok(await g.conferir() === false && recargas === 1, 'depois de mandar recarregar não manda de novo');
  g.parar();

  // rede fora: nunca recarrega, nem toma "nada" como versão nova
  let r2 = 0; redeFora = false; versao = 'v1';
  const g2 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => { if (redeFora) throw new Error('x'); return versao; },
                                  recarregar: () => { r2++; }, ocupada: () => false, documento: telaFalsa(), minOciosoMs: 0 });
  await sleep(0); await sleep(0);
  redeFora = true;
  ok(await g2.conferir() === false && r2 === 0 && g2.base() === 'v1', 'rede fora → não recarrega e a base continua');
  redeFora = false; versao = null;
  ok(await g2.conferir() === false && r2 === 0, 'servidor sem commit (null) → não recarrega');
  g2.parar();

  // ocupada() que quebra conta como ocupada (na dúvida, não recarrega)
  let r3 = 0; versao = 'v1';
  const g3 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => versao, recarregar: () => { r3++; },
                                  ocupada: () => { throw new Error('quebrou'); }, documento: telaFalsa(), minOciosoMs: 0 });
  await sleep(0); await sleep(0);
  versao = 'v2';
  ok(await g3.conferir() === false && r3 === 0, 'ocupada() com erro → trata como ocupada, não recarrega');
  g3.parar();

  // tela que acende confere na hora
  let r4 = 0; versao = 'v1';
  const d4 = telaFalsa();
  const g4 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => versao, recarregar: () => { r4++; },
                                  ocupada: () => false, documento: d4, minOciosoMs: 0 });
  await sleep(0); await sleep(0);
  versao = 'v2'; d4.hidden = false; d4.disparar('visibilitychange');
  await sleep(0); await sleep(0); await sleep(0);
  ok(r4 === 1, 'tela que acende (visibilitychange) confere e recarrega na hora');
  g4.parar();

  // revisor de 7d419ce: tecla e toque também contam; tela apagada não confere;
  // toque() de fora (bipe do app, sem tecla) segura; sem ocupada() nunca recarrega
  for (const ev of ['keydown', 'touchstart']) {
    let r6 = 0; versao = 'v1';
    const d6 = telaFalsa();
    const g6 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => versao, recarregar: () => { r6++; },
                                    ocupada: () => false, documento: d6 });
    await sleep(0); await sleep(0);
    versao = 'v2'; t += 60000; d6.disparar(ev); t += 5000;
    ok(await g6.conferir() === false && r6 === 0, `${ev} há 5 s também segura a recarga`);
    g6.parar();
  }
  let r7 = 0, b7 = 0; versao = 'v1';
  const d7 = telaFalsa();
  const g7 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => { b7++; return versao; },
                                  recarregar: () => { r7++; }, ocupada: () => false, documento: d7, minOciosoMs: 0 });
  await sleep(0); await sleep(0);
  versao = 'v2'; d7.hidden = true; d7.disparar('visibilitychange');
  await sleep(0); await sleep(0);
  ok(b7 === 1 && r7 === 0, 'tela que APAGA (hidden) não confere nem recarrega');
  g7.parar();
  let r8 = 0; versao = 'v1';
  const g8 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => versao, recarregar: () => { r8++; },
                                  ocupada: () => false, documento: telaFalsa() });
  await sleep(0); await sleep(0);
  versao = 'v2'; t += 60000; g8.toque(); t += 5000;
  ok(await g8.conferir() === false && r8 === 0, 'toque() chamado de fora (bipe do app) há 5 s segura a recarga');
  t += 20000;
  ok(await g8.conferir() === true && r8 === 1, '25 s depois do bipe, parada → recarrega');
  g8.parar();
  let r9 = 0; versao = 'v1';
  const g9 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, buscar: async () => versao, recarregar: () => { r9++; },
                                  documento: telaFalsa(), minOciosoMs: 0 });
  await sleep(0); await sleep(0);
  versao = 'v2'; t += 60000;
  ok(await g9.conferir() === false && r9 === 0, 'tela que não passou ocupada() → nunca recarrega');
  g9.parar();

  // conferir em voo não dispara outra busca junto
  let b5 = 0, solta;
  const g5 = V.vigiarVersaoTela({ intervaloMs: 3600000, agora: () => t, recarregar: () => {}, ocupada: () => false, documento: telaFalsa(),
                                  buscar: () => { b5++; return new Promise(r => { solta = r; }); } });
  const outra = await g5.conferir();
  ok(b5 === 1 && outra === false, 'com uma busca no ar, a próxima volta não abre outra');
  solta('v1'); g5.parar();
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

async function noServidor() {
  console.log('\n— 3. GET /sistema/versao no servidor real —');
  if (!await subir()) { ok(false, 'servidor de teste subiu'); return; }
  try {
    const r = await fetch(BASE + '/sistema/versao');
    const d = await r.json().catch(() => ({}));   // sem a rota cai na página inicial (HTML)
    const h = await (await fetch(BASE + '/healthcheck')).json();
    ok(r.status === 200 && d.ok === true, 'responde 200 sem senha', d);
    ok(typeof d.commit === 'string' && /^[0-9a-f]{7,40}$/.test(d.commit) && d.commit === h.commit,
       'devolve o commit no ar, o mesmo do /healthcheck', { versao: d.commit, health: h.commit });
    ok(Object.keys(d).sort().join(',') === 'commit,ok', 'só o commit (nada do banco, da balança ou do Bling)', Object.keys(d));
    const p = await fetch(BASE + '/sistema/versao', { method: 'POST' });
    ok(p.status !== 200 || !(await p.json().catch(() => ({}))).commit, 'POST não é a rota (só GET)');
  } finally {
    try { servidor.kill(); } catch (e) {}
    await sleep(300);
    for (const f of [TMP_DB, TMP_DB + '-wal', TMP_DB + '-shm']) { try { fs.unlinkSync(f); } catch (e) {} }
    try { fs.rmSync(TMP_LOGS, { recursive: true, force: true }); } catch (e) {}
  }
}

function naTela() {
  console.log('\n— 4. o coletor liga a vigia —');
  const html = fs.readFileSync(path.join(ROOT, 'public', 'retirada-bobinas.html'), 'utf8');
  ok(/<script src="\/versao-tela\.js"><\/script>/.test(html), 'o coletor carrega /versao-tela.js');
  const m = html.match(/VIGIA_VERSAO=window\.vigiarVersaoTela\(\{\s*ocupada:\s*\(\)\s*=>\s*([^}]*)\}\)/);
  ok(!!m, 'liga a vigia com ocupada()', m && m[0]);
  const oc = m ? m[1] : '';
  ok(/MODO!=='sac'/.test(oc) && /bobinaAtual/.test(oc) && /enviando/.test(oc) && /\.modal-fundo/.test(oc),
     'ocupada = inventário aberto, bobina lida esperando sacoleira, enviando ou janela aberta', oc);
  const corpoOnLeu = html.slice(html.indexOf('async function onLeu('), html.indexOf('async function onLeu(') + 400);
  ok(/if\(VIGIA_VERSAO\) VIGIA_VERSAO\.toque\(\);/.test(corpoOnLeu.split('const id=')[0]),
     'o bipe (onLeu) conta como atividade logo na entrada, antes de qualquer await');
}

(async () => {
  console.log('\n=== TELA RECARREGA QUANDO O MINI PC MUDA DE VERSÃO ===');
  regraPura();
  await vigia();
  await noServidor();
  naTela();
  console.log(`\n  ${passou} passaram, ${falhou} falharam\n`);
  process.exit(falhou ? 1 : 0);
})();
