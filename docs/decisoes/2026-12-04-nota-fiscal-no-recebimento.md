# Número da nota fiscal no recebimento (04/12/2026)

## Pedido

Gustavo, 04/12: associar o número da nota ao pedido de compra no Bling, pôr
o número na etiqueta de resumo e ter um botão "Reimprimir etiqueta" na aba
Entradas do painel. Desenho dele (Excalidraw): no recebimento, antes de
pesar, uma tela "Número da Nota" com teclado na tela; depois de digitar,
vem a tela de pesagem de sempre.

## O que ficou

- **Tela da nota** (`public/mp-recebimento-retorno.html`, regra em
  `public/nota-fiscal.js`): recebimento sem nota não pesa. Teclado de 0 a 9,
  apagar, limpar, CONTINUAR. "Sem nota" pede dois toques (carga sem nota:
  empréstimo, transferência). A nota aparece na faixa "RECEBIMENTO EM
  ANDAMENTO" com ✎ para corrigir. Retorno não pede nota.
- **Antes da 1ª etiqueta** a nota fica no aparelho (localStorage, 12 h) e vai
  junto quando a sessão abre. Com sessão aberta, a correção vai ao servidor.
- **Servidor**: `sessoes.nota_fiscal` (migração leve); `POST /sessoes` aceita
  `nota_fiscal`; `POST /sessoes/:id/nota-fiscal` corrige até o pedido ir ao
  Bling (depois 409). Regra do número em `lib/nota-fiscal.js`: só algarismos,
  zeros e pontos da DANFE caem, até 9 algarismos, ou "SEM NOTA".
- **Bling**: o pedido de compra do recebimento leva `observacoesInternas` =
  `NF 12345` (ou `SEM NOTA`). O campo `observacoes` não muda: a VPS lê nele o
  tipo de entrada.
- **Resumo**: `NF 12345` no canto do título, em todas as páginas.
- **2ª via**: `POST /sessoes/:id/reimprimir-resumo` (só sessão finalizada;
  sai com "2a VIA" e sem "PARCIAL"). O botão da aba Entradas chama essa rota
  por ssh, a partir da VPS.

## Decisões e por quê

- **Não segurar a subida ao Bling.** A primeira ideia (04/12) era segurar o
  pedido até o Bruno mandar a foto da nota. Com a nota digitada antes de
  pesar, o pedido já nasce com o número no Finalizar: nunca é preciso alterar
  pedido que já está no Bling (PUT inteiro) e os bags não ficam sem existir
  no Bling enquanto a nota não chega.
- **observacoesInternas, não `itens[].notaFiscal` nem `ordemCompra`.**
  `notaFiscal` é ponteiro para NF de entrada cadastrada no Bling, e a
  Ekoplastic não tem nenhuma (P224). `ordemCompra` está vazio em todos os
  pedidos e não há prova de que a tela de recebimento do Bling o mostre.
  `observacoesInternas` a tela mostra e a API devolve inteiro.
- **Sessão antiga, sem nota:** não manda o campo e a etiqueta sai como antes.

## Não medido / em aberto

- **Chave de acesso (44 algarismos)** não é pedida: digitar 44 números no
  teclado da tela é pesado e fácil de errar. Se for útil, o caminho é ler da
  foto da nota no painel ou pelo código de barras da DANFE com o leitor.
- A nota não chega ao banco da VPS pelo exportador
  (`C:\eko-push\exportar-pesagem.js`, fora deste repositório): a VPS lê a
  nota do pedido no Bling.
- Primeira carga real com a nota: conferir o pedido no Bling e o papel.
