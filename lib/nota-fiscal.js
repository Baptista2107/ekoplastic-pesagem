// ════════════════════════════════════════════════════════════════════
//  NÚMERO DA NOTA FISCAL DO RECEBIMENTO  (04/12/2026, Gustavo)
//  O operador digita o número da nota no Mini PC (teclado na tela) antes
//  de pesar. O número fica na sessão (sessoes.nota_fiscal), vai ao Bling
//  em observacoesInternas do pedido de compra e sai na etiqueta de resumo.
//  Carga que chega sem nota (empréstimo, transferência): 'SEM NOTA'.
//
//  Regras do número: só dígitos, zeros à esquerda caem (a DANFE imprime
//  "000.012.345"), de 1 a 9 dígitos (o nNF da NF-e vai até 999.999.999).
// ════════════════════════════════════════════════════════════════════

const SEM_NOTA = 'SEM NOTA';

// → { ok: true, nota: '12345' | 'SEM NOTA' }  ou  { ok: false, erro }
function normalizarNotaFiscal(valor) {
  if (valor == null) return { ok: false, erro: 'digite o número da nota' };
  const txt = String(valor).trim();
  if (txt.toUpperCase().replace(/[\s_-]+/g, ' ') === SEM_NOTA) return { ok: true, nota: SEM_NOTA };
  // Pontos, traços e espaços da DANFE ("000.012.345") são aceitos; letra não.
  if (!/^[\d.\s-]+$/.test(txt)) return { ok: false, erro: 'o número da nota só tem algarismos' };
  const digitos = txt.replace(/\D/g, '').replace(/^0+/, '');
  if (!digitos) return { ok: false, erro: 'digite o número da nota' };
  if (digitos.length > 9) return { ok: false, erro: 'número da nota com mais de 9 algarismos — confira na nota' };
  return { ok: true, nota: digitos };
}

// Texto da nota no Bling (observacoesInternas) e na etiqueta de resumo.
// Sessão antiga, de antes da nota existir: '' (não escreve nada).
function textoNotaFiscal(nota) {
  if (!nota) return '';
  return nota === SEM_NOTA ? SEM_NOTA : `NF ${nota}`;
}

module.exports = { SEM_NOTA, normalizarNotaFiscal, textoNotaFiscal };
