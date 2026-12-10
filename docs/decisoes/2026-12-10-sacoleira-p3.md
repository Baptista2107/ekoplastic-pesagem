# Sacoleira P3 (10/12/2026)

Pedido do Gustavo: "prepara uma terceira máquina P3 de corte", com a P3 aparecendo
já no Mini PC.

## O que ele decidiu
- A P3 corta **40x50** (bobina da extrusão) e a **sacola de milheiro 38x48 e 29x39**
  (bobina alta densidade, contada em milheiros).
- A bobina AD roda na P3. A P2 continua rodando AD. Essa leitura é nossa: "ad rodando
  nela" não dizia se a AD saía da P2.
- A P3 tem CLP igual ao das outras, mas **ainda sem IP**. O Gustavo está resolvendo.

## O que virou código (commits 1dbd9e5 e o seguinte)
- `lib/config.js`: `PA_MAQUINAS` passa a ser a lista única de sacoleiras. Também entram
  `PA_FORMATOS_POR_MAQUINA.P3` e `PA_MILHEIRO.maquinas = ['P2','P3']`.
- Coletor: cards, botões de destino, turno do corte e resumo usam essa lista. Com 3
  sacoleiras a tela troca para 3 colunas compactas. Cabe em 360x640 sem rolar.
- Produto Acabado: botão P3 e a linha "PRODUÇÃO P3" na observação do Bling.
- Correções da revisão:
  - o resumo do turno fechado só traz as sacoleiras daquele encerramento;
  - a P3 não tem "Trocar formato" (tem um formato só);
  - a bobina cuja largura não dá 40x50 não monta na P3;
  - o aviso de turno atrasado escreve "P1, P2 E P3".

## Escolhas nossas que o Gustavo pode mudar
- **A trava de largura vale só na P3** (`SACOLEIRAS_TRAVA_LARGURA` em `lib/bobinas.js`).
  Na P1 e na P2 continua sendo possível montar, por exemplo, uma 1,75 na P1. Aí o card
  mostra "formato ?". Estender a trava a elas é só incluir as duas na lista, mas isso
  muda o dia a dia de quem já opera, e por isso não foi feito sem ordem.
- **Tela compacta também para a P1 e a P2.** Com três cards lado a lado no TC60:
  - os botões têm 34 a 40 px de altura (a régua das outras telas é 56 px);
  - as letras de detalhe têm 10 a 12 px;
  - "✓ Bobina finalizou" virou "✓ finalizou";
  - o "cortando ·" saiu.

  A outra saída seria a P3 numa segunda linha, e aí a tela rola.
- **Turno da P3:** encerrar com "já iniciar o próximo" abre o próximo só nas
  sacoleiras que fecharam. Essa regra é antiga e tem teste. Por isso a P3 precisa de
  **um "Iniciar turno" na primeira vez**. Daí em diante ela segue junto nas trocas.
  Enquanto a P3 estiver sem turno, o card do turno fica âmbar, com Iniciar e Encerrar
  lado a lado.

## O que fica mudo até a P3 ter IP
- Sem CLP a P3 não tem sugestão de formato pelo comprimento. Na bobina de extrusão o
  formato é sempre 40x50; na AD vem da bobina.
- Sem CLP também não disparam os avisos "CORTANDO SEM BOBINA BIPADA" e "MUDOU O SETUP".
- O leitor já está pronto: o repo `ekoplastic-leitor-sacoleiras` (27aff3a) liga a P3
  pelo `clps.json`. A VPS precisa reconhecer a "SACOLEIRA 3" antes disso.

## Quando o CLP da P3 chegar (conferido em 10/12/2026)
Não precisa mexer na pesagem. Quando `/api/sacoleiras/agora` trouxer a chave "P3", a
pesagem usa a leitura como usa a da P1 e a da P2. Quem prova é
`testes/sacoleira-p3-clp.js`, com uma VPS de mentira:
- o formato da bobina da extrusão passa a vir do comprimento. Na prática não muda
  nada, porque a P3 só tem 40x50: sem leitura, ou com leitura que não bate, o
  formato continua 40x50 pela bobina;
- "MUDOU O SETUP" não dispara na P3. Não há outro formato para onde mudar;
- "CORTANDO SEM BOBINA BIPADA" passa a valer na P3, com a regra das outras:
  a leitura tem de ser de mais de 2 min depois do ✓ finalizou, com a máquina
  operando, sacos/min acima de zero e no máximo 60 min de idade;
- bobina AD continua com o formato dela, seja qual for o comprimento (480, 390);
- leitura com mais de 60 min fica marcada como atrasada e o comprimento dela não
  conta. Se a P3 sumir da resposta, ou a VPS der erro, não sai alarme nem erro.

## Não medido
- O 29x39 na P3 (390 mm) não foi medido em máquina nenhuma.
- O aproveitamento da P3 só vai existir depois dos primeiros turnos reais.

## Revisto em 2026-12-10: a P3 não pergunta o formato da próxima

Depois do ✓ finalizou, a tela perguntava o formato da próxima bobina. Na P3 só
aparecia o 40x50, e o operador tinha de tocar nele à toa, inclusive quando a
próxima era uma AD. O Gustavo respondeu: "deixa normal, que quando bipa sabe
qual o formato pela bobina e já entrega os formatos disponíveis".

Regra: o formato sai da bobina bipada. Quando a próxima só tem um formato
possível, a tela não pergunta.
- **P3 (um formato só):** o ✓ finalizou pede os fardos (ou milheiros) e
  termina ali. O card fica em "BIPE A PRÓXIMA BOBINA · formato pela bobina". A
  bobina bipada decide: a da extrusão sai 40x50 e a AD sai no formato da
  largura (1,52 → 38x48, 1,16 → 29x39).
- **P1 e P2:** nada muda. Elas têm vários formatos para a bobina da extrusão
  e seguem perguntando no ✓ finalizou. A AD montada na P2 continua com o
  formato dela, seja qual for o escolhido.
- **Quem decide é o servidor.** `/bobinas/abertas` manda `proximo_pela_bobina`
  (máquina com menos de dois formatos, `proximoPelaBobina` em `lib/bobinas.js`).
  O `/bobinas/finalizar` dessa máquina, sem `formato_proximo`, deixa o pedido
  de bipe sem formato. No bipe, `montarProximaBobina` usa o formato que a
  bobina dá. O desfazer devolve o pedido de bipe, como antes.
- **Tela antiga:** se o coletor ainda não recarregou e mandar 40x50, o servidor
  aceita como antes.

Provas: `testes/proxima-pela-bobina.js` (P3 extrusão → AD 1,16 → extrusão sem
pergunta, desfazer, P1/P2 como antes) e `testes/navegador/p3_proxima_pela_bobina.py`
(TC60 360x640 e 390x844).
