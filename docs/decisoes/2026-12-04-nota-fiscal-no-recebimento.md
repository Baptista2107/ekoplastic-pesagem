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
- **Bipe da DANFE** (Gustavo, 04/12, depois de testar uma chave real): com a
  tela da nota aberta, o leitor lê o código de barras da DANFE (a chave de
  acesso, 44 algarismos). Dígito verificador, modelo 55 e tamanho conferidos;
  sai o número da nota e o CNPJ do emitente (aparece na tela). A chave fica
  em `sessoes.nota_chave` e vai ao Bling junto (`NF 1352906 · CHAVE …`).
  Etiqueta bipada com a tela da nota aberta não marca nada (avisa).
- **Antes da 1ª etiqueta** a nota fica só na memória da página e vai junto
  quando a sessão abre. Recarregar ou outra pessoa entrar pede de novo.
  Com sessão aberta, a correção vai ao servidor.
- **Servidor**: `sessoes.nota_fiscal` (migração leve); `POST /sessoes` aceita
  `nota_fiscal` e `nota_chave`; `POST /sessoes/:id/nota-fiscal` corrige
  enquanto a sessão está aberta (finalizada ou cancelada: 409 com
  `sessao_fechada`). Regra do número em `lib/nota-fiscal.js`: só algarismos,
  zeros e pontos da DANFE caem, até 9 algarismos, ou "SEM NOTA".
- **Bling**: o pedido de compra do recebimento leva `observacoesInternas` =
  `NF 12345` (ou `SEM NOTA`). O campo `observacoes` não muda: a VPS lê nele o
  tipo de entrada.
- **Resumo**: `NF 12345` no canto do título, em todas as páginas.
- **2ª via**: `POST /sessoes/:id/reimprimir-resumo` (só sessão finalizada;
  só recebimento; sai com "2a VIA", a data da carga e sem "PARCIAL"). O botão
  da aba Entradas que chama essa rota por ssh está no ramo
  `entradas-reimprimir-nf` do painel, ainda fora do ar.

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

- **Revisão do 1º commit (04/12):** nota guardada no aparelho (localStorage)
  passava para a carga ou pessoa seguinte, e a carga fechada em outro
  aparelho deixava a nota para a carga nova → a nota mora na memória da
  página e a carga fechada por fora zera a nota. A correção da nota só vale
  com a sessão aberta (`fim IS NULL`). A 2ª via sai com a data da carga.
  A NF na etiqueta é alinhada à direita (fonte 4 = 16 pontos por letra) para
  não encostar no "PARCIAL".
- **Revisão do ad181c6 (04/12):** pelo leitor só vale a chave (número curto
  lido por engano virava nota); o Enter do leitor não aperta mais o botão em
  foco; o aviso com o CNPJ fica 6 s; a correção da nota durante a 1ª
  impressão espera a sessão abrir; sessão fechada por fora zera a nota
  também ao conferir as abertas e no bipe recusado; nota recusada pelo
  servidor diz o motivo, não "conexão"; só a chave (sem número) vale.
- **Revisão do f594511 (04/12):** lista de sessões abertas que volta depois
  da 1ª impressão não solta mais a sessão nova; a correção da nota desiste em
  8 s com aviso se o servidor não abre a sessão; o motivo da recusa é por
  tipo (recebimento × retorno); a tela da nota diz por que a nota sumiu; a
  sessão com abertura em voo não é cancelada como "órfã".
- **Revisão do bcfbc36 (04/12):** o bcfbc36 também deixava de cancelar a
  sessão vazia JÁ aberta desta tela; com a 1ª impressão recusada e outra
  pessoa entrando, ela pesava nessa sessão com a nota e o nome da anterior
  (regressão). Desfeito: na troca de pessoa a sessão desta tela sem
  etiqueta é largada, a nota é pedida de novo e a restauração a cancela.
  Teclado USB com Enter na tela da nota não vale mais (o Mini PC e o TC60
  não têm teclado físico; o número vai pelos botões).
- **Revisão do d08b0bd (04/12):** troca de pessoa com a 1ª impressão da
  anterior EM VOO: a pessoa nova pegava a sessão sem a caixa "sessão de
  outro" e podia gravar a nota dela na etiqueta da anterior. Agora a troca
  espera o envio em voo terminar (sem teto) antes de largar a sessão e
  pedir a nota; o operador da sessão é o de quem abriu (fotografado antes
  do fetch); e a restauração não cancela a sessão que esta tela usa agora.
  Ficou de fora, por já existir antes da nota: retorno com sessão vazia e
  cancelamento que falha na troca de pessoa (F4); restauração que cancela
  a sessão vazia no servidor com lista local cheia, e outro aparelho que
  cancela a sessão vazia deste (F5).
- **No ar no Mini PC em 04/12 às 14:59** (747a840, "pode ativar" do
  Gustavo). Próxima rodada, do revisor do 747a840: (a) na troca de pessoa,
  manter o leitor e a película presos até a impressão em voo terminar (hoje
  a película solta em 8 s e, se a impressão passar disso, quem entrou pode
  imprimir na sessão da anterior com a nota dela); (b) tempo-limite no
  servidor para o PowerShell da impressão (lib/impressao.js), para o fetch
  sempre voltar.
- **Teste de tela instável com a VPS carregada (carga 6-7):** em 4 rodadas
  completas do nota_fiscal_tela.py, 2 verdes; as outras caíram em pontos
  diferentes a cada vez (verificações que passavam sempre). Não roda no
  pre-push. Rodar com a máquina calma antes de concluir algo pela falha.
- **Chave digitada** não existe: 44 números no teclado da tela é pesado e
  fácil de errar. Ou bipa, ou digita só o número.
- **O que a chave NÃO tem:** peso, valor, itens, data exata (só o mês) e o
  destinatário. As notas da Karina vêm para a NEXA PACK (63.327.044/0001-40),
  não para a Ekoplastic. O XML completo só pela DF-e da SEFAZ com o
  certificado A1 da destinatária (não existe na VPS) ou exportando do Conta
  Azul da NEXA.
- A nota não chega ao banco da VPS pelo exportador
  (`C:\eko-push\exportar-pesagem.js`, fora deste repositório): a VPS lê a
  nota do pedido no Bling.
- Primeira carga real com a nota: conferir o pedido no Bling e o papel.
