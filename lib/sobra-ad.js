// ════════════════════════════════════════════════════════════════════
//  SOBRA DA BOBINA AD REPESADA COMO BOBINA NOVA  (08/12/2026, Gustavo)
//  ------------------------------------------------------------------
//  A sobra da AD volta pelo REFUGO com a etiqueta O antiga (rotas/bobinas.js,
//  /bobinas/refugo). Se alguém pesa a sobra em Outras pesagens como bobina AD
//  nova, ela entraria de novo no pedido de compra da IKATUPLAST, como se
//  tivesse chegado outra bobina. O Gustavo pediu que o sistema "identifique
//  isso": antes de imprimir, a pesagem de BOBINA_AD procura uma AD que acabou
//  de sair da sacoleira e pergunta se é a sobra dela.
//
//  Regra (pura, sem banco: testes/sobra-ad.js). É candidata a etiqueta:
//    · tipo 'outras', material_key BOBINA_AD, MESMO sku da pesagem nova;
//    · status 'consumida' e encerrada_em nas últimas 24 h (saiu da sacoleira);
//    · sem refugo aberto (a sobra dela ainda não voltou ao estoque);
//  e o peso líquido novo tem de ser ≥ 20 kg e < peso original − 1 kg (a
//  sobra é menor que a bobina inteira). Mais de uma → primeiro a que está
//  aguardando repesagem (encerrada_motivo 'refugo'), depois a de encerrada_em
//  mais recente. Nenhuma → null (imprime normal).
// ════════════════════════════════════════════════════════════════════

const JANELA_SOBRA_MS = 24 * 60 * 60 * 1000;
const FOLGA_SOBRA_KG = 1;
const MIN_SOBRA_KG = 20;   // = OUTRAS_BOBINA_MIN_KG

// candidatas: [{ id, tipo, material_key, sku, status, encerrada_em, encerrada_motivo, peso, destino, refugo_aberto }]
// nova: { sku, peso } (peso LÍQUIDO da pesagem nova). agora: Date (ou ms).
// acharSobrasAD → TODAS as que servem, na ordem de preferência (lista vazia =
// nenhuma). Com mais de uma, a tela mostra um botão por candidata (revisor de
// 7938a2b: duas O do mesmo item aguardando, a pergunta só da última fazia o
// "Sim" gravar a sobra na O errada). Cada uma: { sobra_de, peso, maquina,
// encerrada_em, aguardando }.
// acharSobraAD → só a primeira da lista (ou null).
function acharSobrasAD(candidatas, nova, agora) {
  if (!Array.isArray(candidatas) || !nova) return [];
  const pesoNovo = Number(nova.peso);
  if (!Number.isFinite(pesoNovo) || pesoNovo < MIN_SOBRA_KG) return [];
  const tAgora = agora instanceof Date ? agora.getTime() : Number(agora);
  if (!Number.isFinite(tAgora)) return [];
  const achadas = candidatas.filter(e => {
    if (!e || e.tipo !== 'outras' || e.material_key !== 'BOBINA_AD') return false;
    if (!nova.sku || e.sku !== nova.sku) return false;
    if (e.status !== 'consumida' || e.refugo_aberto) return false;
    const t = Date.parse(e.encerrada_em || '');
    if (!Number.isFinite(t) || t > tAgora || tAgora - t > JANELA_SOBRA_MS) return false;
    const orig = Number(e.peso);
    return Number.isFinite(orig) && pesoNovo < orig - FOLGA_SOBRA_KG;
  });
  // Preferência (coordenador, 08/12): a que está AGUARDANDO REPESAGEM (saiu
  // pelo ♻, encerrada_motivo 'refugo') antes da que só acabou pelo ✓; dentro
  // do mesmo grupo, a que saiu por último. Sem isso, uma O que acabou depois
  // roubava a pergunta e a aguardando ficava pendurada para sempre.
  const aguardando = e => (e.encerrada_motivo === 'refugo' ? 1 : 0);
  achadas.sort((a, b) => (aguardando(b) - aguardando(a))
    || (Date.parse(b.encerrada_em) - Date.parse(a.encerrada_em)));
  return achadas.map(e => ({ sobra_de: e.id, peso: Number(e.peso), maquina: e.destino || null,
                             encerrada_em: e.encerrada_em, aguardando: aguardando(e) === 1 }));
}
function acharSobraAD(candidatas, nova, agora) {
  const l = acharSobrasAD(candidatas, nova, agora);
  if (!l.length) return null;
  const { aguardando, ...primeira } = l[0];
  return primeira;
}

// "Não, é bobina nova" (revisor de 7938a2b: não confiar só na tela). O
// reenvio com confirmar_nova traz a PERGUNTA que o operador respondeu:
// pergunta = { sobra_de: ['O…', ...], peso_bruto }. Só imprime se:
//   · nenhuma O perguntada voltou como sobra nesse meio-tempo (outra aba ou
//     aparelho respondeu "Sim"): senão a mesma bobina vira sobra E compra nova;
//   · o bruto que vai na etiqueta é o mesmo da pergunta (±0,05 kg);
//   · não apareceu candidata nova que o operador não viu.
// Devolve null (pode imprimir) ou { motivo, ... } para o 409.
// voltouComoSobra(id) → o refugo aberto da O (ou null).
function conferirConfirmacaoNova(pergunta, brutoAgora, candidatasAgora, voltouComoSobra) {
  const ids = pergunta && Array.isArray(pergunta.sobra_de)
    ? pergunta.sobra_de.map(x => String(x || '').trim().toUpperCase()).filter(x => /^O\d+$/.test(x)) : [];
  const brutoPergunta = pergunta ? Number(pergunta.peso_bruto) : NaN;
  if (!ids.length || !Number.isFinite(brutoPergunta)) return { motivo: 'sem_pergunta' };
  for (const id of ids) {
    const rf = voltouComoSobra(id);
    if (rf) return { motivo: 'ja_voltou', sobra_de: id, peso_sobra: Number(rf.peso) };
  }
  if (!Number.isFinite(Number(brutoAgora)) || Math.abs(Number(brutoAgora) - brutoPergunta) > 0.05)
    return { motivo: 'peso_mudou', peso_bruto_pergunta: brutoPergunta, peso_bruto: Number(brutoAgora) };
  const novas = (candidatasAgora || []).filter(c => !ids.includes(c.sobra_de));
  if (novas.length) return { motivo: 'candidata_nova' };
  return null;
}

module.exports = { acharSobraAD, acharSobrasAD, conferirConfirmacaoNova, FOLGA_SOBRA_KG, JANELA_SOBRA_MS, MIN_SOBRA_KG };
