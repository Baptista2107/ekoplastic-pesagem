# Bobina alta densidade no coletor das sacoleiras (04/12/2026)

Pedido do Gustavo: o Vinicius cadastrou as bobinas de alta densidade (pesadas em Outras pesagens, etiqueta O) e o coletor precisa dar baixa nelas. Até aqui a Retirada de bobinas só aceitava etiqueta E e recusava a O com "não é bobina de extrusão".

O Gustavo respondeu que a sacola de milheiro é cortada **na P1 ou na P2**. Por isso a bobina AD entra no mesmo fluxo da bobina da extrusão:
- bipa no coletor;
- escolhe a sacoleira;
- fica montada;
- informa os fardos no fim de turno e no ✓ Bobina finalizou.

## O que mudou

- **Quem é bobina de sacoleira:** a bobina da extrusão e a etiqueta O com `material_key = 'BOBINA_AD'` (`SQL_BOBINA_CORTE` e `ehBobinaCorte` em `lib/bobinas.js`). Isso vale para:
  - a bobina aberta na máquina;
  - o histórico do turno;
  - o desfazer;
  - o zerar coletor;
  - o inventário de bobinas.
- **Formato fixo pela bobina:** 1,52 → 38x48, 1,16 → 29x39 (a sacola do catálogo `OUTRAS_CATALOGO`).
  - O CLP não sugere nem troca o formato.
  - A parte gravada sai sempre nesse formato, mesmo se a tela mandar outro.
  - A AD bipada depois de um ✓ Bobina finalizou que escolheu o formato da próxima não herda esse formato.
- **Na tela, com a AD montada:**
  - o card mostra ALTA DENSIDADE;
  - não aparecem Trocar formato e REFUGO, e o servidor também recusa os dois;
  - a escolha da próxima bobina mostra os formatos da máquina (`formatos_maquina`).
- **Largura e tipo:** a etiqueta O não tinha. Na baixa grava `largura` do catálogo e `tipo_bobina = 'ALTA DENSIDADE'`, para a bobina aparecer igual às outras na tela, no histórico e na VPS.
- **Sem Bling na baixa:** a AD entrou pelo pedido de compra da IKATUPLAST. O pedido de venda da baixa é o da bobina da extrusão, e hoje está desligado (`baixa_bobina_bling`).
- **Só depois do envio ao Bling:** o coletor recusa (409) a AD cuja pesagem ainda está aberta ou não foi enviada ao Bling.
- **A pesagem continua contando a AD:** a sessão de Outras pesagens passou a contar a etiqueta `consumida`, como o recebimento e a extrusão (`sessaoContaConsumida`). Assim total, resumo e reenvio mantêm a AD depois que ela vai para a sacoleira. Até hoje nenhuma etiqueta O tinha ficado consumida (conferido na cópia do banco em 04/12), então aparas e resíduos não mudam.
- **Leitor do Mini PC:** bipar de novo uma O que já foi para a sacoleira dá 409. Antes ela voltava a "bipada" (estoque) com a bobina montada.

## O que foi decidido sem perguntar (dá para mudar)

- **Fardos da AD seguem a regra da casa:** fardo = 5 pacotes; a trava de kg por tempo e a de kg acima do peso da bobina continuam valendo.
- **Soltos:** a AD não herda pacotes soltos de bobina E, nem a E herda da AD (formatos diferentes), pela regra `herdaSoltos` de sempre.
- **Refugo:** a AD não volta como refugo pelo coletor. Se sobrar bobina, sai pelo ✓ Bobina finalizou.

## O que NÃO foi feito

- **Saldo do Bling:** a baixa pelo coletor não mexe no Bling, nem na AD nem na E (`baixa_bobina_bling` desligado no Mini PC, conferido em 04/12). O saldo da AD no Bling continua com as bobinas já cortadas até alguém lançar a saída lá.
- **Corrigir parte de AD no resumo do turno:** a janela de correção mostra só o formato da bobina. Não há teste de navegador para esse caminho; o servidor recusa outro formato.
- **Cancelar a sessão de Outras pesagens com a AD já na sacoleira:** a etiqueta consumida fica de fora do cancelamento, como acontece com a E.

## Testes

- `testes/bobina-ad-coletor.js` (26 verificações, pela API). Vermelho no código de antes. Pegou 11 de 11 estragos; 2 deles vieram de buracos achados na 1ª rodada e fechados no teste.
- `testes/navegador/bobina_ad_coletor.py` (TC60 360x640 e 390x844). Vermelho no código de antes, 6 rodadas verdes seguidas.

## VPS

A VPS foi adaptada à parte (bling-claude). A AD montada conta como bobina na sacoleira, para não gerar "cortou sem bobina". Ela fica fora destes pontos:
- aproveitamento da extrusão;
- conferência coletor × balança;
- formato pelo CLP;
- Carteira.

Ver o docs/decisoes de mesma data lá.
