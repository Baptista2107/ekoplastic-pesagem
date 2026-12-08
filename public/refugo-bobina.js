/* ══════════════════════════════════════════════════════════════════
   REFUGO / SOBRA DE BOBINA NA TELA DE OUTRAS PESAGENS  (08/12/2026)
   ------------------------------------------------------------------
   A bobina que sai da sacoleira sem acabar volta ao estoque pela janela
   REFUGO: bipa a etiqueta antiga e pesa. Até 08/12 só a bobina da extrusão
   (E…). Desde então a bobina alta densidade (O…) volta igual (Gustavo:
   "normal igual as outras"), descontando o TUBETE em vez do eixo e com
   mínimo de 20 kg líquidos, como na pesagem dela.

   Aqui fica só a lógica da janela (o servidor confere tudo de novo):
     lerIdRefugo(txt)          → { id, ok }   "1234" vira E0001234; aceita E e O
     ehAD(b)                   → bobina alta densidade?
     taraDoRefugo(b)           → { kg, nome: 'eixo' | 'tubete' }
     liquidoRefugo(b, bruto)   → kg líquido (uma casa), nunca negativo
     podeRegistrar(b, liq)     → a AD precisa de 20 kg; a E, de mais que 0
     linhaBobina(b)            → texto da bobina lida (peso de origem, fardos/milheiros)

   Na tela:  <script src="/refugo-bobina.js"></script>  → window.RefugoBobina
   No Node:  require('../public/refugo-bobina.js')      (testes/sobra-ad.js)
   ══════════════════════════════════════════════════════════════════ */
(function (raiz) {
  'use strict';

  var MIN_AD_KG = 20;   // = OUTRAS_BOBINA_MIN_KG do servidor

  function lerIdRefugo(txt) {
    var id = String(txt == null ? '' : txt).trim().toUpperCase();
    if (/^\d+$/.test(id)) id = 'E' + id.padStart(7, '0');
    return { id: id, ok: /^[EO]\d+$/.test(id) };
  }

  function ehAD(b) {
    return !!b && (b.bobina_ad === true || /^O\d/.test(String(b.id || '')));
  }

  function taraDoRefugo(b) {
    return { kg: Number(b && b.tara_eixo) || 0, nome: ehAD(b) ? 'tubete' : 'eixo' };
  }

  function liquidoRefugo(b, bruto) {
    var liq = Math.max(0, (Number(bruto) || 0) - taraDoRefugo(b).kg);
    return Math.round(liq * 10) / 10;
  }

  function podeRegistrar(b, liq) {
    if (!b) return false;
    return ehAD(b) ? liq >= MIN_AD_KG : liq > 0;
  }

  function linhaBobina(b) {
    var ad = ehAD(b);
    var qtd = b.fardos == null ? '—' : b.fardos;
    return (ad ? 'Peso da bobina AD: ' : 'Peso na extrusão: ') + Number(b.peso || 0).toFixed(1) + ' kg'
      + ' · saiu da Sacoleira ' + (b.destino || '—')
      + ' · ' + qtd + (ad ? ' milheiro(s)' : ' fardo(s)');
  }

  var api = { MIN_AD_KG: MIN_AD_KG, lerIdRefugo: lerIdRefugo, ehAD: ehAD, taraDoRefugo: taraDoRefugo,
              liquidoRefugo: liquidoRefugo, podeRegistrar: podeRegistrar, linhaBobina: linhaBobina };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.RefugoBobina = api;
})(typeof window !== 'undefined' ? window : this);
