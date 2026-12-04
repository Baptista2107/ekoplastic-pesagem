// ════════════════════════════════════════════════════════════════════
//  NÚMERO DA NOTA DO RECEBIMENTO — a regra, sem tela (04/12/2026)
//  Desenho do Gustavo: antes de pesar, o operador digita o número da nota
//  num teclado na tela (o Mini PC não tem teclado) ou BIPA o código de
//  barras da DANFE (a chave de acesso, 44 algarismos); só então aparece a
//  tela de pesagem.
//  Este arquivo é o ÚNICO lugar da regra: a tela usa window.EkoNota e o
//  servidor faz require dele (lib/nota-fiscal.js). Testes no Node em
//  testes/nota-fiscal.js.
// ════════════════════════════════════════════════════════════════════
(function (raiz) {
  const SEM_NOTA = 'SEM NOTA';
  const MAX_DIGITOS = 9;       // o nNF da NF-e vai até 999.999.999

  // Uma tecla do teclado na tela: '0'..'9' acrescenta (até 9 algarismos),
  // 'apagar' tira o último, 'limpar' zera. Qualquer outra coisa não muda nada.
  function aplicarTecla(valor, tecla) {
    const v = String(valor || '');
    if (tecla === 'apagar') return v.slice(0, -1);
    if (tecla === 'limpar') return '';
    if (/^\d$/.test(String(tecla))) return v.length >= MAX_DIGITOS ? v : v + tecla;
    return v;
  }

  // Número digitado → { ok: true, nota } | { ok: false, erro }.
  // Pontos, traços e espaços da DANFE ("000.012.345") são aceitos; zeros à
  // esquerda caem; letra não passa.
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

  // Dígito verificador da chave (módulo 11, pesos 2..9 da direita p/ esquerda).
  function dvChave(c43) {
    let t = 0, p = 2;
    for (let i = c43.length - 1; i >= 0; i--) { t += Number(c43[i]) * p; p = p === 9 ? 2 : p + 1; }
    const r = t % 11;
    return r < 2 ? 0 : 11 - r;
  }

  // Código de barras da DANFE (chave de acesso) → o que ela diz.
  //   { ok: true, chave, nota, cnpj, uf, aamm, serie }
  //   { ok: false, pareceChave: true, erro }   (40+ algarismos que não fecham)
  //   { ok: false, pareceChave: false }         (não é chave: número curto, etiqueta R…)
  // Chave: UF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) forma(1) código(8) DV(1).
  function lerChave(valor) {
    const txt = String(valor == null ? '' : valor).trim();
    if (!/^[\d\s.-]+$/.test(txt)) return { ok: false, pareceChave: false };
    const d = txt.replace(/\D/g, '');
    if (d.length < 40) return { ok: false, pareceChave: false };
    if (d.length !== 44) return { ok: false, pareceChave: true, erro: `o código tem ${d.length} algarismos e a chave da nota tem 44 — bipe de novo` };
    if (dvChave(d.slice(0, 43)) !== Number(d[43])) return { ok: false, pareceChave: true, erro: 'a chave da nota não confere (dígito verificador) — bipe de novo' };
    const modelo = d.slice(20, 22);
    if (modelo !== '55') return { ok: false, pareceChave: true, erro: `este código não é de NF-e (modelo ${modelo})` };
    const nota = d.slice(25, 34).replace(/^0+/, '');
    if (!nota) return { ok: false, pareceChave: true, erro: 'a chave não tem número de nota' };
    return { ok: true, chave: d, nota, cnpj: d.slice(6, 20), uf: d.slice(0, 2), aamm: d.slice(2, 6),
             serie: String(Number(d.slice(22, 25))) };
  }

  function formatarCnpj(c) {
    const d = String(c || '').replace(/\D/g, '');
    return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : d;
  }

  // Como a nota aparece na faixa da tela: 'NF 12.345' / 'SEM NOTA'.
  function rotulo(nota) {
    if (!nota) return '';
    if (nota === SEM_NOTA) return SEM_NOTA;
    return 'NF ' + String(nota).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }

  const api = { SEM_NOTA, MAX_DIGITOS, aplicarTecla, normalizar, dvChave, lerChave, formatarCnpj, rotulo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.EkoNota = api;
})(typeof window !== 'undefined' ? window : this);
