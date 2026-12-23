/*
 * Razao de movimentacoes do estoque (futuro, disponivel, reservado), saldos, ajustes e entradas.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, exigirAdm, uid, exigirTexto } = N;

  // --------------------------------------------------------------------------
  // ESTOQUE: razao de movimentacoes (futuro, disponivel, reservado)
  // --------------------------------------------------------------------------
  /**
   * Grava movimentacao. A chave de idempotencia impede duplicidade.
   * `extra` (opcional): {invoiceId} na chegada de Invoice; {lotes:[{lote, qtd}]} nas saidas e devolucoes.
   */
  const movimentar = (modeloId, tipo, deltas, origem, chave, justificativa, data, extra) => {
    const m = ST.modelo(modeloId);
    if (!m || !m.controlaEstoque) return null;
    if (N.chaves.has(chave)) throw new Error('Movimentação duplicada bloqueada (' + chave + ').');
    const mov = Object.assign({
      id: novoId('mov'),
      modeloId,
      tipo,
      fut: deltas.fut || 0,
      disp: deltas.disp || 0,
      resD: deltas.resD || 0,
      resF: deltas.resF || 0,
      origem,
      chave,
      data: data || hoje(),
      em: agora(),
      usuarioId: uid(),
      justificativa: justificativa || '',
    }, extra || {});
    N.S.movimentos.push(mov);
    N.chaves.add(chave);
    auditar('Estoque', 'movimentacao', mov.id, 'MOVIMENTAR_ESTOQUE', {
      campo: tipo,
      depois: `${m.codigo}: fut ${mov.fut}, disp ${mov.disp}, res ${mov.resD + mov.resF}`,
      justificativa: justificativa || '',
    });
    return mov;
  };

  /**
   * Saldos por modelo. Campos internos:
   *  disp = fisico no CD (disponivel + reservado) · resD = reservado (pago, no CD, aguardando faturamento)
   *  fut  = estoque futuro (a chegar)             · resF = parte do futuro ja vendida
   *  livreDisp = ESTOQUE DISPONIVEL (no CD aguardando venda) · livreFut = futuro ainda nao vendido
   */
  let cacheSaldos = null; // o razao so cresce: o calculo vale ate haver nova movimentacao ou alteracao
  ST.saldos = () => {
    const c = cacheSaldos;
    if (c && c.geracao === N.geracao && c.movimentos === N.S.movimentos && c.n === N.S.movimentos.length) return c.mapa;
    const mapa = {};
    N.S.modelos.forEach((m) => {
      if (m.controlaEstoque) mapa[m.id] = { modeloId: m.id, codigo: m.codigo, fut: 0, disp: 0, resD: 0, resF: 0, retirado: 0, recebido: 0 };
    });
    N.S.movimentos.forEach((mv) => {
      const s = mapa[mv.modeloId];
      if (!s) return;
      s.fut += mv.fut;
      s.disp += mv.disp;
      s.resD += mv.resD;
      s.resF += mv.resF;
      if (mv.tipo === 'SAIDA_FATURAMENTO' || mv.tipo === 'ENTRADA_CANCELAMENTO') s.retirado -= mv.disp; // saidas liquidas do CD
      if (mv.tipo === 'RECEBIMENTO_INVOICE') s.recebido += mv.disp;
    });
    Object.values(mapa).forEach((s) => {
      s.reservado = s.resD + s.resF;
      s.livreDisp = s.disp - s.resD;
      s.livreFut = s.fut - s.resF;
      s.livreTotal = s.livreDisp + s.livreFut;
    });
    cacheSaldos = { geracao: N.geracao, movimentos: N.S.movimentos, n: N.S.movimentos.length, mapa };
    return mapa;
  };
  ST.saldoModelo = (modeloId) => ST.saldos()[modeloId] || { fut: 0, disp: 0, resD: 0, resF: 0, livreDisp: 0, livreFut: 0, reservado: 0 };

  /**
   * Entradas e saidas por modelo num periodo (decisao de 26/11/2026), para a tela de Estoque:
   *  vendidas   = maquinas FATURADAS (liquidas de cancelamento), INCLUSIVE a carga historica da planilha,
   *               que saiu do CD antes do sistema e por isso nao gerou movimentacao de estoque;
   *  recebidas  = chegadas de Invoice confirmadas; inseridas = entradas manuais e saldo inicial;
   *  totalRecebido = recebidas + inseridas (tudo o que ja entrou no CD); ajustes = ajustes de inventario.
   * `per` = {de, ate} (ISO, opcionais). Vendidas pela data do faturamento; o resto pela data da movimentacao.
   */
  ST.fluxosEstoque = (per) => {
    const p = per || {};
    const dentro = (iso) => U.noPeriodo(iso, { de: p.de || '', ate: p.ate || '' });
    const mapa = {};
    N.S.modelos.forEach((m) => {
      if (m.controlaEstoque) mapa[m.id] = { modeloId: m.id, vendidas: 0, vendidasHistorico: 0, recebidas: 0, inseridas: 0, ajustes: 0, totalRecebido: 0 };
    });
    N.S.faturamentos.forEach((f) => {
      if (!dentro(f.data)) return;
      f.itens.forEach((fi) => {
        const x = mapa[fi.modeloId];
        if (!x) return;
        const q = fi.quantidade - fi.qtdCancelada;
        x.vendidas += q;
        if (f.legado) x.vendidasHistorico += q;
      });
    });
    N.S.movimentos.forEach((mv) => {
      const x = mapa[mv.modeloId];
      if (!x || !dentro(mv.data)) return;
      if (mv.tipo === 'RECEBIMENTO_INVOICE') x.recebidas += mv.disp;
      if (mv.tipo === 'ENTRADA_MANUAL' || mv.tipo === 'SALDO_INICIAL') x.inseridas += mv.disp;
      if (mv.tipo === 'AJUSTE_INVENTARIO') x.ajustes += mv.disp;
    });
    Object.values(mapa).forEach((x) => (x.totalRecebido = x.recebidas + x.inseridas));
    return mapa;
  };

  /** Invoices que trazem o modelo: quantidade prevista, recebida e ainda a chegar (estoque futuro). */
  ST.invoicesDoModelo = (modeloId) =>
    N.S.invoices
      .map((inv) => {
        const it = inv.itens.find((i) => i.modeloId === Number(modeloId));
        if (!it) return null;
        const aberta = ST.invoiceAberta(inv);
        return { inv, prevista: it.prevista, recebida: it.recebida, aChegar: aberta ? Math.max(0, it.prevista - it.recebida) : 0, aberta };
      })
      .filter(Boolean)
      .sort((a, b) => (b.aberta - a.aberta) || String(a.inv.previsao || '9999').localeCompare(String(b.inv.previsao || '9999')) || b.inv.id - a.inv.id);

  /** Ajuste de inventario (+ entrada / − saida no CD). Somente Administrador (decisao de 26/11/2026). */
  ST.ajustarEstoque = (modeloId, delta, justificativa) =>
    tx(() => {
      exigirAdm('estoque.ajustar');
      justificativa = exigirTexto(justificativa, 'Justificativa obrigatória (mín. 10 caracteres).');
      const m = ST.modelo(modeloId);
      if (!m || !m.controlaEstoque) throw new Error('Selecione um modelo de máquina que controle estoque.');
      if (!Number.isInteger(delta) || delta === 0) throw new Error('Informe uma quantidade inteira diferente de zero.');
      const s = ST.saldoModelo(modeloId);
      if (s.disp + delta < s.resD) throw new Error(`O ajuste deixaria o estoque abaixo das máquinas reservadas (${s.resD} pagas aguardando faturamento).`);
      movimentar(modeloId, 'AJUSTE_INVENTARIO', { disp: delta }, 'Inventário', `AJ:${novoId('ajusteEstoque')}`, justificativa);
    });
  /**
   * Altera a quantidade do ESTOQUE DISPONIVEL de um modelo para `novaQtd` (somente Administrador).
   * Gera um ajuste de inventario com a diferenca; o reservado (maquinas pagas) nao e alterado.
   */
  ST.definirEstoqueDisponivel = (modeloId, novaQtd, justificativa) => {
    const n = Number(novaQtd);
    if (novaQtd === '' || novaQtd == null || !Number.isInteger(n) || n < 0) throw new Error('Informe a nova quantidade (número inteiro, zero ou maior).');
    const delta = n - ST.saldoModelo(modeloId).livreDisp;
    if (delta === 0) throw new Error('A nova quantidade é igual à atual.');
    ST.ajustarEstoque(modeloId, delta, justificativa);
    return delta;
  };

  /**
   * Insere maquinas direto no ESTOQUE DISPONIVEL (ex.: carga do estoque que ja esta no CD).
   * Somente Administrador. Uma movimentacao por modelo, com chave unica e justificativa; e auditada.
   * Pedidos ja pagos que estavam sem maquina passam a ser reservados (quem pagou primeiro).
   */
  ST.inserirEstoque = (linhas, data, justificativa) =>
    tx(() => {
      exigirAdm('estoque.inserir');
      const just = exigirTexto(justificativa, 'Informe a origem/justificativa (mín. 10 caracteres).');
      if (data && !U.dataIsoValida(data)) throw new Error('Data da entrada inválida.');
      // Linhas totalmente vazias (sem modelo e sem quantidade) sao ignoradas.
      const entradas = (linhas || [])
        .filter((l) => l.modeloId || Number(l.qtd))
        .map((l) => ({ modeloId: Number(l.modeloId), qtd: Number(l.qtd) }));
      if (!entradas.length) throw new Error('Informe ao menos um modelo com quantidade.');
      const vistos = new Set();
      entradas.forEach(({ modeloId, qtd }) => {
        const m = ST.modelo(modeloId);
        if (!m || !m.controlaEstoque) throw new Error('Selecione um modelo de máquina que controle estoque.');
        if (vistos.has(m.id)) throw new Error('Modelo repetido: ' + m.codigo);
        vistos.add(m.id);
        if (!Number.isInteger(qtd) || qtd <= 0) throw new Error('A quantidade de ' + m.codigo + ' deve ser um número inteiro maior que zero.');
      });
      const lote = novoId('entradaEstoque');
      const dt = data || hoje();
      entradas.forEach(({ modeloId, qtd }) => movimentar(modeloId, 'ENTRADA_MANUAL', { disp: qtd }, 'Entrada manual de estoque', `EM:${lote}:${modeloId}`, just, dt));
      N.reservarPendentesPagos(entradas.map((e) => e.modeloId), dt);
      const resumo = entradas.map((e) => `${ST.codigoModelo(e.modeloId)}: +${e.qtd}`).join(', ');
      auditar('Estoque', 'estoque', lote, 'INSERIR_ESTOQUE', { depois: resumo, justificativa: just });
    });

  ST.saldoInicial = (modeloId, qtd, data) => {
    movimentar(modeloId, 'SALDO_INICIAL', { disp: qtd }, 'Inventário de corte', `SI:${modeloId}`, 'Saldo de abertura (inventário de corte)', data);
  };

  Object.assign(N, { movimentar });
})(window.VDM);
