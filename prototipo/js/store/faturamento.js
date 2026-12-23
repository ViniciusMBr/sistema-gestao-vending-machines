/*
 * Faturamento (= saida do CD, base da comissao) e cancelamento/estorno do faturamento.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, porId, exigir, uid } = N;

  /**
   * Faturamento = saida do CD (regra de 19/11/2026): consome primeiro a reserva do proprio item no CD
   * e, se faltar, o estoque disponivel livre. Reservas que sobrarem (ex.: no estoque futuro) sao liberadas.
   */
  const baixarNoFaturamento = (p, it, q, fat, data, loteEscolhido) => {
    const m = ST.modelo(it.modeloId);
    if (!m || !m.controlaEstoque) return;
    const lotes = ST.lotesNoCD(it.modeloId); // o lote escolhido ja foi validado em faturarInterno
    let consumir = Math.min(q, N.reservadoItem(it.id, 'DISPONIVEL'));
    if (q - consumir > ST.saldoModelo(it.modeloId).livreDisp) throw new Error(`Máquina ${m.codigo} insuficiente no CD para o pedido ${p.numero}.`);
    const usadaDaReserva = consumir;
    ST.reservasDoItem(it.id)
      .filter((r) => r.fonte === 'DISPONIVEL')
      .forEach((r) => {
        if (consumir <= 0) return;
        const x = Math.min(r.qtd, consumir);
        r.qtd -= x;
        if (r.qtd === 0) r.ativa = false;
        consumir -= x;
      });
    const aloc = N.alocar(lotes, q, loteEscolhido ? Number(loteEscolhido) : null);
    N.movimentar(it.modeloId, 'SAIDA_FATURAMENTO', { disp: -q, resD: -usadaDaReserva }, `Pedido ${p.numero}: faturamento${fat.nf ? ' NF ' + fat.nf : ''}`, `FAT:${fat.id}:${it.id}`, '', data, { lotes: aloc });
    const excesso = N.reservadoItem(it.id) - Math.max(0, N.pendenteItem(it));
    if (excesso > 0) N.liberarReservas(p, it, excesso, 'FUTURO', 'ajuste da reserva', data);
  };

  // --------------------------------------------------------------------------
  // FATURAMENTO
  // --------------------------------------------------------------------------
  /**
   * linhas: [{itemId, qtd, valor, lote}] (lote = Invoice/lote de onde a maquina sai; vazio = o mais antigo)
   * opts: {data, nf, justificativa, legado, ignorarEstoque, gerarComissao}
   */
  const faturarInterno = (pedidoId, linhas, opts) => {
    const o = opts || {};
    const p = N.pedidoOuErro(pedidoId);
    if (p.status === 'CANCELADO') throw new Error('Pedido cancelado.');
    // Decisao de 19/11/2026: so fatura (tira do CD) pedido com pagamento confirmado. Carga historica e excecao.
    if (!o.legado && !N.pedidoPago(p)) throw new Error('Pedido sem pagamento confirmado: registre o pagamento (total ou parcial) antes de faturar.');
    const validas = linhas.filter((l) => Number(l.qtd) > 0);
    if (!validas.length) throw new Error('Informe a quantidade a faturar.');
    const data = o.data || hoje();
    if (!U.dataIsoValida(data)) throw new Error('Data do faturamento inválida.');
    let divergente = false;
    const itensInformados = new Set();
    validas.forEach((l) => {
      const it = p.itens.find((i) => i.id === Number(l.itemId));
      if (!it) throw new Error('Item não pertence a este pedido.');
      // duas linhas do mesmo item passariam pela conferencia do pendente uma de cada vez
      if (itensInformados.has(it.id)) throw new Error('Item repetido no faturamento.');
      itensInformados.add(it.id);
      const q = Number(l.qtd);
      if (!Number.isInteger(q)) throw new Error('Quantidade deve ser inteira.');
      if (q > N.pendenteItem(it)) throw new Error(`Quantidade a faturar de ${ST.codigoModelo(it.modeloId)} excede o pendente (${N.pendenteItem(it)}).`);
      // item faturado inteiro de uma vez: usa o total do item (o unitario arredondado x qtd pode diferir em centavos)
      if (l.valor == null || l.valor === '') l.valor = q === it.quantidade && !it.qtdFaturada ? it.valorTotal : U.round2(it.valorUnitario * q);
      l.valor = Number(l.valor);
      if (Math.abs(l.valor / q - it.valorUnitario) > 0.01) divergente = true;
      const m = ST.modelo(it.modeloId);
      if (m.controlaEstoque && !o.ignorarEstoque) {
        const possivel = ST.podeFaturarItem(it);
        if (q > possivel)
          throw new Error(`Máquina ${m.codigo} insuficiente no CD: é possível faturar ${possivel}, solicitado ${q}. Confirme o recebimento da Invoice antes de faturar.`);
        if (l.lote && !ST.lotesNoCD(m.id).some((x) => x.id === Number(l.lote))) throw new Error(`O lote/Invoice escolhido não tem máquina ${m.codigo} no CD.`);
      }
    });
    let autorizacao = null;
    if (divergente) {
      if (!ST.pode('faturamento.autorizar_excecao')) throw new Error('Valor faturado diferente das condições do pedido: exige autorização de um ADM.');
      const justificativa = N.exigirTexto(o.justificativa, 'Faturamento com condição divergente exige justificativa.');
      autorizacao = { usuarioId: uid(), em: agora(), justificativa };
    }
    const fat = {
      id: novoId('faturamento'),
      pedidoId: p.id,
      data,
      nf: o.nf || '',
      status: 'CONFIRMADO',
      divergente,
      autorizacao,
      legado: !!o.legado,
      itens: [],
      confirmadoPor: uid(),
      confirmadoEm: agora(),
    };
    validas.forEach((l) => {
      const it = p.itens.find((i) => i.id === Number(l.itemId));
      const q = Number(l.qtd);
      const fi = { id: novoId('faturamentoItem'), itemId: it.id, modeloId: it.modeloId, quantidade: q, valor: U.round2(l.valor), qtdCancelada: 0, valorCancelado: 0 };
      fat.itens.push(fi);
      it.qtdFaturada += q;
      // O faturamento e a saida da maquina do CD (sai do reservado e do fisico).
      if (!o.ignorarEstoque) baixarNoFaturamento(p, it, q, fat, data, l.lote);
    });
    N.S.faturamentos.push(fat);
    auditar('Faturamento', 'faturamento', fat.id, 'CONFIRMAR_FATURAMENTO', {
      depois: `Pedido ${p.numero}: ${fat.itens.reduce((s, i) => s + i.quantidade, 0)} máq., ${U.brl(fat.itens.reduce((s, i) => s + i.valor, 0))}${fat.legado ? ' (carga histórica)' : ''}`,
      justificativa: autorizacao ? autorizacao.justificativa : '',
    });
    if (o.gerarComissao !== false) N.gerarComissoes(fat, p);
    N.atualizarStatusPedido(p);
    return fat;
  };
  ST.faturarInterno = faturarInterno;
  ST.faturar = (pedidoId, linhas, opts) =>
    tx(() => {
      exigir('faturamento.confirmar');
      return faturarInterno(pedidoId, linhas, opts);
    });

  /** Cancela (total/parcial) um faturamento: devolve estoque e estorna comissao. */
  const cancelarFaturamentoInterno = (fatId, linhas, motivo, data) => {
    const fat = porId('faturamentos', fatId);
    if (!fat) throw new Error('Faturamento não encontrado.');
    const p = ST.pedido(fat.pedidoId);
    motivo = N.exigirTexto(motivo, 'Motivo obrigatório (mín. 10 caracteres).');
    const validas = linhas.filter((l) => Number(l.qtd) > 0);
    if (!validas.length) throw new Error('Informe a quantidade a cancelar.');
    const canc = { id: novoId('cancelamento'), pedidoId: p.id, faturamentoId: fat.id, tipo: 'PARCIAL', motivo, data: data || hoje(), itens: [], usuarioId: uid() };
    validas.forEach((l) => {
      const fi = fat.itens.find((x) => x.id === Number(l.fatItemId));
      const q = Number(l.qtd);
      if (!fi) throw new Error('Item não pertence a este faturamento.');
      if (!Number.isInteger(q)) throw new Error('Quantidade deve ser inteira.');
      if (q > fi.quantidade - fi.qtdCancelada) throw new Error('Quantidade a cancelar excede o faturado.');
      const valor = U.round2((fi.valor / fi.quantidade) * q);
      fi.qtdCancelada += q;
      fi.valorCancelado = U.round2(fi.valorCancelado + valor);
      const it = p.itens.find((i) => i.id === fi.itemId);
      // Toda maquina faturada ja saiu do CD: no cancelamento ela volta ao disponivel (devolucao).
      it.qtdCancelada += q;
      if (!fat.legado) N.movimentar(fi.modeloId, 'ENTRADA_CANCELAMENTO', { disp: q }, `Pedido ${p.numero}: devolução`, `CANC:${canc.id}:${fi.id}`, motivo, canc.data, { lotes: N.lotesDaDevolucao(fat.id, fi, q) });
      canc.itens.push({ fatItemId: fi.id, modeloId: fi.modeloId, quantidade: q, valor, devolvidas: fat.legado ? 0 : q });
    });
    const tudo = fat.itens.every((fi) => fi.qtdCancelada === fi.quantidade);
    canc.tipo = tudo ? 'TOTAL' : 'PARCIAL';
    fat.status = tudo ? 'CANCELADO' : 'CANCELADO_PARCIAL';
    N.S.cancelamentos.push(canc);
    auditar('Faturamento', 'faturamento', fat.id, 'CANCELAR', { campo: 'status', depois: fat.status, justificativa: motivo });
    N.estornarComissoes(fat, canc);
    N.atualizarStatusPedido(p);
    return canc;
  };
  ST.cancelarFaturamentoInterno = cancelarFaturamentoInterno;
  ST.cancelarFaturamento = (fatId, linhas, motivo) =>
    tx(() => {
      exigir('faturamento.cancelar');
      return cancelarFaturamentoInterno(fatId, linhas, motivo);
    });
})(window.VDM);
