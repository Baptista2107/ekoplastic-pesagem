// ════════════════════════════════════════════════════════════════════
//  CONTA E TRAVA DOS FARDOS DO COLETOR — a regra, sem tela (11/12/2026)
//  Rede da refatoração (docs/refatoracao/PLANO.md, alvo 1): o que a tela
//  Retirada de Bobinas mostra e barra quando o operador lança fardos.
//   A) texto da quantidade: fardos + pacotes soltos (extrusão) e milheiros (AD);
//   B) a TRAVA DOS FARDOS de 12/10/2026 (Fred): mais kg que a bobina pesa, ou
//      mais do que a sacoleira faz no tempo em que a bobina está montada.
//   C) o módulo public/fardos.js (a mesma regra na tela e no servidor):
//      validação dos fardos e a conta da parte em pacotes.
//  Sem servidor e sem navegador: o código da tela roda no Node, com o relógio
//  parado (AGORA).
//
//  Como rodar:   node testes/fardos-conta.js
// ════════════════════════════════════════════════════════════════════

const path = require('node:path');
const fs   = require('node:fs');
const vm   = require('node:vm');

const ROOT = path.join(__dirname, '..');
const AGORA = Date.parse('2026-12-11T10:00:00.000Z');

let passou = 0, falhou = 0;
function ok(cond, nome, detalhe = '') {
  if (cond) { passou++; console.log(`  \x1b[32m✓\x1b[0m ${nome}`); }
  else      { falhou++; console.log(`  \x1b[31m✗ ${nome}\x1b[0m ${detalhe}`); }
}
function eq(a, b, nome) { ok(a === b, nome, `(esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)})`); }

// O código da tela como ela o roda: public/fardos.js (o <script src> dela) e
// o trecho da conta dos fardos do <script> de public/retirada-bobinas.html,
// com o fmtKg dela.
function carregarDaTela() {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'retirada-bobinas.html'), 'utf8');
  const fmtKg = html.match(/^function fmtKg\(n\)\{.*\}$/m);
  const ini = html.indexOf('const KG_FARDO=');
  const fim = html.indexOf('function perguntarFardos(');
  if (!fmtKg || ini < 0 || fim < ini) throw new Error('trecho da conta dos fardos não achado na tela');
  class DataParada extends Date { static now() { return AGORA; } }
  const ctx = vm.createContext({ Date: DataParada });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'fardos.js'), 'utf8'), ctx);
  vm.runInContext(fmtKg[0] + '\n' + html.slice(ini, fim) +
    '\n;this.R={ KG_FARDO, PC_FARDO, KG_PC, txtPc, txtMil, ehAD, qtdBob, travaFardos };', ctx);
  return ctx.R;
}

const T = carregarDaTela();
const montadaHa = (min, extra = {}) => Object.assign({ peso: 2000, baixa_em: new Date(AGORA - min * 60000).toISOString() }, extra);

console.log('\n=== CONTA E TRAVA DOS FARDOS (coletor) ===');

console.log('\n— A. constantes e texto da quantidade —');
eq(T.KG_FARDO, 25, 'fardo = 25 kg');
eq(T.PC_FARDO, 5, 'fardo = 5 pacotes');
eq(T.KG_PC, 5, 'pacote = 5 kg');
eq(T.txtPc(0), '0 fardos', '0 pacotes');
eq(T.txtPc(1), '0 fardos +1 pc', '1 pacote solto');
eq(T.txtPc(5), '1 fardo', '5 pacotes = 1 fardo (singular)');
eq(T.txtPc(17), '3 fardos +2 pc', '17 pacotes');
eq(T.txtPc(85), '17 fardos', '85 pacotes');
eq(T.txtMil(1), '1 milheiro', '1 milheiro (singular)');
eq(T.txtMil(0), '0 milheiros', '0 milheiros');
eq(T.txtMil('3'), '3 milheiros', 'milheiros vindos como texto');
eq(T.txtMil(undefined), '0 milheiros', 'sem número = 0 milheiros');
ok(T.ehAD({ id: 'O0000102' }) && T.ehAD({ bobina_ad: true }) && T.ehAD({ tipo_bobina: 'ALTA DENSIDADE' }),
   'bobina AD: etiqueta O, bobina_ad ou tipo ALTA DENSIDADE');
ok(!T.ehAD({ id: 'E0002284' }) && !T.ehAD(null) && !T.ehAD({ id: 'XO1' }), 'bobina da extrusão (E) e nada não são AD');
eq(T.qtdBob({ id: 'O0000102' }, 4), '4 milheiros', 'AD conta milheiros');
eq(T.qtdBob({ id: 'E0002284' }, 7), '1 fardo +2 pc', 'extrusão conta fardos e pacotes');

console.log('\n— B. trava dos fardos —');
eq(T.travaFardos(montadaHa(60), null), null, 'sem número: nada a barrar');
eq(T.travaFardos(montadaHa(60), 0), null, '0 kg: passa');
eq(T.travaFardos(montadaHa(60), -5), null, 'conta negativa não é barrada aqui (a tela avisa dos soltos)');
eq(T.travaFardos({ peso: 400 }, 400), null, 'kg igual ao peso da bobina: passa');
eq(T.travaFardos({ peso: 400 }, 425),
   '425 kg de fardos para uma bobina de 400 kg — mais do que ela pesa. ' +
   'Lance só os fardos DESTA bobina, neste trecho (não o total do turno nem o do palete).',
   'mais kg que a bobina pesa: barra, com o texto da tela');
ok(T.travaFardos({ peso: 400.25 }, 1234.5).startsWith('1.234,5 kg de fardos para uma bobina de 400,3 kg —'),
   'kg no formato da tela (1.234,5 kg; 1 casa)');
eq(T.travaFardos({ peso: 0 }, 5000), null, 'bobina sem peso e sem hora de montagem: não barra');
// 60 min montada → até 60 × 15 + 25 = 925 kg
eq(T.travaFardos(montadaHa(60), 925), null, 'no limite do tempo (60 min → 925 kg): passa');
eq(T.travaFardos(montadaHa(60), 950),
   '950 kg de fardos em 60 min de bobina montada — a sacoleira não faz isso ' +
   '(no máximo ~925 kg). Os fardos da bobina ANTERIOR vão na troca dela, não nesta.',
   'acima do que a sacoleira faz no tempo: barra, com o texto da tela');
eq(T.travaFardos(montadaHa(2), 50), null, 'recém-montada: 1 fardo de folga (2 min → 55 kg)');
eq(T.travaFardos(montadaHa(2), 60) !== null, true, 'recém-montada: 60 kg em 2 min barra');
eq(T.travaFardos(montadaHa(60, { peso: 900 }), 950).startsWith('950 kg de fardos para uma bobina de 900 kg'), true,
   'passou do peso E do tempo: o peso vem primeiro');
eq(T.travaFardos(montadaHa(60), 950, 100), null, 'correção: o tempo olha só a parte corrigida (kgTempo)');
eq(T.travaFardos(montadaHa(60, { peso: 900 }), 950, 100) !== null, true, 'correção: o peso continua olhando o total');
// parte_ate (correção de uma parte antiga): o tempo vai até o fim da parte, não até agora
const parteAntiga = { peso: 2000, baixa_em: new Date(AGORA - 300 * 60000).toISOString(),
                      parte_ate: new Date(AGORA - 290 * 60000).toISOString() };
eq(T.travaFardos(parteAntiga, 175), null, 'parte de 10 min (parte_ate): 175 kg passa');
eq(T.travaFardos(parteAntiga, 200), '200 kg de fardos em 10 min de bobina montada — a sacoleira não faz isso ' +
   '(no máximo ~175 kg). Os fardos da bobina ANTERIOR vão na troca dela, não nesta.', 'parte de 10 min: 200 kg barra');
eq(T.travaFardos({ peso: 2000, baixa_em: 'lixo' }, 1900), null, 'hora de montagem ilegível: só o peso vale');
eq(T.travaFardos({ peso: 2000, baixa_em: new Date(AGORA + 60000).toISOString() }, 25), null,
   'montada "no futuro" (relógio do aparelho atrás): 0 min, 1 fardo passa');

console.log('\n— C. o módulo da regra (tela e servidor) —');
const M = require('../public/fardos.js');
const html = fs.readFileSync(path.join(ROOT, 'public', 'retirada-bobinas.html'), 'utf8');
ok(html.indexOf('<script src="/fardos.js"></script>') >= 0 &&
   html.indexOf('<script src="/fardos.js"></script>') < html.indexOf('<script>\nconst URL_BASE'),
   'a tela carrega /fardos.js antes do script dela');
ok(!/function txtPc\(|function txtMil\(|TRAVA_KG_MIN=/.test(html), 'a tela não tem cópia própria da conta');
eq(M.PACOTES_POR_FARDO, 5, 'require: 5 pacotes por fardo');
eq(M.txtPc(17), '3 fardos +2 pc', 'require: o mesmo texto da tela');
eq(M.travaFardos({ peso: 400 }, 425, null, n => n + ' kg'), '425 kg de fardos para uma bobina de 400 kg — mais do que ela pesa. ' +
   'Lance só os fardos DESTA bobina, neste trecho (não o total do turno nem o do palete).', 'require: trava com o fmtKg de quem chama');
ok(M.travaFardos(montadaHa(60), 950, null, n => n + ' kg', AGORA).startsWith('950 kg de fardos em 60 min de bobina montada'),
   'require: trava com o relógio passado (agora)');
for (const [v, esp] of [['0', 0], ['13', 13], [13, 13], ['999', 999], ['1000', null], ['', null], [null, null],
                        [undefined, null], ['-1', null], ['2.5', null], ['abc', null]])
  eq(M.lerFardos(v), esp, `lerFardos(${JSON.stringify(v)})`);
// o exemplo de lib/bobinas.js: A acaba com 3 fechados e 2 soltos → 17;
// B completa o fardo e fecha mais 4 (5 fechados), 1 solto no fim → 24
eq(M.pacotesDaParte(3, 2, 0), 17, 'parte: 3 fechados + 2 soltos = 17 pacotes');
eq(M.pacotesDaParte(5, 1, 2), 24, 'parte: 5 fechados + 1 solto − 2 do início = 24 pacotes');
eq(M.pacotesDaParte(0, 1, 3), -2, 'parte: não fecha com os soltos do início (negativo)');

// D. Tela do Produto Acabado (correção 11/12/2026): ela tinha um txtMil
// próprio, sem Number(n)||0 — milheiro sem número aparecia "undefined
// milheiros" (ou "null milheiros") na lista e no resumo de envio. Agora usa o
// do módulo, carregado antes do script dela, como a tela do coletor.
console.log('\n— D. tela do Produto Acabado usa o mesmo texto de milheiros —');
const htmlPA = fs.readFileSync(path.join(ROOT, 'public', 'produto-acabado.html'), 'utf8');
const linhaMilPA = htmlPA.match(/^const txtMil\s*=.*$/m);
ok(!!linhaMilPA, 'a tela do PA define o txtMil numa linha (const txtMil = ...)');
// \r?\n: o arquivo pode chegar com CRLF (checkout no Windows do Mini PC)
const iniScriptPA = htmlPA.search(/<script>\r?\nconst URL_BASE/);
ok(htmlPA.indexOf('<script src="/fardos.js"></script>') >= 0 && iniScriptPA > 0 &&
   htmlPA.indexOf('<script src="/fardos.js"></script>') < iniScriptPA,
   'a tela do PA carrega /fardos.js antes do script dela');
if (linhaMilPA) {
  // Sem o /fardos.js (arquivo faltando, 404): a tela não pode parar inteira
  // (revisor 11/12) — o txtMil cai num texto igual ao do módulo.
  const ctxSem = vm.createContext({});
  ctxSem.window = ctxSem;
  let PAsem = null;
  try { PAsem = vm.runInContext(linhaMilPA[0] + '\n;txtMil', ctxSem); }
  catch (e) { ok(false, 'PA sem /fardos.js: o script da tela continua de pé', e.message); }
  if (PAsem) {
    ok(true, 'PA sem /fardos.js: o script da tela continua de pé');
    for (const v of [undefined, null, 0, 1, '1', 12, '3', 'abc'])
      eq(PAsem(v), M.txtMil(v), `PA sem /fardos.js: txtMil(${JSON.stringify(v)}) igual ao do módulo`);
  }
  const ctxPA = vm.createContext({});
  ctxPA.window = ctxPA;   // como no navegador: o script de /fardos.js põe window.EkoFardos
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'public', 'fardos.js'), 'utf8'), ctxPA);
  let PA = null;
  try { PA = vm.runInContext(linhaMilPA[0] + '\n;txtMil', ctxPA); } catch (e) { ok(false, 'txtMil do PA roda', e.message); }
  if (PA) {
    ok(PA === ctxPA.EkoFardos.txtMil, 'PA: com /fardos.js carregado, usa o txtMil do módulo (não a cópia de reserva)');
    eq(PA(undefined), '0 milheiros', 'PA: milheiro sem número = 0 milheiros (não "undefined milheiros")');
    eq(PA(null), '0 milheiros', 'PA: qtd nula do banco = 0 milheiros (não "null milheiros")');
    eq(PA(1), '1 milheiro', 'PA: 1 milheiro (singular)');
    eq(PA('1'), '1 milheiro', 'PA: "1" vindo como texto continua singular');
    eq(PA(12), '12 milheiros', 'PA: 12 milheiros');
    eq(PA('3'), '3 milheiros', 'PA: milheiros vindos como texto');
  }
}

console.log(`\n  ${passou} passaram, ${falhou} falharam\n`);
process.exit(falhou ? 1 : 0);
