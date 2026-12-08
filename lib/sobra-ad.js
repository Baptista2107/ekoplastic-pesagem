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
//  sobra é menor que a bobina inteira). Mais de uma → a de encerrada_em mais
//  recente. Nenhuma → null (imprime normal).
// ════════════════════════════════════════════════════════════════════

const JANELA_SOBRA_MS = 24 * 60 * 60 * 1000;
const FOLGA_SOBRA_KG = 1;
const MIN_SOBRA_KG = 20;   // = OUTRAS_BOBINA_MIN_KG

// candidatas: [{ id, tipo, material_key, sku, status, encerrada_em, peso, destino, refugo_aberto }]
// nova: { sku, peso } (peso LÍQUIDO da pesagem nova). agora: Date (ou ms).
// Devolve { sobra_de, peso, maquina, encerrada_em } ou null.
function acharSobraAD(candidatas, nova, agora) {
  if (!Array.isArray(candidatas) || !nova) return null;
  const pesoNovo = Number(nova.peso);
  if (!Number.isFinite(pesoNovo) || pesoNovo < MIN_SOBRA_KG) return null;
  const tAgora = agora instanceof Date ? agora.getTime() : Number(agora);
  if (!Number.isFinite(tAgora)) return null;
  const achadas = candidatas.filter(e => {
    if (!e || e.tipo !== 'outras' || e.material_key !== 'BOBINA_AD') return false;
    if (!nova.sku || e.sku !== nova.sku) return false;
    if (e.status !== 'consumida' || e.refugo_aberto) return false;
    const t = Date.parse(e.encerrada_em || '');
    if (!Number.isFinite(t) || t > tAgora || tAgora - t > JANELA_SOBRA_MS) return false;
    const orig = Number(e.peso);
    return Number.isFinite(orig) && pesoNovo < orig - FOLGA_SOBRA_KG;
  });
  if (!achadas.length) return null;
  achadas.sort((a, b) => Date.parse(b.encerrada_em) - Date.parse(a.encerrada_em));
  const e = achadas[0];
  return { sobra_de: e.id, peso: Number(e.peso), maquina: e.destino || null, encerrada_em: e.encerrada_em };
}

module.exports = { acharSobraAD, FOLGA_SOBRA_KG, JANELA_SOBRA_MS, MIN_SOBRA_KG };
