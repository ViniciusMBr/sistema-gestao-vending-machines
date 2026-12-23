/* Pedidos: lista com filtros. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});
  const { chaveCliente, contarPorCliente, faturadoLiquido, resumoItens, situacaoEstoque } = telaPedidos;

  const FILTROS_VAZIOS = { busca: '', status: '', situacao: '', origem: '', vendedor: '', empresa: '', completar: '', estoque: '', recompra: '', pagamento: '', dataRef: 'pedido', mes: '', de: '', ate: '', limite: 50 };
  const filtros = Object.assign({}, FILTROS_VAZIOS);

  const OPCOES_PAGAMENTO = [
    { value: 'quitado', label: 'Quitado' },
    { value: 'saldo', label: 'Com saldo a receber' },
    { value: 'entrada', label: 'Entrada paga, saldo a receber' },
    { value: 'sem', label: 'Sem pagamento confirmado' },
  ];
  const situacaoPagamento = (p) => {
    const rec = ST.recebidoPedido(p);
    if (ST.saldoAReceber(p) <= 0.009) return 'quitado';
    return rec > 0 ? 'entrada' : 'sem';
  };
  /** Datas usadas pelo filtro de periodo: data do pedido ou datas dos faturamentos. */
  const datasFaturamento = (p) => S().faturamentos.filter((f) => f.pedidoId === p.id).map((f) => f.data);

  const OPCOES_MAQUINAS = [
    { value: 'pagamento', label: 'Aguardando pagamento' },
    { value: 'cd', label: 'Reservado no CD (a faturar)' },
    { value: 'futuro', label: 'Vendido no estoque futuro' },
    { value: 'sem', label: 'Pago, sem máquina' },
    { value: 'saiu', label: 'Faturado (saiu do CD)' },
  ];

  // ------------------------------------------------------------------ LISTA
  function lista(el) {
    const st = S();
    const busca = U.normaliza(filtros.busca);
    const qtdCliente = contarPorCliente(ST.pedidosVisiveis());
    let ps = ST.pedidosVisiveis().filter((p) => {
      if (filtros.recompra && qtdCliente[chaveCliente(p)] < 2) return false;
      if (filtros.status && p.status !== filtros.status) return false;
      if (filtros.situacao && p.situacaoFat !== filtros.situacao) return false;
      if (filtros.origem && p.origem !== filtros.origem) return false;
      if (filtros.empresa && p.empresaId !== Number(filtros.empresa)) return false;
      if (filtros.completar === 'sim' && !ST.pedidoIncompleto(p)) return false;
      if (filtros.completar === 'endereco' && !ST.pedidoSemEndereco(p)) return false;
      if (filtros.vendedor && p.vendedorInternoId !== Number(filtros.vendedor) && p.vendedorExternoId !== Number(filtros.vendedor)) return false;
      if (filtros.estoque && situacaoEstoque(p).cod !== filtros.estoque) return false;
      if (filtros.pagamento) {
        const sp = p.status === 'CANCELADO' ? '' : situacaoPagamento(p);
        if (filtros.pagamento === 'saldo' ? !['entrada', 'sem'].includes(sp) : sp !== filtros.pagamento) return false;
      }
      if (filtros.de || filtros.ate) {
        if (filtros.dataRef === 'faturamento' ? !datasFaturamento(p).some((d) => U.noPeriodo(d, filtros)) : !U.noPeriodo(p.dataPedido, filtros)) return false;
      }
      if (busca) {
        const c = ST.cliente(p.clienteId);
        if (!U.normaliza(`${p.numero} ${c.nome} ${c.documento} ${ST.enderecosPedido(p).map((x) => x.texto).join(' ')}`).includes(busca)) return false;
      }
      return true;
    });
    // Na visao de recompra, agrupa os pedidos do mesmo cliente (do mais recente para o mais antigo)
    ps = ps.slice().sort((a, b) => (filtros.recompra ? chaveCliente(a).localeCompare(chaveCliente(b), 'pt-BR') : 0) || b.dataPedido.localeCompare(a.dataPedido) || b.id - a.id);
    const total = ps.reduce((s, p) => s + (p.status === 'CANCELADO' ? 0 : p.valorTotal), 0);
    const aReceber = ps.reduce((s, p) => s + ST.saldoAReceber(p), 0);
    const visiveis = ps.slice(0, filtros.limite);
    const datasPeriodo = filtros.dataRef === 'faturamento' ? st.faturamentos.map((f) => f.data) : ST.pedidosVisiveis().map((p) => p.dataPedido);
    const nClientesRecompra = Object.values(qtdCliente).filter((n) => n > 1).length;
    const clientesNaLista = new Set(ps.map(chaveCliente)).size;

    el.innerHTML = `
      <div class="barra-acoes">
        <form class="filtros" id="f-ped">
          <label class="cresce">Buscar<input type="search" name="busca" value="${U.esc(filtros.busca)}" placeholder="Nº do pedido, cliente, CPF/CNPJ ou endereço"></label>
          <label>Data do<select name="dataRef">${U.options([{ value: 'pedido', label: 'Pedido' }, { value: 'faturamento', label: 'Faturamento' }], filtros.dataRef)}</select></label>
          ${U.camposPeriodo(filtros, datasPeriodo)}
          <label>Clientes<select name="recompra">${U.options([{ value: 'sim', label: `Somente recompras (${nClientesRecompra} clientes)` }], filtros.recompra, 'Todos')}</select></label>
          <label>Status<select name="status">${U.options(Object.entries(ST.STATUS_PEDIDO).map(([value, label]) => ({ value, label })), filtros.status, 'Todos')}</select></label>
          <label>Faturamento<select name="situacao">${U.options(Object.entries(ST.SITUACAO_FAT).map(([value, label]) => ({ value, label })), filtros.situacao, 'Todos')}</select></label>
          <label>Pagamento<select name="pagamento">${U.options(OPCOES_PAGAMENTO, filtros.pagamento, 'Todos')}</select></label>
          <label>Máquinas<select name="estoque">${U.options(OPCOES_MAQUINAS, filtros.estoque, 'Todas')}</select></label>
          <label>Origem<select name="origem">${U.options(ST.ORIGENS, filtros.origem, 'Todas')}</select></label>
          <label>Empresa<select name="empresa">${U.options(st.empresas.map((e) => ({ value: e.id, label: e.nome })), filtros.empresa, 'Todas')}</select></label>
          <label>Dados<select name="completar">${U.options([{ value: 'sim', label: `A completar: empresa ou nº em branco (${ST.pedidosVisiveis().filter(ST.pedidoIncompleto).length})` }, { value: 'endereco', label: `Sem endereço (${ST.pedidosVisiveis().filter(ST.pedidoSemEndereco).length})` }], filtros.completar, 'Todos')}</select></label>
          ${ST.pode('pedido.ler_todos') ? `<label>Vendedor<select name="vendedor">${U.options(ST.vendedoresParaFiltro(), filtros.vendedor, 'Todos')}</select></label>` : ''}
          <button type="button" class="btn fantasma pequeno" id="f-limpar">Limpar</button>
        </form>
        ${ST.pode('pedido.criar') ? '<a class="btn primario grande" href="#/pedidos/novo">+ Adicionar pedido</a>' : '<button class="btn primario grande" disabled title="Seu acesso não tem permissão para cadastrar pedidos. Fale com o administrador.">+ Adicionar pedido</button>'}
      </div>
      <p class="resumo-lista">${U.num(ps.length)} pedido(s)${filtros.recompra ? ` de ${U.num(clientesNaLista)} cliente(s) que compraram mais de uma vez (mesmo nome de cliente), agrupados por cliente` : ''}${U.textoPeriodo(filtros) ? ` · ${filtros.dataRef === 'faturamento' ? 'faturados' : 'feitos'} em <b>${U.esc(U.textoPeriodo(filtros))}</b>` : ''} · valor (sem cancelados) ${U.brl(total)} · a receber ${U.brl(aReceber)}</p>
      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela">
        <thead><tr><th>Nº</th><th>Empresa</th><th>Data</th><th>Cliente</th><th>Itens</th><th>Origem</th><th>Vendedor</th><th class="num">Valor</th><th class="num">A receber</th><th class="num">Faturado</th><th>Máquinas</th><th>Status</th></tr></thead>
        <tbody>
          ${visiveis
            .map((p) => {
              const c = ST.cliente(p.clienteId);
              return `<tr class="clicavel" data-id="${p.id}" tabindex="0">
                <td><b>${U.esc(ST.numeroPedido(p))}</b></td>
                <td>${p.empresaId ? U.esc(ST.nomeEmpresa(p.empresaId)) : '<span class="badge aviso" title="Empresa vendedora em branco na carga histórica: completar no pedido">Em branco</span>'}</td>
                <td>${U.fmtDate(p.dataPedido)}</td>
                <td class="trunca">${U.esc(c.nome)}${qtdCliente[chaveCliente(p)] > 1 ? ` <span class="badge info" title="Este cliente tem ${qtdCliente[chaveCliente(p)]} pedidos">Recompra · ${qtdCliente[chaveCliente(p)]}</span>` : ''}</td>
                <td>${U.esc(resumoItens(p))}</td>
                <td>${U.esc(ST.rotuloOrigem(p.origem))}</td>
                <td>${U.esc(ST.nomeVendedor(p.vendedorInternoId))}${p.vendedorExternoId ? `<br><small class="mudo">ext.: ${U.esc(ST.nomeVendedor(p.vendedorExternoId))}</small>` : ''}</td>
                <td class="num">${U.brl(p.valorTotal)}</td>
                <td class="num">${ST.saldoAReceber(p) > 0 ? `${U.brl(ST.saldoAReceber(p))}${ST.previsaoSaldo(p) ? `<br><small class="mudo">prev. ${U.fmtDate(ST.previsaoSaldo(p))}</small>` : ''}` : '<span class="mudo">—</span>'}</td>
                <td class="num">${U.brl(faturadoLiquido(p))}</td>
                <td>${situacaoEstoque(p).html}</td>
                <td>${ST.badgeStatusPedido(p)}</td>
              </tr>`;
            })
            .join('') || '<tr><td colspan="12" class="vazio">Nenhum pedido encontrado.</td></tr>'}
        </tbody></table></div></div>
      ${ps.length > filtros.limite ? '<p class="centro"><button class="btn secundario" id="mais">Mostrar mais</button></p>' : ''}`;

    const f = U.$('#f-ped');
    const aplicar = () => {
      const d = new FormData(f);
      Object.keys(filtros).forEach((k) => !['mes', 'de', 'ate'].includes(k) && d.has(k) && (filtros[k] = d.get(k)));
      U.lerPeriodo(f, filtros);
      filtros.limite = 50;
      V.atualizar();
    };
    U.ligarFiltros(f, aplicar);
    U.$('#f-limpar').addEventListener('click', () => {
      Object.assign(filtros, FILTROS_VAZIOS);
      V.atualizar();
    });
    U.linhasClicaveis('tr.clicavel', (tr) => (location.hash = '#/pedidos/' + tr.dataset.id));
    const mais = U.$('#mais');
    if (mais) mais.addEventListener('click', () => {
      filtros.limite += 50;
      V.atualizar();
    });
  }

  Object.assign(telaPedidos, { FILTROS_VAZIOS, filtros, lista });
})(window.VDM);
