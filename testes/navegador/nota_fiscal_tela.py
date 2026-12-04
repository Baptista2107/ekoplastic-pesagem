"""Teste de navegador: tela "Número da Nota" do recebimento (04/12/2026).

Desenho do Gustavo: no recebimento, antes de pesar, o operador digita o
número da nota num teclado na tela (o Mini PC não tem teclado); só depois
aparece a tela de pesagem. Confere, no Mini PC (1366x768) e no coletor
TC60 (360x640):

  1. Entrou: só a tela da nota aparece; CONTINUAR apagado até digitar.
  2. Teclado: 1 2 3 4 5, apagar, limpar; CONTINUAR → some a tela, a faixa
     mostra "NF 12.345 ✎" e os blocos de pesagem aparecem.
  3. A 1ª etiqueta abre a sessão COM a nota (servidor grava "12345").
  4. Recarregar a página: a nota vem da sessão, não pede de novo.
  5. Corrigir pela faixa: 999 → servidor grava "999".
  6. Finalizar: a próxima carga pede a nota de novo.
     Bipe da DANFE (chave): NF e CNPJ; recarregar ou outra pessoa antes da
     1ª etiqueta pede de novo; carga fechada em outro aparelho não deixa a
     nota para a próxima; bipe de etiqueta/chave curta na tela avisa.
  7. "Sem nota" só com dois toques. Revisão do ad181c6: número curto pelo
     leitor não vira nota; Enter do leitor não aperta tecla em foco; aviso
     do CNPJ fica; onLeu (app do coletor); correção durante a 1ª impressão;
     sessão fechada por fora zera a nota.
  8. Retorno nunca pede nota.
  9. TC60: o teclado cabe na largura (sem rolagem para o lado).

Sobe o server.js de verdade com banco temporário (impressão simulada).
Não entra no rodar-todos.js (o Mini PC não tem navegador de teste).

    cd ~/bling-claude && timeout 240 venv/bin/python <repo pesagem>/testes/navegador/nota_fiscal_tela.py <repo pesagem>

Sai 1 se falhar."""
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
sys.path.insert(0, "/home/ekoplastic/bling-claude")
from playwright.sync_api import sync_playwright
from recorte_extrusao_operador import _navegador

REPO = Path(sys.argv[1])
PIN = "4817"
FORN = "Cristal Master"
falhas = []


def ok(cond, msg, det=""):
    print(("  ✓ " if cond else "  ✗ ") + msg + ("" if cond or not det else f"  [{det}]"))
    if not cond:
        falhas.append(msg)


def req(base, rota, corpo=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    r = urllib.request.Request(base + rota, data=dados, headers={"Content-Type": "application/json"} if dados else {})
    with urllib.request.urlopen(r, timeout=10) as x:
        return json.loads(x.read())


def sessao_rec(base):
    s = req(base, "/sessoes/abertas?tipo=recebimento")["sessoes"]
    return s[0] if s else None


PIN2 = "5926"   # 2ª pessoa (troca de responsável)


def senha(pg, pin=PIN):
    if pg.locator("#eko-acesso").count() and pg.locator("#eko-acesso").is_visible():
        for ch in pin:
            pg.locator("#eko-kb button", has_text=ch).first.click()
        pg.locator("#eko-kb button.ok").click()
        pg.wait_for_timeout(1200)


def entrar(pg, base):
    pg.goto(base + "/mp-recebimento-retorno.html?aba=recebimento&embed=1")
    pg.wait_for_timeout(1500)
    senha(pg)


CHAVE = "35261151254159000173550010013529061354290170"   # NF 1.352.906 da Karina


def bipar(pg, codigo):
    """Leitor-teclado do Mini PC: os caracteres + Enter, sem campo em foco."""
    pg.evaluate("() => document.activeElement && document.activeElement.blur && document.activeElement.blur()")
    pg.keyboard.type(codigo, delay=5)
    pg.keyboard.press("Enter")
    pg.wait_for_timeout(700)


def tecla(pg, t):
    pg.locator("#tela-nota .tn-tecla", has_text=t).first.click()


def imprimir_aditivo(pg):
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.locator("#qtd-input").fill("2"); pg.locator("#qtd-input").dispatch_event("input")
    pg.locator("#qtd-input").dispatch_event("change"); pg.wait_for_timeout(300)
    pg.locator("#btn-imprimir").click(); pg.wait_for_timeout(2000)


def rodar(pw, base, nome, viewport):
    print(f"\n== {nome} ({viewport['width']}x{viewport['height']})")
    br = _navegador(pw)
    pg = br.new_context(viewport=viewport).new_page()
    pg.set_default_timeout(6000)
    erros = []
    pg.on("pageerror", lambda e: erros.append(str(e)))
    pg.on("dialog", lambda d: d.accept())
    entrar(pg, base)

    # 1. só a tela da nota
    ok(pg.locator("#tela-nota").is_visible(), "a tela da nota aparece ao entrar")
    ok(not pg.locator("#bloco-mat").is_visible(), "os blocos de pesagem ficam escondidos")
    ok(pg.locator("#tn-ok").is_disabled(), "CONTINUAR apagado sem número")

    # 1b. leitor com a tela da nota aberta (leitor-teclado: caracteres + Enter)
    bipar(pg, "R0000001")
    ok(pg.locator("#tela-nota").is_visible() and "não é o código da nota" in pg.locator("#tn-erro").inner_text(),
       "bipe de etiqueta na tela da nota: avisa e não sai da tela", pg.locator("#tn-erro").inner_text())
    bipar(pg, CHAVE[:36] + CHAVE[40:])
    ok(pg.locator("#tela-nota").is_visible() and "40 algarismos" in pg.locator("#tn-erro").inner_text(),
       "chave com 40 algarismos: recusa e diz quantos", pg.locator("#tn-erro").inner_text())

    # 2. teclado
    for t in "12345":
        tecla(pg, t)
    ok(pg.locator("#tn-valor").inner_text() == "12345", "teclado: 12345", pg.locator("#tn-valor").inner_text())
    tecla(pg, "⌫")
    ok(pg.locator("#tn-valor").inner_text() == "1234", "apagar tira o último")
    tecla(pg, "Limpar")
    ok(pg.locator("#tn-ok").is_disabled(), "limpar zera e apaga o CONTINUAR")
    for t in "12345":
        tecla(pg, t)
    pg.locator("#tn-ok").click(); pg.wait_for_timeout(400)
    ok(not pg.locator("#tela-nota").is_visible(), "CONTINUAR: a tela da nota some")
    ok(pg.locator("#bloco-mat").is_visible(), "os blocos de pesagem aparecem")
    ok("NF 12.345" in pg.locator("#banner-nf").inner_text(), "faixa mostra NF 12.345", pg.locator("#banner-nf").inner_text())

    # 3. 1ª etiqueta abre a sessão com a nota
    imprimir_aditivo(pg)
    s = sessao_rec(base)
    ok(s is not None and s.get("nota_fiscal") == "12345", "sessão aberta com nota 12345", s and s.get("nota_fiscal"))

    # 4. recarregar
    entrar(pg, base)
    ok(not pg.locator("#tela-nota").is_visible(), "recarregou: não pede a nota de novo")
    ok("NF 12.345" in pg.locator("#banner-nf").inner_text(), "recarregou: faixa com NF 12.345")

    # 5. corrigir pela faixa
    pg.locator("#banner-nf").click(); pg.wait_for_timeout(200)
    ok(pg.locator("#tela-nota").is_visible() and pg.locator("#tn-voltar").is_visible(), "✎ abre a tela com Voltar")
    for t in "999":
        tecla(pg, t)
    pg.locator("#tn-ok").click(); pg.wait_for_timeout(600)
    s = sessao_rec(base)
    ok(s and s.get("nota_fiscal") == "999", "corrigida: servidor grava 999", s and s.get("nota_fiscal"))
    ok("NF 999" in pg.locator("#banner-nf").inner_text(), "faixa mostra NF 999")

    # 6. finalizar → a próxima pede de novo
    sid = s["id"]
    for e in s["etiquetas"]:
        req(base, f"/etiquetas/{e['id']}/bipar", {})
    entrar(pg, base)
    pg.evaluate("() => finalizar()"); pg.wait_for_timeout(2000)
    fim = req(base, f"/sessoes/{sid}")["sessao"]
    ok(fim.get("fim") and fim.get("nota_fiscal") == "999", "finalizou com a nota 999", fim.get("nota_fiscal"))
    senha(pg)   # finalizou a própria: a senha é pedida de novo (encerrouProcesso)
    ok(pg.locator("#tela-nota").is_visible(), "carga seguinte: pede a nota de novo")

    # 6b. bipe da DANFE
    bipar(pg, CHAVE)
    ok(not pg.locator("#tela-nota").is_visible() and "NF 1.352.906" in pg.locator("#banner-nf").inner_text(),
       "bipou a chave: NF 1.352.906 e segue", pg.locator("#banner-nf").inner_text())
    ok("51.254.159/0001-73" in pg.locator("body").inner_text(), "mostra o CNPJ do fornecedor da chave")
    # recarregar antes da 1ª etiqueta: a nota não fica guardada no aparelho
    entrar(pg, base)
    ok(pg.locator("#tela-nota").is_visible(), "recarregou sem pesar: pede a nota de novo")
    bipar(pg, CHAVE)
    # outra pessoa entra antes da 1ª etiqueta: pede de novo
    pg.evaluate("() => iniciarTelaMP()"); pg.wait_for_timeout(800); senha(pg)
    ok(pg.locator("#tela-nota").is_visible(), "outra pessoa entrou sem pesar: pede a nota de novo")
    bipar(pg, CHAVE)
    imprimir_aditivo(pg)
    s = sessao_rec(base)
    ok(s and s.get("nota_fiscal") == "1352906" and s.get("nota_chave") == CHAVE, "sessão com nota e chave bipada",
       s and (s.get("nota_fiscal"), s.get("nota_chave")))

    # 6c. carga fechada em outro aparelho: a próxima não herda a nota
    req(base, f"/sessoes/{s['id']}/cancelar", {})
    pg.evaluate("() => { setQtd(2); return imprimir(); }"); pg.wait_for_timeout(1500)
    ok(pg.locator("#tela-nota").is_visible() and not pg.locator("#banner-nf").is_visible(),
       "carga fechada em outro aparelho: a tela pede a nota de novo")
    ok(sessao_rec(base) is None, "e não abriu sessão nova com a nota velha")

    # 7. sem nota em dois toques
    pg.locator("#tn-sem").click(); pg.wait_for_timeout(200)
    ok(pg.locator("#tela-nota").is_visible() and "Confirmar" in pg.locator("#tn-sem").inner_text(),
       "1º toque em Sem nota só arma")
    pg.locator("#tn-sem").click(); pg.wait_for_timeout(400)
    ok(not pg.locator("#tela-nota").is_visible() and "SEM NOTA" in pg.locator("#banner-nf").inner_text(),
       "2º toque: SEM NOTA e segue")
    imprimir_aditivo(pg)
    s = sessao_rec(base)
    ok(s and s.get("nota_fiscal") == "SEM NOTA", "sessão nova com SEM NOTA", s and s.get("nota_fiscal"))
    req(base, f"/sessoes/{s['id']}/cancelar", {})

    # 7b. revisão do ad181c6
    entrar(pg, base)
    ok(pg.locator("#tela-nota").is_visible(), "sessão cancelada por fora: recarregou e pede a nota")
    bipar(pg, "12345")
    ok(pg.locator("#tela-nota").is_visible() and "nos botões" in pg.locator("#tn-erro").inner_text(),
       "número curto pelo leitor não vira nota", pg.locator("#tn-erro").inner_text())
    # Enter do leitor com uma tecla da tela em foco (o toque deixa o foco no botão)
    tecla(pg, "7"); tecla(pg, "⌫")
    pg.locator("#tela-nota .tn-tecla", has_text="7").first.focus()
    pg.keyboard.type(CHAVE, delay=5); pg.keyboard.press("Enter"); pg.wait_for_timeout(700)
    ok(not pg.locator("#tela-nota").is_visible() and pg.evaluate("() => _nfDigitando") == "",
       "Enter do leitor não aperta a tecla em foco", pg.evaluate("() => _nfDigitando"))
    ok(pg.evaluate("() => document.getElementById('toast').classList.contains('ativo')"), "aviso do CNPJ ainda na tela")
    pg.wait_for_timeout(3200)
    ok(pg.evaluate("() => document.getElementById('toast').classList.contains('ativo')"),
       "aviso do CNPJ fica mais que 2,5 s")
    # app do coletor (onLeu) com a tela da nota aberta
    entrar(pg, base)
    pg.evaluate(f"() => onLeu('{CHAVE}')"); pg.wait_for_timeout(500)
    ok(not pg.locator("#tela-nota").is_visible() and "NF 1.352.906" in pg.locator("#banner-nf").inner_text(),
       "app do coletor: bipe da chave entra como nota")
    # corrigir a nota durante a 1ª impressão: a sessão nasce com a nota nova
    presos = []
    pg.route("**/sessoes", lambda rota: presos.append(rota) if rota.request.method == "POST" else rota.continue_())
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.evaluate("() => { setQtd(2); window._imp = imprimir(); }")
    for _ in range(30):
        if presos:
            break
        pg.wait_for_timeout(100)
    ok(len(presos) == 1, "corrida: a abertura da sessão ficou presa (o caso foi exercitado)", len(presos))
    pg.evaluate("() => { window._corr = confirmarNota('777'); }")
    pg.wait_for_timeout(300)
    ok(pg.evaluate("() => _nfGravando") is True, "corrida: a correção espera a sessão abrir")
    for r in presos:
        r.continue_()
    pg.wait_for_timeout(2500)
    pg.unroute("**/sessoes")
    s = sessao_rec(base)
    ok(s and s.get("nota_fiscal") == "777" and "NF 777" in pg.locator("#banner-nf").inner_text(),
       "corrigiu durante a 1ª impressão: servidor e tela com 777",
       (s and s.get("nota_fiscal"), pg.locator("#banner-nf").inner_text()))
    # sessão fechada por fora, sem outra aberta: recarregar a lista zera a nota
    if s:
        req(base, f"/sessoes/{s['id']}/cancelar", {})
    pg.evaluate("() => restaurarSessoesAbertas()"); pg.wait_for_timeout(800)
    ok(pg.locator("#tela-nota").is_visible() and not pg.locator("#banner-nf").is_visible(),
       "sessão fechada por fora: ao conferir as abertas, pede a nota de novo")
    ok("outro aparelho" in pg.locator("#tn-erro").inner_text(), "e a tela diz por quê", pg.locator("#tn-erro").inner_text())

    # 7c. revisão do f594511
    # lista de sessões abertas pedida ANTES da 1ª impressão e respondida DEPOIS
    bipar(pg, CHAVE)
    velhas = []
    pg.route("**/sessoes/abertas*", lambda rota: velhas.append(rota))
    pg.evaluate("() => { window._rest = restaurarSessoesAbertas(); }")
    for _ in range(30):
        if velhas:
            break
        pg.wait_for_timeout(100)
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.evaluate("() => { setQtd(2); return imprimir(); }"); pg.wait_for_timeout(1500)
    for r in velhas:
        r.fulfill(status=200, content_type="application/json", body='{"ok":true,"sessoes":[]}')
    pg.wait_for_timeout(800)
    pg.unroute("**/sessoes/abertas*")
    ok(len(velhas) == 1 and pg.evaluate("() => estado.sessaoRecebimento") and "NF 1.352.906" in pg.locator("#banner-nf").inner_text(),
       "lista velha chegando depois da 1ª impressão não solta a sessão nova",
       (len(velhas), pg.evaluate("() => estado.sessaoRecebimento")))
    s = sessao_rec(base)
    if s:
        req(base, f"/sessoes/{s['id']}/cancelar", {})
    entrar(pg, base)
    # servidor mudo ao abrir a sessão: a correção da nota não trava calada
    bipar(pg, CHAVE)
    mudos = []
    pg.route("**/sessoes", lambda rota: mudos.append(rota) if rota.request.method == "POST" else rota.continue_())
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.evaluate("() => { setQtd(2); window._imp = imprimir(); }")
    pg.wait_for_timeout(500)
    res = pg.evaluate("() => confirmarNota('888')")
    ok(res is False and "Ainda abrindo" in pg.locator("#tn-erro").inner_text() + pg.locator("body").inner_text(),
       "servidor mudo: a correção da nota desiste em 8 s e diz por quê", res)
    for r in mudos:
        r.continue_()
    pg.unroute("**/sessoes")
    pg.wait_for_timeout(2500)
    pg.evaluate("() => confirmarNota('888')"); pg.wait_for_timeout(500)
    s = sessao_rec(base)
    ok(s and s.get("nota_fiscal") == "888", "depois do teto, a nova tentativa grava a nota no servidor", s and s.get("nota_fiscal"))
    if s:
        req(base, f"/sessoes/{s['id']}/cancelar", {})

    # 1ª impressão recusada (sessão aberta, sem etiqueta) e outra pessoa entra:
    # não pode pesar na sessão da anterior com a nota dela (revisão do bcfbc36)
    entrar(pg, base)
    bipar(pg, CHAVE)
    pg.route("**/print/etiqueta", lambda rota: rota.fulfill(status=409, content_type="application/json",
             body='{"ok":false,"erro":"recusado no teste"}'))
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.evaluate("() => { setQtd(2); return imprimir(); }"); pg.wait_for_timeout(1500)
    pg.unroute("**/print/etiqueta")
    sv = sessao_rec(base)
    ok(sv and not sv.get("etiquetas"), "impressão recusada: ficou sessão aberta sem etiqueta (o caso existe)", sv and sv.get("id"))
    pg.evaluate("() => iniciarTelaMP()"); pg.wait_for_timeout(800); senha(pg); pg.wait_for_timeout(800)
    ok(pg.locator("#tela-nota").is_visible() and not pg.evaluate("() => estado.sessaoRecebimento"),
       "outra pessoa entrou: pede a nota de novo e larga a sessão vazia")
    ok(sessao_rec(base) is None, "e a sessão vazia da anterior foi cancelada")

    # servidor já criou a sessão, resposta ainda a caminho, e a lista de
    # abertas chega nesse meio: não cancela a sessão em voo
    bipar(pg, CHAVE)
    voo = []
    def segura(rota):
        if rota.request.method == "POST":
            voo.append((rota, rota.fetch()))
        else:
            rota.continue_()
    pg.route("**/sessoes", segura)
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.evaluate("() => { setQtd(2); window._imp = imprimir(); }")
    for _ in range(30):
        if voo:
            break
        pg.wait_for_timeout(100)
    pg.evaluate("() => restaurarSessoesAbertas()"); pg.wait_for_timeout(500)
    for rota, resp in voo:
        rota.fulfill(response=resp)
    pg.unroute("**/sessoes")
    # Espera a PRÓPRIA impressão da página terminar (teto 15 s), não um tempo
    # fixo: com a máquina carregada a espera fixa às vezes não bastava.
    pg.evaluate("() => Promise.race([window._imp, new Promise(ok => setTimeout(ok, 15000))])")
    pg.wait_for_timeout(300)
    s = sessao_rec(base)
    ok(len(voo) == 1 and s and len(s.get("etiquetas") or []) == 1,
       "sessão em voo não é cancelada pela lista de abertas; a etiqueta sai nela",
       (len(voo), s and len(s.get("etiquetas") or []), pg.locator("#toast-txt").inner_text(),
        pg.evaluate("() => [estado.sessaoRecebimento, estado.itens.length, estado.notaFiscal, !!(EkoAcesso.bloqueando && EkoAcesso.bloqueando())]")))
    if s:
        req(base, f"/sessoes/{s['id']}/cancelar", {})

    # outra pessoa entra com a 1ª impressão da anterior em voo (revisão do
    # d08b0bd): a etiqueta fica na sessão da anterior, com a nota dela, e a
    # pessoa nova vê a caixa "sessão de outro" — nunca grava a nota dela ali
    entrar(pg, base)
    bipar(pg, CHAVE)
    voo2 = []
    pg.route("**/sessoes", lambda rota: voo2.append(rota) if rota.request.method == "POST" else rota.continue_())
    pg.locator("#grid-mat .opt", has_text="Dessecante").click(); pg.wait_for_timeout(200)
    pg.locator("#grid-forn .opt", has_text=FORN).click(); pg.wait_for_timeout(200)
    pg.evaluate("() => { setQtd(2); window._imp = imprimir(); }")
    for _ in range(30):
        if voo2:
            break
        pg.wait_for_timeout(100)
    pg.evaluate("() => EkoAcesso.encerrar(CHAVE_PIN)"); pg.wait_for_timeout(600); senha(pg, PIN2)
    for r in voo2:
        r.continue_()
    pg.unroute("**/sessoes")
    pg.wait_for_timeout(3000)
    s = sessao_rec(base)
    ok(len(voo2) == 1 and s and s.get("operador") == "TESTE NOTA" and s.get("nota_fiscal") == "1352906"
       and len(s.get("etiquetas") or []) == 1,
       "troca com a abertura em voo: a etiqueta fica na sessão da anterior, com a nota dela",
       s and (s.get("operador"), s.get("nota_fiscal"), len(s.get("etiquetas") or [])))
    ok(pg.evaluate("() => (estado.sessaoInfo.recebimento || {}).operador") == "TESTE NOTA"
       and pg.evaluate("() => !!(EkoAcesso.bloqueando && EkoAcesso.bloqueando())"),
       "a pessoa nova vê a caixa da sessão de outro",
       pg.evaluate("() => (estado.sessaoInfo.recebimento || {}).operador"))
    if s:
        req(base, f"/sessoes/{s['id']}/cancelar", {})
    # recusa do recebimento não aparece no retorno
    msgs = pg.evaluate("""() => { garantirSessao.erro = { recebimento: 'nota recusada' };
        return [semSessao('recebimento').message, semSessao('retorno').message]; }""")
    ok("nota recusada" in msgs[0] and "conexão" in msgs[1], "motivo da recusa é do tipo certo", msgs)

    # 9. largura
    larg = pg.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
    ok(larg[0] <= larg[1] + 1, "sem rolagem para o lado", larg)
    ok(not erros, "sem erro de JavaScript", "; ".join(erros)[:300])
    br.close()


def main():
    porta = 13977
    tmp = Path(tempfile.mkdtemp(prefix="eko_nftela_"))
    base = f"http://localhost:{porta}"
    env = {**os.environ, "EKO_PORT": str(porta), "EKO_PORT_CB": str(porta + 1000), "EKO_PORT_HTTPS": str(porta + 2000),
           "EKO_DB_FILE": str(tmp / "t.db"), "EKO_LOG_DIR": str(tmp / "logs"), "TZ": "America/Sao_Paulo",
           "EKO_PRINT_SIMULAR": "1", "EKO_FECHAR_TELA_SIMULAR": "1"}
    srv = subprocess.Popen(["node", str(REPO / "server.js")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(75):
            try:
                if req(base, "/healthcheck").get("ok"):
                    break
            except Exception:
                pass
            time.sleep(0.2)
        req(base, "/colaboradores/salvar", {"nome": "TESTE NOTA", "pin": PIN, "telas": ["mp"]})
        req(base, "/colaboradores/salvar", {"nome": "OUTRA PESSOA", "pin": PIN2, "telas": ["mp"]})
        with sync_playwright() as pw:
            rodar(pw, base, "Mini PC", {"width": 1366, "height": 768})
            rodar(pw, base, "Coletor TC60", {"width": 360, "height": 640})

            # 8. retorno nunca pede
            print("\n== Retorno")
            br = _navegador(pw)
            pg = br.new_context(viewport={"width": 1366, "height": 768}).new_page()
            pg.goto(base + "/mp-recebimento-retorno.html?aba=retorno&embed=1"); pg.wait_for_timeout(1500)
            if pg.locator("#eko-acesso").count() and pg.locator("#eko-acesso").is_visible():
                for ch in PIN:
                    pg.locator("#eko-kb button", has_text=ch).first.click()
                pg.locator("#eko-kb button.ok").click(); pg.wait_for_timeout(1200)
            ok(not pg.locator("#tela-nota").is_visible(), "retorno: sem tela da nota")
            br.close()
    finally:
        srv.kill()
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{'FALHOU' if falhas else 'OK'}: {len(falhas)} falha(s)")
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
