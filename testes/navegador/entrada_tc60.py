"""Entrada (mp-recebimento-retorno.html) no coletor TC60 do Bruno (25/11/2026).

Gustavo: "não tá legal de ver no android do TC60" — "todas as telas merecem
atenção uma a uma". O TC60 é 720×1440 px com dpr 2: ~360×690 CSS, WebView sem
"viewport largo", user-agent do app "… EkoColetor/2.0".

Sobe o server.js de verdade (banco temporário, impressão simulada, balança
simulada pela rota /balanca/raw) e confere, a 360×690 com o UA do app:

  1. Em cada estado (início, escolha, peso chegando, etiqueta impressa, lista
     com 12 bags, Corrigir, Retorno com etiqueta lida, sem etiqueta, aditivos):
     · nada passa da largura (sem rolagem para o lado);
     · todo botão/campo/opção visível tem pelo menos 56×56 px;
     · todo texto visível tem pelo menos 16 px (fora a miniatura da etiqueta
       de 100 mm, que é o desenho dela).
  2. O principal sem rolar: com a página no topo, o peso que chega da balança
     (≥ 28 px), o IMPRIMIR e, depois de imprimir, a última etiqueta ficam
     inteiros dentro dos 690 px.
  3. Monitor do Mini PC (1366×768, no quadro e fora dele): a página é aberta
     de novo SEM o bloco de estilo do coletor e sem a linha "Última etiqueta",
     e a posição, o tamanho e o estilo de cada elemento têm de ser iguais.

Não entra no rodar-todos.js (o Mini PC não tem navegador de teste). Portas
14120/14121/14122.

    cd ~/bling-claude && timeout 400 venv/bin/python -I <repo pesagem>/testes/navegador/entrada_tc60.py <repo pesagem> [pasta-prints]

Sai 1 se falhar."""
import json, os, re, shutil, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
sys.path.insert(0, "/home/ekoplastic/bling-claude")
from playwright.sync_api import sync_playwright
from recorte_extrusao_operador import _navegador

REPO = Path(sys.argv[1])
PRINTS = Path(sys.argv[2]) if len(sys.argv) > 2 else None
if PRINTS: PRINTS.mkdir(parents=True, exist_ok=True)
PIN = "5823"
UA_APP = "Mozilla/5.0 (Linux; Android 14; TC60) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 EkoColetor/2.0"
PORTA = 14120
BASE = f"http://127.0.0.1:{PORTA}"
W, H = 360, 690
TOQUE, FONTE = 56, 16
falhas = []


def ok(cond, msg, det=""):
    print(("  ✓ " if cond else "  ✗ ") + msg + ("" if cond or not det else f"  [{det}]"))
    if not cond: falhas.append(msg)


def req(rota, corpo=None):
    dados = json.dumps(corpo).encode() if corpo is not None else None
    r = urllib.request.Request(BASE + rota, data=dados, headers={"Content-Type": "application/json"} if dados else {})
    with urllib.request.urlopen(r, timeout=10) as x: return json.loads(x.read())


def senha(pg):
    pg.wait_for_timeout(700)
    if pg.locator("#eko-acesso").count() and pg.locator("#eko-acesso").is_visible():
        for ch in PIN: pg.locator("#eko-kb button", has_text=ch).first.click()
        pg.locator("#eko-kb button.ok").click(); pg.wait_for_timeout(1500)
    passar_nota(pg)


def passar_nota(pg):
    """Desde 04/12/2026 o recebimento pede o número da nota antes de pesar
    (testes/navegador/nota_fiscal_tela.py testa essa tela). Aqui só passa."""
    if pg.locator("#tela-nota").count() and pg.locator("#tela-nota").is_visible():
        pg.evaluate("() => confirmarNota('123')"); pg.wait_for_timeout(400)


# Mede a tela como está. Elemento invisível (display/visibility/opacity, ou
# fora da área por estar escondido atrás de overflow) não conta. A miniatura
# da etiqueta (#etiqueta) fica fora da regra de fonte: é o desenho de 100 mm.
MEDIR = """([TOQUE, FONTE]) => {
  const w = document.documentElement.clientWidth;
  const vis = e => { for (let x = e; x && x !== document.body; x = x.parentElement) {
      const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; }
    const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const nome = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.classList.length ? '.' + [...e.classList].join('.') : ''));
  const fora = [], peq = [], fonte = [];
  for (const e of document.querySelectorAll('body *')) {
    if (e.id === '__ekoScan' || e.closest('#eko-acesso') || !vis(e)) continue;
    const b = e.getBoundingClientRect();
    if (b.right > w + 1 || b.left < -1) fora.push(nome(e) + ' ' + Math.round(b.left) + '..' + Math.round(b.right));
    if (e.matches('button, select, .opt, .atalho, input:not([type=hidden]):not([type=checkbox]):not([type=radio])')
        && !e.closest('#etiqueta') && (b.height < TOQUE - 0.5 || b.width < TOQUE - 0.5))
      peq.push(nome(e) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height));
    if (!e.closest('#etiqueta')) for (const n of e.childNodes)
      if (n.nodeType === 3 && n.textContent.trim()) { const fs = parseFloat(getComputedStyle(e).fontSize);
        if (fs < FONTE - 0.01) fonte.push(nome(e) + ' ' + fs + ' "' + n.textContent.trim().slice(0, 20) + '"'); break; }
  }
  return { sw: document.documentElement.scrollWidth, w, fora: fora.slice(0, 6), nFora: fora.length,
           peq: [...new Set(peq)].slice(0, 8), nPeq: peq.length, fonte: [...new Set(fonte)].slice(0, 8), nFonte: fonte.length };
}"""


def conferir(pg, nome):
    pg.wait_for_timeout(300)
    if PRINTS: pg.screenshot(path=str(PRINTS / f"{nome}.png"), full_page=True, timeout=40000)
    m = pg.evaluate(MEDIR, [TOQUE, FONTE])
    ok(m["sw"] <= W and m["nFora"] == 0, f"{nome}: nada passa da largura de {W} px", f"sw={m['sw']} {m['fora']}")
    ok(m["nPeq"] == 0, f"{nome}: botões e campos com pelo menos {TOQUE} px", f"{m['nPeq']}: {m['peq']}")
    ok(m["nFonte"] == 0, f"{nome}: texto com pelo menos {FONTE} px", f"{m['nFonte']}: {m['fonte']}")


# Revisor de 9f5eba7: "visível" não basta. O peso fixo pode estar atrás do
# fundo da barra (contexto de empilhamento do bloco travado) e o texto da
# barra pode estar cortado por overflow:hidden sem passar da tela.
def barra_ok(pg, nome):
    r = pg.evaluate("""() => { const out = [];
        // bloco travado tem pointer-events:none, que o elementFromPoint pula:
        // liga o toque em tudo só durante a medida.
        const pe = document.createElement('style'); pe.textContent = '* { pointer-events: auto !important; }';
        document.head.appendChild(pe);
        for (const s of ['.liquido-display', '.qtd-calc', '#btn-imprimir', '#ultima-etq', '#ret-pesagem .peso-row',
                         '.reto-pesagem-bloco .peso-row', '.reto-resumo-aditivos', '#btn-add-aditivo',
                         '#reto-pesagem-inline .peso-row', '#btn-imp-parcial']) {
          const e = document.querySelector(s); if (!e) continue;
          const cs = getComputedStyle(e); const b = e.getBoundingClientRect();
          // Só o que está na barra (fixo): no saco parcial, TOTAL e ADICIONAR voltam para a página.
          if (cs.position !== 'fixed' || cs.display === 'none' || !b.width || !b.height || e.closest('[style*="display: none"],[style*="display:none"]')) continue;
          const topo = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          if (!topo || !(e === topo || e.contains(topo))) out.push(s + ' coberto por ' + (topo ? (topo.id || topo.tagName + '.' + topo.className) : 'nada'));
          for (const x of [e, ...e.querySelectorAll('*')])
            if (x.scrollWidth > x.clientWidth + 1 && x.clientWidth) out.push(s + ' cortado: ' + (x.className || x.tagName) + ' ' + x.scrollWidth + '>' + x.clientWidth);
        }
        pe.remove();
        return out; }""")
    ok(not r, f"{nome}: barra de baixo à vista e sem texto cortado", r)


# Retorno (Gustavo 25/11: "retorno também"): o essencial na tela sem rolar,
# inteiro, sem nada por cima (barra, última etiqueta, toast).
def essencial(pg, sels, nome):
    pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(300)
    r = pg.evaluate("""(sels) => { const out = [];
        const pe = document.createElement('style'); pe.textContent = '* { pointer-events: auto !important; }';
        document.head.appendChild(pe);
        for (const s of sels) {
          const e = document.querySelector(s);
          const b = e && e.getBoundingClientRect();
          if (!e || !b.width || !b.height) { out.push(s + ' não aparece'); continue; }
          if (b.top < 0 || b.bottom > innerHeight || b.left < 0 || b.right > innerWidth) { out.push(s + ' fora da tela ' + Math.round(b.top) + '..' + Math.round(b.bottom)); continue; }
          const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
          if (!t || !(e === t || e.contains(t))) out.push(s + ' coberto por ' + (t ? (t.id || t.className || t.tagName) : 'nada'));
        }
        pe.remove(); return out; }""", sels)
    ok(not r, f"{nome}: sem rolar, à vista: {', '.join(sels)}", r)


def inteiro_na_tela(pg, sel):
    return pg.evaluate("""(s) => { const e = document.querySelector(s); if (!e) return null;
        const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null;
        const b = e.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right),
                 fs: parseFloat(cs.fontSize), txt: e.textContent.trim().slice(0, 60),
                 dentro: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth && b.height > 0 }; }""", sel)


# Geometria + estilo de cada elemento visível, para comparar o monitor com e
# sem o estilo do coletor. O relógio e o status do servidor mudam sozinhos:
# entra só a caixa deles, não o texto.
FOTO_LAYOUT = """() => { const out = [];
  for (const e of document.querySelectorAll('body *')) {
    if (e.id === 'eko-resp-tag' || e.id === 'ultima-etq' || e.closest('.toast')) continue;
    const cs = getComputedStyle(e); const b = e.getBoundingClientRect();
    out.push([e.tagName, e.id, e.className && e.className.baseVal === undefined ? e.className : '',
      Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height),
      cs.display, cs.position, cs.fontSize, cs.color, cs.backgroundColor, cs.borderTopColor]);
  }
  return out; }"""


def main():
    tmp = Path(tempfile.mkdtemp(prefix="eko_entrada_tc60_"))
    env = {**os.environ, "EKO_PORT": str(PORTA), "EKO_PORT_CB": str(PORTA + 1), "EKO_PORT_HTTPS": str(PORTA + 2),
           "EKO_DB_FILE": str(tmp / "t.db"), "EKO_LOG_DIR": str(tmp / "logs"), "TZ": "America/Sao_Paulo",
           "EKO_PRINT_SIMULAR": "1", "EKO_FECHAR_TELA_SIMULAR": "1"}
    srv = subprocess.Popen(["node", str(REPO / "server.js")], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(300):
            try:
                if req("/healthcheck").get("ok"): break
            except Exception: pass
            time.sleep(0.2)
        # Nada deste banco de teste vai para a VPS de verdade.
        req("/config", {"vps_sacoleiras_url": "http://127.0.0.1:9/api/sacoleiras/agora"})
        req("/colaboradores/salvar", {"nome": "TESTE TC60", "pin": PIN, "telas": ["mp"]})
        bal = {"peso": 0.0}
        erros = []
        with sync_playwright() as pw:
            br = _navegador(pw)

            def contexto(w, h, ua=UA_APP, sem_coletor=False):
                ctx = br.new_context(viewport={"width": w, "height": h}, user_agent=ua, device_scale_factor=1)
                pg = ctx.new_page(); pg.set_default_timeout(8000)
                pg.on("pageerror", lambda e: erros.append(str(e)))
                pg.route("**/balanca/raw", lambda rota: rota.fulfill(status=200, content_type="application/json",
                         body=json.dumps({"portaAberta": True, "porta": "COM3", "peso": bal["peso"], "ultimoByteTs": int(time.time() * 1000)})))
                if sem_coletor:
                    def tirar(rota):
                        r = rota.fetch(); html = r.text()
                        html = re.sub(r'<style id="estilo-coletor">.*?</style>', '', html, flags=re.S)
                        html = re.sub(r'<div class="ultima-etq"[^>]*></div>', '', html)
                        rota.fulfill(response=r, body=html)
                    pg.route("**/mp-recebimento-retorno.html*", tirar)
                return ctx, pg

            def pesar(pg, kg, congelar=False):
                pg.locator("#bloco-peso button.btn-bal", has_text="Conectar").click(); pg.wait_for_timeout(400)
                bal["peso"] = kg; pg.wait_for_timeout(1500)
                estavel = "() => /estável/.test(document.getElementById('bal-status-txt').textContent)"
                pg.wait_for_function(estavel, timeout=10000)
                if congelar:   # o status oscila sob carga; para a leitura para comparar o monitor
                    pg.evaluate("clearInterval(bal_polling)"); pg.wait_for_timeout(600)
                    if not pg.evaluate(estavel):
                        pg.evaluate("bal_polling = setInterval(lerPeso, POLLING_MS)")
                        pg.wait_for_function(estavel, timeout=10000); pg.evaluate("clearInterval(bal_polling)")

            # ── 1/2. Coletor 360×690 ─────────────────────────────────
            print(f"\n[1] Coletor {W}×{H} (UA do app)")
            ctx, pg = contexto(W, H)
            pg.goto(BASE + "/mp-recebimento-retorno.html?aba=recebimento", wait_until="domcontentloaded", timeout=30000); pg.wait_for_timeout(1200); senha(pg)
            conferir(pg, "inicio")
            barra_ok(pg, "inicio (bloco do peso travado)")
            pg.locator("#grid-mat .opt", has_text="Grão Baixa").click(); pg.wait_for_timeout(300)
            conferir(pg, "fornecedores")
            pg.locator("#grid-forn .opt", has_text="Cedro").click(); pg.wait_for_timeout(300)
            pg.locator("#grid-cor .opt", has_text="Colorido").click(); pg.wait_for_timeout(300)
            pesar(pg, 812.4)
            conferir(pg, "peso-chegando")
            barra_ok(pg, "peso-chegando")
            pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(300)
            print(f"\n[2] O principal sem rolar (página no topo)")
            pv = inteiro_na_tela(pg, ".liquido-display .val")
            ok(pv and pv["dentro"] and pv["fs"] >= 28 and "812.4" in pv["txt"], "peso da balança inteiro na tela, ≥ 28 px", pv)
            pi = inteiro_na_tela(pg, "#btn-imprimir")
            ok(pi and pi["dentro"], "IMPRIMIR inteiro na tela", pi)
            pg.wait_for_function("() => !document.getElementById('btn-imprimir').disabled", timeout=10000)
            pg.locator("#btn-imprimir").click(); pg.wait_for_timeout(2200)
            bal["peso"] = 0.0; pg.wait_for_timeout(1200)
            sess = req("/sessoes/abertas?tipo=recebimento")["sessoes"]
            etq = sess[0]["etiquetas"][0]["id"] if sess and sess[0]["etiquetas"] else "?"
            pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(300)
            pu = inteiro_na_tela(pg, "#ultima-etq")
            ok(pu and pu["dentro"] and etq in pu["txt"] and pu["txt"].startswith("⚠ BIPAR"), f"última etiqueta ({etq}, falta bipar) na tela sem rolar", pu)
            conferir(pg, "etiqueta-impressa")
            barra_ok(pg, "etiqueta-impressa")
            pg.evaluate(f"onLeu({json.dumps(etq)})"); pg.wait_for_timeout(1500)
            pu = inteiro_na_tela(pg, "#ultima-etq")
            ok(pu and pu["dentro"] and pu["txt"].startswith("✓") and "bipada" in pu["txt"], "depois do bipe a última etiqueta diz bipada", pu)

            # 12 bags na mesma sessão (11 pela API) e a tela retomando
            sid = sess[0]["id"]
            for i in range(11):
                req("/print/etiqueta", {"clientToken": f"tc60-{i}-{time.time_ns()}", "tipo": "recebimento", "materialKey": "GBD",
                    "materialNomeEt": "BAIXA DENSIDADE", "cor": "Colorido", "fornecedor": "Cedro", "peso": round(780 + i * 7.3, 1),
                    "lote": "251125", "codigo": "COL1", "sku": "GBD.COL.CEDRO | 800 | L251125", "qtdSacos": None, "sessao_id": sid})
            pg.reload(wait_until="domcontentloaded", timeout=30000); pg.wait_for_timeout(1200); senha(pg); pg.wait_for_timeout(1500)
            n = pg.locator("#hist-lista .item").count()
            ok(n == 12, "lista com 12 bags", n)
            conferir(pg, "lista-12-bags")
            pg.evaluate("abrirCorrecao()"); pg.wait_for_timeout(300)
            pg.fill("#corr-cod", etq); pg.locator(".corr-btn-buscar").click(); pg.wait_for_timeout(1200)
            conferir(pg, "corrigir")
            pg.evaluate("fecharCorrecao()")
            # Bipa os 12 e fecha o recebimento (o bag vai ao estoque e pode
            # voltar no Retorno, mais abaixo).
            for e in [x["id"] for x in req("/sessoes/abertas?tipo=recebimento")["sessoes"][0]["etiquetas"]]:
                pg.evaluate(f"onLeu({json.dumps(e)})"); pg.wait_for_timeout(250)
            pg.wait_for_timeout(800)
            req(f"/sessoes/{sid}/finalizar", {})
            ctx.close()

            ctx, pg = contexto(W, H)
            pg.goto(BASE + "/mp-recebimento-retorno.html?aba=recebimento", wait_until="domcontentloaded", timeout=30000); pg.wait_for_timeout(1200); senha(pg)
            pg.locator("#grid-mat .opt", has_text="Carbonato").click(); pg.wait_for_timeout(300)
            pg.locator("#grid-forn .opt").first.click(); pg.wait_for_timeout(300)
            pg.evaluate("setQtd(40)"); pg.wait_for_timeout(300)
            conferir(pg, "aditivo-sacos")
            barra_ok(pg, "aditivo-sacos")
            pg.evaluate("window.scrollTo(0, 0)"); pg.wait_for_timeout(200)
            pq = inteiro_na_tela(pg, ".qtd-calc .val"); pi = inteiro_na_tela(pg, "#btn-imprimir")
            ok(pq and pq["dentro"] and "1000" in pq["txt"].replace(".", "").replace(",", "") and pi and pi["dentro"],
               "aditivo: total dos sacos e IMPRIMIR na tela sem rolar", f"{pq} {pi}")

            # ── Retorno ──
            pg.locator(".aba-modo[data-modo=retorno]").click(); pg.wait_for_timeout(1300); senha(pg); pg.wait_for_timeout(600)
            conferir(pg, "retorno-bipar")
            pg.evaluate(f"onLeu({json.dumps(etq)})"); pg.wait_for_timeout(1500)
            ok(pg.locator("#ret-etiqueta-card").is_visible(), "retorno: etiqueta lida pelo onLeu", etq)
            conferir(pg, "retorno-etiqueta-lida")
            barra_ok(pg, "retorno-etiqueta-lida")
            # Essencial do retorno com etiqueta: número, material, peso da sobra e IMPRIMIR,
            # na altura do TC60 (690) e com a barra do Android maior (648).
            ESS_COM = ["#ret-orig-seq", "#ret-orig-mat", "#ret-peso-input", "#btn-imprimir"]
            for alt in (690, 648):
                pg.set_viewport_size({"width": W, "height": alt}); pg.wait_for_timeout(300)
                essencial(pg, ESS_COM, f"retorno com etiqueta {W}×{alt}")
            # A partir da 2ª etiqueta do Retorno a linha da última etiqueta existe;
            # ela não pode cobrir o cartão (a 648 cobria lote e peso original).
            pg.evaluate("pintarUltimaEtq([{id: 'R0000099', status: 'bipada', peso: 12.5}])")
            for alt in (690, 648):
                pg.set_viewport_size({"width": W, "height": alt}); pg.wait_for_timeout(300)
                essencial(pg, ESS_COM + ["#ret-orig-lote", "#ret-orig-peso"], f"retorno com etiqueta e última etiqueta {W}×{alt}")
            pg.evaluate("pintarUltimaEtq([])")
            pg.set_viewport_size({"width": W, "height": H})
            # MATERIAL INTEIRO: pode pedir rolagem, mas rolando ele fica livre da barra.
            pg.evaluate("document.getElementById('btn-ret-inteiro').scrollIntoView({block: 'center'})"); pg.wait_for_timeout(300)
            livre = pg.evaluate("""() => { const pe = document.createElement('style'); pe.textContent = '* { pointer-events: auto !important; }';
                document.head.appendChild(pe); const e = document.getElementById('btn-ret-inteiro'), b = e.getBoundingClientRect();
                const t = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); pe.remove();
                return t === e || e.contains(t); }""")
            ok(livre, "retorno: MATERIAL INTEIRO alcançável rolando, sem a barra por cima")
            # Vão entre as duas metades da barra e margens: o toque fica na barra.
            vao = pg.evaluate("""() => [[innerWidth / 2, innerHeight - 40], [2, innerHeight - 40], [innerWidth / 2, innerHeight - 3]]
                .map(([x, y]) => { const t = document.elementFromPoint(x, y); return t === document.body || t === document.documentElement ? '' : (t.id || t.className || t.tagName); })
                .filter(Boolean)""")
            ok(not vao, "retorno: toque no vão/margem da barra não atravessa para a página", vao)
            lado = pg.evaluate("""() => { const p = document.getElementById('ret-peso-input').getBoundingClientRect(),
                i = document.getElementById('btn-imprimir').getBoundingClientRect(); return [p.right, i.left]; }""")
            ok(lado[0] <= lado[1], "retorno: peso à esquerda e IMPRIMIR à direita, sem sobrepor", lado)
            # "✕ Trocar" com cara de botão ligado (antes: borda e texto apagados).
            tr = pg.evaluate("""() => { const c = getComputedStyle(document.querySelector('.ret-card-btn-trocar'));
                return [c.color, c.borderTopColor]; }""")
            ok(tr[0] not in ("rgb(107, 116, 144)",) and tr[1] not in ("rgb(42, 48, 69)",),
               "retorno: ✕ Trocar sem a cor apagada (texto/borda)", tr)
            # Toast não cobre o 📦/🏠 do topo nem rouba o toque.
            pg.evaluate("showToast('info', 'i', 'teste de aviso do coletor', 4000)"); pg.wait_for_timeout(400)
            tt = pg.evaluate("""() => { const t = document.getElementById('toast').getBoundingClientRect();
                const bs = [...document.querySelectorAll('header .btn-icon')].map(b => b.getBoundingClientRect());
                const cruza = bs.some(b => !(t.right <= b.left || t.left >= b.right || t.bottom <= b.top || t.top >= b.bottom));
                return { cruza, pe: getComputedStyle(document.getElementById('toast')).pointerEvents }; }""")
            ok(not tt["cruza"] and tt["pe"] == "none", "toast não cobre 📦/🏠 e não pega toque", tt)
            pg.evaluate("setRetoOrigem('sem-etiqueta')"); pg.wait_for_timeout(400)
            conferir(pg, "retorno-sem-etiqueta")
            barra_ok(pg, "retorno-sem-etiqueta")
            for alt in (690, 648):
                pg.set_viewport_size({"width": W, "height": alt}); pg.wait_for_timeout(300)
                essencial(pg, ["#reto-se-peso-input", "#btn-imprimir"], f"retorno sem etiqueta {W}×{alt}")
            pg.set_viewport_size({"width": W, "height": H})
            pg.evaluate("setRetoTipo('aditivos')"); pg.wait_for_timeout(400)
            conferir(pg, "retorno-aditivos")
            barra_ok(pg, "retorno-aditivos")
            for alt in (690, 648):
                pg.set_viewport_size({"width": W, "height": alt}); pg.wait_for_timeout(300)
                essencial(pg, ["#resumo-total", "#btn-add-aditivo"], f"retorno aditivos {W}×{alt}")
            pg.set_viewport_size({"width": W, "height": H})
            # Saco parcial: a barra vira peso do saco + ⎙ Imprimir Etiqueta; o
            # ➕ ADICIONAR sai da barra (a ação do momento é outra).
            pg.locator("#reto-aditivos-flow button", has_text="Amarelo").first.click()
            pg.wait_for_timeout(300)
            pg.evaluate("iniciarPesagemSacoParcial()"); pg.wait_for_timeout(400)
            ok(pg.locator("#reto-pesagem-inline").is_visible(), "retorno aditivos: pesagem do saco parcial aberta")
            conferir(pg, "retorno-saco-parcial")
            barra_ok(pg, "retorno-saco-parcial")
            for alt in (690, 648):
                pg.set_viewport_size({"width": W, "height": alt}); pg.wait_for_timeout(300)
                essencial(pg, ["#reto-saco-peso-input", "#btn-imp-parcial"], f"retorno saco parcial {W}×{alt}")
            pg.set_viewport_size({"width": W, "height": H})
            fixo = pg.evaluate("getComputedStyle(document.getElementById('btn-add-aditivo')).position")
            ok(fixo != "fixed", "retorno saco parcial: ➕ ADICIONAR fora da barra", fixo)
            pg.evaluate("cancelarPesagemSacoParcial()"); pg.wait_for_timeout(300)
            pg.evaluate("abrirResumoDia('retorno')"); pg.wait_for_timeout(1200)
            conferir(pg, "resumo-do-dia")
            pg.locator("#rd-fechar").click(); pg.wait_for_timeout(300)
            ctx.close()

            # ── 3. Monitor do Mini PC ──────────────────────────────────
            print("\n[3] Monitor do Mini PC 1366×768: igual com e sem o estilo do coletor")
            for nome, url in [("quadro", "/mp-recebimento-retorno.html?aba=recebimento&embed=1"),
                              ("fora do quadro", "/mp-recebimento-retorno.html?aba=recebimento"),
                              ("retorno", "/mp-recebimento-retorno.html?aba=retorno&embed=1")]:
                fotos = []
                for sem in (False, True):
                    ctx, pg = contexto(1366, 768, ua=None, sem_coletor=sem)
                    pg.goto(BASE + url, wait_until="domcontentloaded", timeout=30000); pg.wait_for_timeout(1000); senha(pg)
                    if "aba=recebimento" in url:
                        pg.locator("#grid-mat .opt", has_text="Grão Baixa").click(); pg.wait_for_timeout(200)
                        pg.locator("#grid-forn .opt", has_text="Cedro").click(); pg.wait_for_timeout(200)
                        pg.locator("#grid-cor .opt", has_text="Colorido").click(); pg.wait_for_timeout(200)
                        pesar(pg, 640.0, congelar=True)
                    pg.wait_for_timeout(500)
                    tem = pg.evaluate("!!document.getElementById('estilo-coletor')")
                    fotos.append((tem, pg.evaluate(FOTO_LAYOUT)))
                    if PRINTS: pg.screenshot(path=str(PRINTS / f"monitor-{nome.replace(' ', '-')}-{'sem' if sem else 'com'}.png"))
                    bal["peso"] = 0.0
                    ctx.close()
                (_, a), (tem_sem, b) = fotos
                dif = [f"{x[:3]} {x[3:7]}/{y[3:7]} {x[7:]}≠{y[7:]}" for x, y in zip(a, b) if x != y]
                ok(not tem_sem and len(a) == len(b) and not dif, f"monitor ({nome}): {len(a)} elementos na mesma posição e estilo",
                   f"{len(a)}≠{len(b)} " + "; ".join(dif[:4]))
            ok(not erros, "sem erro de JavaScript", "; ".join(erros)[:300])
            br.close()
    finally:
        srv.kill(); srv.wait(timeout=10)
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"\n{'FALHOU: ' + str(len(falhas)) if falhas else 'OK'}")
    sys.exit(1 if falhas else 0)


main()
