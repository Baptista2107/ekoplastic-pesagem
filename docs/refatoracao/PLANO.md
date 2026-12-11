# Refatoração da pesagem — plano (desde 08/12/2026)

Pedido do Gustavo, 08/12/2026: refatorar os sistemas mais novos no tempo parado,
"vai em coisa bruta; o que já foi refatorado ou tem pouco ganho deixa"; quebra de
código em blocos e de testes em blocos entra. No mesmo dia ele deu OK permanente
para refatoração que NÃO muda nada para o operador ir ao Mini PC (uma atualização
por dia, em horário calmo). O que muda tela, texto, número ou fluxo continua
pedindo "pode ativar".

Mesmo roteiro do bling-claude (skill `refatorar`): rede de teste antes, um commit
por passo, "preserva a saída" nunca junto de "muda a saída", bug achado vai para a
tabela de suspeitas e tem commit `fix` próprio com teste vermelho antes.

## Como foi medido (08/12, HEAD 75eb4b0)

- Tamanho: contador de chaves em rotas/, lib/ e no `<script>` de cada public/*.html.
- Mudança: `git log -L` desde 01/11 (183 commits).
- Cobertura: o mapa do pre-push (`.git/eko-mapa-testes/`). Mostra que a função
  RODOU num teste, não que o teste confere o resultado.

**Achado que muda a conta do pre-push:** as rotas são uma função por arquivo.
`rotasEtiquetas` (43 de 59 testes), `rotasSessoes` (42) e `rotasSistema` (44) passam
de 60%: QUALQUER linha mexida nelas roda a suíte inteira. `rotasBobinas` (18 de 59)
já escolhe por área. Quebrar essas rotas em funções com nome é também o que faz o
push escolher menos testes.

## Fila de alvos (ordem: grava × sem teste × muda muito × tamanho)

| # | Onde | Por que | Rede antes | Passos |
|---|---|---|---|---|
| 1 | Conta e trava de fardos do coletor: retirada-bobinas.html `perguntarFardos` (~565-696) + `travaFardos` × lib/bobinas.js `lerParte` (~87-170) | decide o que grava em finalizar, refugo, trocar formato, parcial/editar e turno; a trava de 12/10 só existe na tela (S1); sem teste Node | teste Node da conta (pacotes, milheiros, soltos) | 1) public/fardos.js no formato do nota-fiscal.js, usado pela tela e pelo lib/bobinas.js; 2) apagar o modo 'troca' morto; 3) separar estado e desenho do `perguntarFardos`. A trava no SERVIDOR (S1) muda comportamento: "pode ativar" |
| 2 | Imprimir do Recebimento: mp-recebimento-retorno.html `imprimir` (~3104-3339) + `atualizarEtiqueta`, `corrDados`, saco parcial | SKU e código montados 4× na tela; servidor aceita `codigo`/`sku` como vierem; só navegador | golden da SKU/código para material × cor × fornecedor × por-sacos (extrair com vm, como pin-por-frame.js) | public/etiqueta-mp.js; `prefixoSkuMP` do servidor usa a mesma regra; `imprimir` = validar → enviar → limpar |
| 3 | Leitor de código de barras em 6 telas (mp-retirada, recebimento, outras-pesagens, etiqueta-producao, inventario, enderecamento) | todo bipe vira POST; regras divergem (cadência 300 ms, Backspace, Tab, prefixo AIM, trava do teclado de senha) | testes Node do buffer com relógio falso | public/leitor.js sem DOM + reconhecedor único de código (R/T/S/E/O, G, EKOPA, endereço); uma tela por commit, começando pela Retirada |
| 4 | Retirada de MP no servidor: rotas/etiquetas.js `consumir` (~155-291), `estornar`, rotas/sessoes.js `cancelar` | grava banco, mapa, fila da VPS e Bling; tira `rotasEtiquetas`/`rotasSessoes` da suíte inteira | já boa (retirada-pedidos, mapa-bags, sessao-fechada) + 2 consumir simultâneos = 1 S | lib/retirada-mp.js síncrono; rota com ~10 linhas |
| 5 | Sessões nas telas de MP: `restaurarSessoesAbertas` (recebimento ~4665-4779) e auxiliares copiados (`comAcesso` 5×, `completarResponsavel` 3×, `cancelarSessaoSeVazia` 3×) | cancela sessões e grava responsável | decisão de restauração como função pura testada no Node | public/sessao-tela.js; S3 junto (fix próprio) |
| 6 | /bobinas/baixa (rotas/bobinas.js ~61-322) | ~45 linhas mortas da troca pela bipagem (`pedeFardos`, `fardosAnterior`, `parteAnterior`, `formatoAnterior`); chave do mapa Bling montada 2× | a que existe (12 testes Node) | apagar o morto (aqui e na tela); observação/descrição do Bling como função pura |
| 7 | Envio ao Bling: lib/negocio.js `enviarSessaoBling` + `montarPayloadBling` | escolhe pelo tipo de sessão em 4 lugares | golden do payload e endpoint por tipo | tabela por tipo |
| 8 | inventario.html (2.113 linhas de JS) | URL de saldo montada 4×; formato do PA no campo `fornecedor` | teste Node da montagem | uma função de URL; `formato` explícito; leitor do alvo 3 |

**Bobina AD (revisão de 08/12):** a regra "é AD" está em ~25 `ehBobinaAD` em
rotas/bobinas.js + 3 jeitos diferentes (tipo/material, prefixo O, tela); proposta:
`regraDaBobina(e)` (unidade, pacotes por fardo, soltos, refugo, troca de formato,
Bling, formato fixo) + a tela usar só o `bobina_ad` que o servidor já manda. INSERT
de ~25 campos duplicado entre milheiro e fardo em /produto-acabado/item.

**Esperar:** turno do corte (tela `turnoCorte` e rota /bobinas/turno-corte), mudou
em 07/12. **Pular:** /sync/mp/procurar, rotasSeparacao, /dashboard/exportar-html,
migrações do lib/db.js, exportarPDF do inventário, /etiquetas/extrusao (estáveis ou
só leitura).

## Duplicações

- D1 fetch com teto: 3 versões (mp-retirada `postJsonComTeto`, enderecamento
  `postConfirmar`, acesso-colaborador.js). Coletor, PA e Recebimento sem nenhuma.
- D2 leitor-teclado em 6 telas (alvo 3).
- D3 QR EKOPA lido 2× na tela (regras diferentes) e montado 2× no servidor.
- D4 fardos/milheiros: KG_FARDO, PC_FARDO, txtPc na tela × lib/bobinas.js; `txtMil` 2×.
- D5 SKU de MP: 4× na tela, 3× no servidor, com regras diferentes (S6).
- D6 `beep` 5×, `toast` 5×, `kgSacoDe` 2×.

## Suspeitas e bugs (commit próprio; os que mudam o que o operador vê pedem "pode ativar")

| # | Onde | Cenário | Estado |
|---|---|---|---|
| S1 | trava dos fardos só na tela | tela velha (ou chamada direta) lança 0-999 fardos; servidor aceita | aberto |
| S2 | POST /sessoes/:id/cancelar | cancela sessão com S já bipada quando a lista LOCAL da tela está vazia (bipe que passou do tempo) | aberto |
| S3 | `restaurarSessoesAbertas` | cancela a sessão vazia de OUTRO aparelho (Mini PC × TC60) | aberto |
| S4 | outras-pesagens.html leitor | sem `EkoAcesso.bloqueando()`: bipe com o teclado de senha aberto marca a etiqueta | aberto |
| S5 | /bobinas/baixa com Bling ligado | 2 aparelhos, mesma bobina → 2 pedidos no Bling (Bling desligado hoje) | aberto |
| S6 | sigla da cor na SKU | retirada de aditivo usa 3 letras (CRI/PRE), o resto usa o catálogo (CRIS/PTO) | aberto |
| S7 | fetch sem tempo-limite no coletor, PA e Recebimento (`confirmarNota`, `garantirSessao`) e alerta-pedidos.js (trava `girando` presa) | Wi-Fi pendurado: botão desabilitado sem aviso | **descartado** — Gustavo 11/12/2026, oferecido como "pode ativar": "não sinto necessidade nem de ter". Não reabrir sem caso real de tela presa |
| S8 | lib/impressao.js spawn do PowerShell sem teto | spooler preso: IMPRIMIR não responde nunca | aberto |
| AD-1 | AD que sobra não volta à máquina (rotas/bobinas.js:81-83; tela só "acabou") | sobra gravada como "acabou"; sobra repesada vira compra nova (provável O0000106 = sobra da O0000102) | decisão do Gustavo |
| AD-2 | /bobinas/finalizar e /turno-corte/encerrar sem o id da bobina | aparelho B confirma milheiros da AD depois que A trocou por E → E encerrada com milheiros como fardos | aberto |
| AD-3 | /produto-acabado/item sem clientToken e sem conferir sessão fechada | rede cai e repete → 2 etiquetas P | aberto |
| AD-4 | `peso_bruto` do milheiro e o bruto da AD não vão à VPS (/dashboard/movimentos) | o "aprender o peso do milheiro" não chega | aberto |
| AD-5 | "Digitar código" do coletor completa só com E | "102" vira E0000102, a AD só entra digitada inteira | aberto |
| VT-1 | public/versao-tela.js: 1ª leitura falhou | a próxima leitura vira a base, mesmo já sendo o commit novo → essa tela velha nunca recarrega (janela pequena: 1ª leitura sai no DOMContentLoaded). Robusto: commit embutido no que a página carrega | aberto (revisor de 7d419ce) |
| VT-2 | ocupada() sem teto | inventário, bobina lida largada ou janela abandonada adiam a recarga sem limite e sem aviso (o bug de 07/12 de volta por outro caminho). Ao menos registrar "versão nova pendente há X min" | aberto |
| VT-3 | outras telas sem a vigia | hub-mp, mp-retirada, inventario.html, enderecamento sofrem o mesmo de 07/12 | aberto — próximo passo |
| VT-4 | SETUP_AVISADO só na memória | depois de recarregar, o bipe/vibração do aviso de setup toca de novo (cosmético) | aberto |

