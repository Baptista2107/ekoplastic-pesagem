# Bobina alta densidade no coletor das sacoleiras (04/12/2026)

Pedido do Gustavo: o Vinicius cadastrou as bobinas de alta densidade (pesadas em Outras pesagens, etiqueta O) e o coletor precisa dar baixa nelas. Até aqui a Retirada de bobinas só aceitava etiqueta E e recusava a O com "não é bobina de extrusão".

Decisões do Gustavo (04/12, a 2ª valendo sobre a 1ª):
- a bobina AD roda **só na P2**: 1,52 m corta 38x48, 1,16 m corta 29x39;
- a sacola é de **milheiro**: pacote de 1.000, vendida por milheiro, não em fardo de 25 kg;
- a cor da sacola é a da bobina (Preta ou Verde);
- o peso do milheiro ainda não se sabe: lançar por milheiro.

A bobina AD entra no fluxo da bobina da extrusão (bipa, monta na P2, fica montada). No fim de turno e no ✓ Bobina finalizou o coletor pergunta **quantos milheiros fecharam**.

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
  - não aparece Trocar formato, e o servidor também recusa;
  - o REFUGO aparece como **♻ Sobrou bobina** (desde 08/12, ver abaixo);
  - a escolha da próxima bobina mostra os formatos da máquina (`formatos_maquina`).
- **Largura e tipo:** a etiqueta O não tinha. Na baixa grava `largura` do catálogo e `tipo_bobina = 'ALTA DENSIDADE'`, para a bobina aparecer igual às outras na tela, no histórico e na VPS.
- **Sem Bling na baixa:** a AD entrou pelo pedido de compra da IKATUPLAST. O pedido de venda da baixa é o da bobina da extrusão, e hoje está desligado (`baixa_bobina_bling`).
- **Só depois do envio ao Bling:** o coletor recusa (409) a AD cuja pesagem ainda está aberta ou não foi enviada ao Bling.
- **A pesagem continua contando a AD:** a sessão de Outras pesagens passou a contar a etiqueta `consumida`, como o recebimento e a extrusão (`sessaoContaConsumida`). Assim total, resumo e reenvio mantêm a AD depois que ela vai para a sacoleira. Até hoje nenhuma etiqueta O tinha ficado consumida (conferido na cópia do banco em 04/12), então aparas e resíduos não mudam.
- **Leitor do Mini PC:** bipar de novo uma O que já foi para a sacoleira dá 409. Antes ela voltava a "bipada" (estoque) com a bobina montada.

- **Milheiros no coletor:** a parte da AD grava `fardos = pacotes = milheiros`, sem soltos (`lerParteAD`). A etiqueta O encerrada fica com `fardos = pacotes = total de milheiros`. Sem trava de kg (não há kg por milheiro conhecido) e sem rendimento %. No histórico do turno os milheiros ficam fora dos pacotes/kg da sacoleira (`milheiros_turno`).
- **PA de milheiro (tela Produto acabado):** formatos 38x48 e 29x39 só na P2, cores Preta/Verde (`MILPT`/`MILVER`), quantidade em milheiros, kg opcional. A etiqueta P sai com `sub_tipo = 'milheiro'`, `qtd_sacos = milheiros`, `peso = 0` (não entra no kg de PA da casa) e o kg digitado em `peso_bruto`, para aprender o peso. No Bling vai no mesmo pedido de compra do turno, na variação do produto que o Vinicius cadastrou ("SACOLA DE MILHEIRO VERDE", pai 16745517570; SKU `MILHEIRO.PRETO.38X48` etc.), com quantidade = milheiros e R$ 1,00.

## O que foi decidido sem perguntar (dá para mudar)

- **Soltos:** a AD não tem soltos; a E montada depois dela começa do zero.
- ~~**Refugo:** a AD não volta como refugo pelo coletor. Se sobrar bobina, sai pelo ✓ Bobina finalizou.~~ Revisto em 08/12 (abaixo).

## Revisto em 08/12: a sobra da AD volta igual às outras

O Gustavo pediu que a bobina AD que sobra volte "normal igual as outras". Era isso que ficava faltando: pelo ✓ Bobina finalizou ela saía como acabada e não tinha como voltar ao estoque.

Agora a sobra da AD segue o caminho da bobina da extrusão:
- **No coletor:** o card da AD tem **♻ Sobrou bobina**. É o mesmo REFUGO da E, com outro nome. A bobina sai da P2 com os milheiros que deu e fica aguardando repesagem.
- **No Mini PC:** em Outras pesagens → REFUGO, bipa a etiqueta O antiga e pesa. O servidor desconta o **tubete** do catálogo (3,3 kg na 1,52, 2,5 kg na 1,16), não o eixo. Precisa de 20 kg líquidos, como na pesagem da AD.
- **Etiqueta:** sai de novo a mesma O, no layout da AD, com o peso da repesagem, a tarja SOBRA e o peso original.
- **Lista "aguardando repesagem":** passa a mostrar a AD.
- **Montar de novo:** bipada no coletor, a AD com sobra pesada abre uma nova montagem na P2. Os milheiros das duas montagens somam na etiqueta.
- **Sem Bling:** a sobra não lança nada. A AD já não vai ao Bling na baixa, e o refugo de nenhuma bobina vai.
- **Leitor do Mini PC:** bipar a O que já saiu da sacoleira continua recusado, mas a mensagem manda pesar em REFUGO.

A bobina da extrusão não muda em nada (o `testes/refugo-bobina.js` continua igual e verde).

### Sobra pesada como bobina nova (08/12)

O Gustavo pediu também que o sistema "identifique" quando alguém repesa a sobra como bobina AD nova. Sem isso ela entraria de novo no pedido de compra da IKATUPLAST, como se tivesse chegado outra bobina.

Antes de imprimir uma bobina AD em Outras pesagens, o servidor procura uma AD que pareça ser a mesma (`lib/sobra-ad.js`). Ela tem de cumprir tudo isto:
- mesmo item (cor e largura);
- saiu da sacoleira nas últimas 24 h;
- a sobra dela ainda não voltou;
- o peso novo fica entre 20 kg e o peso original menos 1 kg.

Com uma só, **não imprime** e a tela pergunta: "É a sobra da O… (X kg, saiu da P2 às HH:MM)?"

Com mais de uma, a tela pergunta "de qual destas?" e mostra **um botão por O**, com máquina, hora que saiu e peso original. Primeiro vêm as que estão **aguardando repesagem** (saíram pelo ♻), depois as que só acabaram pelo ✓. Em cada grupo, a que saiu por último vem antes. Antes a pergunta apontava só uma: com duas aguardando, a sobra da mais antiga ia para a O errada e saía a etiqueta errada (achado do revisor, 08/12).

- **Sim / botão da O:** a sobra volta pelo REFUGO dessa etiqueta. Nada entra na pesagem nem no pedido de compra.
- **Não, é bobina nova:** a tela manda junto as O que foram perguntadas e o peso bruto da pergunta. O servidor confere antes de imprimir:
  - se uma dessas O já voltou como sobra nesse meio-tempo, recusa ("já voltou como sobra"). É o caso de duas abas: uma respondeu Sim, a outra Não, e a mesma bobina viraria sobra e compra nova;
  - se o peso não é o da pergunta, recusa;
  - se apareceu O nova que o operador não viu, ou a tela é velha e não mandou a pergunta, pergunta de novo.
  Passando, imprime, e o log cita as O perguntadas.
- **Cancelar:** nada acontece.

Escolhido sem perguntar (dá para mudar): a janela de 24 h e a folga de 1 kg.

Testes: `testes/sobra-ad.js` (75 verificações, pela API e a regra no Node) e `testes/navegador/sobra_ad_tela.py` (Mini PC 1366×768 e TC60 360×690). Os dois ficam vermelhos no código de antes.

## O que NÃO foi feito

- **Saldo do Bling:** a baixa pelo coletor não mexe no Bling, nem na AD nem na E (`baixa_bobina_bling` desligado no Mini PC, conferido em 04/12). O saldo da AD no Bling continua com as bobinas já cortadas até alguém lançar a saída lá.
- **Corrigir parte de AD no resumo do turno:** a janela pede milheiros e mostra só o formato da bobina. Testado pela API; sem teste de navegador.
- **Tela de PA de milheiro:** testada pela API (`testes/pa-milheiro.js`); sem teste de navegador.
- **Comprimento do CLP da P2 nos formatos 38x48/29x39:** medir nas primeiras bobinas AD e registrar em `sac_comprimento_formato`.
- **Cancelar a sessão de Outras pesagens com a AD já na sacoleira:** a etiqueta consumida fica de fora do cancelamento, como acontece com a E.

## Testes

- `testes/bobina-ad-coletor.js` (29 verificações, pela API). Vermelho no código de antes (8 falhas depois da mudança para só P2 e milheiros).
- `testes/pa-milheiro.js` (16 verificações). Vermelho no código de antes (4 falhas).
- `testes/navegador/bobina_ad_coletor.py` (TC60 360x640 e 390x844). Vermelho no código de antes, 6 rodadas verdes seguidas.

## VPS

A VPS foi adaptada à parte (bling-claude). A AD montada conta como bobina na sacoleira, para não gerar "cortou sem bobina". Ela fica fora destes pontos:
- aproveitamento da extrusão;
- conferência coletor × balança;
- formato pelo CLP;
- Carteira.

Ver o docs/decisoes de mesma data lá.
