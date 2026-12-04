# Push da pesagem roda só os testes da área mexida (por função)

**Data:** 04/12/2026 · **Pedido:** Gustavo · **Ramo:** `testes-por-funcao` (não está no main)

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
   - teste mudado: roda ele mesmo;
   - documentação, imagem, `testes/navegador/*.py`, `android/`: se nenhum
     teste abre esses arquivos, não roda nada.
3. **Volta a suíte inteira** quando:
   - não há mapa;
   - o mapa tem mais de 7 dias;
   - o commit do mapa não está no histórico do push;
   - mudou infraestrutura: `testes/rodar-todos.js`, `testes/_*.js`,
     `tools/hooks/*`, `tools/mapa-testes.js`, `package*.json`,
     `node_modules/`, `testes/dados/`, `.gitignore`;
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
   suíte inteira.

## Decisões e por quê

- **O diff começa no commit do mapa, não no que o remoto já tem.** Exemplo: o
  push 1 faz G chamar F e roda quem executa G. Depois o push 2 mexe só em F.
  Se o diff fosse do remoto, quem executa G ficaria de fora, porque o mapa
  ainda não sabe que G chama F. Contando desde o mapa, a mudança em G continua
  no diff e quem executa G roda. É o mesmo buraco que o bling fechou em 18/11.
  Custo: a área cresce até a próxima suíte inteira. O limite de 60% e o prazo
  de 7 dias seguram o tamanho, porque mandam a suíte inteira, e a suíte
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
  anteriores). Quem segura são os 60% e os 7 dias.
- **Ligação que só aparece em outro processo e por outro caminho:** teste que
  depende de um arquivo gerado por outro teste, ou de cache em disco fora da
  pasta temporária. Não vi caso hoje: cada arquivo de teste tem banco e logs
  próprios.
- **Programa que não é node lendo arquivo do repositório** (git, bash,
  powershell, python): o medidor anota o programa (campo `programas` do mapa)
  mas não o que ele leu. A rede é a citação do arquivo no texto do teste. Hoje
  os programas chamados pela suíte são só git (repositórios temporários),
  ionice e powershell.exe (que não existe na VPS: a impressão fica simulada).
  O Chrome só aparece nos testes em Python, que estão fora do `rodar-todos`.
  O único "copiou a pasta" é o `commit-atual.js` (copia `lib/`): qualquer
  mudança em `lib/` o escolhe.
- **O 1º push com o hook novo roda a suíte inteira** (ainda não há mapa) e,
  verde, grava o primeiro mapa.
- A conferência só olha trechos escolhidos por função. Trecho que foi para o
  arquivo inteiro já roda todos os que carregam o arquivo.
- O medidor e a escolha não rodam no Mini PC (Windows): `RODAR-TESTES.bat` e
  `ENVIAR-ATUALIZACAO.bat` seguem com a suíte inteira, sem medidor.
