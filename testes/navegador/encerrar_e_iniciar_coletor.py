"""Teste de navegador do "Encerrar turno" que JÁ INICIA O PRÓXIMO (07/12/2026, Gustavo).

Às 18h o A→EXTRA ficava ~17 min sem turno (mediana; até 73 min) com a sacoleira
cortando em 16 dos 30 vãos. O Encerrar do coletor ganhou "JÁ INICIAR O PRÓXIMO
TURNO": encerra e abre o próximo com a mesma hora. A regra (sugestão pela hora do
Mini PC, trava de repetição) é do servidor e está testada no Node em
testes/turno-corte-hora.js; aqui só o que se vê e o toque.

Sobe o server.js de verdade com banco temporário (nada do Mini PC), abre o A nas
duas sacoleiras pela API e dirige a tela no Chromium da VPS. A sugestão do servidor
é trocada pelo teste (page.route), para não depender da hora em que roda.
Não entra no rodar-todos.js (o Mini PC não tem navegador de teste).

    cd ~/bling-claude && venv/bin/python <repo pesagem>/testes/navegador/encerrar_e_iniciar_coletor.py \\
        <repo pesagem> /tmp/prints

Confere em 360x640 (TC60), 390x844 e 414x896:
  1. sem sugestão (fim do A): nenhum chip marcado, e Encerrar sem tocar no próximo
     avisa e NÃO manda nada ao servidor;
  2. tocar em "Turno C" + Encerrar → um POST com proximo C e os turnos vistos; no
     banco o A fecha e o C abre nas duas com a MESMA hora; o card mostra o C;
  3. com sugestão A (fim do C): o chip "Turno A" já vem marcado;
  4. "Nenhum" → só encerra (as duas ficam sem turno);
  5. o botão Encerrar e os chips cabem na largura da tela.
Sem a mudança (tela de antes) falha já no item 1. Sai 1 se falhar."""
import json, os, shutil, sqlite3, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
sys.path.insert(0, "/home/ekoplastic/bling-claude")
from playwright.sync_api import sync_playwright
from recorte_extrusao_operador import _navegador

REPO = Path(sys.argv[1]); OUT = Path(sys.argv[2]); OUT.mkdir(parents=True, exist_ok=True)
os.environ["TZ"] = "America/Sao_Paulo"; time.tzset()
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
    tmp = Path(tempfile.mkdtemp(prefix="eko_encini_"))
    db = tmp / "t.db"; base = f"http://localhost:{porta}"
    env = {**os.environ, "EKO_PORT": str(porta), "EKO_PORT_CB": str(porta + 1000), "EKO_PORT_HTTPS": str(porta + 2000),
           "EKO_DB_FILE": str(db), "EKO_LOG_DIR": str(tmp / "logs"), "TZ": "America/Sao_Paulo", "EKO_PRINT_SIMULAR": "1"}
    srv = subprocess.Popen(["node", str(REPO / "server.js")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    br = None
    try:
        for _ in range(75):
            try:
                if api(base, "GET", "/healthcheck")[0] == 200: break
            except Exception: pass
            time.sleep(0.2)
        api(base, "POST", "/config", {"vps_sacoleiras_url": "http://127.0.0.1:9/x"})
        s, _ = api(base, "POST", "/bobinas/turno-corte/iniciar", {"turno": "A", "maquinas": ["P1", "P2"]})
        ok(s == 200, f"[{larg}] turno A aberto nas duas")
        abertos = lambda: sqlite3.connect(db).execute(
            "SELECT maquina, turno, inicio FROM turnos_corte WHERE fim IS NULL ORDER BY maquina").fetchall()

        sugestao = {"v": None}   # o que o "servidor" sugere nesta etapa

        def troca_sugestao(route):
            r = route.fetch(); d = r.json(); d["proximo_sugerido"] = sugestao["v"]
            route.fulfill(response=r, json=d)

        posts = []
        br = _navegador(pw)
        pg = br.new_page(viewport={"width": larg, "height": alt})
        pg.set_default_timeout(5000)
        pg.add_init_script("try{ localStorage.setItem('eko_bipador_1311','GUERBY'); }catch(e){}")
        pg.route("**/bobinas/turno-corte", troca_sugestao)
        pg.on("request", lambda rq: posts.append(json.loads(rq.post_data or "{}"))
              if rq.method == "POST" and rq.url.endswith("/bobinas/turno-corte/encerrar") else None)
        pg.goto(base + "/retirada-bobinas.html"); pg.wait_for_timeout(1200)

        def abrir_encerrar():
            pg.evaluate("carregarTurnoCorte()"); pg.wait_for_timeout(600)
            pg.locator("#turno-corte button", has_text="Encerrar turno").click()
            pg.wait_for_selector("#md-proximo")

        # 1. sem sugestão: nada marcado; Encerrar sem escolher avisa e não manda nada
        abrir_encerrar()
        chips = pg.locator("#md-proximo .chip")
        nomes = [c.strip() for c in chips.all_inner_texts()]
        ok(nomes == ["Turno A", "Turno C", "Extra", "Nenhum"], f"[{larg}] chips do próximo: {nomes}")
        ok(pg.locator("#md-proximo .chip.sel").count() == 0, f"[{larg}] sem sugestão (fim do A): nenhum chip marcado")
        ok("toque no próximo turno" in pg.locator("#md-resumo").inner_text().lower(), f"[{larg}] resumo pede para tocar no próximo")
        pg.fill("#md-senha", "1234")
        pg.locator("#md-ok").click(); pg.wait_for_timeout(500)
        ok(len(posts) == 0, f"[{larg}] Encerrar sem escolher o próximo NÃO manda nada ao servidor")
        ok(len(abertos()) == 2 and all(t == "A" for _, t, _ in abertos()), f"[{larg}] o A segue aberto nas duas")
        # 5. cabe na largura
        larguras = pg.evaluate("""[...document.querySelectorAll('#md-proximo .chip, #md-ok')]
                                  .map(e=>e.getBoundingClientRect()).map(r=>[r.left, r.right])""")
        ok(all(l >= 0 and r <= larg + 0.5 for l, r in larguras), f"[{larg}] chips e botão dentro da largura da tela")
        pg.screenshot(path=str(OUT / f"encerrar_proximo_{larg}x{alt}_escolher.png"))

        # 2. toca em Turno C e encerra: fecha o A e abre o C com a mesma hora
        pg.locator("#md-proximo .chip", has_text="Turno C").click()
        ok("já começa" in pg.locator("#md-resumo").inner_text(), f"[{larg}] resumo diz que já começa o C")
        ids_antes = [r[0] for r in sqlite3.connect(db).execute("SELECT id FROM turnos_corte WHERE fim IS NULL ORDER BY id")]
        pg.locator("#md-ok").click(); pg.wait_for_timeout(1500)
        ok(len(posts) == 1 and posts[0].get("proximo") == "C" and sorted(posts[0].get("turnos_ids") or []) == ids_antes,
           f"[{larg}] um POST com proximo C e os turnos que a tela viu: {posts}")
        c = sqlite3.connect(db)
        fechados = c.execute("SELECT maquina, fim FROM turnos_corte WHERE id IN (%s) ORDER BY maquina"
                             % ",".join(map(str, ids_antes))).fetchall()
        ab = abertos()
        ok(len(ab) == 2 and all(t == "C" for _, t, _ in ab) and [f for _, f in fechados] == [i for _, _, i in ab],
           f"[{larg}] no banco: A fechado e C aberto nas duas com a MESMA hora ({fechados} × {ab})")
        pg.keyboard.press("Escape"); pg.evaluate("document.querySelectorAll('.modal-fundo').forEach(e=>e.remove())")
        pg.evaluate("carregarTurnoCorte()"); pg.wait_for_timeout(600)
        ok("Turno C" in pg.locator("#turno-corte").inner_text(), f"[{larg}] o card do turno mostra o C")
        pg.screenshot(path=str(OUT / f"encerrar_proximo_{larg}x{alt}_card.png"))

        # 3. com sugestão A (fim do C): o chip A já vem marcado
        sugestao["v"] = "A"
        abrir_encerrar()
        marcados = [c.strip() for c in pg.locator("#md-proximo .chip.sel").all_inner_texts()]
        ok(marcados == ["Turno A"], f"[{larg}] sugestão A: o chip Turno A já vem marcado ({marcados})")

        # 4. "Nenhum" → só encerra
        pg.locator("#md-proximo .chip", has_text="Nenhum").click()
        ok("fora de turno" in pg.locator("#md-resumo").inner_text(), f"[{larg}] Nenhum: resumo diz que fica fora de turno")
        pg.fill("#md-senha", "1234")
        pg.locator("#md-ok").click(); pg.wait_for_timeout(1500)
        ok(len(posts) == 2 and posts[1].get("proximo") == "" and len(abertos()) == 0,
           f"[{larg}] Nenhum: POST sem próximo e as duas sem turno ({posts[-1:]}, {abertos()})")

        # 6. revisor de 50d84f6: abrir o Encerrar RELÊ o turno (sugestão velha) e,
        #    se outro aparelho trocou o turno no meio, o 409 fecha a tela e recarrega
        pg.evaluate("document.querySelectorAll('.modal-fundo').forEach(e=>e.remove())")
        s, _ = api(base, "POST", "/bobinas/turno-corte/iniciar", {"turno": "A", "maquinas": ["P1", "P2"]})
        gets = []
        pg.on("request", lambda rq: gets.append(1) if rq.method == "GET" and rq.url.endswith("/bobinas/turno-corte") else None)
        sugestao["v"] = "C"
        pg.evaluate("carregarTurnoCorte()"); pg.wait_for_timeout(600)   # card com o A aberto
        pg.evaluate("TC.proximo_sugerido='A'")            # o que estava na tela (velho)
        antes = len(gets)
        pg.locator("#turno-corte button", has_text="Encerrar turno").click()
        pg.wait_for_selector("#md-proximo")
        marcados = [c.strip() for c in pg.locator("#md-proximo .chip.sel").all_inner_texts()]
        ok(len(gets) > antes and marcados == ["Turno C"],
           f"[{larg}] abrir o Encerrar relê o turno: vale a sugestão NOVA (C), não a velha (A): {marcados}")
        ids = [r[0] for r in sqlite3.connect(db).execute("SELECT id FROM turnos_corte WHERE fim IS NULL ORDER BY id")]
        s, _ = api(base, "POST", "/bobinas/turno-corte/encerrar",
                   {"senha": "1234", "maquinas": ["P1", "P2"], "proximo": "EXTRA", "turnos_ids": ids})
        ok(s == 200, f"[{larg}] outro aparelho troca para EXTRA enquanto a tela está aberta")
        pg.fill("#md-senha", "1234")
        pg.locator("#md-ok").click(); pg.wait_for_timeout(1500)
        ok(pg.locator("#md-proximo").count() == 0, f"[{larg}] o 409 (turno mudou) fecha a tela do Encerrar")
        ok("Extra" in pg.locator("#turno-corte").inner_text(), f"[{larg}] e o card já mostra o Extra (recarregou)")
        ok(all(t == "EXTRA" for _, t, _ in abertos()) and len(abertos()) == 2, f"[{larg}] o EXTRA do outro aparelho segue aberto")
    finally:
        try:
            if br: br.close()
        except Exception: pass
        srv.kill(); srv.wait(timeout=10); shutil.rmtree(tmp, ignore_errors=True)


with sync_playwright() as pw:
    for i, (l, a) in enumerate(((360, 640), (390, 844), (414, 896))):
        print(f"\n— {l}x{a}")
        rodada(pw, l, a, 14090 + i * 3)

print(f"\n{'FALHOU: ' + str(len(falhas)) if falhas else 'OK'}")
sys.exit(1 if falhas else 0)
