"""Teste de navegador: sacola de MILHEIRO na tela Produto acabado (04/12/2026).

Gustavo: a sacola da bobina alta densidade sai só da P2 (38x48 / 29x39), na
cor da bobina (Preta ou Verde), e é lançada em MILHEIROS. Sobe o server.js
de verdade com banco temporário e dirige a tela a 360 x 690 (TC60):

  1. P2 → 38 × 48: só as cores Preta/Verde de milheiro aparecem, a contagem
     vira MILHEIROS, com o campo de kg opcional; lança 12 milheiros + 14,5 kg
     e a lista mostra "12 milheiros";
  2. a P1 não oferece 38 × 48 (formato indisponível);
  3. revisão (04/12): P2 38x48 Preta milheiro 10 → troca para P1 → 50 × 60:
     a cor e a quantidade do milheiro não ficam presas (botão travado até
     escolher cor e fardos), e o lançamento de fardos sai normal;
  4. o inverso: P1 50x60 Preta 100 → P2 → 38 × 48: a cor da casa e os 100
     fardos não viram "100 milheiros";
  4b. kg digitado no milheiro, troca para 30 × 40 na mesma P2 e volta: o kg
     some (não vai parar no próximo milheiro);
  5. nada passa da largura; sem erro de JS.
  6. (revisor 11/12) sem o /fardos.js (404): a tela abre igual, sem erro de
     JS, e o texto dos milheiros continua certo (a tela não para inteira).
Sai 1 se falhar.

    cd ~/bling-claude && LD_LIBRARY_PATH=~/bling-claude/.chrome-libs venv/bin/python -I <repo>/testes/navegador/pa_milheiro.py <repo> [porta]
"""
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
sys.path.insert(0, "/home/ekoplastic/bling-claude")
from playwright.sync_api import sync_playwright
from recorte_extrusao_operador import _navegador

REPO = Path(sys.argv[1])
PORTA = int(sys.argv[2]) if len(sys.argv) > 2 else 14170
BASE = f"http://127.0.0.1:{PORTA}"
PIN = "5824"
falhas = []

def ok(cond, msg, det=""):
    print(("  ✓ " if cond else "  ✗ ") + msg + ("" if cond or not det else f"  [{det}]"))
    if not cond: falhas.append(msg)

def req(rota, corpo=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    r = urllib.request.Request(BASE + rota, data=dados, headers={"Content-Type": "application/json"} if dados else {})
    with urllib.request.urlopen(r, timeout=10) as x: return json.loads(x.read())

def senha(pg):
    try: pg.wait_for_selector("#eko-acesso", state="visible", timeout=8000)
    except Exception: return
    for ch in PIN: pg.locator("#eko-kb button", has_text=ch).first.click()
    pg.locator("#eko-kb button.ok").click()
    pg.wait_for_selector("#eko-acesso", state="detached", timeout=8000)

tmp = Path(tempfile.mkdtemp(prefix="eko_pamil_nav_"))
env = {**os.environ, "EKO_PORT": str(PORTA), "EKO_PORT_CB": str(PORTA + 1), "EKO_PORT_HTTPS": str(PORTA + 2),
       "EKO_DB_FILE": str(tmp / "t.db"), "EKO_LOG_DIR": str(tmp / "logs"), "TZ": "America/Sao_Paulo",
       "EKO_PRINT_SIMULAR": "1", "EKO_FECHAR_TELA_SIMULAR": "1"}
srv = subprocess.Popen(["node", str(REPO / "server.js")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
try:
    for _ in range(75):
        try: req("/healthcheck"); break
        except Exception: time.sleep(0.2)
    req("/config", {"vps_sacoleiras_url": "http://127.0.0.1:9/api/sacoleiras/agora"})
    req("/colaboradores/salvar", {"nome": "TESTE PA MIL", "pin": PIN, "telas": ["pa"]})
    with sync_playwright() as pw:
        br = _navegador(pw)
        # como o app do coletor abre a tela (fora do app ela volta ao início)
        ctx = br.new_context(viewport={"width": 360, "height": 690}, device_scale_factor=2, locale="pt-BR",
                             has_touch=True, is_mobile=True,
                             user_agent="Mozilla/5.0 (Linux; Android 14; TC60) AppleWebKit/537.36 (KHTML, like Gecko) "
                                        "Chrome/120.0 Mobile Safari/537.36 EkoColetor/2.0")
        pg = ctx.new_page()
        pg.set_default_timeout(6000)
        erros = []
        pg.on("pageerror", lambda e: erros.append(str(e)))
        pg.goto(BASE + "/produto-acabado.html")
        senha(pg)
        try: pg.wait_for_selector("#turno-A .turno-iniciar", timeout=15000)
        except Exception:
            print("ERROS JS:", erros); print("TEXTO:", pg.locator("body").inner_text()[:400]); raise
        pg.locator("#turno-A .turno-iniciar").click()
        pg.wait_for_selector("#main.on", timeout=15000)
        vis = lambda sel: pg.locator(sel).is_visible()
        botao = lambda: pg.locator("#btn-add").is_enabled()

        # 1. milheiro na P2
        pg.locator("#maq-P2").click(); pg.locator("[id='fmt-38x48']").click()
        ok(vis("#cor-MILPT") and vis("#cor-MILVER") and not vis("#cor-PT") and not vis("#cor-REC"),
           "38 × 48: só Preta/Verde de milheiro")
        ok(pg.locator("#qtd-un").inner_text() == "MILHEIROS" and vis("#mil-kg"), "contagem em MILHEIROS, com kg opcional")
        pg.locator("#cor-MILPT").click()
        pg.evaluate("setFardos(12)")
        pg.locator("#mil-kg").fill("14,5")
        ok(botao(), "botão liberado com Preta, 12 milheiros e 14,5 kg")
        pg.locator("#btn-add").click()
        pg.wait_for_function("document.querySelector('#list-body').innerText.includes('12 milheiros')")
        lista = pg.locator("#list-body").inner_text()
        ok("MILHEIRO.PRETO.38X48" in lista and "14,5 kg" in lista, "lista: 12 milheiros, SKU e kg", lista[:160])
        ok("12 milheiros" in pg.locator("#list-resumo").inner_text(), "resumo da lista conta milheiros",
           pg.locator("#list-resumo").inner_text())

        # 2. P1 sem 38x48
        pg.locator("#maq-P1").click()
        ok("indisponivel" in (pg.locator("[id='fmt-38x48']").get_attribute("class") or ""), "P1: 38 × 48 indisponível")

        # 3. milheiro → troca de máquina → fardo
        pg.locator("#maq-P2").click(); pg.locator("[id='fmt-38x48']").click(); pg.locator("#cor-MILPT").click()
        pg.evaluate("setFardos(10)")
        pg.locator("#maq-P1").click(); pg.locator("[id='fmt-50x60']").click()
        prev = pg.locator("#preview").inner_text()
        ok(not botao() and vis("#cor-PT") and not vis("#cor-MILPT") and pg.locator("#qtd-un").inner_text() == "FARDOS",
           "P2 milheiro → P1 50 × 60: cor e quantidade do milheiro não ficam presas", prev)
        pg.locator("#cor-PT").click(); pg.evaluate("setFardos(4)")
        pg.locator("#btn-add").click()
        pg.wait_for_function("document.querySelector('#list-body').innerText.includes('50 × 60')")
        ok("100 kg" in pg.locator("#list-body").inner_text(), "fardo da casa lançado normal (4 fardos = 100 kg)")

        # 4. fardo → troca de máquina → milheiro
        pg.locator("#maq-P1").click(); pg.locator("[id='fmt-50x60']").click(); pg.locator("#cor-PT").click()
        pg.evaluate("setFardos(100)")
        pg.locator("#maq-P2").click(); pg.locator("[id='fmt-38x48']").click()
        prev = pg.locator("#preview").inner_text()
        ok(not botao() and "100" not in prev, "P1 Preta 100 fardos → P2 38 × 48: não vira 100 milheiros", prev)

        # 4b. kg do milheiro não sobra na troca de formato na mesma máquina
        pg.locator("#cor-MILPT").click(); pg.evaluate("setFardos(10)"); pg.locator("#mil-kg").fill("12,5")
        pg.locator("[id='fmt-30x40']").click(); pg.locator("[id='fmt-38x48']").click()
        ok(pg.locator("#mil-kg").input_value() == "", "kg do milheiro some ao trocar 38x48 → 30x40 → 38x48",
           pg.locator("#mil-kg").input_value())
        ok(pg.evaluate("document.documentElement.scrollWidth") <= 360, "nada passa da largura (360)")
        ok(not erros, f"sem erro de JS: {erros}")
        pg.screenshot(path=str(tmp.parent / "pa_milheiro_360.png"))

        # 6. /fardos.js faltando (404): a tela não pode parar inteira
        pg2 = ctx.new_page()
        pg2.set_default_timeout(6000)
        erros2 = []
        pg2.on("pageerror", lambda e: erros2.append(str(e)))
        pg2.route("**/fardos.js*", lambda rota: rota.fulfill(status=404, body="404 Not Found"))
        pg2.goto(BASE + "/produto-acabado.html")
        senha(pg2)
        pg2.wait_for_function("typeof finalizar === 'function'", timeout=15000)
        ok(pg2.evaluate("typeof EkoFardos") == "undefined", "sem /fardos.js: o módulo não carregou (404 de propósito)")
        txt = pg2.evaluate("(() => { try { return [txtMil(12), txtMil(1), txtMil(undefined)].join('|'); } "
                           "catch (e) { return 'ERRO: ' + e.message; } })()")
        ok(txt == "12 milheiros|1 milheiro|0 milheiros", "sem /fardos.js: o texto dos milheiros continua certo", txt)
        ok(not erros2, f"sem /fardos.js: sem erro de JS: {erros2}")
        pg2.close()
        br.close()
finally:
    srv.kill(); srv.wait(timeout=10); shutil.rmtree(tmp, ignore_errors=True)

print(f"\n{'FALHOU: ' + str(len(falhas)) if falhas else 'OK'}")
sys.exit(1 if falhas else 0)
