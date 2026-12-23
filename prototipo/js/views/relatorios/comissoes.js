/* Relatorios de comissoes. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { COR, data, def, e, grafEmpilhado, graficos, nomeCliente, numPedido, soma, tabela } = relatoriosInterno;

  // ======================= COMISSOES =======================
  def('Comissões', 'comissoes', 'Comissões do período', 'Cada comissão: vendedor, pedido, regra, valor calculado, valor final e status.', 'Comissões pela data do faturamento.', (c) => {
    const lista = c.comissoes.filter((x) => c.dentro(x.dataFaturamento)).sort((a, b) => a.dataFaturamento.localeCompare(b.dataFaturamento) || a.id - b.id);
    return tabela(
      'Faturado em|Ciclo|Vendedor|Papel|Cliente|Pedido|Regra|#Calculado|#Valor final|Status',
      lista.map((x) => [
        data(x.dataFaturamento),
        e(U.fmtCompetencia((ST.cicloPorId(x.cicloId) || {}).comp || '')),
        e(ST.nomeVendedor(x.vendedorId)),
        ST.rotuloPapel(x.papel),
        e(nomeCliente(x.clienteId)),
        e(numPedido(x.pedidoId)),
        e(ST.descricaoRegra(x)),
        U.brl(x.valorCalculado),
        U.brl(ST.valorFinal(x)) + (x.valorAjustado != null ? ' <small>(ajustado)</small>' : ''),
        e(ST.rotuloStatusComissao(x.status)) + (x.dataPagamento ? ` <small>${data(x.dataPagamento)}</small>` : ''),
      ]),
      [`<b>${U.num(lista.length)} comissão(ões)</b>`, '', '', '', '', '', '', U.brl(soma(lista, (x) => x.valorCalculado)), U.brl(soma(lista, ST.valorFinal)), '']
    );
  });

  def('Comissões', 'comissoesVendedor', 'Comissões por vendedor', 'Total por vendedor: calculado, ajustes, pago, a pagar e saldo negativo pendente.', 'Comissões pela data do faturamento. Saldo negativo: posição atual.', (c) => {
    const lista = c.comissoes.filter((x) => c.dentro(x.dataFaturamento));
    const ids = [...new Set(lista.map((x) => x.vendedorId).concat(c.S.estornos.map((x) => x.vendedorId)))].filter((id) => !c.vendSel || id === c.vendSel);
    const linhas = ids
      .map((id) => {
        const cs = lista.filter((x) => x.vendedorId === id);
        return { id, n: cs.length, calc: soma(cs, (x) => x.valorCalculado), fin: soma(cs, ST.valorFinal), pago: soma(cs.filter((x) => x.status === 'PAGA'), ST.valorFinal), neg: ST.saldoNegativoVendedor(id) };
      })
      .filter((r) => r.n || r.neg)
      .sort((a, b) => b.fin - a.fin);
    return graficos(grafEmpilhado('Comissão por vendedor: paga × a pagar', linhas.map((r) => ({ rotulo: ST.nomeVendedor(r.id), partes: [r.pago, r.fin - r.pago] })), [{ nome: 'Paga', cor: COR[2] }, { nome: 'A pagar', cor: COR[3] }], { moeda: true })) + tabela(
      'Vendedor|#Comissões|#Calculado|#Ajustes|#Valor final|#Pago|#A pagar|#Saldo negativo pendente',
      linhas.map((r) => [e(ST.nomeVendedor(r.id)), U.num(r.n), U.brl(r.calc), r.fin - r.calc ? (r.fin > r.calc ? '+' : '−') + U.brl(Math.abs(r.fin - r.calc)) : '—', U.brl(r.fin), U.brl(r.pago), U.brl(r.fin - r.pago), r.neg ? '−' + U.brl(r.neg) : '—']),
      ['<b>Total</b>', U.num(soma(linhas, (r) => r.n)), U.brl(soma(linhas, (r) => r.calc)), '', U.brl(soma(linhas, (r) => r.fin)), U.brl(soma(linhas, (r) => r.pago)), U.brl(soma(linhas, (r) => r.fin - r.pago)), soma(linhas, (r) => r.neg) ? '−' + U.brl(soma(linhas, (r) => r.neg)) : '—']
    );
  });

  def('Comissões', 'ajustes', 'Ajustes e estornos de comissão', 'Ajustes feitos pela gestora (com justificativa) e estornos por cancelamento, com o que já foi compensado.', 'Ajustes e estornos registrados no período.', (c) => {
    const idsCom = new Set(c.comissoes.map((x) => x.id));
    const ajustes = c.S.ajustes.filter((a) => idsCom.has(a.comissaoId) && c.dentro(a.em)).sort((a, b) => a.em.localeCompare(b.em));
    const estornos = c.S.estornos.filter((x) => idsCom.has(x.comissaoId) && c.dentro(x.em)).sort((a, b) => a.em.localeCompare(b.em));
    const com = (id) => ST.porId('comissoes', id) || {};
    return (
      '<h3>Ajustes</h3>' +
      tabela(
        'Data|Vendedor|Pedido|#Antes|#Depois|#Diferença|Justificativa|Feito por',
        ajustes.map((a) => [data(a.em), e(ST.nomeVendedor(com(a.comissaoId).vendedorId)), e(numPedido(com(a.comissaoId).pedidoId)), U.brl(a.anterior), U.brl(a.novo), (a.novo >= a.anterior ? '+' : '−') + U.brl(Math.abs(a.novo - a.anterior)), e(a.justificativa), a.automatico ? 'Automático (estorno)' : e(ST.nomeUsuario(a.usuarioId))])
      ) +
      '<h3>Estornos a descontar nos próximos ciclos</h3>' +
      tabela(
        'Data|Vendedor|Pedido|#Valor do estorno|#Já compensado|#Pendente|Motivo|Desconto a partir de',
        estornos.map((x) => {
          const comp = ST.compensadoDoEstorno(x.id);
          return [data(x.em), e(ST.nomeVendedor(x.vendedorId)), e(numPedido(com(x.comissaoId).pedidoId)), U.brl(x.valor), U.brl(comp), U.brl(x.valor - comp), e(x.motivo), e(U.fmtCompetencia((ST.cicloPorId(x.cicloId) || {}).comp || ''))];
        })
      )
    );
  });

  def('Comissões', 'ciclos', 'Fechamento de ciclos', 'Ciclos de comissão (dia 20 ao dia 19): status e extrato por vendedor.', 'Ciclos que cruzam o período.', (c) => {
    const linhas = [];
    c.S.ciclos
      .filter((ci) => ci.inicio <= c.ate && ci.fim >= c.de)
      .forEach((ci) => {
        const rotulo = `${e(U.fmtCompetencia(ci.comp))}<br><small>${data(ci.inicio)} a ${data(ci.fim)}</small>`;
        const status = ci.status === 'ABERTO' ? 'Aberto' : `Fechado em ${data(ci.fechadoEm)}`;
        if (ci.status !== 'ABERTO') {
          (ci.extratos || []).filter((x) => !c.vendSel || x.vendedorId === c.vendSel).forEach((x) => linhas.push([rotulo, status, e(ST.nomeVendedor(x.vendedorId)), U.brl(x.total), x.compensado ? '−' + U.brl(x.compensado) : '—', U.brl(x.liquido), x.saldoTransportado ? '−' + U.brl(x.saldoTransportado) : '—']));
        } else {
          const cs = c.S.comissoes.filter((x) => x.cicloId === ci.id && (!c.vendSel || x.vendedorId === c.vendSel));
          [...new Set(cs.map((x) => x.vendedorId))].forEach((vid) => {
            const t = soma(cs.filter((x) => x.vendedorId === vid), ST.valorFinal);
            linhas.push([rotulo, status, e(ST.nomeVendedor(vid)), U.brl(t), '<small>no fechamento</small>', U.brl(t), '—']);
          });
        }
      });
    return tabela('Ciclo|Status|Vendedor|#Comissões|#Estornos compensados|#Líquido|#Saldo negativo transportado', linhas);
  });
})(window.VDM);
