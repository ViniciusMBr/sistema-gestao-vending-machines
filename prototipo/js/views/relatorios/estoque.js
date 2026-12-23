/* Relatorios de estoque e Invoices. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { data, def, e, grafEmpilhado, graficos, nomeCliente, sinal, soma, tabela } = relatoriosInterno;

  // ======================= ESTOQUE E INVOICES =======================
  def('Estoque e Invoices', 'estoque', 'Posição de estoque', 'Estoque disponível, reservado e futuro por modelo.', 'Posição atual. Usa somente o filtro de modelo.', (c) => {
    const saldos = Object.values(ST.saldos())
      .filter((s) => !c.modeloSel || s.modeloId === c.modeloSel)
      .filter((s) => s.disp || s.fut || s.recebido || s.retirado)
      .sort((a, b) => a.codigo.localeCompare(b.codigo));
    const t = (k) => U.num(soma(saldos, (s) => s[k]));
    return graficos(grafEmpilhado('Estoque por modelo (máquinas)', saldos.map((s) => ({ rotulo: s.codigo, partes: [Math.max(0, s.livreDisp), s.resD, s.fut] })), [{ nome: 'Disponível' }, { nome: 'Reservado' }, { nome: 'Futuro (a chegar)' }])) + tabela(
      'Modelo|#Disponível|#Reservado|#Total no CD|#Futuro|#Futuro já vendido|#Futuro livre|#Recebido (total)|#Saídas (faturadas)',
      saldos.map((s) => [e(s.codigo), U.num(s.livreDisp), U.num(s.resD), U.num(s.disp), U.num(s.fut), U.num(s.resF), U.num(s.livreFut), U.num(s.recebido), U.num(s.retirado)]),
      ['<b>Total</b>', t('livreDisp'), t('resD'), t('disp'), t('fut'), t('resF'), t('livreFut'), t('recebido'), t('retirado')]
    );
  });

  def('Estoque e Invoices', 'reservas', 'Reservas ativas', 'Quem está com máquina reservada (no CD ou no estoque futuro).', 'Posição atual (não usa o período). Usa os demais filtros.', (c) => {
    const lista = c.S.reservas
      .filter((r) => r.ativa && r.qtd > 0 && c.idsPed.has(r.pedidoId) && (!c.modeloSel || r.modeloId === c.modeloSel))
      .sort((a, b) => String(a.criadoEm).localeCompare(String(b.criadoEm)));
    return tabela(
      'Pedido|Cliente|Modelo|#Qtd.|Onde|Desde',
      lista.map((r) => {
        const p = ST.pedido(r.pedidoId);
        return [e(ST.numeroPedido(p)), e(nomeCliente(p.clienteId)), e(ST.codigoModelo(r.modeloId)), U.num(r.qtd), r.fonte === 'DISPONIVEL' ? 'No CD (reservado)' : 'No estoque futuro', data(r.criadoEm)];
      }),
      ['<b>Total</b>', '', '', U.num(soma(lista, (r) => r.qtd)), `${U.num(soma(lista.filter((r) => r.fonte === 'DISPONIVEL'), (r) => r.qtd))} no CD · ${U.num(soma(lista.filter((r) => r.fonte !== 'DISPONIVEL'), (r) => r.qtd))} no futuro`, '']
    );
  });

  def('Estoque e Invoices', 'movimentos', 'Movimentações de estoque', 'Todas as entradas, saídas, reservas e ajustes, com origem e usuário.', 'Movimentações com data no período. Usa somente o filtro de modelo.', (c) => {
    const lista = c.S.movimentos.filter((m) => c.dentro(m.data) && (!c.modeloSel || m.modeloId === c.modeloSel)).sort((a, b) => a.data.localeCompare(b.data) || a.id - b.id);
    return tabela(
      'Data|Modelo|Movimentação|#Futuro|#No CD|#Reservado|Origem|Usuário',
      lista.map((m) => [data(m.data), e(ST.codigoModelo(m.modeloId)), e(ST.TIPOS_MOV[m.tipo] || m.tipo), sinal(m.fut), sinal(m.disp), sinal(m.resD + m.resF), e(m.origem || '') + (m.justificativa ? ` <small>(${e(m.justificativa)})</small>` : ''), e(ST.nomeUsuario(m.usuarioId))])
    );
  });

  def('Estoque e Invoices', 'invoices', 'Invoices', 'Invoices por modelo: previsto, recebido e diferença.', 'Todas as Invoices (não usa o período). Usa somente o filtro de modelo.', (c) => {
    const linhas = [];
    c.S.invoices
      .slice()
      .sort((a, b) => String(a.previsao || a.dataEmissao).localeCompare(String(b.previsao || b.dataEmissao)))
      .forEach((inv) =>
        inv.itens.filter(c.itemOk).forEach((it) => {
          const dif = it.recebida - it.prevista;
          linhas.push([e(inv.processo || '—'), e(inv.identificacao), data(inv.dataEmissao), data(inv.previsao), e(ST.STATUS_INVOICE[inv.status] || inv.status), e(ST.codigoModelo(it.modeloId)), U.num(it.prevista), U.num(it.recebida), it.recebida ? sinal(dif) : '—']);
        })
      );
    return tabela('Processo|Invoice|Emissão|Previsão|Status|Modelo|#Prevista|#Recebida|#Diferença', linhas);
  });
})(window.VDM);
