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
  7. "Sem nota" só com dois toques.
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


def senha(pg):
    if pg.locator("#eko-acesso").count() and pg.locator("#eko-acesso").is_visible():
        for ch in PIN:
            pg.locator("#eko-kb button", has_text=ch).first.click()
        pg.locator("#eko-kb button.ok").click()
        pg.wait_for_timeout(1200)


def entrar(pg, base):
    pg.goto(base + "/mp-recebimento-retorno.html?aba=recebimento&embed=1")
    pg.wait_for_timeout(1500)
    senha(pg)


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
    pg.evaluate("() => localStorage.removeItem('eko_nf_recebimento')")

    # 1. só a tela da nota
    ok(pg.locator("#tela-nota").is_visible(), "a tela da nota aparece ao entrar")
    ok(not pg.locator("#bloco-mat").is_visible(), "os blocos de pesagem ficam escondidos")
    ok(pg.locator("#tn-ok").is_disabled(), "CONTINUAR apagado sem número")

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
