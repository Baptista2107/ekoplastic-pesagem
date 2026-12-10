"""Teste de navegador: a P3 não pergunta o formato da próxima (10/12/2026, Gustavo).

"deixa normal, que quando bipa sabe qual o formato pela bobina e já entrega os
formatos disponíveis". A P3 tem um formato só (40x50) e roda bobina AD (formato
pela largura): no ✓ finalizou a tela não abre mais "A PRÓXIMA BOBINA VAI CORTAR";
o card pede o bipe com "formato pela bobina" e a bobina bipada decide. A P2
continua perguntando. Sobe o server.js de verdade com banco temporário (nada do
Mini PC), abre o turno nas três sacoleiras e dirige a tela no Chromium da VPS.
Não entra no rodar-todos.js (o Mini PC não tem navegador de teste).

    cd ~/bling-claude && venv/bin/python <repo pesagem>/testes/navegador/p3_proxima_pela_bobina.py \\
        <repo pesagem> /tmp/prints

Confere em 360x640 (TC60) e 390x844:
  1. extrusão 1,60 na P3 → ✓ finalizou → fardos → SEM a janela da próxima; o
     card da P3 vira "BIPE A PRÓXIMA BOBINA · formato pela bobina";
  2. bipa a AD 1,16: o card corta 29 × 39;
  3. ✓ finalizou da AD → milheiros → SEM a janela da próxima;
  4. bipa a extrusão 1,60: o card corta 40 × 50;
  5. P2 (controle): ✓ finalizou ainda abre a janela com os formatos da P2;
  6. nada passa da largura da tela nem do card; sem erro de JS.
Na tela de antes, falha no item 1 (a janela da próxima abre). Sai 1 se falhar."""
import json, os, shutil, sqlite3, subprocess, sys, tempfile, time, urllib.request
from datetime import datetime, timezone
from pathlib import Path
sys.path.insert(0, "/home/ekoplastic/bling-claude")
from playwright.sync_api import sync_playwright
from recorte_extrusao_operador import _navegador

REPO = Path(sys.argv[1]); OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
FORMATOS_P2 = ["30 × 40", "30 × 45", "33 × 46", "35 × 45", "40 × 50", "42 × 53"]
falhas = []

def ok(cond, msg):
    print(("  ✓ " if cond else "  ✗ ") + msg)
    if not cond: falhas.append(msg)

def api(base, metodo, rota, corpo=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    rq = urllib.request.Request(base + rota, data=dados, method=metodo, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(rq, timeout=10) as r: return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")

def rodada(pw, larg, alt, porta):
    tmp = Path(tempfile.mkdtemp(prefix="eko_p3px_"))
    db = tmp / "t.db"; base = f"http://localhost:{porta}"
    env = {**os.environ, "EKO_PORT": str(porta), "EKO_PORT_CB": str(porta + 1000), "EKO_PORT_HTTPS": str(porta + 2000),
           "EKO_DB_FILE": str(db), "EKO_LOG_DIR": str(tmp / "logs"), "TZ": "America/Sao_Paulo", "EKO_PRINT_SIMULAR": "1"}
    srv = subprocess.Popen(["node", str(REPO / "server.js")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(75):
            try:
                if api(base, "GET", "/healthcheck")[0] == 200: break
            except Exception: pass
            time.sleep(0.2)
        api(base, "POST", "/config", {"vps_sacoleiras_url": "http://127.0.0.1:9/x"})
        c = sqlite3.connect(db)
        agora = datetime.now(timezone.utc).isoformat()
        ses = c.execute("""INSERT INTO sessoes (tipo, inicio, fim, fornecedor, bling_status, bling_id)
                           VALUES ('outras', ?, ?, 'IKATUPLAST', 'enviado', '99001')""", (agora, agora)).lastrowid
        c.execute("""INSERT INTO etiquetas (id, seq, tipo, material_key, material_nome, fornecedor, lote, peso, codigo, sku,
                     status, hora_impressao, hora_bipagem, cor, sessao_id)
                     VALUES ('O9973001', 9973001, 'outras', 'BOBINA_AD', 'Bobina AD Verde 1,16', 'IKATUPLAST', '-', 237,
                             'O9973001', 'BOB.VER.1,16', 'bipada', ?, ?, 'Verde', ?)""", (agora, agora, ses))
        # 1,75 só roda 35x45 na P2: sem CLP no teste, o card da P2 não fica em dúvida
        for bid, larg_b in (("E9973001", "1,60"), ("E9973002", "1,60"), ("E9973011", "1,75")):
            c.execute("""INSERT INTO etiquetas (id, seq, tipo, material_key, fornecedor, lote, peso, codigo, sku, status,
                         hora_impressao, cor, largura, tipo_bobina, maquina, operador)
                         VALUES (?, ?, 'extrusao', 'BOBINA', '-', '-', 400, ?, 'BOB-TESTE', 'bipada', ?,
                                 'BRANCO', ?, 'LISA', 'E1', 'TESTE')""", (bid, int(bid[1:]), bid, agora, larg_b))
        c.commit(); c.close()
        s, _ = api(base, "POST", "/bobinas/turno-corte/iniciar", {"turno": "A", "maquinas": ["P1", "P2", "P3"]})
        ok(s == 200, f"[{larg}] turno A aberto em P1, P2 e P3")

        br = _navegador(pw)
        pg = br.new_page(viewport={"width": larg, "height": alt})
        pg.set_default_timeout(5000)
        erros = []
        pg.on("pageerror", lambda e: erros.append(str(e)))
        pg.goto(base + "/retirada-bobinas.html"); pg.wait_for_timeout(1200)
        larga = lambda: pg.evaluate("document.documentElement.scrollWidth") <= larg
        # nenhum card de sacoleira com conteúdo maior que ele (3 colunas no TC60)
        cards_cabem = lambda: pg.evaluate("[...document.querySelectorAll('#sacs .sac')].every(c => c.scrollWidth <= c.clientWidth + 1)")

        def etq(bid):
            c = sqlite3.connect(db)
            try: return c.execute("SELECT status, destino, encerrada_em, formato_cortado FROM etiquetas WHERE id=?", (bid,)).fetchone()
            finally: c.close()

        def montar(bid, maq, nome):
            pg.evaluate(f"onLeu('{bid}')")
            try: pg.wait_for_selector(f".lida .btn-destino[data-destino='{maq}']:not([disabled])")
            except Exception: pass
            b = pg.locator(f".btn-destino[data-destino='{maq}']")
            if b.count() and b.is_enabled(): b.click()
            try: pg.wait_for_selector(f".modal .nomes .chip[data-n='{nome}']")
            except Exception: pass
            chip = pg.locator(f".modal .nomes .chip[data-n='{nome}']")
            if chip.count(): chip.click(); pg.locator("#md-ok").click()
            try: pg.wait_for_function(f"document.querySelector('#sacs').innerText.includes('{bid}') && !document.querySelector('.modal-fundo')")
            except Exception: pass

        def card(maq):
            return pg.locator("#sacs .sac").filter(has=pg.locator(".s-top", has_text=maq)).first

        def finalizar(bid, maq, qtd):
            # montou "há 3 h": com segundos de montada, a trava de fardos por tempo barra
            c = sqlite3.connect(db)
            c.execute("UPDATE etiquetas SET baixa_em = ? WHERE id = ?",
                      (datetime.fromtimestamp(time.time() - 3 * 3600, timezone.utc).isoformat().replace("+00:00", "Z"), bid))
            c.commit(); c.close()
            pg.evaluate("carregarSacoleiras()")
            try: pg.wait_for_function(f"ABERTAS.some(a => a.bobina && a.bobina.id === '{bid}' && Date.now() - Date.parse(a.bobina.baixa_em) > 7200e3)")
            except Exception: pass
            k = card(maq)
            if k.count(): k.locator(".s-acabou").click()
            try: pg.wait_for_selector("#md-fardos")
            except Exception: pass
            if pg.locator("#md-fardos").count():
                pg.locator("#md-fardos").fill(str(qtd)); pg.locator("#md-ok").click()
            # ou abre a janela da próxima, ou o card vira o pedido de bipe
            try: pg.wait_for_function(f"document.querySelector('.modal .prox .chip') || "
                                      f"(!document.querySelector('.modal-fundo') && ABERTAS.some(a => a.sacoleira === '{maq}' && a.aguardando_bipe))")
            except Exception: pass

        # 1. extrusão na P3 → finalizou sem a janela da próxima
        montar("E9973001", "P3", "HOZANA")
        ok(etq("E9973001")[:2] == ("consumida", "P3"), f"[{larg}] E9973001 montada na P3: {etq('E9973001')}")
        ok("40 × 50" in (card("P3").inner_text() if card("P3").count() else ""), f"[{larg}] card da P3 corta 40 × 50")
        finalizar("E9973001", "P3", 3)
        janela = pg.locator(".modal .prox .chip").count()
        ok(janela == 0, f"[{larg}] P3: ✓ finalizou NÃO abre a janela da próxima ({janela} formatos na tela)")
        if janela:   # tela antiga: segue para não travar o resto
            pg.locator(".modal .prox .chip").first.click(); pg.locator("#md-ok").click()
        try: pg.wait_for_function("document.querySelector('#sacs .sac.bipe')")
        except Exception: pass
        bp = pg.locator("#sacs .sac.bipe").first.inner_text() if pg.locator("#sacs .sac.bipe").count() else ""
        ok("BIPE A PRÓXIMA" in bp and "pela bobina" in bp and "?" not in bp,
           f"[{larg}] card da P3: BIPE A PRÓXIMA · formato pela bobina ({bp!r})")
        ok(etq("E9973001")[2] is not None and etq("E9973001")[3] == "40x50", f"[{larg}] E9973001 encerrada em 40x50: {etq('E9973001')}")
        ok(larga() and cards_cabem(), f"[{larg}] pedido de bipe da P3 cabe na largura e no card")
        pg.screenshot(path=str(OUT / f"p3px_{larg}x{alt}_bipe.png"))

        # 2. AD 1,16 bipada → 29 × 39
        montar("O9973001", "P3", "HOZANA")
        txt = card("P3").inner_text() if card("P3").count() else ""
        ok("29 × 39" in txt and "ALTA DENSIDADE" in txt and pg.locator("#sacs .sac.bipe").count() == 0,
           f"[{larg}] AD 1,16 na P3: corta 29 × 39, sem pergunta ({txt[:120]!r})")
        ok(larga() and cards_cabem(), f"[{larg}] AD montada na P3 cabe na largura")
        pg.screenshot(path=str(OUT / f"p3px_{larg}x{alt}_ad.png"))

        # 3. AD finalizada → sem a janela da próxima
        finalizar("O9973001", "P3", 4)
        janela = pg.locator(".modal .prox .chip").count()
        ok(janela == 0, f"[{larg}] P3: ✓ finalizou da AD NÃO abre a janela da próxima ({janela})")
        if janela:
            pg.locator(".modal .prox .chip").first.click(); pg.locator("#md-ok").click()
        try: pg.wait_for_function("document.querySelector('#sacs .sac.bipe')")
        except Exception: pass
        ok(etq("O9973001")[3] == "29x39", f"[{larg}] AD encerrada em 29x39: {etq('O9973001')}")

        # 4. extrusão depois da AD → 40 × 50
        montar("E9973002", "P3", "HOZANA")
        txt = card("P3").inner_text() if card("P3").count() else ""
        ok("40 × 50" in txt and "ALTA DENSIDADE" not in txt, f"[{larg}] extrusão depois da AD: 40 × 50 ({txt[:120]!r})")

        # 5. P2 (controle): a janela da próxima continua
        montar("E9973011", "P2", "GISLENE")
        finalizar("E9973011", "P2", 2)
        prox = [x.strip() for x in pg.locator(".modal .prox .chip").all_inner_texts()]
        ok(prox == FORMATOS_P2, f"[{larg}] P2: ✓ finalizou ainda pergunta, com os formatos da P2: {prox}")
        ok(larga(), f"[{larg}] janela da próxima da P2 cabe na largura")
        pg.screenshot(path=str(OUT / f"p3px_{larg}x{alt}_p2.png"))
        if pg.locator(".modal .prox .chip[data-f='30x45']").count():
            pg.locator(".modal .prox .chip[data-f='30x45']").click(); pg.locator("#md-ok").click()
        try: pg.wait_for_function("ABERTAS.some(a => a.sacoleira === 'P2' && a.aguardando_bipe)")
        except Exception: pass
        bp2 = card("P2").inner_text() if card("P2").count() else ""
        ok("30 × 45" in bp2 and "pela bobina" not in bp2, f"[{larg}] P2 pede o bipe com \"vai cortar 30 × 45\" ({bp2!r})")
        ok(larga() and cards_cabem(), f"[{larg}] P2 e P3 lado a lado cabem na largura")
        ok(not erros, f"[{larg}] sem erro de JS: {erros}")
        br.close()
    finally:
        srv.kill(); srv.wait(timeout=10); shutil.rmtree(tmp, ignore_errors=True)

with sync_playwright() as pw:
    for i, (l, a) in enumerate(((360, 640), (390, 844))):
        print(f"\n— {l}x{a}")
        rodada(pw, l, a, 13964 + i * 3)

print(f"\n{'FALHOU: ' + str(len(falhas)) if falhas else 'OK'}")
sys.exit(1 if falhas else 0)
