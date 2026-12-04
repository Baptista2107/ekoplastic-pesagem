// ════════════════════════════════════════════════════════════════════
//  NÚMERO DA NOTA FISCAL DO RECEBIMENTO — lado do servidor (04/12/2026)
//  A regra (número digitado, chave bipada) mora em public/nota-fiscal.js,
//  a mesma que a tela usa. Aqui ficam só a conferência da dupla
//  número + chave e os textos do Bling e da etiqueta.
// ════════════════════════════════════════════════════════════════════
const regra = require('../public/nota-fiscal.js');

const { SEM_NOTA, lerChave } = regra;
const normalizarNotaFiscal = regra.normalizar;

// Nota (e chave, se bipada) vindas da tela → o que vai para o banco.
//   { ok: true, nota, chave }  (chave null quando foi digitado)
//   { ok: false, erro }
function conferirNotaEChave(nota, chave) {
  // Só a chave (sem o número): o número sai dela.
  if ((nota == null || nota === '') && chave != null && chave !== '') {
    const ch = lerChave(chave);
    if (!ch.ok) return { ok: false, erro: ch.erro || 'chave da nota inválida' };
    nota = ch.nota;
  }
  const nf = normalizarNotaFiscal(nota);
  if (!nf.ok) return nf;
  if (chave == null || chave === '') return { ok: true, nota: nf.nota, chave: null };
  const ch = lerChave(chave);
  if (!ch.ok) return { ok: false, erro: ch.erro || 'chave da nota inválida' };
  if (ch.nota !== nf.nota) return { ok: false, erro: `a chave é da nota ${ch.nota}, não da ${nf.nota}` };
  return { ok: true, nota: nf.nota, chave: ch.chave };
}

// Texto da nota na etiqueta de resumo: 'NF 12345' / 'SEM NOTA'.
// Sessão antiga, de antes da nota existir: '' (não escreve nada).
function textoNotaFiscal(nota) {
  if (!nota) return '';
  return nota === SEM_NOTA ? SEM_NOTA : `NF ${nota}`;
}

// Texto no Bling (observacoesInternas): a etiqueta + a chave, quando bipada.
function textoNotaBling(nota, chave) {
  const t = textoNotaFiscal(nota);
  return t && chave ? `${t} · CHAVE ${chave}` : t;
}

module.exports = { SEM_NOTA, conferirNotaEChave, lerChave, normalizarNotaFiscal, textoNotaBling, textoNotaFiscal };
