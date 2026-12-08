"""Sobra de bobina AD pesada como bobina nova em Outras Pesagens (08/12/2026, Gustavo).

Quando alguém pesa a sobra de uma AD que acabou de sair da sacoleira como se
fosse bobina nova, o servidor responde 409 sobra_de (lib/sobra-ad.js) e a tela
pergunta "É a sobra da O…?" antes de imprimir. Sobe o server.js de verdade
(banco temporário, impressão simulada, balança simulada pela rota
/balanca/peso), monta e tira as ADs da P2 pela API e confere:

  1. Mini PC (1366×768): pesar a sobra abre a janela com "É a sobra da
     O9990001 (312,7 kg, saiu da P2 às HH:MM)?"; nada é impresso antes da
     resposta. "Sim, é a sobra" (dois toques) grava UM refugo de 150 kg na
     O9990001 e nenhuma etiqueta nova na sessão.
  2. Mini PC: "Cancelar" fecha sem gravar nada; "Não" com a bobina mexida
     depois da pergunta avisa e não imprime; com o mesmo peso, "Não, é
     bobina nova" imprime a O nova de 150 kg (aparece na lista para bipar).
  3. Coletor TC60 (360×690, UA do app): a janela cabe na largura, botões
     com pelo menos 56 px, e o "Sim" pelo toque funciona.
  4. Nenhum erro de JS.

Na tela de antes (sem a janela) falha no item 1. Não entra no rodar-todos.js
(o Mini PC não tem navegador de teste). Portas 14180/14181/14182.

    cd ~/bling-claude && timeout 300 venv/bin/python -I <repo pesagem>/testes/navegador/sobra_ad_tela.py <repo pesagem> [pasta-prints]

Sai 1 se falhar."""
import json, os, sqlite3, subprocess, sys, tempfile, time, urllib.parse, urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
sys.path.insert(0, "/home/ekoplastic/bling-claude")
from playwright.sync_api import sync_playwright
from recorte_extrusao_operador import _navegador

REPO = Path(sys.argv[1])
PRINTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
if PRINTS: PRINTS.mkdir(parents=True, exist_ok=True)
PIN = "5823"
UA_APP = "Mozilla/5.0 (Linux; Android 14; TC60) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 EkoColetor/2.0"
PORTA = 14180
BASE = f"http://127.0.0.1:{PORTA}"
AD = '[id="it-BOB.VER.1,52"]'
falhas = []


def ok(cond, msg, det=""):
    print(("  ✓ " if cond else "  ✗ ") + msg + ("" if cond or not det else f"  [{det}]"))
    if not cond: falhas.append(msg)


def req(rota, corpo=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    r = urllib.request.Request(BASE + rota, data=dados, headers={"Content-Type": "application/json"} if dados else {})
    try:
        with urllib.request.urlopen(r, timeout=15) as x: return json.loads(x.read())
    except urllib.error.HTTPError as e: return json.loads(e.read() or b"null")


def esperar(pg, expr, timeout=10000):
    try:
        pg.wait_for_function(expr, timeout=timeout, polling=200); return True
    except Exception:
        return False


def senha(pg):
    pg.wait_for_function("() => document.getElementById('eko-acesso') || /ONLINE/.test((document.getElementById('srv-status') || {}).textContent)", timeout=15000, polling=200)
    if pg.locator("#eko-acesso").count():
        for ch in PIN: pg.locator("#eko-kb button", has_text=ch).first.click()
        pg.locator("#eko-kb button.ok").click()
        pg.wait_for_selector("#eko-acesso", state="detached", timeout=15000)
    pg.wait_for_function("() => /ONLINE/.test(document.getElementById('srv-status').textContent)", timeout=15000, polling=200)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="eko_sobra_ad_tela_"))
    db = tmp / "t.db"
    env = {**os.environ, "EKO_PORT": str(PORTA), "EKO_PORT_CB": str(PORTA + 1), "EKO_PORT_HTTPS": str(PORTA + 2),
           "EKO_DB_FILE": str(db), "EKO_LOG_DIR": str(tmp / "logs"), "TZ": "America/Sao_Paulo",
           "EKO_PRINT_SIMULAR": "1", "EKO_FECHAR_TELA_SIMULAR": "1"}
    srv = subprocess.Popen(["node", str(REPO / "server.js")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(300):
            try:
                if req("/healthcheck").get("ok"): break
            except Exception: pass
            time.sleep(0.2)
        req("/config", {"vps_sacoleiras_url": "http://127.0.0.1:9/api/sacoleiras/agora"})
        req("/colaboradores/salvar", {"nome": "TESTE SOBRA", "pin": PIN, "telas": ["mp"]})

        def sql(q, *a):
            c = sqlite3.connect(db)
            try:
                cur = c.execute(q, a); c.commit(); return cur.fetchall()
            finally: c.close()
        agora = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        sql("""INSERT INTO sessoes (tipo, inicio, fim, fornecedor, bling_status, bling_id)
               VALUES ('outras', ?, ?, 'IKATUPLAST', 'enviado', '99001')""", agora, agora)
        ses_velha = sql("SELECT MAX(id) FROM sessoes")[0][0]
        for i in (1, 2, 3, 4):
            sql("""INSERT INTO etiquetas (id, seq, tipo, material_key, material_nome, fornecedor, lote, peso, codigo, sku,
                                          status, hora_impressao, hora_bipagem, cor, sessao_id)
                   VALUES (?, ?, 'outras', 'BOBINA_AD', 'Bobina AD Verde 1,52', 'IKATUPLAST', '-', 312.7, ?, 'BOB.VER.1,52',
                           'bipada', ?, ?, 'Verde', ?)""", f"O999000{i}", 9990000 + i, f"O999000{i}", agora, agora, ses_velha)
        r = req("/bobinas/turno-corte/iniciar", {"turno": "A", "maquinas": ["P2"], "operador": "SUP"})
        ok(r.get("ok"), "turno A aberto na P2", r)

        def sai_da_p2(eid, sobrou=False):
            a = req("/bobinas/baixa", {"id": eid, "destino": "P2", "operador": "HOZANA", "turno": "A"})
            b = req("/bobinas/finalizar", {"sacoleira": "P2", "fardos": 3, "formato": "38x48", "operador": "HOZANA",
                                           **({"refugo": True} if sobrou else {"acabou": True})})
            ok(a.get("ok") and b.get("ok"), f"{eid} montada e tirada da P2 ({'♻ Sobrou bobina' if sobrou else '✓ Bobina finalizou'})", [a, b])
            time.sleep(0.05)
            return sql("SELECT encerrada_em FROM etiquetas WHERE id = ?", eid)[0][0]

        def hora_br(iso):
            d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
            return d.astimezone(ZoneInfo("America/Sao_Paulo")).strftime("%H:%M")

        def refugos(eid): return sql("SELECT COUNT(*) FROM bobina_refugos WHERE etiqueta_id = ?", eid)[0][0]
        def novas(): return sql("SELECT id, peso FROM etiquetas WHERE tipo = 'outras' AND sessao_id != ? AND status != 'cancelada'", ses_velha)

        bal = {"peso": 0.0}
        erros = []
        with sync_playwright() as pw:
            br = _navegador(pw)

            def contexto(w, h, ua=None):
                kw = {"viewport": {"width": w, "height": h}, "device_scale_factor": 1}
                if ua: kw["user_agent"] = ua
                ctx = br.new_context(**kw)
                pg = ctx.new_page(); pg.set_default_timeout(10000)
                pg.on("pageerror", lambda e: erros.append(str(e)))
                pg.route("**/balanca/peso", lambda rota: rota.fulfill(status=200, content_type="application/json",
                         body=json.dumps({"ok": True, "portaAberta": True, "peso": bal["peso"], "estavel": True})))
                if ua:   # app do coletor: a tela abre direto
                    pg.goto(BASE + "/outras-pesagens.html", wait_until="domcontentloaded", timeout=30000)
                    senha(pg)
                    return ctx, pg, pg
                # Mini PC: a tela abre dentro do quadro do menu (seguranca-saida.js)
                pg.goto(BASE + "/?tela=" + urllib.parse.quote("/outras-pesagens.html", safe=""),
                        wait_until="domcontentloaded", timeout=30000)
                fr = None
                for _ in range(150):
                    fr = next((x for x in pg.frames if urllib.parse.urlparse(x.url).path == "/outras-pesagens.html"), None)
                    if fr: break
                    pg.wait_for_timeout(200)
                fr.wait_for_load_state("domcontentloaded"); senha(fr)
                return ctx, pg, fr

            def pesar(pg, kg):
                bal["peso"] = kg
                return esperar(pg, f"() => document.getElementById('peso-val').textContent === {json.dumps(f'{kg:.1f}')}")

            def pesar_e_imprimir(pg, kg):
                bal["peso"] = 0.0
                esperar(pg, "() => document.getElementById('peso-val').textContent === '0.0'")
                pg.wait_for_timeout(600)
                pesar(pg, kg)
                okb = esperar(pg, "() => !document.getElementById('btn-imprimir').disabled")
                ok(okb, f"IMPRIMIR liberado com {kg} kg na balança")
                pg.locator("#btn-imprimir").click()

            # ── 1. Mini PC: Sim ──────────────────────────────────────
            print("\n[1] Mini PC 1366×768: sobra reconhecida → Sim")
            enc1 = sai_da_p2("O9990001")
            ctx, janela, pg = contexto(1366, 768)
            pg.locator(AD).click()
            imp0 = len(list((tmp / "logs" / "print-simulado").glob("*"))) if (tmp / "logs" / "print-simulado").exists() else 0
            pesar_e_imprimir(pg, 153.3)
            aberta = esperar(pg, "() => document.getElementById('modal-sobra') && document.getElementById('modal-sobra').classList.contains('on')")
            ok(aberta, "a janela 'É a sobra?' abre em vez de imprimir")
            perg = pg.locator("#sobra-pergunta").inner_text() if aberta else ""
            esperado = f"É a sobra da O9990001 (312,7 kg, saiu da P2 às {hora_br(enc1)})?"
            ok(perg == esperado, f"pergunta: {esperado!r}", perg)
            imp1 = len(list((tmp / "logs" / "print-simulado").glob("*"))) if (tmp / "logs" / "print-simulado").exists() else 0
            ok(imp1 == imp0 and not novas(), "nada impresso nem gravado antes da resposta", [imp1 - imp0, novas()])
            if PRINTS: janela.screenshot(path=str(PRINTS / "sobra_minipc_pergunta.png"))
            if aberta:
                bts = pg.locator("#sobra-opcoes button").all_inner_texts()
                ok(bts == ["Sim, é a sobra"], f"uma candidata: um botão 'Sim, é a sobra': {bts}")
                pg.locator("#sobra-opcoes button").first.dblclick()
                esperar(pg, "() => !document.getElementById('modal-sobra').classList.contains('on')")
                esperar(pg, "() => /Sobra da O9990001/.test(document.getElementById('toast-area').textContent)")
            pg.wait_for_timeout(800)
            ok(refugos("O9990001") == 1, f"Sim (dois toques): UM refugo na O9990001 ({refugos('O9990001')})")
            rf = sql("SELECT peso, tara FROM bobina_refugos WHERE etiqueta_id = 'O9990001'")
            ok(rf and rf[0] == (150.0, 3.3), f"refugo de 150 kg (153,3 − tubete 3,3): {rf}")
            ok(not novas(), f"nenhuma etiqueta nova na pesagem: {novas()}")
            ok("Sobra da O9990001" in pg.locator("#toast-area").inner_text(), "aviso: sobra de volta ao estoque")

            # ── 2. Mini PC: Cancelar e Não ───────────────────────────
            print("\n[2] Mini PC: Cancelar, depois Não, é bobina nova")
            sai_da_p2("O9990002")
            pesar_e_imprimir(pg, 153.3)
            aberta = esperar(pg, "() => document.getElementById('modal-sobra').classList.contains('on')")
            ok(aberta and "O9990002" in pg.locator("#sobra-pergunta").inner_text(), "pergunta da O9990002 (a que saiu por último)")
            if aberta: pg.locator("#modal-sobra button", has_text="Cancelar").click()
            fechou = esperar(pg, "() => !document.getElementById('modal-sobra').classList.contains('on')")
            pg.wait_for_timeout(500)
            ok(fechou and not novas() and refugos("O9990002") == 0, "Cancelar: fecha sem gravar nada", novas())
            ok(esperar(pg, "() => !document.getElementById('btn-imprimir').disabled"), "IMPRIMIR volta a ficar liberado")
            # "Não" com a bobina mexida depois da pergunta: não imprime outro peso (revisor 08/12)
            pg.locator("#btn-imprimir").click()
            aberta = esperar(pg, "() => document.getElementById('modal-sobra').classList.contains('on')")
            pesar(pg, 160.0)
            if aberta: pg.locator("#btn-sobra-nao").click()
            avisou = esperar(pg, "() => /peso na balança mudou/.test(document.getElementById('toast-area').textContent)")
            pg.wait_for_timeout(800)
            ok(aberta and avisou and not novas(), f"Não com o peso mudado (153,3 → 160,0): avisa e não imprime ({novas()})")
            pesar(pg, 153.3)
            ok(esperar(pg, "() => !document.getElementById('btn-imprimir').disabled"), "de volta a 153,3: IMPRIMIR liberado")
            pg.locator("#btn-imprimir").click()
            aberta = esperar(pg, "() => document.getElementById('modal-sobra').classList.contains('on')")
            if aberta: pg.locator("#btn-sobra-nao").click()
            gravou = esperar(pg, "() => document.querySelectorAll('#hist-lista .hist-item.pendente').length === 1")
            nv = novas()
            ok(aberta and gravou and len(nv) == 1 and nv[0][1] == 150.0 and refugos("O9990002") == 0,
               f"Não, é bobina nova: imprime a O nova de 150 kg, na lista para bipar ({nv})")
            ctx.close()

            # ── 3. Coletor 360×690 ───────────────────────────────────
            # revisor de 7938a2b: duas O do mesmo item aguardando repesagem; a
            # sobra é da MAIS ANTIGA (O9990003). A tela mostra um botão por O.
            print("\n[3] Coletor TC60 360×690: várias candidatas, uma por botão")
            sql("UPDATE sessoes SET fim = ?, bling_status = 'enviado' WHERE fim IS NULL AND tipo = 'outras'", agora)
            enc3 = sai_da_p2("O9990003", sobrou=True)
            enc4 = sai_da_p2("O9990004", sobrou=True)
            ctx, janela, pg = contexto(360, 690, UA_APP)
            pg.locator(AD).click()
            pesar_e_imprimir(pg, 153.3)
            aberta = esperar(pg, "() => document.getElementById('modal-sobra').classList.contains('on')")
            ok(aberta and pg.locator("#sobra-pergunta").inner_text() == "Esta bobina é a sobra de qual destas?",
               "pergunta 'de qual destas?' no coletor")
            bts = pg.locator("#sobra-opcoes button").all_inner_texts() if aberta else []
            esp = [f"O9990004 · P2 · saiu às {hora_br(enc4)} · 312,7 kg · aguardando repesagem",
                   f"O9990003 · P2 · saiu às {hora_br(enc3)} · 312,7 kg · aguardando repesagem"]
            ok(bts[:2] == esp and len(bts) == 3 and bts[2].startswith("O9990002 · P2 · saiu às ") and "aguardando" not in bts[2],
               "um botão por O: as duas aguardando (mais nova primeiro) e a O9990002 que só acabou", bts)
            med = pg.evaluate("""() => { const w = document.documentElement.clientWidth, fora = [], peq = [];
                for (const e of document.querySelectorAll('#modal-sobra *')) { const b = e.getBoundingClientRect();
                  if (!b.width || !b.height) continue;
                  if (b.right > w + 1 || b.left < -1) fora.push((e.id || e.tagName) + ' ' + Math.round(b.left) + '..' + Math.round(b.right));
                  if (e.tagName === 'BUTTON' && (b.height < 55.5 || b.width < 55.5)) peq.push((e.id || e.textContent) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height)); }
                return { fora, peq }; }""")
            ok(not med["fora"], f"janela cabe em 360 px: {med['fora']}")
            ok(not med["peq"], f"botões da janela com pelo menos 56 px: {med['peq']}")
            if PRINTS: janela.screenshot(path=str(PRINTS / "sobra_coletor_pergunta.png"))
            if aberta: pg.locator("#sobra-opcoes button", has_text="O9990003").click()
            esperar(pg, "() => !document.getElementById('modal-sobra').classList.contains('on')")
            pg.wait_for_timeout(600)
            ok(refugos("O9990003") == 1 and refugos("O9990004") == 0 and not novas()[1:],
               f"botão da O9990003: a sobra vai para ela, não para a O9990004 ({refugos('O9990003')}/{refugos('O9990004')})")
            ctx.close()
            ok(not erros, f"sem erro de JS: {erros}")
    finally:
        srv.kill()
    print("\nOK" if not falhas else f"\n{len(falhas)} FALHA(S)")
    sys.exit(1 if falhas else 0)


if __name__ == "__main__":
    main()
