# Encerrar turno do corte e já iniciar o próximo

**Data:** 07/12/2026 · **Pedido:** Gustavo · **Ramo:** `encerrar-e-iniciar-turno` (fora do main até o "pode ativar")

## O pedido

Na lista de 07/12 do que faltava decidir, o item era: "bobina que passa de turno
às 18h: o coletor fica 12-30 min entre Encerrar e Iniciar e a máquina corta
fardo nesse vão; proposta: encerrar e abrir no mesmo passo, como às 22h".
Resposta do Gustavo: "3 sim encerrar".

## O que foi medido (turnos_corte da VPS × leituras do CLP, 20/10 a 07/12/2026)

| troca | vezes | vão mediano | vão > 5 min | sacoleira cortando no vão |
|---|---|---|---|---|
| A → EXTRA (18h) | 32 | 17 min (até 73) | 28 | 16 de 30 |
| C → A (06h) | 62 | 2,5 min | 28 | 9 de 30 (vãos de 1-120 min) |
| A → C (dia sem EXTRA) | 34 | 220 min | 26 | 6 de 10 (vãos de 1-120 min) |
| EXTRA → C (22h) | 30 | 0,4 min | 0 | — |

Às 22h o pessoal já encerra e inicia em seguida. Às 18h, entre o "Encerrar"
(que pede a senha do supervisor) e o "Iniciar", a sacoleira segue cortando sem
turno aberto. Não deu para dizer quantos pacotes caíram no vão: o contador
`tot_pacotes` do CLP tem escala diferente na P1 e na P2. Fica sem esse número.

## O que mudou

- `Encerrar turno` no coletor ganhou **JÁ INICIAR O PRÓXIMO TURNO** (Turno A,
  Turno C, Extra ou Nenhum). Escolhido um turno, o servidor fecha o atual e abre o
  próximo na mesma transação e com a mesma hora, nas sacoleiras que fecharam.
  A senha do supervisor e a pergunta dos fardos da bobina montada continuam
  iguais. "Nenhum" faz o que o Encerrar fazia antes.
- O próximo é sugerido pela hora do Mini PC (`proximoTurnoSugerido`, em
  `lib/turno-corte-hora.js`):
  - das 05:00 às 09:59 → A;
  - das 21:00 às 23:59 → C;
  - das 16:00 às 20:59 → nada marcado: depende do dia se o próximo é EXTRA ou
    C, então o supervisor toca;
  - fora disso → Nenhum.
  Sem escolher, o Encerrar avisa e não manda nada.
- **Repetição:** com o próximo, o mesmo pedido de novo (toque duplo ou rede
  reenviando) fecharia o turno que ele mesmo acabou de abrir. Por isso o pedido
  leva os turnos que a tela viu abertos (`turnos_ids`). Se já não são esses, o
  servidor responde 409 sem mexer em nada. O teste cobre o pedido repetido em
  sequência e dois iguais ao mesmo tempo: um 200, um 409 e um turno aberto só.
- O pedido sem `proximo` (tela antiga, outro aparelho) funciona como antes.
- O "Nenhum" da tela nova também manda `turnos_ids` e passa pela mesma trava.
  O revisor achou o caso: uma tela velha fechava o Extra que outro aparelho
  tinha acabado de abrir e gravava a parte de fardos de novo.
- A tela relê o turno ao abrir o Encerrar, para a sugestão não ficar velha com
  a tela apagada. Se vier o 409 (o turno mudou), ela fecha e recarrega o card.
- O turno fechado com o próximo aberto junto grava o motivo "troca", igual ao
  "Iniciar por cima". O painel da VPS escreve "na troca de turno". Com "Nenhum"
  continua "encerrado".

## Testes

- `testes/turno-corte-hora.js`: regra da sugestão (com as horas reais de
  encerramento medidas) e o servidor real (próximo inválido, sem `turnos_ids`,
  senha errada, mesma hora no fecha/abre, repetido, simultâneo, "Nenhum"). Fica
  vermelho sem a rota nova e sem a trava de repetição (mutações conferidas).
- `testes/navegador/encerrar_e_iniciar_coletor.py` (360, 390 e 414 de largura):
  chips, nada marcado sem sugestão, Encerrar sem escolher não manda nada, C abre
  com a mesma hora, sugestão A já marcada, "Nenhum" só encerra, tudo cabe na
  largura. Fica vermelho com a tela antiga.

## O que não foi medido / em aberto

- Não foi usado no TC60 de verdade. A tela evita `...` em objeto porque a
  versão do Chrome do TC60 nunca foi conferida.
- Sexta-feira o A encerra entre 16:01 e 16:55 e às vezes não há turno depois.
  Nessa hora nada vem marcado e o supervisor escolhe "Nenhum".
- Falta o "pode ativar" do Gustavo para ir ao main e ao Mini PC.
- Ficou como já era antes: o "Iniciar" por cima de um turno aberto não tem a
  trava de repetição. A tela só oferece Iniciar onde não há turno, então só
  acontece se o mesmo pedido for reenviado.
- Sem teste: dois toques no botão do card enquanto a leitura do turno ainda não
  voltou (a guarda existe, conferida pelo revisor lendo o código), e Wi-Fi
  travado nessa leitura. Nesse caso o botão parece morto até a resposta chegar.
