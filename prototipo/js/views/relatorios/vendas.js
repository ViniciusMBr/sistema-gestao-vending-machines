/* Relatorios do grupo Vendas. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { barra, COR, data, def, e, grafBarras, grafColunas, grafEmpilhado, graficos, indicadores, maqItens, mesesEntre, nomeCliente, nomeUF, pagoPedido, pct, soma, tabela, valorAtivoItem, valorItens } = relatoriosInterno;

  // ======================= VENDAS =======================
  def('Vendas', 'resumo', 'Resumo gerencial', 'Indicadores principais: pedidos, faturado, recebido, comissões e estoque.', 'Pedidos pela data do pedido; faturado pela data do faturamento; recebido pela data do pagamento; estoque na posição atual.', (c) => {
    const valFat = soma(c.fatItens, (x) => x.fi.valor - x.fi.valorCancelado);
    const qtdFat = soma(c.fatItens, (x) => x.fi.quantidade - x.fi.qtdCancelada);
    const naoFat = soma(c.ativos, (p) => soma(p.itens.filter(c.itemOk), (i) => i.valorUnitario * ST.pendenteItem(i)));
    const receb = soma(c.pedidos, (p) => soma(p.pagamentos.filter((g) => g.status === 'PAGO' && c.dentro(g.data)), (g) => g.valor));
    const coms = c.comissoes.filter((x) => c.dentro(x.dataFaturamento));
    const saldos = Object.values(ST.saldos()).filter((s) => !c.modeloSel || s.modeloId === c.modeloSel);
    const negAbertas = c.negociacoes.filter(ST.negociacaoAberta);
    const meses = mesesEntre(c.ativos.map((p) => p.dataPedido).concat(c.fatItens.map((x) => x.fat.data)));
    const tc = ST.totaisComissao(coms);
    return (
      '<h3>Vendas e faturamento</h3>' +
      indicadores([
        ['Pedidos realizados', U.num(c.ativos.length), `${U.num(c.doPeriodo.length - c.ativos.length)} cancelado(s)`],
        ['Máquinas vendidas', U.num(soma(c.ativos, (p) => maqItens(p, c))), 'nos pedidos do período'],
        ['Valor dos pedidos', U.brl(soma(c.ativos, (p) => valorItens(p, c))), 'pela data do pedido'],
        ['Valor faturado', U.brl(valFat), `${U.num(qtdFat)} máquina(s), líquido de cancelamentos`],
        ['Valor não faturado', U.brl(naoFat), 'saldo a faturar dos pedidos do período'],
        ['Pagamentos recebidos', U.brl(receb), 'pela data do pagamento'],
      ]) +
      (meses.length > 1
        ? graficos(
            grafColunas('Evolução mensal: valor dos pedidos × valor faturado', meses.map(U.fmtMonth), [
              { nome: 'Valor dos pedidos', valores: meses.map((mk) => soma(c.ativos.filter((p) => p.dataPedido.startsWith(mk)), (p) => valorItens(p, c))) },
              { nome: 'Valor faturado', valores: meses.map((mk) => soma(c.fatItens.filter((x) => x.fat.data.startsWith(mk)), (x) => x.fi.valor - x.fi.valorCancelado)) },
            ], { moeda: true })
          )
        : '') +
      '<h3>Comissões e comercial</h3>' +
      indicadores([
        ['Comissões do período', U.brl(tc.final), `${U.num(coms.length)} lançamento(s)`],
        ['Comissões pagas', U.brl(tc.pago), 'das comissões do período'],
        ['Comissões a pagar', U.brl(tc.aPagar), 'geradas e ainda não pagas'],
        ['Negociações em andamento', U.num(negAbertas.length), negAbertas.length ? U.brl(soma(negAbertas, (n) => n.valor || 0)) + ' estimado' : 'hoje'],
      ]) +
      // posicao de estoque so para quem ve o estoque (vendedor externo nao ve)
      (ST.pode('estoque.ler')
        ? '<h3>Estoque (posição atual)</h3>' +
          indicadores([
            ['Estoque disponível', U.num(soma(saldos, (s) => s.livreDisp)), 'no CD, aguardando venda'],
            ['Estoque reservado', U.num(soma(saldos, (s) => s.resD)), 'pago, aguardando faturamento'],
            ['Estoque futuro', U.num(soma(saldos, (s) => s.fut)), `a chegar · ${U.num(soma(saldos, (s) => s.resF))} já pagas/reservadas`],
          ]) +
          graficos(grafEmpilhado('Estoque por modelo (máquinas)', saldos.slice().sort((a, b) => b.disp + b.fut - (a.disp + a.fut)).map((s) => ({ rotulo: s.codigo, partes: [Math.max(0, s.livreDisp), s.resD, s.fut] })), [{ nome: 'Disponível' }, { nome: 'Reservado' }, { nome: 'Futuro (a chegar)' }]))
        : '')
    );
  });

  def('Vendas', 'pedidos', 'Pedidos do período', 'Lista dos pedidos com cliente, origem, vendedores, valores, pagamento e status.', 'Pedidos com data no período. Totais sem os pedidos cancelados.', (c) => {
    const linhas = c.doPeriodo.map((p) => [
      e(ST.numeroPedido(p)),
      data(p.dataPedido),
      e(nomeCliente(p.clienteId)),
      e(c.ufCliente(p.clienteId) || '—'),
      e(ST.rotuloOrigemCurto(p.origem)),
      e(ST.nomeVendedor(p.vendedorInternoId)),
      p.vendedorExternoId ? e(ST.nomeVendedor(p.vendedorExternoId)) : '—',
      e(ST.rotuloTipoNegocio(p.tipoNegocio || 'VENDA')),
      U.num(maqItens(p, c)),
      U.brl(valorItens(p, c)),
      U.brl(pagoPedido(p)),
      e(ST.STATUS_PEDIDO[p.status]),
      e(p.status === 'CANCELADO' ? '—' : ST.SITUACAO_FAT[p.situacaoFat]),
    ]);
    return tabela('Pedido|Data|Cliente|UF|Origem|Vend. interno|Vend. externo|Tipo|#Máq.|#Valor|#Pago|Status|Faturamento', linhas, [
      `<b>${U.num(c.ativos.length)} pedido(s) ativos</b>`, '', '', '', '', '', '', '',
      U.num(soma(c.ativos, (p) => maqItens(p, c))),
      U.brl(soma(c.ativos, (p) => valorItens(p, c))),
      U.brl(soma(c.ativos, pagoPedido)),
      '', '',
    ]);
  });

  def('Vendas', 'vendedores', 'Vendas por vendedor', 'Pedidos, máquinas, valor, faturado e comissão de cada vendedor interno e externo.', 'Pedidos pela data do pedido; faturado e comissão pela data do faturamento. Em indicações, o pedido conta para o vendedor externo e para o interno.', (c) => {
    const coms = c.comissoes.filter((x) => c.dentro(x.dataFaturamento));
    const linhas = c.S.vendedores
      .filter((v) => !c.vendSel || v.id === c.vendSel)
      .map((v) => {
        const doVend = (p) => p.vendedorInternoId === v.id || p.vendedorExternoId === v.id;
        const ps = c.ativos.filter(doVend);
        const fat = c.fatItens.filter((x) => doVend(x.p));
        return {
          v,
          ped: ps.length,
          maq: soma(ps, (p) => maqItens(p, c)),
          valor: soma(ps, (p) => valorItens(p, c)),
          fat: soma(fat, (x) => x.fi.valor - x.fi.valorCancelado),
          com: soma(coms.filter((x) => x.vendedorId === v.id), ST.valorFinal),
        };
      })
      .filter((r) => r.ped || r.fat || r.com)
      .sort((a, b) => (a.v.categoria === b.v.categoria ? b.valor - a.valor : a.v.categoria === 'INTERNO' ? -1 : 1));
    const max = Math.max(0, ...linhas.map((r) => r.valor));
    const ranking = (cat) => linhas.filter((r) => r.v.categoria === cat).map((r) => ({ rotulo: r.v.nome, valor: r.valor }));
    return graficos(grafBarras('Valor dos pedidos – vendedores internos', ranking('INTERNO'), { moeda: true }), grafBarras('Valor dos pedidos – vendedores externos (indicações)', ranking('EXTERNO'), { moeda: true, cor: COR[1] })) + tabela(
      'Vendedor|Categoria|#Pedidos|#Máq.|#Valor dos pedidos||#Faturado|#Comissão',
      linhas.map((r) => [e(r.v.nome), r.v.categoria === 'INTERNO' ? 'Interno' : 'Externo', U.num(r.ped), U.num(r.maq), U.brl(r.valor), barra(r.valor, max), U.brl(r.fat), U.brl(r.com)]),
      ['<b>Total das comissões</b>', '', '', '', '', '', '', U.brl(soma(linhas, (r) => r.com))]
    );
  });

  def('Vendas', 'modelos', 'Vendas por modelo', 'Máquinas vendidas e faturadas por modelo de VDM, com participação no valor.', 'Vendido pela data do pedido; faturado pela data do faturamento.', (c) => {
    const m = {};
    const reg = (id) => (m[id] = m[id] || { id, peds: new Set(), maq: 0, valor: 0, qFat: 0, vFat: 0 });
    c.ativos.forEach((p) =>
      p.itens.filter(c.itemOk).forEach((i) => {
        const r = reg(i.modeloId);
        r.peds.add(p.id);
        r.maq += i.quantidade - i.qtdCancelada;
        r.valor += valorAtivoItem(i);
      })
    );
    c.fatItens.forEach((x) => {
      const r = reg(x.fi.modeloId);
      r.qFat += x.fi.quantidade - x.fi.qtdCancelada;
      r.vFat += x.fi.valor - x.fi.valorCancelado;
    });
    const linhas = Object.values(m).sort((a, b) => b.valor - a.valor);
    const total = soma(linhas, (r) => r.valor);
    const max = Math.max(0, ...linhas.map((r) => r.valor));
    return graficos(
      grafBarras('Máquinas vendidas por modelo', linhas.map((r) => ({ rotulo: ST.codigoModelo(r.id), valor: r.maq })).sort((a, b) => b.valor - a.valor)),
      grafBarras('Valor vendido por modelo', linhas.map((r) => ({ rotulo: ST.codigoModelo(r.id), valor: r.valor })), { moeda: true })
    ) + tabela(
      'Modelo|#Pedidos|#Máq. vendidas|#Valor|#% do valor||#Máq. faturadas|#Faturado',
      linhas.map((r) => [e(ST.codigoModelo(r.id)), U.num(r.peds.size), U.num(r.maq), U.brl(r.valor), pct(r.valor, total), barra(r.valor, max), U.num(r.qFat), U.brl(r.vFat)]),
      ['<b>Total</b>', '', U.num(soma(linhas, (r) => r.maq)), U.brl(total), total ? '100%' : '—', '', U.num(soma(linhas, (r) => r.qFat)), U.brl(soma(linhas, (r) => r.vFat))]
    );
  });

  def('Vendas', 'estados', 'Vendas por estado', 'Vendido, em negociação e cancelado em cada estado (mesma visão do mapa do dashboard).', 'Vendido e cancelado: pedidos do período. Em negociação: negociações em andamento hoje.', (c) => {
    const m = {};
    const reg = (uf) => (m[uf || '?'] = m[uf || '?'] || { uf: uf || '?', vPed: 0, vMaq: 0, vValor: 0, nNeg: 0, nValor: 0, cPed: 0, cValor: 0 });
    c.doPeriodo.forEach((p) => {
      const r = reg(c.ufCliente(p.clienteId));
      if (p.status === 'CANCELADO') {
        r.cPed++;
        r.cValor += soma(p.itens.filter(c.itemOk), (i) => i.valorTotal);
      } else {
        r.vPed++;
        r.vMaq += maqItens(p, c);
        r.vValor += valorItens(p, c);
      }
    });
    c.negociacoes.filter(ST.negociacaoAberta).forEach((n) => {
      const r = reg(n.uf || U.ufDoDDD(n.telefone));
      r.nNeg++;
      r.nValor += n.valor || 0;
    });
    const linhas = Object.values(m).sort((a, b) => b.vValor - a.vValor || b.nNeg - a.nNeg);
    const max = Math.max(0, ...linhas.map((r) => r.vValor));
    return graficos(grafBarras('Valor vendido por estado', linhas.filter((r) => r.uf !== '?').map((r) => ({ rotulo: `${nomeUF(r.uf)} (${r.uf})`, valor: r.vValor })), { moeda: true, max: 12 })) + tabela(
      'Estado|#Pedidos|#Máq.|#Vendido||#Em negociação|#Valor estimado|#Cancelados|#Valor cancelado',
      linhas.map((r) => [r.uf === '?' ? '<i>Sem UF no cadastro</i>' : `${e(nomeUF(r.uf))} (${r.uf})`, U.num(r.vPed), U.num(r.vMaq), U.brl(r.vValor), barra(r.vValor, max), U.num(r.nNeg), U.brl(r.nValor), U.num(r.cPed), U.brl(r.cValor)]),
      ['<b>Total</b>', U.num(soma(linhas, (r) => r.vPed)), U.num(soma(linhas, (r) => r.vMaq)), U.brl(soma(linhas, (r) => r.vValor)), '', U.num(soma(linhas, (r) => r.nNeg)), U.brl(soma(linhas, (r) => r.nValor)), U.num(soma(linhas, (r) => r.cPed)), U.brl(soma(linhas, (r) => r.cValor))]
    );
  });

  def('Vendas', 'origens', 'Vendas por origem', 'Venda própria, Lead Meta e Indicação de vendedor externo comparadas.', 'Vendido pela data do pedido; faturado pela data do faturamento.', (c) => {
    const linhas = ST.ORIGENS.map((o) => {
      const ps = c.ativos.filter((p) => p.origem === o.value);
      return { o, ped: ps.length, maq: soma(ps, (p) => maqItens(p, c)), valor: soma(ps, (p) => valorItens(p, c)), fat: soma(c.fatItens.filter((x) => x.p.origem === o.value), (x) => x.fi.valor - x.fi.valorCancelado) };
    });
    const total = soma(linhas, (r) => r.valor);
    const max = Math.max(0, ...linhas.map((r) => r.valor));
    return graficos(
      grafBarras('Valor dos pedidos por origem', linhas.map((r) => ({ rotulo: r.o.label, valor: r.valor })).sort((a, b) => b.valor - a.valor), { moeda: true }),
      grafBarras('Valor faturado por origem', linhas.map((r) => ({ rotulo: r.o.label, valor: r.fat })).sort((a, b) => b.valor - a.valor), { moeda: true, cor: COR[1] })
    ) + tabela(
      'Origem|#Pedidos|#Máq.|#Valor|#% do valor||#Faturado',
      linhas.map((r) => [e(r.o.label), U.num(r.ped), U.num(r.maq), U.brl(r.valor), pct(r.valor, total), barra(r.valor, max), U.brl(r.fat)]),
      ['<b>Total</b>', U.num(soma(linhas, (r) => r.ped)), U.num(soma(linhas, (r) => r.maq)), U.brl(total), total ? '100%' : '—', '', U.brl(soma(linhas, (r) => r.fat))]
    );
  });

  def('Vendas', 'mensal', 'Evolução mensal', 'Mês a mês: pedidos, máquinas, valor vendido, faturado e recebido.', 'Cada coluna pela sua própria data (pedido, faturamento, pagamento).', (c) => {
    const datas = [].concat(
      c.ativos.map((p) => p.dataPedido),
      c.fatItens.map((x) => x.fat.data),
      c.pedidos.flatMap((p) => p.pagamentos.filter((g) => g.status === 'PAGO' && c.dentro(g.data)).map((g) => g.data))
    ).sort();
    if (!datas.length) return tabela('Mês', []);
    const meses = [];
    for (let mk = datas[0].slice(0, 7) + '-01'; mk.slice(0, 7) <= datas[datas.length - 1].slice(0, 7); mk = U.addMonths(mk, 1)) meses.push(mk.slice(0, 7));
    const linhas = meses.map((mk) => {
      const ps = c.ativos.filter((p) => p.dataPedido.startsWith(mk));
      return {
        mk,
        ped: ps.length,
        maq: soma(ps, (p) => maqItens(p, c)),
        valor: soma(ps, (p) => valorItens(p, c)),
        fat: soma(c.fatItens.filter((x) => x.fat.data.startsWith(mk)), (x) => x.fi.valor - x.fi.valorCancelado),
        rec: soma(c.pedidos, (p) => soma(p.pagamentos.filter((g) => g.status === 'PAGO' && c.dentro(g.data) && g.data.startsWith(mk)), (g) => g.valor)),
      };
    });
    const max = Math.max(0, ...linhas.map((r) => Math.max(r.valor, r.fat)));
    return graficos(
      grafColunas('Valor dos pedidos, faturado e recebido por mês', linhas.map((r) => U.fmtMonth(r.mk)), [
        { nome: 'Pedidos', valores: linhas.map((r) => r.valor) },
        { nome: 'Faturado', valores: linhas.map((r) => r.fat) },
        { nome: 'Recebido', valores: linhas.map((r) => r.rec) },
      ], { moeda: true })
    ) + tabela(
      'Mês|#Pedidos|#Máq.|#Valor dos pedidos||#Faturado||#Recebido',
      linhas.map((r) => [e(U.fmtMonth(r.mk)), U.num(r.ped), U.num(r.maq), U.brl(r.valor), barra(r.valor, max), U.brl(r.fat), barra(r.fat, max), U.brl(r.rec)]),
      ['<b>Total</b>', U.num(soma(linhas, (r) => r.ped)), U.num(soma(linhas, (r) => r.maq)), U.brl(soma(linhas, (r) => r.valor)), '', U.brl(soma(linhas, (r) => r.fat)), '', U.brl(soma(linhas, (r) => r.rec))]
    );
  });

  def('Vendas', 'recompras', 'Recompras', 'Clientes com mais de um pedido (mesmo nome de cliente).', 'Clientes com 2 ou mais pedidos não cancelados e ao menos um pedido no período. Considera todo o histórico do cliente.', (c) => {
    const g = {};
    c.pedidos
      .filter((p) => p.status !== 'CANCELADO')
      .forEach((p) => {
        const k = U.normaliza(nomeCliente(p.clienteId));
        (g[k] = g[k] || []).push(p);
      });
    const linhas = Object.values(g)
      .filter((ps) => ps.length > 1 && ps.some((p) => c.dentro(p.dataPedido)))
      .map((ps) => ps.sort((a, b) => a.dataPedido.localeCompare(b.dataPedido)))
      .sort((a, b) => b.length - a.length || soma(b, (p) => valorItens(p, c)) - soma(a, (p) => valorItens(p, c)));
    return tabela(
      'Cliente|UF|#Pedidos|#Máq.|#Valor total|Primeiro pedido|Último pedido|Pedidos',
      linhas.map((ps) => [
        e(nomeCliente(ps[0].clienteId)),
        e(c.ufCliente(ps[0].clienteId) || '—'),
        U.num(ps.length),
        U.num(soma(ps, (p) => maqItens(p, c))),
        U.brl(soma(ps, (p) => valorItens(p, c))),
        data(ps[0].dataPedido),
        data(ps[ps.length - 1].dataPedido),
        e(ps.map(ST.numeroPedido).join(', ')),
      ]),
      [`<b>${U.num(linhas.length)} cliente(s)</b>`, '', U.num(soma(linhas, (ps) => ps.length)), U.num(soma(linhas, (ps) => soma(ps, (p) => maqItens(p, c)))), U.brl(soma(linhas, (ps) => soma(ps, (p) => valorItens(p, c)))), '', '', '']
    );
  });
})(window.VDM);
