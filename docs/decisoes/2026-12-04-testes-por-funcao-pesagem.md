# Push da pesagem roda só os testes da área mexida (por função)

**Data:** 04/12/2026 · **Pedido:** Gustavo · **Ramo:** `testes-por-funcao`, no main desde 04/12 17:32 (`eda1483`). O Mini PC não foi atualizado: a mudança é só de testes e vai junto no próximo envio normal

## O pedido

> "modulariza isso aqui pq não tem pq rodar tudo pra uma alteração simples,
> somente por bloco"

E a regra de 03/12: testes modulares por módulo, sem diminuir a qualidade. Na
dúvida, roda tudo.

## Como estava

O pre-push rodava a suíte inteira (60 arquivos, 48 sobem o `server.js` real)
em todo push, 10 a 15 min, com teto de 15 min. A única exceção era a marca de
"já aprovado": a mesma árvore que já tinha passado nas últimas 24 h.

## O que mudou

O modelo é o do bling-claude (`tools/mapa_testes.py`, decisão de 18/11),
adaptado ao Node.

1. **Mapa medido.** Quando a suíte inteira roda no pre-push, cada arquivo de
   teste roda com a cobertura do V8 ligada (`NODE_V8_COVERAGE`) e com o
   medidor `testes/_mapa-registro.js` carregado em todo processo node do
   teste, o `server.js` incluído. O mapa guarda:
   - as funções que cada teste executou, por arquivo;
   - os arquivos .js que cada teste carregou;
   - os arquivos do repositório que cada teste abriu, consultou ou tentou abrir
     (páginas `public/*`, json, .bat), as pastas que listou ou copiou;
   - os arquivos citados no texto do próprio teste e que o teste não carregou
     como código.

   Se a suíte inteira passar, o mapa é gravado em
   `.git/eko-mapa-testes/<commit>.json`. Fica fora da árvore e só os 5 mais
   novos são guardados.
2. **Escolha** (`node tools/mapa-testes.js escolher`). O diff vai do commit do
   mapa até o commit que sobe:
   - trecho dentro de função: roda quem executou a função mais interna que o
     contém, na versão do mapa;
   - topo do módulo, função que nenhum teste executou, ou trecho que o V8 não
     viu: roda todo teste que carregou o arquivo;
   - arquivo aberto ou citado: roda quem abriu ou citou;
   - teste mudado: roda ele mesmo e quem abre ou cita o arquivo dele;
   - quem lista ou copia a pasta do arquivo entra junto, mas isso sozinho
     não conta como "usou" (ver a revisão, item 3);
   - documentação, imagem, `testes/navegador/*.py`, `android/`: se nenhum
     teste abre esses arquivos, não roda nada.
3. **Volta a suíte inteira** quando:
   - não há mapa;
   - o mapa tem mais de 24 h, ou foi medido com outra versão do node;
   - o commit do mapa não está no histórico do push;
   - mudou infraestrutura: `testes/rodar-todos.js`, `testes/_*.js`,
     `tools/hooks/*`, `tools/mapa-testes.js`, `package*.json`,
     `node_modules/`, `testes/dados/`, `.gitignore`. Desde o que o remoto já
     tem, quem confere é o próprio hook em bash, antes de perguntar a marca
     de "já aprovado" e a escolha ao código do commit; sem base para
     comparar, também roda tudo;
   - um .js mudou e não deu para ler os trechos do diff;
   - mudou arquivo que nenhum teste usou (pode ser novo);
   - código mudou e não sobrou nenhum teste que o use;
   - a área passa de 60% dos arquivos de teste.

   Teste com medição incompleta, ou seja, processo que morreu sem gravar a
   cobertura, entra sempre que houver área.
4. **Hook.** O pre-push escreve uma linha: `[pre-push] testes da ÁREA: N de M
   (motivo; mapa de <commit> desde <base>; ~tempo)` ou `[pre-push] suíte
   INTEIRA (motivo)`. A área roda com o mesmo teto e a mesma prioridade baixa
   de antes. A rodada da área não grava a marca de "já aprovado", porque a
   marca quer dizer suíte inteira. A suíte inteira verde refaz o mapa. Commit
   sem `tools/mapa-testes.js` roda a suíte inteira, como antes.
5. **Conferência.** A rodada da área também é medida. Cada trecho escolhido
   por função tem de cair, na versão nova, dentro de uma função que os testes
   escolhidos executaram. Se não cair (o trecho virou topo de módulo, ou a
   função deixou de ser chamada), o `rodar-todos` sai com 3 e o hook roda a
   suíte inteira, numa pasta temporária nova do commit.

## Decisões e por quê

- **O diff começa no commit do mapa, não no que o remoto já tem.** Exemplo: o
  push 1 faz G chamar F e roda quem executa G. Depois o push 2 mexe só em F.
  Se o diff fosse do remoto, quem executa G ficaria de fora, porque o mapa
  ainda não sabe que G chama F. Contando desde o mapa, a mudança em G continua
  no diff e quem executa G roda. É o mesmo buraco que o bling fechou em 18/11.
  Custo: a área cresce até a próxima suíte inteira. O limite de 60% e o prazo
  de 24 h seguram o tamanho, porque mandam a suíte inteira, e a suíte
  inteira refaz o mapa. O sha remoto (ou o merge-base com o origin/main, em
  ramo novo) só aparece na mensagem.
- **SIGKILL.** 20 testes derrubam o servidor com `kill('SIGKILL')` para
  simular queda, e o V8 não grava cobertura de processo morto assim. O
  medidor troca o `kill` só dentro dos processos medidos: antes do SIGKILL,
  pede SIGUSR2 ao filho medido, o filho grava a cobertura
  (`v8.takeCoverage`) e avisa, e só então o SIGKILL sai. O filho continua
  morrendo de SIGKILL, sem fechar o banco, como antes, só uns ms depois.
- **SIGTERM/SIGINT não foram tocados.** O `server.js` já sai com
  `process.exit` no SIGTERM, e a cobertura sai junto. Pôr um ouvinte de sinal
  em processo que não tem mudaria como ele morre: com ouvinte, o processo
  preso num `spawnSync` deixa de morrer na hora. Processo que morre sem
  cobertura é visto: tem `vivo-<pid>` sem `coverage-<pid>-*.json`. O teste
  fica "incompleto" e roda sempre.
- **A leitura que o `require` faz do .js não conta como "abriu".** Se
  contasse, todo teste que carrega um módulo pegaria qualquer mudança nele e a
  escolha por função não serviria para nada. O .js carregado é descrito pela
  cobertura, função por função. Leitura do .js como texto (o `commit-atual.js`
  procura `commitAtual(` no código) conta como arquivo inteiro.
- **Citação no texto do teste** só vale para o que o teste não carregou como
  código: páginas, .bat, script rodado por outro programa.
- **`piso-testes.js` é um teste como os outros.** Sobe o servidor e é
  escolhido pela cobertura. Não é meta-teste: não conta testes nem lê os
  outros. Continua o primeiro da fila quando está na área.
- **Auxiliares `testes/_*.js` são infraestrutura** (suíte inteira), como foi
  pedido, inclusive `_pdf-falso.js` e `_snapshot-resumo.js`. Quase não mudam,
  e não compensa o risco.
- **Arquivo que nenhum teste usou → suíte inteira**, exceto documentação,
  imagem, `testes/navegador/` (os testes em Python não rodam no
  `rodar-todos`) e `android/`. Um `.bat`, `.ps1` ou html que nenhum teste abre
  manda a suíte inteira: é raro e é o lado seguro.

## Medido (04/12/2026, à tarde, VPS com produção rodando, nice 19)

O mapa foi medido em `3292640`, o commit anterior aos 5 últimos do main, numa
cópia exportada desse commit com a infraestrutura nova por cima.

- **Suíte inteira com o medidor: 456 s. Sem o medidor, na mesma pasta: 426 s
  (+7%).** Com o teto de 900 s do hook, sobra folga. O "10-15 min" de antes
  era a suíte com a máquina carregada.
- **O medidor não mudou nenhum resultado.** Os 59 arquivos de teste tiveram o
  mesmo código de saída e o mesmo número de ✓ e ✗ com e sem ele. O
  `mapa-bags.js` falhou 1 verificação nas duas rodadas, e só porque a pasta
  exportada não tem `.git` (a versão do servidor sai `null`). No worktree
  passa 36/36.
- **Nenhum teste ficou com medição incompleta**, inclusive os 20 que derrubam
  o servidor com SIGKILL.
- O mapa tem 155 KB.

Simulação dos 5 commits mais recentes do main
(`node tools/mapa-testes.js simular`). "Sozinho" quer dizer o push do commit
logo depois de um mapa feito no commit pai. "Em sequência" quer dizer os 5
pushes um depois do outro, sem suíte inteira no meio:

| commit | o que mudou | sozinho | em sequência |
|---|---|---|---|
| 6c71f85 | html da nota + teste de navegador (py) + doc | ÁREA 5 de 58, 41 s | 5 de 58 |
| 747a840 | html da nota + `pin-por-frame.js` | ÁREA 5 de 58, 41 s | 5 de 58 |
| 3c0e58d | só documentação | ÁREA 0 de 58, 0 s | 5 de 58 |
| ef1b753 | função nova e export em `lib/bobinas.js`, import em `rotas/bobinas.js` | suíte INTEIRA (45 de 58 > 60%) | suíte INTEIRA |
| 0ca794f | 2 linhas dentro do roteador `rotasBobinas` + html + teste | ÁREA 20 de 58, 127 s | (depois da inteira do ef1b753: 20 de 58) |

Os tempos são da rodada sem medidor. A rodada da área é medida (para a
conferência) e leva uns 10-20% a mais: 69 s e 150 s.

Em resumo: dos 5 pushes, 4 deixam de rodar a suíte inteira (6 min) e passam a
rodar 0 s, 41 s, 41 s e cerca de 2 min. O ef1b753 continua na suíte inteira.

Na simulação, os commits que mudaram um arquivo que já tinha mudado desde o
mapa têm as linhas traduzidas pelo diff mapa → pai. Linha que caiu num trecho
mudado vira o trecho inteiro, que é o lado seguro. O hook não usa essa
tradução: compara sempre com o commit do mapa.

Provas em `testes/testes-por-funcao.js` (58 verificações): escolha montada à
mão, conferência e um repositório de mentira com o hook, o `rodar-todos`, o
medidor e o mapa de verdade (filho node morto com SIGKILL incluído). As 9
mutações numa cópia deixaram o teste vermelho: função ignorada, sem a regra
de infraestrutura, sem o limite de 60%, sem o prazo de 7 dias, sem pedir
cobertura antes do SIGKILL, leitura do `require` contada como "abriu", html
que ninguém abriu passando sem teste, rodada parcial gravando a marca,
conferência sempre aprovando. O `aprovados-por-arvore.js`, que copia o hook
real para um repositório de mentira, continua 35/35 com o hook novo.

## Medido depois do main (04/12/2026, 17h30)

- Push do main (`0ca794f..eda1483`): suíte inteira, porque a infraestrutura
  mudou. 59 de 59 verdes, mapa refeito no `eda1483`, cerca de 6 min e meio de
  push. O mapa tem 155 KB, node v22.23.4, nenhum teste com medição
  incompleta; a soma dos tempos medidos dá 351 s.
- Simulação com esse mapa (`node tools/mapa-testes.js simular --mapa
  <eda1483>.json --topo <c> --desde <c>~1`), cada um dos 10 últimos commits do
  main antes da mudança como se fosse o push logo depois de um mapa:

| commit | o que mudou | escolha |
|---|---|---|
| 8c45e5a | nota fiscal no recebimento | suíte INTEIRA (51 de 58) |
| 6124cab | tela da nota lê a DANFE | suíte INTEIRA (51 de 58) |
| 0c7a46e | revisão do ad181c6 | suíte INTEIRA (44 de 58) |
| 3570673 | `garantirSessao` (pin-por-frame) | ÁREA 5 de 58, ~41 s |
| 3292640 | revisão do f594511 | ÁREA 5 de 58, ~41 s |
| 6c71f85 | troca de pessoa, sessão vazia | ÁREA 5 de 58, ~41 s |
| 747a840 | impressão em voo | ÁREA 5 de 58, ~41 s |
| 3c0e58d | só documentação | ÁREA 0 de 58, 0 s |
| ef1b753 | função nova em `lib/bobinas.js` | suíte INTEIRA (45 de 58) |
| 0ca794f | botão do fim de turno da AD | ÁREA 20 de 58, ~100 s |

  Dos 10 pushes, 6 deixam a suíte inteira (~6 min pela soma do
  mapa) e rodam de 0 a 100 s. Os 4 que continuam na suíte inteira passam de
  60% dos testes; são os que mexem no topo de `lib/bobinas.js` ou nas rotas
  que quase todo teste carrega (ver as duas opções em "risco que fica").
  Os tempos são os do mapa, que foi medido com o medidor ligado.

## Revisão (04/12/2026, fim da tarde)

Quatro revisores leram o ramo: dois no c73fbf9 e um em cada commit de conserto.
Cada achado foi conferido no código antes de mexer. Os consertos têm teste que
ficou vermelho sem eles; o `testes-por-funcao.js` foi de 58 para 76
verificações e o `aprovados-por-arvore.js` segue 35/35.

Consertado no d0f9d49:

1. **Suíte inteira pedida pela conferência rodava na pasta já usada.** A
   rodada da área deixa `cert/` e `backups/` (ignorados) na pasta temporária.
   Com eles, a suíte inteira verde não gravava o mapa nem a marca, e cada push
   seguinte repetia área mais suíte inteira. Reproduzido rodando um teste numa
   pasta nova. Agora o hook recria a pasta do commit antes.
2. **O mapa não conferia a versão do node.** A marca de aprovado confere. Agora
   mapa de outro node manda a suíte inteira.
3. **Arquivo novo numa pasta que algum teste só lista ou copia passava como
   usado** e rodava só esse teste. No mapa real, `lib/` e `rotas/` são listadas
   só pelo `commit-atual.js`. O carregador do node resolve módulo e lê
   `package.json` sem passar pelo `fs` que o medidor vigia, então um
   `rotas/package.json` com `"type": "module"`, ou um `lib/x` sem extensão
   (que passa na frente do `lib/x.js` no `require`), quebraria o servidor nos
   48 testes que o sobem e o push passaria. Agora listar ou copiar só
   acrescenta testes; arquivo novo sem uso direto vai para a suíte inteira.
4. **Cobertura gravada pela metade contava como completa.** Se o teste sai sem
   esperar o servidor, o arquivo do servidor pode estar sendo escrito na hora
   da leitura. Agora o pid com JSON ilegível vira "incompleto" e o teste roda
   sempre (no eda1483, também quando o mesmo pid tem outro arquivo bom).
5. **`git diff` sem `--no-color`.** Com `color.ui=always`, nenhum trecho era
   lido e o `server.js` mudado rodaria só o teste que o abre como texto. O
   repositório de mentira do teste agora usa `color.ui=always`.
6. **Prazo do mapa de 7 dias para 24 h**, o mesmo da marca: teste que depende
   de data ou hora volta a rodar ao menos uma vez por dia.
7. **O código que escolhe vem do commit que sobe.** Se o push mexe na
   infraestrutura dos testes desde o que o remoto já tem, o próprio bash
   manda a suíte inteira. No eda1483 a marca de "já aprovado" também passou a
   ficar atrás dessa trava: antes, um `_aprovados.js` com a chave errada podia
   subir sem teste nenhum (furo que existia desde 16/11). Custo: o push que
   leva mudança de infraestrutura ao main roda a suíte inteira mesmo com a
   árvore já aprovada no ramo.
8. Menores: teste mudado roda também quem cita o arquivo dele; ouvinte do
   SIGUSR2 antes do `vivo-<pid>`; mensagem de recusa diz quando foi o teto
   (rc 124) ou teste inexistente (rc 2); o cabeçalho do hook diz que área mais
   suíte inteira pode chegar a 30 min.

Ficou como estava, sem bloquear:

- `--desde` e `--base` continuam no módulo: servem ao `simular` e à mensagem.
- Pastas `eko_mapa_*` em /tmp ficam para trás quando o processo morre no teto.
- O medidor sobrescreve o `NODE_OPTIONS` que um teste passar ao filho. Hoje
  nenhum teste passa.
- O medidor fica sempre ligado no portão: o SIGUSR2 dá alguns ms ao servidor
  antes do SIGKILL. Medido igual uma vez (59 arquivos, mesmo resultado).
- Argumento de programa não-node que aponta para dentro do repositório não é
  anotado como "abriu". A rede continua sendo a citação no texto do teste.
- Revisor do eda1483, sem bloqueante, só custo ou mensagem:
  - push de duas refs com o mesmo commit e infraestrutura mudada (por
    exemplo `git push origin HEAD:main HEAD`) roda a suíte inteira duas
    vezes. Conserto barato: o bash lembrar os commits que já passaram nesta
    mesma execução do hook;
  - commit sem `tools/mapa-testes.js` e com infraestrutura mudada roda a suíte
    inteira sem dizer o motivo;
  - pid com cobertura ilegível e sem `vivo-` (processo que não carregou o
    medidor) passa calado, como antes;
  - o push que leva infraestrutura ao main poderia perguntar a marca ao
    `_aprovados.js` da base, que já é confiável, em vez de não perguntar.

## O que não foi medido / risco que fica

- **Função nova ou export no topo do módulo manda todo mundo que carrega o
  arquivo.** É a regra pedida, e foi ela que deixou o ef1b753 na suíte
  inteira: `lib/bobinas.js` e `rotas/bobinas.js` são carregados por 44-45 dos
  58 testes. Duas opções, não feitas, ficam para o Gustavo decidir:
  1. função nova declarada no topo (`function x() {…}`) e nome novo na lista
     do `module.exports` ou no `const {…} = require` não contariam como topo.
     Quem chama a função nova também mudou e é escolhido. Erro na carga do
     módulo derruba qualquer teste escolhido que carregue o arquivo. O risco
     que sobra é uma declaração repetida com o mesmo nome;
  2. escolher por **bloco** dentro das funções gigantes. O `rotasBobinas` tem
     1.076 linhas e é uma função só: mexer num `if (pathname === …)` roda os 18
     testes que passam pelo roteador, não só os da rota. A cobertura do V8 já
     traz os blocos. Cuidado: `var` ou `function` novos dentro de um bloco
     valem para a função inteira.
- **A área acumula desde o mapa.** Pushes seguidos sem suíte inteira somam as
  mudanças (na tabela, o 3c0e58d em sequência roda os 5 dos commits
  anteriores). Quem segura são os 60% e as 24 h.
- **Ligação que só aparece em outro processo e por outro caminho:** teste que
  depende de um arquivo gerado por outro teste, ou de cache em disco fora da
  pasta temporária. Cada arquivo de teste tem banco e logs próprios, mas
  `cert/` e `backups/` ficam na raiz e são divididos: o mapa depende da
  ordem dos testes. Caso visto pelo revisor: o filtro de `lib/materiais.js`
  perto da linha 445 só aparece como executado pelo `piso-testes.js`, o
  primeiro da fila. Hoje não faz mal, porque os outros só usam `existsSync`.
- **Programa que não é node lendo arquivo do repositório** (git, bash,
  powershell, python): o medidor anota o programa (campo `programas` do mapa)
  mas não o que ele leu. A rede é a citação do arquivo no texto do teste. Hoje
  os programas chamados pela suíte são só git (repositórios temporários),
  ionice e powershell.exe (que não existe na VPS: a impressão fica simulada).
  O Chrome só aparece nos testes em Python, que estão fora do `rodar-todos`.
  O único "copiou a pasta" é o `commit-atual.js` (copia `lib/`): qualquer
  mudança em `lib/` o escolhe.
- **Arquivo novo vai para a suíte inteira**, a não ser documentação e imagem,
  mesmo um `lib/x.js` que chega junto com quem o requer. Pelo revisor, uns 10
  dos últimos 50 commits do main criaram arquivo em `lib/`, `rotas/` ou
  `public/`. Melhoria possível: a conferência provar que o .js novo foi
  carregado e executado pelos testes da área.
- **O 1º push com o hook novo roda a suíte inteira** (ainda não há mapa) e,
  verde, grava o primeiro mapa.
- A conferência só olha trechos escolhidos por função. Trecho que foi para o
  arquivo inteiro já roda todos os que carregam o arquivo.
- O medidor e a escolha não rodam no Mini PC (Windows): `RODAR-TESTES.bat` e
  `ENVIAR-ATUALIZACAO.bat` seguem com a suíte inteira, sem medidor.

## Revisto em 2026-12-07: opção A ligada (declaração nova no topo)

**Decisão do Gustavo (07/12):** "segue com A então, mas B parece mais completo,
tô errado?" Ele não estava errado: a B é mais fina, porque acerta até dentro
das funções gigantes. Mas dá mais trabalho e tem a pegadinha do `var`/`function`
dentro de bloco, que vale para a função inteira. Combinado: primeiro a A, medir,
e partir para a B só se o push continuar lento.

**O que a A faz** (`tools/mapa-testes.js`, `funcaoNova`/`listaNova`/`linhasDeCodigo`).
Um pedaço do diff que está inteiro no topo do módulo e só DECLARA nome novo não
manda mais "todos os que carregam o arquivo". Quem passou a chamar o nome novo
também mudou e é escolhido pela própria mudança. Conta como declaração nova:
- função nova inserida no topo, com `function nome(` na coluna 0. Tem de ser
  inserção pura: o diff não pode trocar nenhuma linha velha;
- nome acrescentado na lista do `module.exports = { a, b }` ou do
  `const { a, b } = require('x')`, em uma ou várias linhas.

**As travas** (cada uma tem teste que fica vermelho sem ela; 5 mutações conferidas):
- Nome novo que já aparece no arquivo volta a ser topo, como antes. Isso cobre a
  declaração repetida (a última vence e muda quem chamava a antiga) e a sombra
  de um nome que já era usado. Vale para todo pedaço, inclusive o pedaço misto
  em que o git junta "linha mexida de f" com "função nova logo abaixo". Esse
  caso apareceu no teste de ponta a ponta com o V8 de verdade.
- Na lista, o comando inteiro, velho e novo, tem de ser só
  `module.exports = {…}` ou `const {…} = require(…)`, com o mesmo módulo, só
  com nomes, sem nenhum tirado. Array, objeto com valor, comentário ou troca de
  módulo voltam a ser topo.
- Função nova vai para a conferência: depois da rodada, cada linha de código do
  trecho novo tem de estar dentro de uma função que a rodada executou. Uma
  constante ou uma chamada no topo junto da função, ou uma função que ninguém
  chamou, levam à suíte inteira.
- Se só houver declaração nova, sem mudança em quem a usa, roda a suíte inteira.
- A conferência agora pula linha em branco e linha só de comentário em todos
  os trechos, porque elas não têm comportamento. Antes, o comentário acima de
  uma função nova, dentro de um pedaço misto, pedia a suíte inteira à toa.

**O que fica de fora da A:** função nova como `const x = () => {}` (a linha
`const x =` está fora da função), `async function` (o V8 pode começar a função
no `function`; se começar, a conferência manda a suíte inteira, o que é o lado
seguro), `class`, e exportar um nome que já existia no arquivo (tornar pública
uma função que era privada). Tudo isso continua como topo.

**Medido (07/12):** o ef1b753 (função nova `txtQtd` e export em `lib/bobinas.js`,
import em `rotas/bobinas.js`), com um mapa feito no commit pai por uma suíte
medida numa cópia à parte, e `simular`:
- regra antiga: suíte INTEIRA (a área pegava 45 de 58 > 60%), ~253 s de teste;
- regra nova: ÁREA 20 de 58, ~83 s. Motivos: `txtQtd` como função nova e
  nome novo nas duas listas, mais o trecho de `rotas/bobinas.js:25` e o html.
O que sobra dos 20 é a linha 25 do roteador `rotasBobinas` (1.076 linhas, uma
função só): é o caso que a opção B resolveria. Ainda não pedida.
