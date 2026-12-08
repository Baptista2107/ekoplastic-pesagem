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
     textoPerguntaSobra(d)     → textos da pergunta "É a sobra da O…?" quando a
                                 pesagem de bobina AD nova parece a sobra de uma
                                 que saiu da sacoleira (409 sobra_de, lib/sobra-ad.js)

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

  // Hora (e o dia, se não for hoje) no relógio da fábrica, não no do aparelho.
  function quandoSaiu(iso, agora) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var BR = { timeZone: 'America/Sao_Paulo' };
    var dia = function (x) { return x.toLocaleDateString('pt-BR', BR); };
    var hora = d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
    var hoje = dia(agora instanceof Date ? agora : new Date());
    return dia(d) === hoje ? 'às ' + hora : 'em ' + dia(d).slice(0, 5) + ' às ' + hora;
  }
  function kg(v) { return Number(v || 0).toFixed(1).replace('.', ',') + ' kg'; }

  // Pergunta da pesagem de bobina AD que parece sobra (409 sobra_de do
  // POST /etiquetas/outras — lib/sobra-ad.js). Texto puro: a tela escapa.
  // d = { sobra_de, peso, maquina, encerrada_em, peso_liquido }
  // Com mais de uma candidata (d.candidatas, revisor de 7938a2b) a pergunta
  // vira "de qual destas?" e cada O ganha um botão; com uma só, o "Sim" de
  // sempre. opcoes = [{ id, texto }] → um botão cada, que responde "é a sobra da id".
  function textoPerguntaSobra(d, agora) {
    var lista = Array.isArray(d.candidatas) && d.candidatas.length ? d.candidatas : [d];
    var q = quandoSaiu(d.encerrada_em, agora);
    var varias = lista.length > 1;
    return {
      titulo: '♻ Esta bobina pode ser uma sobra',
      pergunta: varias ? 'Esta bobina é a sobra de qual destas?'
        : 'É a sobra da ' + d.sobra_de + ' (' + kg(d.peso) + ', saiu da ' + (d.maquina || 'sacoleira') +
          (q ? ' ' + q : '') + ')?',
      detalhe: 'Na balança agora: ' + kg(d.peso_liquido) + ' líquidos. Se for a sobra, ela volta ao estoque com a ' +
        (varias ? 'etiqueta antiga dela' : 'etiqueta ' + d.sobra_de) + ' e não entra no pedido de compra.',
      sim: 'Sim, é a sobra',
      nao: 'Não, é bobina nova',
      opcoes: varias
        ? lista.map(function (c) {
            var qc = quandoSaiu(c.encerrada_em, agora);
            return { id: c.sobra_de, texto: c.sobra_de + ' · ' + (c.maquina || '—') + (qc ? ' · saiu ' + qc : '') +
                     ' · ' + kg(c.peso) + (c.aguardando ? ' · aguardando repesagem' : '') };
          })
        : [{ id: d.sobra_de, texto: 'Sim, é a sobra' }],
    };
  }

  // Corpo extra do "Não, é bobina nova": a pergunta que foi respondida (as O
  // mostradas e o bruto de então). O servidor confere (lib/sobra-ad.js).
  function perguntaRespondida(d) {
    var lista = Array.isArray(d.candidatas) && d.candidatas.length ? d.candidatas : [d];
    return { sobra_de: lista.map(function (c) { return c.sobra_de; }), peso_bruto: d.peso_bruto };
  }

  // "Não, é bobina nova" imprime com o peso que está na balança AGORA. Se
  // a bobina mexeu (ou a balança não está estável) desde a pergunta, o peso
  // não é mais o que o operador viu: pede para pesar de novo (revisor 08/12).
  // d.peso_bruto = o bruto que gerou a pergunta (409); bruto = o da balança agora.
  function pesoMudou(d, bruto, estavel) {
    if (!estavel) return true;
    var antes = Number(d && d.peso_bruto), agora = Number(bruto);
    if (!Number.isFinite(antes) || !Number.isFinite(agora)) return true;
    return Math.abs(agora - antes) > 0.05;
  }

  var api = { MIN_AD_KG: MIN_AD_KG, lerIdRefugo: lerIdRefugo, ehAD: ehAD, taraDoRefugo: taraDoRefugo,
              liquidoRefugo: liquidoRefugo, podeRegistrar: podeRegistrar, linhaBobina: linhaBobina,
              quandoSaiu: quandoSaiu, textoPerguntaSobra: textoPerguntaSobra, pesoMudou: pesoMudou,
              perguntaRespondida: perguntaRespondida };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.RefugoBobina = api;
})(typeof window !== 'undefined' ? window : this);
