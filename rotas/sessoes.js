// ════════════════════════════════════════════════════════════════════
//  ROTAS — sessões e resumo do dia
// ════════════════════════════════════════════════════════════════════

const { dataLocalISO, logI, logW } = require('../lib/log');
const { db, dbStmts, makeTransaction, totaisDaSessao } = require('../lib/db');
const {
  coletarResumoDia, imprimirResumoDia, imprimirResumoSessao, RESUMO_DIA_TIPOS,
  resumoAutomaticoAtivo,
} = require('../lib/impressao');
const { jsonErr, jsonOk, lerBodyJson, NAO_TRATADA } = require('../lib/http');
const { enviarSessaoBling } = require('../lib/negocio');
const { conferirNotaEChave } = require('../lib/nota-fiscal');

// Devolve NAO_TRATADA quando nenhuma rota daqui atende o pedido.
async function rotasSessoes(req, res, parsed, pathname) {
  let m;

  // ─── SESSÕES ───
  // POST /sessoes  { tipo, fornecedor?, operador?, maquina?, turno_codigo? }
  if (pathname === '/sessoes' && req.method === 'POST') {
    let body;
    try { body = await lerBodyJson(req); } catch(e) { return jsonErr(res, 400, e.message); }
    if (!['recebimento','retorno','retirada','extrusao','outras','produto-acabado'].includes(body.tipo)) return jsonErr(res, 400, 'tipo inválido');
    let dataLanc = null;
    if (body.data_lancamento != null && body.data_lancamento !== '') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body.data_lancamento))) return jsonErr(res, 400, 'data_lancamento inválida (use AAAA-MM-DD)');
      dataLanc = String(body.data_lancamento);
    }
    // Nota fiscal (04/12/2026): só no recebimento. A tela pede antes de pesar;
    // sem o campo a sessão abre como antes (nota_fiscal NULL), e a tela pede
    // a nota quando restaura uma sessão assim.
    // Chave bipada (nota_chave) só vale se for da mesma nota.
    let notaFiscal = null, notaChave = null;
    const temNota = v => v != null && v !== '';
    if (body.tipo === 'recebimento' && (temNota(body.nota_fiscal) || temNota(body.nota_chave))) {
      const nf = conferirNotaEChave(body.nota_fiscal, body.nota_chave);
      if (!nf.ok) return jsonErr(res, 400, nf.erro);
      notaFiscal = nf.nota; notaChave = nf.chave;
    }
    const info = dbStmts.abrirSessao.run(
      body.tipo,
      new Date().toISOString(),
      body.fornecedor   || null,
      body.operador     || null,
      body.maquina      || null,
      body.turno_codigo || null,
      dataLanc,
      notaFiscal,
      notaChave,
    );
    logI('sessao', `Aberta sessão #${info.lastInsertRowid} (${body.tipo}${body.turno_codigo ? ', turno=' + body.turno_codigo : ''}${body.operador ? ', op=' + body.operador : ''}${notaFiscal ? ', nota=' + notaFiscal : ''})`);
    return jsonOk(res, { sessao_id: info.lastInsertRowid });
  }

  // GET /sessoes/:id
  if ((m = pathname.match(/^\/sessoes\/(\d+)$/)) && req.method === 'GET') {
    const s = dbStmts.getSessao.get(parseInt(m[1]));
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    const etiquetas = db.prepare(`SELECT * FROM etiquetas WHERE sessao_id = ? AND status != 'cancelada' ORDER BY hora_impressao`).all(s.id);
    return jsonOk(res, { sessao: s, etiquetas });
  }

  // POST /sessoes/:id/operador  { operador }
  // Sessão de retirada/resíduos aberta ANTES da identificação por PIN (ou
  // restaurada depois de recarregar a tela) ganha o responsável. Só preenche
  // se ainda estiver ABERTA e SEM operador — nunca troca quem já está lá.
  // Um UPDATE só, com a condição no WHERE: repetir (clique duplo, duas abas)
  // não muda nada depois do primeiro; responde ok com quem ficou gravado.
  if ((m = pathname.match(/^\/sessoes\/(\d+)\/operador$/)) && req.method === 'POST') {
    const id = parseInt(m[1]);
    let body;
    try { body = await lerBodyJson(req); } catch(e) { return jsonErr(res, 400, e.message); }
    const nome = String((body && body.operador) || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (!nome) return jsonErr(res, 400, 'operador vazio');
    if (nome.length > 60) return jsonErr(res, 400, 'operador longo demais');
    const s = dbStmts.getSessao.get(id);
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    const r = db.prepare(`UPDATE sessoes SET operador = ?
                           WHERE id = ? AND fim IS NULL AND (operador IS NULL OR TRIM(operador) = '')`).run(nome, id);
    const atual = dbStmts.getSessao.get(id);
    if (r.changes) logI('sessao', `Responsável da sessão #${id} (${s.tipo}) definido: ${nome}`);
    return jsonOk(res, { sessao_id: id, operador: atual.operador || null, alterado: r.changes > 0 });
  }

  // POST /sessoes/:id/finalizar  → fecha + envia pro Bling
  // Relatório PARCIAL (momentâneo): imprime o MESMO resumo do final, mas NÃO
  // finaliza a sessão, NÃO cancela pendentes e NÃO envia ao Bling. Pode ser
  // chamado quantas vezes quiser ao longo do turno/recebimento/retirada/retorno.
  if ((m = pathname.match(/^\/sessoes\/(\d+)\/relatorio-atual$/)) && req.method === 'POST') {
    const id = parseInt(m[1]);
    const s = dbStmts.getSessao.get(id);
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    const r = imprimirResumoSessao(s, { parcial: true });
    if (!r || !r.ok) {
      const msg = (r && r.motivo === 'sem_itens_bipados') ? 'Nenhum item bipado ainda para imprimir'
                : (r && r.motivo === 'tipo_nao_aplicavel') ? 'Relatório não disponível para este tipo de sessão'
                : 'Não foi possível imprimir o relatório';
      return jsonErr(res, 400, msg);
    }
    logI('sessao', `Relatório PARCIAL impresso (sessão #${id}, tipo ${s.tipo})`);
    return jsonOk(res, { resumo: r, parcial: true });
  }

  // ─── RESUMO DO DIA (retirada / retorno / resíduos) ───
  // GET  /resumo-dia?tipo=retirada&data=AAAA-MM-DD  → PRÉVIA, não imprime.
  //      A tela usa isto pra mostrar "12 operações · 4.800 kg" ANTES de
  //      gastar etiqueta — e pra desabilitar o botão em dia sem movimento.
  // POST /resumo-dia  { tipo, data }                → imprime de fato.
  if (pathname === '/resumo-dia' && (req.method === 'GET' || req.method === 'POST')) {
    let p = {};
    if (req.method === 'POST') { try { p = await lerBodyJson(req); } catch(e) { return jsonErr(res, 400, e.message); } }
    else p = parsed.query || {};

    const tipo = String(p.tipo || '').trim().toLowerCase();
    const dia  = String(p.data || '').trim() || dataLocalISO();
    if (!RESUMO_DIA_TIPOS.includes(tipo)) {
      return jsonErr(res, 400, `Resumo do dia não se aplica a "${tipo || '(vazio)'}" (use: ${RESUMO_DIA_TIPOS.join(', ')})`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return jsonErr(res, 400, 'data inválida (use AAAA-MM-DD)');

    if (req.method === 'GET') {
      const d = coletarResumoDia(tipo, dia);
      return jsonOk(res, {
        tipo, data: dia,
        itens: d.itens.length,
        sessoes: d.sessoes,
        abertas: d.abertas,
        total_kg: Number(d.totalKg.toFixed(3)),
        grupos: d.grupos.map(g => ({ label: g.label, itens: g.count, kg: Number(g.kg.toFixed(3)) })),
        responsaveis: d.responsaveis,   // [{nome|null, operacoes, itens, kg}] — null = sem identificação
      });
    }

    const r = imprimirResumoDia(tipo, dia);
    if (!r.ok) {
      const msg = r.motivo === 'sem_itens'
        ? `Nada foi pesado em ${dia.split('-').reverse().join('/')} — não há o que imprimir.`
        : r.motivo === 'data_invalida' ? 'data inválida (use AAAA-MM-DD)'
        : r.motivo === 'tipo_nao_aplicavel' ? 'Resumo do dia não se aplica a este tipo'
        : 'Não foi possível imprimir o resumo do dia';
      return jsonErr(res, 400, msg, { motivo: r.motivo });
    }
    return jsonOk(res, { resumo: r });
  }

  if ((m = pathname.match(/^\/sessoes\/(\d+)\/finalizar$/)) && req.method === 'POST') {
    const id = parseInt(m[1]);
    const s = dbStmts.getSessao.get(id);
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    if (s.fim) return jsonErr(res, 400, 'Sessão já finalizada');

    // Cenário 02: NÃO finaliza o turno com bobinas impressas ainda não
    // bipadas. Antes elas eram canceladas em silêncio aqui — o que fazia o
    // operador não perceber a bobina esquecida. Agora a finalização é
    // bloqueada e devolve a lista, pra ele bipar (ou excluir as que não
    // valem) antes de fechar. O auto-fim de turno abandonado segue cancelando
    // por conta própria (lá não há operador pra decidir).
    const pendentes = db.prepare(
      `SELECT id FROM etiquetas WHERE sessao_id = ? AND status = 'aguardando_bipe'`
    ).all(id);
    if (pendentes.length > 0) {
      logW('sessao', `Finalização #${id} bloqueada: ${pendentes.length} bobina(s) não bipada(s)`, { ids: pendentes.map(e => e.id) });
      return jsonErr(res, 409,
        `Há ${pendentes.length} etiqueta(s) impressa(s) ainda não bipada(s). Bipe todas — ou exclua as que não valem — antes de finalizar o turno.`,
        { pendentes: pendentes.map(e => e.id) });
    }

    const tot = totaisDaSessao(s, id);
    dbStmts.fecharSessao.run(new Date().toISOString(), tot.total_kg, tot.qtd, 'pendente', id);
    logI('sessao', `Finalizando #${id}`, { kg: tot.total_kg, etiquetas: tot.qtd, pendentes_canceladas: pendentes.length });
    // v53/v55: imprime o resumo na térmica 100x150 (recebimento → big bags;
    // extrusão → bobinas). Desde 01/09/2026 isso vale só para os tipos de
    // FECHAMENTO (resumo_auto_tipos). Retirada, retorno e resíduos não
    // imprimem aqui: acumulam no "Resumo do dia" (POST /resumo-dia).
    let resumo;
    if (resumoAutomaticoAtivo(s.tipo)) {
      resumo = imprimirResumoSessao(s);
    } else {
      resumo = { ok: false, motivo: 'impressao_opcional', tipo: s.tipo,
                 dica: 'use o botao "Resumo do dia" nesta tela' };
      logI('resumo', `Sessão #${id} (${s.tipo}) finalizada sem imprimir resumo — impressão acumulada no resumo do dia`);
    }
    const blingResp = await enviarSessaoBling(id);
    return jsonOk(res, { sessao_id: id, totais: tot, pendentes_canceladas: pendentes.length, bling: blingResp, resumo });
  }

  // POST /sessoes/:id/nota-fiscal  { nota_fiscal: '12345' | 'SEM NOTA', nota_chave? }
  // Grava ou corrige a nota do recebimento (04/12/2026). Só com a sessão
  // ABERTA (finalizada = o pedido já foi ou está indo ao Bling). Nota
  // digitada apaga a chave bipada antes. Repetir não muda nada.
  if ((m = pathname.match(/^\/sessoes\/(\d+)\/nota-fiscal$/)) && req.method === 'POST') {
    const id = parseInt(m[1]);
    let body;
    try { body = await lerBodyJson(req); } catch(e) { return jsonErr(res, 400, e.message); }
    const s = dbStmts.getSessao.get(id);
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    if (s.tipo !== 'recebimento') return jsonErr(res, 400, 'Nota fiscal só no recebimento');
    const nf = conferirNotaEChave(body && body.nota_fiscal, body && body.nota_chave);
    if (!nf.ok) return jsonErr(res, 400, nf.erro);
    const r = dbStmts.updNotaFiscal.run(nf.nota, nf.chave, id);
    if (r.changes !== 1) return jsonErr(res, 409, 'Este recebimento já foi finalizado — a nota não muda mais por aqui', { sessao_fechada: true });
    if (s.nota_fiscal !== nf.nota || (s.nota_chave || null) !== nf.chave)
      logI('sessao', `Nota fiscal da sessão #${id}: ${s.nota_fiscal || '(vazia)'} → ${nf.nota}${nf.chave ? ' (chave bipada)' : ''}`);
    return jsonOk(res, { sessao_id: id, nota_fiscal: nf.nota, nota_chave: nf.chave });
  }

  // POST /sessoes/:id/reimprimir-resumo
  // 2ª via do resumo de uma sessão JÁ FINALIZADA (04/12/2026, botão da aba
  // Entradas do painel). Mesmo papel do Finalizar, com "2a VIA" na linha da
  // data. Sessão aberta: 409 (para ela existe o Relatório atual / PARCIAL).
  if ((m = pathname.match(/^\/sessoes\/(\d+)\/reimprimir-resumo$/)) && req.method === 'POST') {
    const id = parseInt(m[1]);
    const s = dbStmts.getSessao.get(id);
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    // Só recebimento: é o que a aba Entradas reimprime (o resumo de PA tem
    // outro desenho, sem a marca de 2ª via).
    if (s.tipo !== 'recebimento') return jsonErr(res, 400, 'Segunda via só de recebimento');
    if (!s.fim) return jsonErr(res, 409, 'Sessão ainda aberta — use o Relatório atual');
    const r = imprimirResumoSessao(s, { segundaVia: true });
    if (!r || !r.ok) {
      const msg = (r && r.motivo === 'sem_itens_bipados') ? 'Nenhum item bipado nesta sessão'
                : (r && r.motivo === 'tipo_nao_aplicavel') ? 'Resumo não disponível para este tipo de sessão'
                : 'Não foi possível imprimir o resumo';
      return jsonErr(res, 400, msg);
    }
    logI('sessao', `Resumo 2ª via impresso (sessão #${id}, tipo ${s.tipo})`);
    return jsonOk(res, { resumo: r, segunda_via: true });
  }

  // POST /sessoes/:id/reenviar-bling   body opcional: { forcar: true }
  if ((m = pathname.match(/^\/sessoes\/(\d+)\/reenviar-bling$/)) && req.method === 'POST') {
    let bodyR = {}; try { bodyR = await lerBodyJson(req); } catch(e) {}
    const r = await enviarSessaoBling(parseInt(m[1]), { forcar: !!(bodyR && bodyR.forcar) });
    return jsonOk(res, { bling: r });
  }

  // POST /sessoes/:id/cancelar  → marca etiquetas como canceladas e sessão também
  if ((m = pathname.match(/^\/sessoes\/(\d+)\/cancelar$/)) && req.method === 'POST') {
    const id = parseInt(m[1]);
    // O corpo é lido ANTES de olhar a sessão: depois daqui não há await até o
    // UPDATE, então ninguém finaliza nem lança item entre a conferência e ele.
    // Corpo ilegível → 400: cancelar sem conseguir ler o se_vazia seria
    // cancelar sem conferir (revisor de 1d6c756).
    let bodyC = {}; try { bodyC = await lerBodyJson(req); } catch (e) { return jsonErr(res, 400, e.message); }
    const s = dbStmts.getSessao.get(id);
    if (!s) return jsonErr(res, 404, 'Sessão não encontrada');
    if (s.fim) return jsonErr(res, 400, 'Sessão já finalizada — use reenviar-bling se for o caso');
    // Cancelamento AUTOMÁTICO da tela ("a lista ficou vazia", body { se_vazia:
    // true }) só cancela se a sessão não tiver item ativo (16/12/2026, revisor
    // de c38cb92): com dois aparelhos na mesma sessão, a lista de um pode estar
    // velha — B tirava o último item que via e levava junto, cancelados, os
    // itens que A tinha lançado (etiqueta já no fardo, fora do Bling). A
    // contagem e o UPDATE abaixo rodam sem await no meio: nada entra entre eles.
    // Sem o indicador (cancelar de propósito, retirada, testes) segue como antes.
    if (bodyC && bodyC.se_vazia === true) {
      const n = db.prepare(`SELECT COUNT(*) n FROM etiquetas WHERE sessao_id = ? AND status IN ('aguardando_bipe','bipada')`).get(id).n;
      if (n > 0) {
        logW('sessao', `Cancelar #${id} recusado: ainda tem ${n} item(ns) ativo(s) (lançados em outro aparelho?)`);
        return jsonErr(res, 409, `A sessão #${id} ainda tem ${n} item(ns) — não foi cancelada`,
          { sessao_com_itens: true, sessao_id: id, itens: n });
      }
    }
    const tr = makeTransaction(() => {
      // Se for retirada: devolve as etiquetas ORIGINAIS consumidas por esta
      // sessão para 'bipada' (aptas a bipar de novo). Tem que rodar ANTES de
      // cancelar as virtuais, pois a subquery depende delas ainda ativas.
      db.prepare(`
          UPDATE etiquetas SET status = 'bipada', hora_bipagem = NULL
          WHERE status = 'consumida' AND id IN (
            SELECT ref_id FROM etiquetas
            WHERE sessao_id = ? AND tipo = 'retirada' AND ref_id IS NOT NULL
              AND status IN ('bipada','aguardando_bipe')
          )
        `).run(id);
      db.prepare(`UPDATE etiquetas SET status = 'cancelada' WHERE sessao_id = ? AND status IN ('aguardando_bipe','bipada')`).run(id);
      db.prepare(`UPDATE sessoes SET fim = ?, bling_status = 'cancelada' WHERE id = ?`).run(new Date().toISOString(), id);
    });
    tr();
    logI('sessao', `Cancelada #${id}`);
    return jsonOk(res, { sessao_id: id, status: 'cancelada' });
  }

  // GET /sessoes/abertas[?tipo=recebimento|retorno|retirada|extrusao]
  // Retorna sessões com fim IS NULL (não finalizadas, não canceladas) + etiquetas
  // Usado pelo frontend pra "retomar" sessão ao reabrir a tela.
  if (pathname === '/sessoes/abertas' && req.method === 'GET') {
    const { tipo } = parsed.query;
    let q = 'SELECT * FROM sessoes WHERE fim IS NULL';
    const params = [];
    if (tipo) { q += ' AND tipo = ?'; params.push(tipo); }
    q += ' ORDER BY inicio DESC';
    const sessoes = db.prepare(q).all(...params);
    const result = sessoes.map(s => {
      const etiquetas = db.prepare(
        `SELECT * FROM etiquetas WHERE sessao_id = ? AND status != 'cancelada' ORDER BY seq_sessao, hora_impressao`
      ).all(s.id);
      return { ...s, etiquetas };
    });
    return jsonOk(res, { sessoes: result, total: result.length });
  }

  // GET /sessoes/pendentes-bling — sessões finalizadas cujo envio ao Bling NÃO
  // foi concluído (pendente_config / erro / pendente). Usada pela tela de
  // Manutenção pra listar e reenviar com 1 clique (POST /sessoes/:id/reenviar-bling).
  if (pathname === '/sessoes/pendentes-bling' && req.method === 'GET') {
    const rows = db.prepare(
      `SELECT id, tipo, inicio, fim, fornecedor, total_kg, total_etiquetas, bling_status, bling_id, bling_erro
         FROM sessoes
         WHERE bling_status IN ('pendente','pendente_config','erro')
         ORDER BY id DESC LIMIT 100`
    ).all();
    return jsonOk(res, { sessoes: rows, total: rows.length });
  }
  // Retorna sessões finalizadas pelo sistema (não pelo operador) nas
  // últimas N horas. Identifica pela marca em bling_erro/observação.
  // Usada pelo frontend pra avisar o operador que voltou.
  if (pathname === '/sessoes/auto-finalizadas-recentes' && req.method === 'GET') {
    const { tipo, horas } = parsed.query;
    const horasN = Math.min(48, Math.max(1, parseInt(horas) || 4));
    const desde = new Date(Date.now() - horasN * 3600 * 1000).toISOString();
    let q = `SELECT id, tipo, turno_codigo, operador, maquina, inicio, fim, total_kg,
                      total_etiquetas, bling_status, bling_id, bling_erro
               FROM sessoes
               WHERE fim IS NOT NULL
                 AND fim >= ?
                 AND bling_erro LIKE 'AUTO-%'`;
    const params = [desde];
    if (tipo) { q += ' AND tipo = ?'; params.push(tipo); }
    q += ' ORDER BY fim DESC';
    const sessoes = db.prepare(q).all(...params);
    return jsonOk(res, { sessoes, total: sessoes.length });
  }

  // GET /sessoes/finalizadas-recentes?horas=N&tipo=...
  // TODAS as sessões finalizadas (qualquer origem) nas últimas N horas (máx 168 = 7d).
  // Usada na Manutenção para reenviar ao Bling uma sessão JÁ enviada (após excluir o
  // pedido lá e corrigir as etiquetas).
  if (pathname === '/sessoes/finalizadas-recentes' && req.method === 'GET') {
    const { tipo, horas } = parsed.query;
    const horasN = Math.min(168, Math.max(1, parseInt(horas) || 48));
    const desde  = new Date(Date.now() - horasN * 3600 * 1000).toISOString();
    let q = `SELECT id, tipo, fornecedor, turno_codigo, operador, maquina, inicio, fim,
                      total_kg, total_etiquetas, bling_status, bling_id, bling_erro
               FROM sessoes
               WHERE fim IS NOT NULL
                 AND fim >= ?`;
    const params = [desde];
    if (tipo) { q += ' AND tipo = ?'; params.push(tipo); }
    q += ' ORDER BY fim DESC LIMIT 200';
    const sessoes = db.prepare(q).all(...params);
    // Recalcula os totais AGORA, pela mesma regra do envio. O valor gravado na
    // sessão é a foto de quando ela foi fechada — se foi fechada por uma versão
    // antiga (antes do big bag retirado passar a contar na entrada), ele está
    // defasado. Mostrar o valor atual deixa o operador conferir ANTES de reenviar.
    for (const s of sessoes) {
      try {
        const t = totaisDaSessao(s, s.id);
        s.total_atual_kg    = Number((t.total_kg || 0).toFixed(3));
        s.total_atual_itens = t.qtd;
        s.divergente = (s.total_atual_itens !== s.total_etiquetas)
                    || (Number(s.total_atual_kg) !== Number(s.total_kg));
      } catch(e) { s.total_atual_kg = null; s.total_atual_itens = null; s.divergente = false; }
    }
    return jsonOk(res, { sessoes, total: sessoes.length });
  }

  // GET /sessoes?status=pendente|pendente_config|erro
  if (pathname === '/sessoes' && req.method === 'GET') {
    const { status, tipo, limit } = parsed.query;
    let q = 'SELECT * FROM sessoes WHERE 1=1';
    const params = [];
    if (status) { q += ' AND bling_status = ?'; params.push(status); }
    if (tipo)   { q += ' AND tipo = ?';         params.push(tipo); }
    q += ' ORDER BY id DESC LIMIT ?';
    params.push(parseInt(limit) || 50);
    const rows = db.prepare(q).all(...params);
    return jsonOk(res, { sessoes: rows, total: rows.length });
  }

  return NAO_TRATADA;
}

module.exports = rotasSessoes;
