/*
 * Invoices: cadastro, alteracao, recebimento e encerramento (alimentam o estoque futuro).
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, porId, exigir, uid } = N;

  // --------------------------------------------------------------------------
  // INVOICES (alimentam o estoque futuro)
  // --------------------------------------------------------------------------
  /** Itens [{modeloId, prevista}]: modelo de maquina com estoque, quantidade inteira > 0, sem repetir modelo. */
  const validarItensInvoice = (itens) => {
    const vistos = new Set();
    itens.forEach((i) => {
      const m = ST.modelo(i.modeloId);
      if (!m || !m.controlaEstoque) throw new Error('Selecione um modelo de máquina que controle estoque.');
      if (vistos.has(m.id)) throw new Error('Modelo repetido na Invoice: ' + m.codigo);
      vistos.add(m.id);
      const q = Number(i.prevista);
      if (!Number.isInteger(q) || q <= 0) throw new Error(`A quantidade de ${m.codigo} deve ser um número inteiro maior que zero.`);
    });
  };
  /**
   * Se o estoque futuro de um modelo ficou menor que o ja vendido sobre ele (Invoice alterada ou encerrada),
   * libera as reservas futuras de quem pagou por ultimo; esses pedidos voltam para a fila da reserva automatica.
   */
  const cobrirReservasFuturas = (modeloId, motivo) => {
    let excesso = ST.saldoModelo(modeloId).resF - ST.saldoModelo(modeloId).fut;
    if (excesso <= 0) return;
    N.S.reservas
      .filter((r) => r.ativa && r.qtd > 0 && r.fonte === 'FUTURO' && r.modeloId === Number(modeloId))
      .map((r) => ({ r, p: ST.pedido(r.pedidoId) }))
      .sort((a, b) => N.dataPrimeiroPagamento(b.p).localeCompare(N.dataPrimeiroPagamento(a.p)) || b.r.id - a.r.id)
      .forEach(({ r, p }) => {
        if (excesso <= 0) return;
        const q = Math.min(r.qtd, excesso);
        N.liberarReservas(p, p.itens.find((i) => i.id === r.itemId), q, 'FUTURO', motivo);
        excesso -= q;
        auditar('Estoque', 'pedido', p.id, 'LIBERAR_RESERVA', { depois: `Pedido ${p.numero}: ${q} máquina(s) ${ST.codigoModelo(modeloId)} sem cobertura no estoque futuro`, justificativa: motivo });
      });
  };
  /**
   * Altera uma Invoice ainda aberta (30/11/2026): dados (processo, identificacao, datas, observacoes) e itens
   * (modelo e quantidade). O estoque futuro acompanha a mudanca com movimentacoes proprias. Itens ja
   * recebidos nao trocam de modelo nem ficam abaixo do recebido. Tudo vai para a auditoria.
   * d = {processo, identificacao, dataEmissao, previsao, obs, itens:[{itemId?, modeloId, prevista}]}
   */
  const invoiceOuErro = (id) => {
    const inv = porId('invoices', id);
    if (!inv) throw new Error('Invoice não encontrada.');
    return inv;
  };
  const validarDatasInvoice = (d) => {
    if (d.dataEmissao && !U.dataIsoValida(d.dataEmissao)) throw new Error('Data de emissão inválida.');
    if (d.previsao && !U.dataIsoValida(d.previsao)) throw new Error('Previsão de chegada inválida.');
  };
  ST.editarInvoice = (invId, d) =>
    tx(() => {
      exigir('invoice.editar');
      const inv = invoiceOuErro(invId);
      if (!ST.invoiceAberta(inv)) throw new Error('Só é possível alterar Invoice ainda aberta (com máquinas a chegar).');
      const cab = { processo: String(d.processo || '').trim(), identificacao: String(d.identificacao || '').trim(), dataEmissao: d.dataEmissao || '', previsao: d.previsao || '', obs: String(d.obs || '').trim() };
      if (!cab.identificacao) throw new Error('Informe a identificação da Invoice.');
      validarDatasInvoice(cab);
      if (N.S.invoices.some((i) => i.id !== inv.id && U.normaliza(i.identificacao) === U.normaliza(cab.identificacao) && U.normaliza(i.processo) === U.normaliza(cab.processo))) throw new Error('Já existe Invoice com esta identificação neste processo.');
      const linhas = (d.itens || []).filter((l) => l.modeloId || Number(l.prevista)).map((l) => ({ itemId: Number(l.itemId) || null, modeloId: Number(l.modeloId), prevista: Number(l.prevista) }));
      if (!linhas.length) throw new Error('Informe ao menos um modelo com quantidade.');
      validarItensInvoice(linhas);
      const ed = novoId('edicaoInvoice');
      const afetados = new Set();
      const ajusteFuturo = (modeloId, q, sufixo) => {
        if (!q) return;
        N.movimentar(modeloId, 'AJUSTE_INVOICE', { fut: q }, `Invoice ${cab.identificacao}`, `INVED:${ed}:${sufixo}`, 'Invoice alterada');
        afetados.add(modeloId);
      };
      const reg = (campo, antes, depois) => auditar('Invoices', 'invoice', inv.id, 'EDITAR', { campo, antes: String(antes), depois: String(depois) });
      Object.entries(cab).forEach(([k, v]) => {
        if (String(inv[k] || '') === v) return;
        reg(k, inv[k] || '', v);
        inv[k] = v;
      });
      // itens retirados
      inv.itens
        .filter((it) => !linhas.some((l) => l.itemId === it.id))
        .forEach((it) => {
          if (it.recebida > 0) throw new Error(`O modelo ${ST.codigoModelo(it.modeloId)} já tem máquinas recebidas: não pode ser retirado da Invoice.`);
          ajusteFuturo(it.modeloId, -it.prevista, `rm:${it.id}`);
          reg('item', `${ST.codigoModelo(it.modeloId)}: ${it.prevista}`, 'retirado');
        });
      inv.itens = inv.itens.filter((it) => linhas.some((l) => l.itemId === it.id));
      linhas.forEach((l) => {
        const it = l.itemId && inv.itens.find((i) => i.id === l.itemId);
        if (!it) {
          const novo = { id: novoId('invoiceItem'), modeloId: l.modeloId, prevista: l.prevista, recebida: 0 };
          inv.itens.push(novo);
          ajusteFuturo(novo.modeloId, novo.prevista, `add:${novo.id}`);
          reg('item', '—', `${ST.codigoModelo(novo.modeloId)}: ${novo.prevista}`);
          return;
        }
        if (l.modeloId !== it.modeloId) {
          if (it.recebida > 0) throw new Error(`O modelo ${ST.codigoModelo(it.modeloId)} já tem máquinas recebidas: não pode ser trocado.`);
          ajusteFuturo(it.modeloId, -it.prevista, `mod-:${it.id}`);
          ajusteFuturo(l.modeloId, l.prevista, `mod+:${it.id}`);
          reg('modelo do item', `${ST.codigoModelo(it.modeloId)}: ${it.prevista}`, `${ST.codigoModelo(l.modeloId)}: ${l.prevista}`);
          Object.assign(it, { modeloId: l.modeloId, prevista: l.prevista });
        } else if (l.prevista !== it.prevista) {
          if (l.prevista < it.recebida) throw new Error(`${ST.codigoModelo(it.modeloId)}: a quantidade não pode ser menor que a já recebida (${it.recebida}).`);
          ajusteFuturo(it.modeloId, l.prevista - it.recebida - Math.max(0, it.prevista - it.recebida), `qtd:${it.id}`);
          reg('quantidade', `${ST.codigoModelo(it.modeloId)}: ${it.prevista}`, `${ST.codigoModelo(it.modeloId)}: ${l.prevista}`);
          it.prevista = l.prevista;
        }
      });
      afetados.forEach((mid) => cobrirReservasFuturas(mid, `Invoice ${cab.identificacao} alterada`));
      N.reservarPendentesPagos([...afetados]);
      inv.status = statusInvoice(inv);
      return inv;
    });

  ST.criarInvoice = (dados, data) =>
    tx(() => {
      exigir('invoice.editar');
      if (!dados.identificacao) throw new Error('Informe a identificação da Invoice.');
      const itens = (dados.itens || []).filter((i) => i.modeloId && i.prevista > 0);
      if (!itens.length) throw new Error('Informe ao menos um modelo com quantidade.');
      const dup = N.S.invoices.find((i) => U.normaliza(i.identificacao) === U.normaliza(dados.identificacao) && U.normaliza(i.processo) === U.normaliza(dados.processo || ''));
      if (dup) throw new Error('Já existe Invoice com esta identificação neste processo.');
      validarItensInvoice(itens);
      validarDatasInvoice(dados);
      const inv = {
        id: novoId('invoice'),
        processo: dados.processo || '',
        identificacao: dados.identificacao,
        dataEmissao: dados.dataEmissao || '',
        previsao: dados.previsao || '',
        status: 'PREVISTA',
        obs: dados.obs || '',
        origemImportacao: dados.origemImportacao || null,
        itens: itens.map((i) => ({ id: novoId('invoiceItem'), modeloId: Number(i.modeloId), prevista: Number(i.prevista), recebida: 0 })),
        recebimentos: [],
        criadoEm: agora(),
        criadoPor: uid(),
      };
      N.S.invoices.push(inv);
      inv.itens.forEach((it) => N.movimentar(it.modeloId, 'PREVISTO_INVOICE', { fut: it.prevista }, `Invoice ${inv.identificacao}`, `INV:${it.id}`, '', data));
      auditar('Invoices', 'invoice', inv.id, 'CRIAR', { depois: `${inv.processo} ${inv.identificacao}` });
      N.reservarPendentesPagos(inv.itens.map((i) => i.modeloId), data);
      return inv;
    });

  ST.marcarEmTransito = (invId) =>
    tx(() => {
      exigir('invoice.editar');
      const inv = invoiceOuErro(invId);
      if (inv.status !== 'PREVISTA') throw new Error('Somente Invoices previstas.');
      inv.status = 'EM_TRANSITO';
      auditar('Invoices', 'invoice', inv.id, 'EDITAR', { campo: 'status', antes: 'PREVISTA', depois: 'EM_TRANSITO' });
    });

  const statusInvoice = (inv) => {
    if (inv.status === 'CANCELADA' || inv.encerrada) return inv.status;
    const algum = inv.itens.some((i) => i.recebida > 0);
    const todos = inv.itens.every((i) => i.recebida >= i.prevista);
    if (todos) return inv.itens.every((i) => i.recebida === i.prevista) ? 'RECEBIDA' : 'RECEBIDA_COM_DIVERGENCIA';
    return algum ? 'RECEBIDA_PARCIAL' : inv.status;
  };

  /** Confirma recebimento: estoque futuro -> disponivel; reservas futuras viram reservas no disponivel. */
  ST.confirmarRecebimento = (invId, linhas, dataReceb, obs) =>
    tx(() => {
      exigir('invoice.confirmar_recebimento');
      const inv = invoiceOuErro(invId);
      if (!ST.invoiceAberta(inv)) throw new Error('Invoice já encerrada.');
      if (dataReceb && !U.dataIsoValida(dataReceb)) throw new Error('Data do recebimento inválida.');
      const validas = linhas.filter((l) => Number(l.qtd) > 0);
      if (!validas.length) throw new Error('Informe ao menos uma quantidade recebida.');
      const rec = { id: novoId('recebimento'), data: dataReceb || hoje(), usuarioId: uid(), obs: obs || '', itens: [] };
      validas.forEach((l) => {
        const it = inv.itens.find((i) => i.id === Number(l.itemId));
        const q = Number(l.qtd);
        if (!it) throw new Error('Item não pertence a esta Invoice.');
        if (!Number.isInteger(q) || q < 0) throw new Error('Quantidade inválida.');
        const pendPrev = Math.max(0, it.prevista - it.recebida);
        const baixaFut = Math.min(q, pendPrev);
        it.recebida += q;
        rec.itens.push({ itemId: it.id, qtd: q });
        N.movimentar(it.modeloId, 'RECEBIMENTO_INVOICE', { fut: -baixaFut, disp: q }, `Invoice ${inv.identificacao}`, `REC:${rec.id}:${it.id}`, '', rec.data, { invoiceId: inv.id });
        // Reservas sobre estoque futuro passam a ser reservas no disponivel (FIFO).
        let transf = q;
        N.S.reservas
          .filter((r) => r.ativa && r.fonte === 'FUTURO' && r.modeloId === it.modeloId && r.qtd > 0)
          .sort((a, b) => a.id - b.id)
          .forEach((r) => {
            if (transf <= 0) return;
            const x = Math.min(r.qtd, transf);
            transf -= x;
            r.qtd -= x;
            if (r.qtd === 0) r.ativa = false;
            const nova = { id: novoId('reserva'), pedidoId: r.pedidoId, itemId: r.itemId, modeloId: r.modeloId, fonte: 'DISPONIVEL', qtd: x, ativa: true, criadoEm: rec.data, deReserva: r.id };
            N.S.reservas.push(nova);
            const ped = ST.pedido(r.pedidoId);
            N.movimentar(r.modeloId, 'TRANSFERE_RESERVA', { resF: -x, resD: x }, `Pedido ${ped ? ped.numero : r.pedidoId}`, `TRF:${r.id}:${rec.id}`, '', rec.data);
          });
      });
      inv.recebimentos.push(rec);
      N.reservarPendentesPagos(rec.itens.map((x) => inv.itens.find((i) => i.id === x.itemId).modeloId), rec.data);
      const antes = inv.status;
      inv.status = statusInvoice(inv);
      auditar('Invoices', 'invoice', inv.id, 'CONFIRMAR_RECEBIMENTO', { campo: 'status', antes, depois: inv.status });
      return inv;
    });

  /** Encerra a Invoice baixando o saldo previsto nao recebido. */
  ST.encerrarInvoice = (invId, justificativa) =>
    tx(() => {
      exigir('invoice.confirmar_recebimento');
      const inv = invoiceOuErro(invId);
      justificativa = N.exigirTexto(justificativa, 'Justificativa obrigatória.');
      if (!ST.invoiceAberta(inv)) throw new Error('Invoice já encerrada.');
      const antes = inv.status;
      inv.itens.forEach((it) => {
        const pend = it.prevista - it.recebida;
        if (pend <= 0) return;
        N.movimentar(it.modeloId, 'BAIXA_PREVISTO', { fut: -pend }, `Invoice ${inv.identificacao}`, `BXP:${it.id}`, justificativa);
        cobrirReservasFuturas(it.modeloId, `Invoice ${inv.identificacao} encerrada`);
      });
      N.reservarPendentesPagos(inv.itens.map((i) => i.modeloId));
      inv.encerrada = true;
      inv.status = inv.itens.some((i) => i.recebida > 0) ? 'RECEBIDA_COM_DIVERGENCIA' : 'CANCELADA';
      auditar('Invoices', 'invoice', inv.id, 'ENCERRAR', { campo: 'status', antes, depois: inv.status, justificativa });
    });
})(window.VDM);
