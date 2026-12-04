// ════════════════════════════════════════════════════════════════════
//  TELA "NÚMERO DA NOTA" DO RECEBIMENTO — lógica sem tela (04/12/2026)
//  Desenho do Gustavo: antes de pesar, o operador digita o número da nota
//  num teclado na tela (o Mini PC não tem teclado) e só então aparece a
//  tela de pesagem. Aqui fica só a regra (teclado e validação), testada no
//  Node em testes/nota-fiscal.js; a tela usa window.EkoNota.
//  A validação é a MESMA do servidor (lib/nota-fiscal.js): o teste confere.
// ════════════════════════════════════════════════════════════════════
(function (raiz) {
  const SEM_NOTA = 'SEM NOTA';
  const MAX_DIGITOS = 9;

  // Uma tecla do teclado na tela (ou do teclado físico do coletor):
  // '0'..'9' acrescenta (até 9 algarismos), 'apagar' tira o último,
  // 'limpar' zera. Qualquer outra coisa não muda nada.
  function aplicarTecla(valor, tecla) {
    const v = String(valor || '');
    if (tecla === 'apagar') return v.slice(0, -1);
    if (tecla === 'limpar') return '';
    if (/^\d$/.test(String(tecla))) return v.length >= MAX_DIGITOS ? v : v + tecla;
    return v;
  }

  // → { ok: true, nota } | { ok: false, erro }   (igual a lib/nota-fiscal.js)
  function normalizar(valor) {
    if (valor == null) return { ok: false, erro: 'digite o número da nota' };
    const txt = String(valor).trim();
    if (txt.toUpperCase().replace(/[\s_-]+/g, ' ') === SEM_NOTA) return { ok: true, nota: SEM_NOTA };
    if (!/^[\d.\s-]+$/.test(txt)) return { ok: false, erro: 'o número da nota só tem algarismos' };
    const digitos = txt.replace(/\D/g, '').replace(/^0+/, '');
    if (!digitos) return { ok: false, erro: 'digite o número da nota' };
    if (digitos.length > MAX_DIGITOS) return { ok: false, erro: 'número da nota com mais de 9 algarismos — confira na nota' };
    return { ok: true, nota: digitos };
  }

  // Como a nota aparece na faixa da tela: 'NF 12.345' / 'SEM NOTA'.
  function rotulo(nota) {
    if (!nota) return '';
    if (nota === SEM_NOTA) return SEM_NOTA;
    return 'NF ' + String(nota).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  const api = { SEM_NOTA, MAX_DIGITOS, aplicarTecla, normalizar, rotulo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.EkoNota = api;
})(typeof window !== 'undefined' ? window : this);
