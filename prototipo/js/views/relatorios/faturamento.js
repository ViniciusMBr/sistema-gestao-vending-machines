/* Relatorios de faturamento, saidas de maquinas e pagamentos. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { data, def, e, grafBarras, grafColunas, grafEmpilhado, graficos, indicadores, nomeCliente, pagoPedido, pct, SIT_FAT, soma, tabela } = relatoriosInterno;

  // ======================= FATURAMENTO E PAGAMENTOS =======================
  def('Faturamento e pagamentos', 'faturamentos', 'Faturamentos do período', 'Cada faturamento (saída do CD): pedido, NF, máquinas, valor e cancelamentos.', 'Faturamentos com data no período.', (c) => {
    const porFat = new Map();
    c.fatItens.forEach((x) => {
      if (!porFat.has(x.fat.id)) porFat.set(x.fat.id, { fat: x.fat, p: x.p, its: [] });
      porFat.get(x.fat.id).its.push(x.fi);
    });
    const lista = [...porFat.values()].sort((a, b) => a.fat.data.localeCompare(b.fat.data) || a.fat.id - b.fat.id);
    const linhas = lista.map(({ fat, p, its }) => {
      const q = soma(its, (i) => i.quantidade);
      const v = soma(its, (i) => i.valor);
      const vc = soma(its, (i) => i.valorCancelado);
      return [
        data(fat.data),
        e(ST.numeroPedido(p)),
        e(nomeCliente(p.clienteId)),
        e(fat.nf || '—'),
        e(its.map((i) => `${i.quantidade}× ${ST.codigoModelo(i.modeloId)}`).join(', ')),
        fat.legado ? '<small>carga histórica</small>' : e([...new Set(its.flatMap((i) => ST.origemFaturamentoItem(fat.id, i.itemId).map((o) => o.rotulo)))].join('; ') || '—'),
        U.num(q),
        U.brl(v),
        vc ? '−' + U.brl(vc) : '—',
        U.brl(v - vc),
        e(SIT_FAT[fat.status] || fat.status) + (fat.legado ? ' <small>(histórico)</small>' : '') + (fat.divergente ? ' <small>(autorizado ADM)</small>' : ''),
      ];
    });
    const tot = (fn) => soma(lista, (x) => soma(x.its, fn));
    return tabela('Data|Pedido|Cliente|NF|Itens|Saiu de (Invoice / lote)|#Máq.|#Faturado|#Cancelado|#Líquido|Situação', linhas, [
      `<b>${U.num(lista.length)} faturamento(s)</b>`, '', '', '', '', '',
      U.num(tot((i) => i.quantidade)),
      U.brl(tot((i) => i.valor)),
      '−' + U.brl(tot((i) => i.valorCancelado)),
      U.brl(tot((i) => i.valor - i.valorCancelado)),
      '',
    ]);
  });

  /** Saidas de maquinas do CD (faturamentos, inclusive a carga historica), uma linha por item faturado e origem. */
  const saidasMaquinas = (c) =>
    c.fatItens.flatMap(({ fat, fi, p }) => {
      const liquida = fi.quantidade - fi.qtdCancelada;
      if (liquida <= 0) return [];
      const base = { data: fat.data, fat, fi, p, modeloId: fi.modeloId };
      if (fat.legado) return [Object.assign(base, { qtd: liquida, origem: 'Carga histórica (antes do sistema)', invoiceId: null })];
      const origens = ST.origemFaturamentoItem(fat.id, fi.itemId);
      // cancelamento parcial: desconta das ultimas origens (as que voltaram ao CD)
      let cancelar = fi.qtdCancelada;
      for (let i = origens.length - 1; i >= 0 && cancelar > 0; i--) {
        const x = Math.min(origens[i].qtd, cancelar);
        origens[i] = Object.assign({}, origens[i], { qtd: origens[i].qtd - x });
        cancelar -= x;
      }
      const lista = origens.filter((o) => o.qtd > 0);
      if (!lista.length) return [Object.assign(base, { qtd: liquida, origem: '—', invoiceId: null })];
      return lista.map((o) => Object.assign({}, base, { qtd: o.qtd, origem: o.rotulo, invoiceId: o.lote ? (ST.lote(o.lote) || {}).invoiceId : null }));
    });

  def('Faturamento e pagamentos', 'saidasDia', 'Saídas de máquinas por dia', 'Máquinas que saíram do CD (faturadas) dia a dia: pedido, cliente, modelo, Invoice de origem e transportadora. Use “Dia específico” no período para ver um único dia.', 'Faturamentos com data no período, já descontados os cancelamentos.', (c) => {
    const lista = saidasMaquinas(c).sort((a, b) => a.data.localeCompare(b.data) || a.fat.id - b.fat.id);
    const porDia = {};
    lista.forEach((x) => (porDia[x.data] = (porDia[x.data] || 0) + x.qtd));
    const dias = Object.keys(porDia).sort();
    const linhas = [];
    dias.forEach((d) => {
      const doDia = lista.filter((x) => x.data === d);
      doDia.forEach((x, i) => linhas.push([i === 0 ? `<b>${data(d)}</b>` : '', e(ST.numeroPedido(x.p)), e(nomeCliente(x.p.clienteId)), e(ST.codigoModelo(x.modeloId)), U.num(x.qtd), e(x.origem), e(x.fat.nf || '—'), e(x.p.transportadora || '—')]));
      linhas.push([`<i>Total de ${data(d)}</i>`, '', '', '', `<b>${U.num(porDia[d])}</b>`, '', '', '']);
    });
    const total = soma(lista, (x) => x.qtd);
    return (
      indicadores([
        ['Máquinas que saíram', U.num(total), dias.length === 1 ? `em ${data(dias[0])}` : `em ${U.num(dias.length)} dia(s)`],
        ['Pedidos atendidos', U.num(new Set(lista.map((x) => x.p.id)).size), ''],
        ['Média por dia com saída', dias.length ? U.num(Math.round((total / dias.length) * 10) / 10) : '—', ''],
      ]) +
      (dias.length > 1 ? graficos(grafColunas('Máquinas que saíram do CD por dia', dias.map((d) => data(d).slice(0, 5)), [{ nome: 'Máquinas', valores: dias.map((d) => porDia[d]) }])) : '') +
      tabela('Dia|Pedido|Cliente|Modelo|#Máq.|Saiu de (Invoice / lote)|NF|Transportadora', linhas, [`<b>Total do período</b>`, '', '', '', U.num(total), '', '', ''])
    );
  });

  def('Faturamento e pagamentos', 'saidasInvoice', 'Saídas por Invoice / processo', 'Para cada Invoice (processo): quantas máquinas chegaram, quantas já saíram, para quais pedidos, e quantas ainda estão no CD.', 'Saídas com data no período. A posição “no CD” é a de hoje. Usa o filtro de modelo.', (c) => {
    const lotes = Object.values(ST.rastreio().lotes).filter((l) => l.invoiceId && (!c.modeloSel || l.modeloId === c.modeloSel));
    const saidas = saidasMaquinas(c).filter((x) => x.invoiceId);
    const invs = [...new Set(lotes.map((l) => l.invoiceId))].map((id) => ST.porId('invoices', id)).sort((a, b) => String(a.processo).localeCompare(String(b.processo)) || a.id - b.id);
    const resumo = invs.map((inv) => {
      const ls = lotes.filter((l) => l.invoiceId === inv.id);
      return { inv, chegou: soma(ls, (l) => l.entrada), saiu: soma(saidas.filter((x) => x.invoiceId === inv.id), (x) => x.qtd), noCD: soma(ls, (l) => l.saldo) };
    });
    return (
      graficos(grafEmpilhado('Máquinas por Invoice: saíram no período × ainda no CD', resumo.map((r) => ({ rotulo: r.inv.identificacao, partes: [r.saiu, r.noCD] })), [{ nome: 'Saíram no período' }, { nome: 'No CD hoje' }])) +
      tabela('Processo|Invoice|#Chegaram ao CD|#Saíram no período|#No CD hoje', resumo.map((r) => [e(r.inv.processo || '—'), e(r.inv.identificacao), U.num(r.chegou), U.num(r.saiu), U.num(r.noCD)]), ['<b>Total</b>', '', U.num(soma(resumo, (r) => r.chegou)), U.num(soma(resumo, (r) => r.saiu)), U.num(soma(resumo, (r) => r.noCD))]) +
      '<h3>Saídas no período, por Invoice</h3>' +
      tabela(
        'Processo / Invoice|Data|Pedido|Cliente|Modelo|#Máq.|NF',
        saidas.sort((a, b) => a.invoiceId - b.invoiceId || a.data.localeCompare(b.data)).map((x) => {
          const inv = ST.porId('invoices', x.invoiceId);
          return [e(`${inv.processo || '—'} · ${inv.identificacao}`), data(x.data), e(ST.numeroPedido(x.p)), e(nomeCliente(x.p.clienteId)), e(ST.codigoModelo(x.modeloId)), U.num(x.qtd), e(x.fat.nf || '—')];
        }),
        ['<b>Total</b>', '', '', '', '', U.num(soma(saidas, (x) => x.qtd)), '']
      )
    );
  });

  def('Faturamento e pagamentos', 'aFaturar', 'Pedidos a faturar', 'Pedidos em aberto com saldo a faturar, situação do pagamento e das máquinas.', 'Posição atual (não usa o período). Usa os demais filtros.', (c) => {
    const lista = c.pedidos
      .filter((p) => p.status !== 'CANCELADO' && p.itens.some((i) => c.itemOk(i) && ST.pendenteItem(i) > 0))
      .sort((a, b) => a.dataPedido.localeCompare(b.dataPedido));
    const linhas = lista.map((p) => {
      const its = p.itens.filter((i) => c.itemOk(i) && ST.pendenteItem(i) > 0);
      const pago = pagoPedido(p);
      const sit = ST.situacaoEstoquePedido(p);
      return [
        e(ST.numeroPedido(p)),
        data(p.dataPedido),
        e(nomeCliente(p.clienteId)),
        e(its.map((i) => `${ST.pendenteItem(i)}× ${ST.codigoModelo(i.modeloId)}`).join(', ')),
        U.num(soma(its, ST.pendenteItem)),
        U.brl(soma(its, (i) => i.valorUnitario * ST.pendenteItem(i))),
        !pago ? 'Sem pagamento' : pago + 0.01 < p.valorTotal ? 'Parcial' : 'Total',
        e(sit.rotulo || '—'),
      ];
    });
    return tabela('Pedido|Data|Cliente|Pendente|#Máq.|#Valor a faturar|Pagamento|Máquinas', linhas, [
      `<b>${U.num(lista.length)} pedido(s)</b>`, '', '', '',
      U.num(soma(lista, (p) => soma(p.itens.filter(c.itemOk), ST.pendenteItem))),
      U.brl(soma(lista, (p) => soma(p.itens.filter(c.itemOk), (i) => i.valorUnitario * ST.pendenteItem(i)))),
      '', '',
    ]);
  });

  def('Faturamento e pagamentos', 'pagamentos', 'Pagamentos recebidos', 'Pagamentos confirmados no período, com totais por forma de pagamento.', 'Pagamentos com status Pago e data no período.', (c) => {
    const lista = c.pedidos
      .flatMap((p) => p.pagamentos.filter((g) => g.status === 'PAGO' && c.dentro(g.data)).map((g) => ({ g, p })))
      .sort((a, b) => a.g.data.localeCompare(b.g.data));
    const total = soma(lista, (x) => x.g.valor);
    const porForma = {};
    lista.forEach((x) => (porForma[x.g.forma] = (porForma[x.g.forma] || 0) + x.g.valor));
    return (
      indicadores(Object.entries(porForma).sort((a, b) => b[1] - a[1]).map(([fm, v]) => [fm, U.brl(v), pct(v, total)])) +
      (Object.keys(porForma).length > 1 ? graficos(grafBarras('Recebido por forma de pagamento', Object.entries(porForma).map(([rotulo, valor]) => ({ rotulo, valor })).sort((a, b) => b.valor - a.valor), { moeda: true })) : '') +
      tabela(
        'Data|Pedido|Cliente|Forma|#Parcelas|#Valor',
        lista.map((x) => [data(x.g.data), e(ST.numeroPedido(x.p)), e(nomeCliente(x.p.clienteId)), e(x.g.forma), U.num(x.g.parcelas || 1), U.brl(x.g.valor)]),
        [`<b>${U.num(lista.length)} pagamento(s)</b>`, '', '', '', '', U.brl(total)]
      )
    );
  });

  def('Faturamento e pagamentos', 'aReceber', 'Saldo a receber', 'Pedidos com valor ainda não pago pelo cliente.', 'Posição atual (não usa o período). Pedidos não cancelados.', (c) => {
    const lista = c.pedidos
      .filter((p) => p.status !== 'CANCELADO')
      .map((p) => ({ p, pago: pagoPedido(p), lancado: soma(p.pagamentos.filter((g) => g.status !== 'PAGO'), (g) => g.valor) }))
      .filter((x) => x.p.valorTotal - x.pago > 0.01)
      .sort((a, b) => a.p.dataPedido.localeCompare(b.p.dataPedido));
    return tabela(
      'Pedido|Data|Cliente|Vend. interno|#Total do pedido|#Pago|#Lançado (pendente)|#Saldo a receber',
      lista.map((x) => [e(ST.numeroPedido(x.p)), data(x.p.dataPedido), e(nomeCliente(x.p.clienteId)), e(ST.nomeVendedor(x.p.vendedorInternoId)), U.brl(x.p.valorTotal), U.brl(x.pago), x.lancado ? U.brl(x.lancado) : '—', U.brl(x.p.valorTotal - x.pago)]),
      [`<b>${U.num(lista.length)} pedido(s)</b>`, '', '', '', U.brl(soma(lista, (x) => x.p.valorTotal)), U.brl(soma(lista, (x) => x.pago)), U.brl(soma(lista, (x) => x.lancado)), U.brl(soma(lista, (x) => x.p.valorTotal - x.pago))]
    );
  });

  def('Faturamento e pagamentos', 'cancelamentos', 'Cancelamentos', 'Pedidos cancelados e faturamentos cancelados (total ou parcial), com motivo e responsável.', 'Cancelamentos com data no período.', (c) => {
    const lista = c.S.cancelamentos.filter((x) => c.idsPed.has(x.pedidoId) && c.dentro(x.data)).sort((a, b) => a.data.localeCompare(b.data));
    const linhas = lista.map((x) => {
      const p = ST.pedido(x.pedidoId);
      const q = x.faturamentoId ? soma(x.itens, (i) => i.quantidade) : soma(p.itens, (i) => i.quantidade);
      const v = x.faturamentoId ? soma(x.itens, (i) => i.valor) : p.valorTotal;
      return [data(x.data), e(ST.numeroPedido(p)), e(nomeCliente(p.clienteId)), x.faturamentoId ? `Faturamento (${x.tipo === 'TOTAL' ? 'total' : 'parcial'})` : 'Pedido', U.num(q), U.brl(v), e(x.motivo || ''), e(ST.nomeUsuario(x.usuarioId))];
    });
    return tabela('Data|Pedido|Cliente|O que foi cancelado|#Máq.|#Valor|Motivo|Usuário', linhas);
  });
})(window.VDM);
