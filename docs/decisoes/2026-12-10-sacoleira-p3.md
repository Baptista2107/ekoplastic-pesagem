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

## Não medido
- O 29x39 na P3 (390 mm) não foi medido em máquina nenhuma.
- O aproveitamento da P3 só vai existir depois dos primeiros turnos reais.
