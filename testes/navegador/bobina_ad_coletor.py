"""Teste de navegador da bobina alta densidade no coletor (04/12/2026, Gustavo).

A bobina AD (etiqueta O, comprada da IKATUPLAST) monta na P2 (e na P3 desde 10/12), com formato
fixo (1,52 → 38x48), conta MILHEIROS (sem soltos) e não tem Trocar formato; o
REFUGO dela se chama "♻ Sobrou bobina" (08/12/2026). Sobe o server.js de verdade com banco temporário (nada do Mini PC),
cria as bobinas, abre o turno pela API e dirige a tela no Chromium da VPS. Não
entra no rodar-todos.js (o Mini PC não tem navegador de teste).

    cd ~/bling-claude && venv/bin/python <repo pesagem>/testes/navegador/bobina_ad_coletor.py \\
        <repo pesagem> /tmp/prints

Confere em 360x640 (TC60) e 390x844:
  1. a leitura mostra ALTA DENSIDADE 1,52, "Comprada · IKATUPLAST", sem extrusora;
  2. montada na P2, o card diz ALTA DENSIDADE, corta 38 × 48 e só tem
     "✓ Bobina finalizou" e "♻ Sobrou bobina" (sem Trocar formato);
  3. no ✓ Bobina finalizou o formato vem 38 × 48, sem "Outro", e a pergunta é
     MILHEIROS, sem os chips de pacotes soltos;
  4. a próxima bobina escolhe entre os formatos da P2 (sem 38 × 48, nada marcado);
  5. a bobina E seguinte volta a ter Trocar formato e REFUGO;
  6. nada passa da largura da tela;
  7. corrigir pelo histórico (revisão de 04/12): a parte da AD, com a E
     montada, só oferece o formato da AD; a parte da E, com outra AD
     montada, oferece os formatos da P2 ("Outro").
Na tela de antes, falha já no item 1. Sai 1 se falhar."""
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
    tmp = Path(tempfile.mkdtemp(prefix="eko_adnav_"))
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
                     VALUES ('O9980001', 9980001, 'outras', 'BOBINA_AD', 'Bobina AD Preta 1,52', 'IKATUPLAST', '-', 296.7,
                             'O9980001', 'BOB.PT.1,52', 'bipada', ?, ?, 'Preta', ?)""", (agora, agora, ses))
        # 1,75 só roda 35x45 na P2: sem CLP no teste, o card não fica em dúvida
        c.execute("""INSERT INTO etiquetas (id, seq, tipo, material_key, fornecedor, lote, peso, codigo, sku, status,
                     hora_impressao, cor, largura, tipo_bobina, maquina, operador)
                     VALUES ('E9980001', 9980001, 'extrusao', 'BOBINA', '-', '-', 400, 'E9980001', 'BOB-TESTE', 'bipada', ?,
                             'BRANCO', '1,75', 'LISA', 'E1', 'TESTE')""", (agora,))
        c.execute("""INSERT INTO etiquetas (id, seq, tipo, material_key, material_nome, fornecedor, lote, peso, codigo, sku,
                     status, hora_impressao, hora_bipagem, cor, sessao_id)
                     VALUES ('O9980002', 9980002, 'outras', 'BOBINA_AD', 'Bobina AD Verde 1,16', 'IKATUPLAST', '-', 237,
                             'O9980002', 'BOB.VER.1,16', 'bipada', ?, ?, 'Verde', ?)""", (agora, agora, ses))
        c.commit(); c.close()
        s, _ = api(base, "POST", "/bobinas/turno-corte/iniciar", {"turno": "A", "maquinas": ["P2"]})
        ok(s == 200, f"[{larg}] turno A aberto na P2")

        br = _navegador(pw)
        pg = br.new_page(viewport={"width": larg, "height": alt})
        pg.set_default_timeout(5000)
        erros = []
        pg.on("pageerror", lambda e: erros.append(str(e)))
        pg.goto(base + "/retirada-bobinas.html"); pg.wait_for_timeout(1200)
        larga = lambda: pg.evaluate("document.documentElement.scrollWidth") <= larg

        def etq(bid):
            c = sqlite3.connect(db)
            try: return c.execute("SELECT status, destino, encerrada_em, formato_cortado FROM etiquetas WHERE id=?", (bid,)).fetchone()
            finally: c.close()

        def montar(bid, nome):
            # esperas pelo estado (com teto de 5 s), não por tempo fixo
            pg.evaluate(f"onLeu('{bid}')")
            try: pg.wait_for_selector(".lida .btn-destino[data-destino='P2']:not([disabled])")
            except Exception: pass
            lida = pg.locator(".lida").inner_text() if pg.locator(".lida").count() else ""
            b = pg.locator(".btn-destino[data-destino='P2']")
            if b.count() and b.is_enabled(): b.click()
            try: pg.wait_for_selector(f".modal .nomes .chip[data-n='{nome}']")
            except Exception: pass
            chip = pg.locator(f".modal .nomes .chip[data-n='{nome}']")
            if chip.count(): chip.click(); pg.locator("#md-ok").click()
            try: pg.wait_for_function(f"document.querySelector('#sacs .sac.ativa') && "
                                      f"document.querySelector('#sacs').innerText.includes('{bid}') && !document.querySelector('.modal-fundo')")
            except Exception: pass
            return lida

        # 1. leitura
        lida = montar("O9980001", "HOZANA")
        ok("ALTA DENSIDADE" in lida and "1,52" in lida and "Comprada · IKATUPLAST" in lida and "Extrusora" not in lida,
           f"[{larg}] leitura: ALTA DENSIDADE 1,52, comprada da IKATUPLAST: {lida!r}")
        ok(etq("O9980001")[:2] == ("consumida", "P2"), f"[{larg}] AD montada na P2: {etq('O9980001')}")
        # 2. card
        card = pg.locator(".sac.ativa").first
        txt = card.inner_text() if card.count() else ""
        bts = [x.strip() for x in card.locator(".s-bts button").all_inner_texts()] if card.count() else []
        ok("ALTA DENSIDADE" in txt and "38 × 48" in txt, f"[{larg}] card da P2: ALTA DENSIDADE cortando 38 × 48")
        # 08/12/2026 (Gustavo): a sobra da AD volta como as outras → "♻ Sobrou bobina"
        # com 3 sacoleiras (P3, 10/12/2026) o "Bobina" some do botão
        ok(bts == ["✓ finalizou", "♻ Sobrou bobina"],
           f"[{larg}] card da AD: ✓ Bobina finalizou e ♻ Sobrou bobina, sem Trocar formato: {bts}")
        ok(larga(), f"[{larg}] nada passa da largura com a AD montada")
        pg.screenshot(path=str(OUT / f"ad_{larg}x{alt}_montada.png"))
        # 2b. fim de turno com a AD montada: o botão diz milheiros (revisor 04/12)
        pg.evaluate("() => { const a = ABERTAS.find(x => x.sacoleira === 'P2'); perguntarFardos(a.bobina, 'P2', 'turno'); }")
        try: pg.wait_for_selector("#md-ok")
        except Exception: pass
        bt = pg.locator("#md-ok").inner_text() if pg.locator("#md-ok").count() else ""
        ok("milheiros" in bt.lower() and "fardos" not in bt.lower(), f"[{larg}] fim de turno da AD: botão diz milheiros ({bt!r})")
        if pg.locator("#md-cancelar").count(): pg.locator("#md-cancelar").click()
        try: pg.wait_for_selector(".modal-fundo", state="detached")
        except Exception: pass
        # 3. ✓ Bobina finalizou. A bobina "montou há 3 h": com segundos de
        # montada, a trava de fardos por tempo da tela barra os 4 fardos.
        c = sqlite3.connect(db)
        c.execute("UPDATE etiquetas SET baixa_em = ? WHERE id = 'O9980001'",
                  (datetime.fromtimestamp(time.time() - 3 * 3600, timezone.utc).isoformat().replace("+00:00", "Z"),))
        c.commit(); c.close()
        pg.evaluate("carregarSacoleiras()")
        try: pg.wait_for_function("ABERTAS.some(a => a.bobina && Date.now() - Date.parse(a.bobina.baixa_em) > 7200e3)")
        except Exception: pass
        card = pg.locator(".sac.ativa").first
        if card.count(): card.locator(".s-acabou").click()
        try: pg.wait_for_selector("#md-fardos")
        except Exception: pass
        fv = pg.locator("#md-fmt-v").inner_text() if pg.locator("#md-fmt-v").count() else ""
        ok(fv.startswith("38 × 48") and pg.locator("#md-outro").count() == 0,
           f"[{larg}] finalizou: formato 38 × 48 decidido, sem Outro ({fv!r})")
        mod = pg.locator(".modal").first.inner_text() if pg.locator(".modal").count() else ""
        ok("MILHEIROS FECHADOS" in mod and pg.locator(".modal .soltos .chip").count() == 0,
           f"[{larg}] finalizou pergunta MILHEIROS, sem pacotes soltos: {mod[:160]!r}")
        pg.screenshot(path=str(OUT / f"ad_{larg}x{alt}_fardos.png"))
        if pg.locator("#md-fardos").count():
            pg.locator("#md-fardos").fill("4"); pg.locator("#md-ok").click()
        try: pg.wait_for_selector(".modal .prox .chip")
        except Exception: pass
        # 4. próxima bobina
        prox = [x.strip() for x in pg.locator(".modal .prox .chip").all_inner_texts()]
        sel = pg.locator(".modal .prox .chip.sel").count()
        ok(prox == FORMATOS_P2 and sel == 0, f"[{larg}] próxima: formatos da P2, nada marcado: {prox} sel={sel}")
        ok(larga(), f"[{larg}] janela da próxima cabe na largura")
        pg.screenshot(path=str(OUT / f"ad_{larg}x{alt}_proxima.png"))
        if pg.locator(".modal .prox .chip[data-f='35x45']").count():
            pg.locator(".modal .prox .chip[data-f='35x45']").click(); pg.locator("#md-ok").click()
        try: pg.wait_for_function("document.querySelector('#sacs .sac.bipe')")
        except Exception: pass
        e = etq("O9980001")
        ok(e[2] is not None and e[3] == "38x48", f"[{larg}] AD encerrada em 38x48: {e}")
        c = sqlite3.connect(db)
        pc = c.execute("SELECT pacotes, fardos FROM etiquetas WHERE id='O9980001'").fetchone(); c.close()
        ok(pc == (4, 4), f"[{larg}] AD fechou com 4 milheiros: {pc}")
        s, d = api(base, "GET", "/bobinas/abertas")
        p2 = next((x for x in (d or {}).get("sacoleiras", []) if x["sacoleira"] == "P2"), {})
        ok(p2.get("formato_proximo") == "35x45", f"[{larg}] P2 pedindo a próxima em 35x45: {p2.get('formato_proximo')}")
        # 5. bobina E depois: botões de volta
        montar("E9980001", "CARINE")
        card = pg.locator(".sac.ativa").first
        bts = [x.strip() for x in card.locator(".s-bts button").all_inner_texts()] if card.count() else []
        ok(bts == ["✓ finalizou", "Trocar formato", "♻ REFUGO"] and "ALTA DENSIDADE" not in card.inner_text(),
           f"[{larg}] bobina E: Trocar formato e REFUGO de volta: {bts} · E9980001={etq('E9980001')} · "
           f"sacs={pg.locator('#sacs').inner_text()[:200]!r}")
        # 7a. corrigir a parte da AD com a E montada: só 38x48, sem "Outro"
        pg.evaluate("carregarHistorico()")
        try: pg.wait_for_function("HIST['P2|O9980001'] && HIST['P2|O9980001'].partes_turno.length")
        except Exception: pass
        pg.evaluate("() => { editarBobina('P2','O9980001'); }")
        try: pg.wait_for_selector("#md-fardos")
        except Exception: pass
        fv = pg.locator("#md-fmt-v").inner_text() if pg.locator("#md-fmt-v").count() else ""
        ok(fv.startswith("38 × 48") and pg.locator("#md-outro").count() == 0,
           f"[{larg}] corrigir a parte da AD com a E montada: só 38 × 48, sem Outro ({fv!r})")
        if pg.locator("#md-cancelar").count(): pg.locator("#md-cancelar").click()
        # 7b. E sai (2 fardos), entra outra AD; corrigir a parte da E: formatos da P2
        c = sqlite3.connect(db)
        c.execute("UPDATE etiquetas SET baixa_em = ? WHERE id = 'E9980001'",
                  (datetime.fromtimestamp(time.time() - 3 * 3600, timezone.utc).isoformat().replace("+00:00", "Z"),))
        c.commit(); c.close()
        s, d = api(base, "POST", "/bobinas/finalizar", {"sacoleira": "P2", "fardos": 2, "soltos": 0, "formato": "35x45",
                                                         "acabou": True, "formato_proximo": "35x45"})
        ok(s == 200, f"[{larg}] E finalizada com 2 fardos em 35x45: {d}")
        montar("O9980002", "HOZANA")
        pg.evaluate("carregarHistorico()")
        try: pg.wait_for_function("HIST['P2|E9980001'] && HIST['P2|E9980001'].partes_turno.length && ABERTAS.some(a => a.bobina_ad)")
        except Exception: pass
        pg.evaluate("() => { editarBobina('P2','E9980001'); }")
        try: pg.wait_for_selector("#md-fardos")
        except Exception: pass
        tem_outro = pg.locator("#md-outro").count() == 1
        if tem_outro: pg.locator("#md-outro").click()
        chips = [x.strip() for x in pg.locator("#md-fmts .chip").all_inner_texts()]
        ok(tem_outro and "30 × 45" in chips and "38 × 48" not in chips,
           f"[{larg}] corrigir a parte da E com a AD montada: Outro com os formatos da P2 ({chips})")
        if pg.locator("#md-cancelar").count(): pg.locator("#md-cancelar").click()
        ok(not erros, f"[{larg}] sem erro de JS: {erros}")
        br.close()
    finally:
        srv.kill(); srv.wait(timeout=10); shutil.rmtree(tmp, ignore_errors=True)

with sync_playwright() as pw:
    for i, (l, a) in enumerate(((360, 640), (390, 844))):
        print(f"\n— {l}x{a}")
        rodada(pw, l, a, 13926 + i * 3)

print(f"\n{'FALHOU: ' + str(len(falhas)) if falhas else 'OK'}")
sys.exit(1 if falhas else 0)
