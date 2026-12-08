/* ══════════════════════════════════════════════════════════════════
   TELA RECARREGA SOZINHA QUANDO O MINI PC MUDA DE VERSÃO  (08/12/2026)
   ------------------------------------------------------------------
   Em 07/12 o "Encerrar + próximo turno" foi ao ar às 09:45 e ninguém usou:
   nas 3 viradas seguintes o coletor mandou o pedido da tela ANTIGA (sem
   `proximo`), porque a página ficou aberta desde antes da atualização.
   O HTML vem sem cache, mas só quando a página é carregada de novo.
   Gustavo 08/12: "1 e 2 ok" (tela recarrega sozinha).

   A tela guarda o commit que estava no ar quando abriu (GET /sistema/versao)
   e confere de tempos em tempos. Mudou → recarrega, mas SÓ com a tela
   parada: nenhuma janela aberta, nada sendo enviado e ninguém mexendo há
   OCIOSO_MIN_MS. Ocupada, tenta de novo na próxima volta.

   Na tela:  <script src="/versao-tela.js"></script>
             var v = vigiarVersaoTela({ ocupada: () => <true se tem trabalho no ar> })
             v.toque()   ← chamar quando chega trabalho que não é toque/tecla
                           (bipe do leitor entregue pelo app, sem keydown)
   No Node:  require('../public/versao-tela.js')  (testes/versao-tela.js)
   ══════════════════════════════════════════════════════════════════ */
(function (raiz) {
  'use strict';

  var INTERVALO_MS = 60000;      // mesma volta do "atualizar tudo" do coletor
  var OCIOSO_MIN_MS = 20000;     // ninguém tocou nem bipou nesse tempo

  // A decisão, sem relógio nem navegador.
  //  base: commit de quando a tela abriu · atual: commit no ar agora
  //  ocupada: a tela tem trabalho no ar · ociosoMs: tempo desde o último toque/tecla
  function deveRecarregar(base, atual, ocupada, ociosoMs, minOciosoMs) {
    if (!base || !atual || base === atual) return false;   // sem versão conhecida: nunca
    if (ocupada) return false;
    var min = (minOciosoMs == null) ? OCIOSO_MIN_MS : minOciosoMs;
    return !(ociosoMs < min);
  }

  // Liga a vigia. Tudo que toca o mundo entra por `o` (o teste troca):
  //  o.ocupada()        → true se não pode recarregar agora (sem ela: nunca recarrega)
  //  o.buscar()         → Promise do commit no ar (padrão: GET /sistema/versao)
  //  o.recarregar()     → padrão: location.reload()
  //  o.agora()          → padrão: performance.now() (relógio que não volta com acerto de hora)
  //  o.intervaloMs, o.minOciosoMs, o.janela (window), o.documento (document)
  // Devolve { conferir(): Promise<bool>, base(): commit, toque(), parar() }.
  function vigiarVersaoTela(o) {
    o = o || {};
    var janela = o.janela || (typeof window !== 'undefined' ? window : null);
    var documento = o.documento || (typeof document !== 'undefined' ? document : null);
    var agora = o.agora || function () {
      return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    };
    var buscar = o.buscar || function () {
      return fetch('/sistema/versao', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { return (d && d.commit) || null; });
    };
    var recarregar = o.recarregar || function () { janela.location.reload(); };
    var ocupada = o.ocupada || function () { return true; };   // tela que não disse: nunca
    var base = null, ultimoToque = agora(), emVoo = false, parada = false, recarregando = false;

    function toque() { ultimoToque = agora(); }
    if (documento && documento.addEventListener) {
      ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
        documento.addEventListener(ev, toque, true);
      });
    }

    function conferir() {
      if (parada || emVoo || recarregando) return Promise.resolve(false);
      emVoo = true;
      return Promise.resolve().then(buscar).then(function (atual) {
        emVoo = false;
        if (!base) { base = atual || null; return false; }   // 1ª leitura = versão desta tela
        var ocup = false;
        try { ocup = !!ocupada(); } catch (e) { ocup = true; }  // na dúvida, não recarrega
        if (!deveRecarregar(base, atual, ocup, agora() - ultimoToque, o.minOciosoMs)) return false;
        recarregando = true;
        recarregar();
        return true;
      }, function () { emVoo = false; return false; });        // rede fora: tenta na próxima
    }

    var timer = setInterval(conferir, o.intervaloMs || INTERVALO_MS);
    // Tela que acende (coletor tirado do bolso) confere na hora.
    if (documento && documento.addEventListener) {
      documento.addEventListener('visibilitychange', function () {
        if (!documento.hidden) conferir();
      });
    }
    conferir();
    return {
      conferir: conferir,
      base: function () { return base; },
      toque: toque,
      parar: function () { parada = true; clearInterval(timer); },
    };
  }

  var api = { deveRecarregar: deveRecarregar, vigiarVersaoTela: vigiarVersaoTela,
              INTERVALO_MS: INTERVALO_MS, OCIOSO_MIN_MS: OCIOSO_MIN_MS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else raiz.vigiarVersaoTela = vigiarVersaoTela;
})(this);
