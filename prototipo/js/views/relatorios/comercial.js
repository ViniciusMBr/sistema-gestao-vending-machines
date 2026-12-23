/* Relatorios comerciais (negociacoes e leads) e de controle. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { contarPor, COR, data, def, e, f, grafBarras, graficos, indicadores, LIMITE_AUDITORIA, maqItens, nomeCliente, numPedido, ORIG_NEG, ORIGEM_PARA_NEG, pct, soma, tabela, valorItens } = relatoriosInterno;

  // ======================= COMERCIAL =======================
  def('Comercial', 'negociacoes', 'Leads e negociações', 'Negociações por status, com vendedores, estado, modelo e valor estimado.', 'Negociações com data de envio no período.', (c) => {
    const lista = c.negociacoes.filter((n) => c.dentro(n.dataEnvio) && (!f.origem || n.origem === ORIGEM_PARA_NEG[f.origem])).sort((a, b) => a.dataEnvio.localeCompare(b.dataEnvio));
    return (
      indicadores(Object.entries(ST.STATUS_NEGOCIACAO).map(([k, r]) => [r, U.num(lista.filter((n) => n.status === k).length), ''])) +
      graficos(
        grafBarras('Leads por status', Object.entries(ST.STATUS_NEGOCIACAO).map(([k, r]) => ({ rotulo: r, valor: lista.filter((n) => n.status === k).length }))),
        grafBarras('Leads por origem / vendedor externo', contarPor(lista, (n) => (n.vendedorExternoId ? ST.nomeVendedor(n.vendedorExternoId) : ORIG_NEG[n.origem] || '—')), { cor: COR[1] })
      ) +
      tabela(
        'Envio|Cliente|UF|Origem|Vend. externo|Vend. interno|Modelo|#Qtd.|#Valor estimado|Status|Início|Pedido',
        lista.map((n) => [data(n.dataEnvio), e(n.clienteNome), e(n.uf || U.ufDoDDD(n.telefone) || '—'), e(ORIG_NEG[n.origem] || n.origem || '—'), n.vendedorExternoId ? e(ST.nomeVendedor(n.vendedorExternoId)) : '—', n.vendedorInternoId ? e(ST.nomeVendedor(n.vendedorInternoId)) : '—', n.modeloId ? e(ST.codigoModelo(n.modeloId)) : '—', n.quantidade ? U.num(n.quantidade) : '—', n.valor ? U.brl(n.valor) : '—', e(ST.STATUS_NEGOCIACAO[n.status]), data(n.dataInicio), n.pedidoId ? e(numPedido(n.pedidoId)) : '—']),
        [`<b>${U.num(lista.length)} negociação(ões)</b>`, '', '', '', '', '', '', U.num(soma(lista, (n) => n.quantidade || 0)), U.brl(soma(lista, (n) => n.valor || 0)), '', '', '']
      )
    );
  });

  def('Comercial', 'leadsMeta', 'Leads Meta', 'Funil dos leads vindos da Meta e as vendas com origem Lead Meta.', 'Leads pela data de envio; vendas pela data do pedido. O filtro de origem não se aplica.', (c) => {
    const leads = c.negociacoes.filter((n) => n.origem === 'LEAD_META' && c.dentro(n.dataEnvio));
    const conv = leads.filter((n) => n.status === 'CONVERTIDO').length;
    const perd = leads.filter((n) => n.status === 'PERDIDO').length;
    // ignora o filtro de origem: este relatorio e sempre sobre Lead Meta
    const vendSel = c.vendSel;
    const vendas = c.S.pedidos.filter(
      (p) => p.origem === 'LEAD_META' && p.status !== 'CANCELADO' && c.dentro(p.dataPedido) && (!vendSel || p.vendedorInternoId === vendSel) && (!f.uf || c.ufCliente(p.clienteId) === f.uf) && (!c.modeloSel || p.itens.some(c.itemOk))
    );
    return (
      indicadores([
        ['Leads recebidos', U.num(leads.length), 'no período'],
        ['Convertidos em venda', U.num(conv), leads.length ? pct(conv, leads.length) + ' dos leads' : ''],
        ['Perdidos', U.num(perd), ''],
        ['Em andamento', U.num(leads.length - conv - perd), ''],
        ['Vendas Lead Meta', U.num(vendas.length), U.brl(soma(vendas, (p) => valorItens(p, c)))],
      ]) +
      '<h3>Vendas com origem Lead Meta</h3>' +
      tabela(
        'Pedido|Data|Cliente|UF|Vend. interno|#Máq.|#Valor|Faturamento',
        vendas.map((p) => [e(ST.numeroPedido(p)), data(p.dataPedido), e(nomeCliente(p.clienteId)), e(c.ufCliente(p.clienteId) || '—'), e(ST.nomeVendedor(p.vendedorInternoId)), U.num(maqItens(p, c)), U.brl(valorItens(p, c)), e(ST.SITUACAO_FAT[p.situacaoFat])]),
        ['<b>Total</b>', '', '', '', '', U.num(soma(vendas, (p) => maqItens(p, c))), U.brl(soma(vendas, (p) => valorItens(p, c))), '']
      )
    );
  });

  // ======================= CONTROLE =======================
  def('Controle', 'auditoria', 'Auditoria', 'Histórico das operações: quem fez, quando, o que mudou e a justificativa.', `Registros com data no período (até ${U.num(LIMITE_AUDITORIA)} mais recentes). Os demais filtros não se aplicam.`, (c) => {
    const todos = c.S.auditoria.filter((a) => c.dentro(a.em));
    const lista = todos.slice(-LIMITE_AUDITORIA).reverse();
    return (
      (todos.length > lista.length ? `<p class="rel-aviso">Mostrando os ${U.num(lista.length)} registros mais recentes de ${U.num(todos.length)}. Para ver todos, reduza o período.</p>` : '') +
      tabela(
        'Data/hora|Usuário|Módulo|Operação|Registro|Campo|Antes|Depois|Justificativa',
        lista.map((a) => [e(U.fmtDateTime(a.em)), e(ST.nomeUsuario(a.usuarioId)), e(a.modulo), e(a.operacao), e(`${a.entidade} #${a.entidadeId}`), e(a.campo || ''), e(a.antes || ''), e(a.depois || ''), e(a.justificativa || '')])
      )
    );
  });

  def('Controle', 'acessos', 'Acessos e permissões', 'Usuários do sistema, perfil, situação e permissões adicionais.', 'Situação atual. Os filtros não se aplicam.', () =>
    tabela(
      'Nome|E-mail|Perfil|Vendedor vinculado|Situação|Permissões adicionais',
      ST.acessos()
        .slice()
        .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
        .map((u) => [e(u.nome), e(u.email || ''), e(ST.PERFIS[u.perfil] || u.perfil), u.vendedorId ? e(ST.nomeVendedor(u.vendedorId)) : '—', u.ativo ? 'Ativo' : 'Removido', e(ST.adicionaisDe(u).map((k) => ST.PERMISSOES_ADICIONAIS[k].rotulo).join(', ') || '—')])
    )
  );
})(window.VDM);
