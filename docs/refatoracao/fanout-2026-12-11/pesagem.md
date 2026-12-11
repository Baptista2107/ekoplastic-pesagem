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
| 2 | (este) | `public/fardos.js` (EkoFardos, formato do nota-fiscal.js): constantes, `txtPc`, `txtMil`, `travaFardos` saem da tela; a tela carrega `/fardos.js` e liga `travaFardos` ao `fmtKg` dela. O módulo já traz `lerFardos` e `pacotesDaParte` para o passo do servidor | `fardos-conta.js`: as 34 asserções de A/B iguais, só o carregador passou a rodar `fardos.js` antes do trecho da tela (como o navegador); +20 do módulo (C). Pixel: `pixels_fardos.py` (scratchpad) abre a janela em 14 situações × 360/390 com relógio parado — HTML da janela, toast e valor devolvido idênticos; PNGs dentro do ruído (antes×antes: até 28 px com 1 nível). Uma rodada teve `390_setup` com 37 px (transição do chip), a outra rodada bateu. `versao-tela.js` 32/32, `turno-corte-hora.js` 67/67 | retirada-bobinas.html 1.566 → 1.542 |
| 3 | (este) | `lib/bobinas.js` faz `require('../public/fardos.js')`: `lerFardos`, `PACOTES_POR_FARDO` e `PESO_FARDO_KG` vêm do módulo; `lerParte` usa `pacotesDaParte`; o texto de milheiros do `txtQtd` é o `txtMil` da tela. Exports de lib/bobinas.js iguais (rotas não mudam) | 19 arquivos de teste da área bobinas/coletor pelo `rodar-todos.js` (fardos-turno, soltos-cor-formato, bobina-ad-coletor, refugo-bobina, troca-formato, sobra-ad, proxima-*, sacoleira-p3*, turno-corte-hora, zerar-coletor…): 19 de 19 | lib/bobinas.js 831 → 826 |
| 4 | (este) | `perguntarFardos`: sai o modo `'troca'` (nenhum chamador desde 20/10, quando a troca com bobina nova passou para o ✓ Bobina finalizou) do título e do botão; a conta da parte `n*PC_FARDO+soltos-ini` (4×: desenho, OK, troca de formato, finalizar) vira `pacotesDaParte` do módulo | `fardos-conta.js` 54/54; pixel estendido a 18 situações × 360/390 (+ janela seguinte da troca de formato e do finalizar, E e AD) contra o commit do teste (9c59cf9): 64 PNGs dentro do ruído e HTML/toast/valor iguais, 2 rodadas; `testes/navegador/bobina_ad_coletor.py` OK; `versao-tela.js` 32/32, `turno-corte-hora.js` 67/67 | retirada-bobinas.html 1.542 → 1.543 |
