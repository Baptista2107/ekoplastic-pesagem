# Refatoração da pesagem — rodada de 11/12/2026 (agente da área `pesagem`)

Ramo `refat/pesagem`, worktree `~/dev/wt/refat-pesagem`, base `origin/main` 33f2f9a.
Segue a fila de `docs/refatoracao/PLANO.md` (08/12); este arquivo não edita o PLANO
(várias sessões ao mesmo tempo): quem integrar leva o que for daqui para lá.
Regras desta rodada: só passos que preservam a saída; a tela não muda nem um pixel;
sem push, sem Mini PC; S7 descartado pelo Gustavo (11/12), não fazer.

## Alvo: 1 da fila — conta e trava de fardos do coletor

Mapa (antes de mexer):
- `public/retirada-bobinas.html` (1.566 linhas): constantes `KG_FARDO/PC_FARDO/KG_PC`,
  `txtPc`, `ehAD`, `txtMil`, `qtdBob`, `TRAVA_KG_MIN` + `travaFardos` (567-602) e o
  `perguntarFardos` (604-735), que monta a janela, calcula a parte em pacotes
  (`n*PC_FARDO+soltos-ini`, 4 vezes) e chama a trava 2 vezes (desenho e OK).
- `lib/bobinas.js`: `lerFardos`, `PACOTES_POR_FARDO`, `lerSoltos`, `lerParte`
  (mesma conta `fechados*5+soltos-inicio`), `txtQtd` (mesmo texto do `txtMil` da tela).
- Telas e servidor não dividiam código nenhum: a mesma regra em 2 lugares (D4 do PLANO).
- Testes que leem a tela por texto: `testes/turno-corte-hora.js` e
  `testes/versao-tela.js` (não tocam no trecho da conta). Navegador:
  `testes/navegador/bobina_ad_coletor.py` abre o `perguntarFardos`.

## Passos

| # | Commit | O quê | Prova | Tamanho |
|---|---|---|---|---|
| 1 | (este) | `test(fardos)`: `testes/fardos-conta.js`, 34 asserções do texto e da trava, rodando o código da TELA no Node (relógio parado) | 10 estragos numa cópia: 9 vermelhos; o 10º (`!(kgTotal>0)` → só `==null`) é equivalente (kg ≤ 0 nunca passa dos limites) | — |
