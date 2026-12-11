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
| 1 | 9c59cf9 | `test(fardos)`: `testes/fardos-conta.js`, 34 asserções do texto e da trava, rodando o código da TELA no Node (relógio parado) | 10 estragos numa cópia: 9 vermelhos; o 10º (`!(kgTotal>0)` → só `==null`) é equivalente (kg ≤ 0 nunca passa dos limites) | — |
| 2 | 92dfa1b | `public/fardos.js` (EkoFardos, formato do nota-fiscal.js): constantes, `txtPc`, `txtMil`, `travaFardos` saem da tela; a tela carrega `/fardos.js` e liga `travaFardos` ao `fmtKg` dela. O módulo já traz `lerFardos` e `pacotesDaParte` para o passo do servidor | `fardos-conta.js`: as 34 asserções de A/B iguais, só o carregador passou a rodar `fardos.js` antes do trecho da tela (como o navegador); +20 do módulo (C). Pixel: `pixels_fardos.py` (scratchpad) abre a janela em 14 situações × 360/390 com relógio parado — HTML da janela, toast e valor devolvido idênticos; PNGs dentro do ruído (antes×antes: até 28 px com 1 nível). Uma rodada teve `390_setup` com 37 px (transição do chip), a outra rodada bateu. `versao-tela.js` 32/32, `turno-corte-hora.js` 67/67 | retirada-bobinas.html 1.566 → 1.542 |
| 3 | 3b02a4d | `lib/bobinas.js` faz `require('../public/fardos.js')`: `lerFardos`, `PACOTES_POR_FARDO` e `PESO_FARDO_KG` vêm do módulo; `lerParte` usa `pacotesDaParte`; o texto de milheiros do `txtQtd` é o `txtMil` da tela. Exports de lib/bobinas.js iguais (rotas não mudam) | 19 arquivos de teste da área bobinas/coletor pelo `rodar-todos.js` (fardos-turno, soltos-cor-formato, bobina-ad-coletor, refugo-bobina, troca-formato, sobra-ad, proxima-*, sacoleira-p3*, turno-corte-hora, zerar-coletor…): 19 de 19 | lib/bobinas.js 831 → 826 |
| 4 | 91b76e5 | `perguntarFardos`: sai o modo `'troca'` (nenhum chamador desde 20/10, quando a troca com bobina nova passou para o ✓ Bobina finalizou) do título e do botão; a conta da parte `n*PC_FARDO+soltos-ini` (4×: desenho, OK, troca de formato, finalizar) vira `pacotesDaParte` do módulo | `fardos-conta.js` 54/54; pixel estendido a 18 situações × 360/390 (+ janela seguinte da troca de formato e do finalizar, E e AD) contra o commit do teste (9c59cf9): 64 PNGs dentro do ruído e HTML/toast/valor iguais, 2 rodadas; `testes/navegador/bobina_ad_coletor.py` OK; `versao-tela.js` 32/32, `turno-corte-hora.js` 67/67 | retirada-bobinas.html 1.542 → 1.543 |

Prova de pixel (fora do git, no scratchpad da sessão): `pixels_fardos.py` sobe o
server.js do repositório indicado com banco temporário, abre a tela no Chromium da
VPS com o relógio parado (`page.clock`) e chama `perguntarFardos` (e `trocarFormato`
/ `finalizar`) com bobinas montadas à mão; `comparar_pix.py` compara PNG a PNG.
O Chromium deixa até ~30 px com diferença de 1 nível entre duas rodadas do MESMO
código (sombras/transições); a régua é "≤ 1 nível em ≤ 60 px" + HTML da janela,
toast e valor devolvido idênticos.

## Tamanho antes → depois

- `public/retirada-bobinas.html`: 1.566 → 1.543 linhas (a conta e a trava saíram; a
  janela ficou com 1 conta só).
- `lib/bobinas.js`: 831 → 826.
- novo `public/fardos.js` (73) e `testes/fardos-conta.js` (54 asserções).

## Próximos passos (alvo 1 continua)

1. Separar ESTADO e DESENHO do `perguntarFardos` (~130 linhas): a leitura da janela
   (número válido, parte em pacotes, kg, trava) como função pura no `fardos.js`,
   usada pelo `pintar` e pelo OK. Cuidado: o `pintar` mostra kg para 1.000+ e o OK
   recusa (> 999); juntar os dois sem mudar o que aparece.
2. Os textos por modo (título, botão, rótulo do campo) numa tabela por modo.
3. S1 (trava no SERVIDOR) agora é só chamar `travaFardos` em `lerParte`/rotas — muda
   comportamento (recusa lançamento): só com "pode ativar".
4. Fora deste alvo, achados no caminho (duplicação, não bug):
   - `rotas/bobinas.js` ~983 (editar parte) e ~1140 (soltos_inicio do resumo) refazem a
     conta da parte de outro jeito (diferença de soltos / conta ao contrário); dá para
     escrever com `pacotesDaParte` + teste próprio (alvo 6).
   - `public/produto-acabado.html:499,544`: `KG_FARDO = 25` e `txtMil` próprios. O
     `txtMil` de lá não converte para número (`undefined` → "undefined milheiros"):
     trocar pelo do módulo NÃO é igual byte a byte em entrada ruim — anotar, não trocar
     sem teste.
   - `lib/config.js` `PA_KG_FARDO = 25` e `public/fardos.js` `KG_FARDO = 25`: o mesmo
     fardo do PA em dois lugares.

## Bugs / suspeitas achados nesta rodada

Nenhum bug novo confirmado. Observações:
- `travaFardos`: a guarda `!(kgTotal>0)` é redundante (kg ≤ 0 ou NaN nunca passa dos
  limites) — o estrago que a tira passa verde; não é buraco do teste.
- O texto do aviso usa o `fmtKg` da tela (`toLocaleString('pt-BR')`); levar a trava ao
  servidor (S1) precisa do mesmo formato no Node (o Node da VPS tem ICU completo; o do
  Mini PC não foi conferido).

## No ponto?

Não. Alvo 1 andou o passo 1 (módulo único da regra, tela + servidor) e o passo 2
(modo morto). Falta o passo 3 (estado × desenho do `perguntarFardos`), que é o que
deixa a janela com funções de uma frase. Commits desta rodada ainda sem revisor (o
integrador dispara).
