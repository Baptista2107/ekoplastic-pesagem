// ════════════════════════════════════════════════════════════════════
//  FARDOS DO CORTE — a conta e a trava, sem tela (11/12/2026)
//  Fardo = 5 pacotes de 5 kg (25 kg). A bobina alta densidade conta
//  milheiros (pacote de 1.000 sacolas), não fardos.
//  Este arquivo é o ÚNICO lugar da regra: a tela do coletor
//  (retirada-bobinas.html) usa window.EkoFardos e o servidor faz require
//  dele (lib/bobinas.js). Testes no Node em testes/fardos-conta.js.
//  Roda no Chrome do TC60: sem "..." em objeto.
// ════════════════════════════════════════════════════════════════════
(function (raiz) {
  const PACOTES_POR_FARDO = 5;
  const KG_FARDO = 25;
  const KG_PACOTE = KG_FARDO / PACOTES_POR_FARDO;

  // Fardos (ou milheiros) informados pelo operador: inteiro de 0 a 999, senão null.
  function lerFardos(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return (Number.isInteger(n) && n >= 0 && n <= 999) ? n : null;
  }

  // Produção de uma parte da bobina, em pacotes (30/09/2026, Gustavo):
  // fechados × 5 + soltos agora − soltos no início (os que a parte anterior
  // da mesma máquina deixou no fardo aberto). Negativo = não fecha a conta.
  function pacotesDaParte(fechados, soltos, inicio) {
    return fechados * PACOTES_POR_FARDO + soltos - inicio;
  }

  // Pacotes → "17 fardos +2 pc" (texto da tela).
  function txtPc(p) {
    const f = Math.floor(p / PACOTES_POR_FARDO), s = p % PACOTES_POR_FARDO;
    return f + ' fardo' + (f === 1 ? '' : 's') + (s ? (' +' + s + ' pc') : '');
  }

  // Milheiros da bobina AD → "4 milheiros".
  function txtMil(n) { n = Number(n) || 0; return n + ' milheiro' + (n === 1 ? '' : 's'); }

  // TRAVA DOS FARDOS (12/10/2026, Fred). E0001856/E0001931/E0001908 na P1: a
  // mesma contagem de 13 fardos lançada em bobinas diferentes — inclusive na
  // troca de formato 1-3 min depois de montar — e "corrigida" para cima; a
  // bobina chegou a 158% do peso. Nenhuma bobina real passou de ~95%. Barra:
  //  · fardos (kg) acima do PESO da bobina — saco não pesa mais que o filme;
  //  · mais kg do que a sacoleira consegue fazer desde que a bobina foi
  //    montada (TRAVA_KG_MIN, ~2x o ritmo normal de ~400 kg/h, + 1 fardo).
  // Devolve o texto do motivo, ou null se passa.
  const TRAVA_KG_MIN = 15;
  // kgTempo: o que entra na conta do tempo — na correção, só a parte corrigida
  // (as outras partes podem ser DEPOIS dela); nos outros modos, o total.
  // fmtKg: o formato de kg de quem mostra o texto; agora: ms (padrão: o relógio).
  function travaFardos(bob, kgTotal, kgTempo, fmtKg, agora) {
    if (kgTotal == null || !(kgTotal > 0)) return null;
    if (kgTempo == null) kgTempo = kgTotal;
    const peso = Number(bob.peso) || 0;
    if (peso > 0 && kgTotal > peso)
      return fmtKg(kgTotal) + ' de fardos para uma bobina de ' + fmtKg(peso) + ' — mais do que ela pesa. ' +
        'Lance só os fardos DESTA bobina, neste trecho (não o total do turno nem o do palete).';
    const ini = Date.parse(bob.baixa_em || ''),
          fimT = bob.parte_ate ? Date.parse(bob.parte_ate) : (agora == null ? Date.now() : agora);
    if (Number.isFinite(ini) && Number.isFinite(fimT)) {
      const min = Math.max(0, (fimT - ini) / 60000);
      const max = min * TRAVA_KG_MIN + KG_FARDO;
      if (kgTempo > max)
        return fmtKg(kgTempo) + ' de fardos em ' + Math.round(min) + ' min de bobina montada — a sacoleira não faz isso ' +
          '(no máximo ~' + fmtKg(max) + '). Os fardos da bobina ANTERIOR vão na troca dela, não nesta.';
    }
    return null;
  }

  const api = { PACOTES_POR_FARDO, KG_FARDO, KG_PACOTE, TRAVA_KG_MIN,
                lerFardos, pacotesDaParte, txtPc, txtMil, travaFardos };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.EkoFardos = api;
})(typeof window !== 'undefined' ? window : this);
