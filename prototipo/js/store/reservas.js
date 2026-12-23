/*
 * Reserva das maquinas pelo pagamento (regra de 19/11/2026): reservar, liberar e fila automatica.
 */
(function (V) {
  'use strict';
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, exigir } = N;

  ST.reservasDoItem = (itemId) => N.S.reservas.filter((r) => r.itemId === itemId && r.ativa && r.qtd > 0);
  const reservadoItem = (itemId, fonte) =>
    ST.reservasDoItem(itemId)
      .filter((r) => !fonte || r.fonte === fonte)
      .reduce((s, r) => s + r.qtd, 0);
  ST.reservadoItem = reservadoItem;
  /** Quantidade ainda a faturar (= ainda nao saiu do CD: o faturamento e a saida). */
  const pendenteItem = (it) => it.quantidade - it.qtdFaturada;
  ST.pendenteItem = pendenteItem;
  /** Quantas unidades do item podem ser faturadas agora (precisam estar fisicamente no CD). */
  ST.podeFaturarItem = (it) => {
    const m = ST.modelo(it.modeloId);
    if (!m || !m.controlaEstoque) return pendenteItem(it);
    const noCD = ST.saldoModelo(it.modeloId).livreDisp + reservadoItem(it.id, 'DISPONIVEL');
    return Math.max(0, Math.min(pendenteItem(it), noCD));
  };
  /** Pagamento confirmado (total ou parcial): e o que dispara a reserva do pedido inteiro. */
  const pedidoPago = (p) => p.pagamentos.some((g) => g.status === 'PAGO' && g.valor > 0);
  ST.pedidoPago = pedidoPago;

  /** Reserva o que foi pago e ainda nao saiu do CD: primeiro do disponivel, depois do estoque futuro. */
  const reservarItem = (pedido, item, data) => {
    const m = ST.modelo(item.modeloId);
    if (!m || !m.controlaEstoque) return { d: 0, f: 0, falta: 0 };
    let falta = pendenteItem(item) - reservadoItem(item.id);
    if (falta <= 0) return { d: 0, f: 0, falta: 0 };
    const s = ST.saldoModelo(item.modeloId);
    const d = Math.max(0, Math.min(falta, s.livreDisp));
    falta -= d;
    const f = Math.max(0, Math.min(falta, s.livreFut));
    falta -= f;
    [
      ['DISPONIVEL', d, 'resD'],
      ['FUTURO', f, 'resF'],
    ].forEach(([fonte, q, campo]) => {
      if (q <= 0) return;
      const r = { id: novoId('reserva'), pedidoId: pedido.id, itemId: item.id, modeloId: item.modeloId, fonte, qtd: q, ativa: true, criadoEm: data || hoje() };
      N.S.reservas.push(r);
      N.movimentar(item.modeloId, 'RESERVA', { [campo]: q }, `Pedido ${pedido.numero}`, `RES:${r.id}`, '', data);
    });
    return { d, f, falta };
  };

  /** Libera ate `qtd` reservas do item (preferindo a fonte indicada). */
  const liberarReservas = (pedido, item, qtd, fontePrimeiro, motivo, data) => {
    let resta = qtd == null ? Infinity : qtd;
    const ordem = fontePrimeiro === 'DISPONIVEL' ? ['DISPONIVEL', 'FUTURO'] : ['FUTURO', 'DISPONIVEL'];
    ordem.forEach((fonte) => {
      ST.reservasDoItem(item.id)
        .filter((r) => r.fonte === fonte)
        .forEach((r) => {
          if (resta <= 0) return;
          const q = Math.min(r.qtd, resta);
          r.qtd -= q;
          if (r.qtd === 0) r.ativa = false;
          resta -= q;
          r.lib = (r.lib || 0) + 1;
          N.movimentar(item.modeloId, 'LIBERACAO_RESERVA', fonte === 'DISPONIVEL' ? { resD: -q } : { resF: -q }, `Pedido ${pedido.numero}: ${motivo}`, `LIB:${r.id}:${r.lib}`, '', data);
        });
    });
  };

  /** Reserva o pedido inteiro se houver pagamento confirmado (regra de 19/11/2026). */
  const reservarSePago = (p, data) => {
    if (p.status === 'CANCELADO' || !pedidoPago(p)) return [];
    return p.itens.map((it) => reservarItem(p, it, data));
  };

  /** Data do primeiro pagamento confirmado: define a fila da reserva automatica. */
  const dataPrimeiroPagamento = (p) =>
    p.pagamentos
      .filter((g) => g.status === 'PAGO' && g.valor > 0)
      .map((g) => g.data || p.dataPedido)
      .sort()[0] || p.dataPedido;
  /**
   * Reserva automatica (decisao de 19/11/2026): quando entra estoque por Invoice (cadastro ou recebimento),
   * os pedidos pagos que estao sem maquina sao atendidos por ordem de pagamento (quem pagou primeiro).
   */
  const reservarPendentesPagos = (modeloIds, data) => {
    const alvo = new Set(modeloIds.map(Number));
    N.S.pedidos
      .filter((p) => p.status !== 'CANCELADO' && pedidoPago(p) && p.itens.some((it) => alvo.has(it.modeloId) && pendenteItem(it) - reservadoItem(it.id) > 0))
      .sort((a, b) => dataPrimeiroPagamento(a).localeCompare(dataPrimeiroPagamento(b)) || a.id - b.id)
      .forEach((p) => {
        let n = 0;
        p.itens.filter((it) => alvo.has(it.modeloId)).forEach((it) => {
          const r = reservarItem(p, it, data);
          n += r.d + r.f;
        });
        if (n) auditar('Estoque', 'pedido', p.id, 'RESERVA_AUTOMATICA', { depois: `Pedido ${p.numero}: ${n} máquina(s) reservada(s) com a entrada de estoque da Invoice` });
      });
  };

  /** Pedido existente E visivel para o usuario (vendedor so mexe nos proprios pedidos). */
  const pedidoVisivelOuErro = (pedidoId) => {
    const p = ST.pedido(pedidoId);
    if (!p) throw new Error('Pedido não encontrado.');
    if (!ST.pedidosVisiveis().includes(p)) throw new Error('Sem permissão para este pedido.');
    return p;
  };
  ST.reservarPedido = (pedidoId) =>
    tx(() => {
      exigir('estoque.reservar');
      const p = pedidoVisivelOuErro(pedidoId);
      if (p.status === 'CANCELADO') throw new Error('Pedido cancelado.');
      if (!pedidoPago(p)) throw new Error('O pedido ainda não tem pagamento confirmado. A reserva acontece quando o cliente paga (total ou parcialmente).');
      const r = reservarSePago(p);
      auditar('Estoque', 'pedido', p.id, 'RESERVAR', { depois: `Pedido ${p.numero}` });
      return r;
    });
  ST.liberarReservasPedido = (pedidoId, motivo) =>
    tx(() => {
      exigir('estoque.reservar');
      const p = pedidoVisivelOuErro(pedidoId);
      motivo = N.exigirTexto(motivo, 'Informe o motivo da liberação (mínimo 10 caracteres).');
      p.itens.forEach((it) => {
        const livre = reservadoItem(it.id);
        if (livre > 0) liberarReservas(p, it, livre, 'FUTURO', motivo);
      });
      auditar('Estoque', 'pedido', p.id, 'LIBERAR_RESERVA', { justificativa: motivo });
    });

  Object.assign(N, { reservadoItem, pendenteItem, pedidoPago, reservarItem, liberarReservas, reservarSePago, dataPrimeiroPagamento, reservarPendentesPagos, pedidoVisivelOuErro });
})(window.VDM);
