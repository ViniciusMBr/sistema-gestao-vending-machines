/* Dashboard gerencial (tela inicial). */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const C = V.charts;

  const FILTROS_VAZIOS = { periodo: '12m', mesRef: '', de: '', ate: '', vendedor: '', modelo: '', origem: '', status: '', situacao: '', uf: '' };
  const filtros = Object.assign({}, FILTROS_VAZIOS);
  const PERIODOS = U.PERIODOS.filter((p) => ['12m', 'ano', 'mes', 'mesant', 'mesesp', 'ciclo', 'custom'].includes(p.value));

  V.views.dashboard = (el) => {
    const S = ST.estado();
    const [de, ate] = U.intervaloPeriodo(filtros);
    const dentro = (d) => d && d >= de && d <= ate;
    const modeloSel = filtros.modelo ? Number(filtros.modelo) : null;
    const itemOk = (it) => !modeloSel || it.modeloId === modeloSel;
    const ufDe = (p) => (ST.cliente(p.clienteId) || {}).uf || '';
    const estados = V.estadosBR();
    const { nomeUF } = V;

    // Todos os filtros, exceto o estado (o mapa mostra todos os estados e destaca o selecionado)
    const pedidosSemUF = ST.pedidosVisiveis().filter((p) => {
      if (filtros.vendedor && p.vendedorInternoId !== Number(filtros.vendedor) && p.vendedorExternoId !== Number(filtros.vendedor)) return false;
      if (filtros.origem && p.origem !== filtros.origem) return false;
      if (filtros.status && p.status !== filtros.status) return false;
      if (filtros.situacao && p.situacaoFat !== filtros.situacao) return false;
      if (modeloSel && !p.itens.some(itemOk)) return false;
      return true;
    });
    const pedidos = filtros.uf ? pedidosSemUF.filter((p) => ufDe(p) === filtros.uf) : pedidosSemUF;
    const idsPedidos = new Set(pedidos.map((p) => p.id));
    const doPeriodo = pedidos.filter((p) => dentro(p.dataPedido));
    const ativos = doPeriodo.filter((p) => p.status !== 'CANCELADO');

    const valorItem = (p, i) => (i.valorTotal * (i.quantidade - i.qtdCancelada)) / i.quantidade;
    // Pedidos realizados (pela data do pedido)
    const qtdMaquinas = ativos.reduce((s, p) => s + p.itens.filter(itemOk).reduce((a, i) => a + i.quantidade - i.qtdCancelada, 0), 0);
    const valorPedidos = ativos.reduce((s, p) => s + p.itens.filter(itemOk).reduce((a, i) => a + valorItem(p, i), 0), 0);

    // Faturado liquido (pela data do faturamento)
    const fats = S.faturamentos.filter((f) => idsPedidos.has(f.pedidoId) && dentro(f.data));
    const fatItens = fats.flatMap((f) => f.itens.filter(itemOk).map((fi) => ({ f, fi })));
    const valorFaturado = fatItens.reduce((s, x) => s + x.fi.valor - x.fi.valorCancelado, 0);
    const qtdFaturada = fatItens.reduce((s, x) => s + x.fi.quantidade - x.fi.qtdCancelada, 0);

    // Saldo a faturar dos pedidos do periodo
    const naoFaturado = ativos.reduce((s, p) => s + p.itens.filter(itemOk).reduce((a, i) => a + i.valorUnitario * ST.pendenteItem(i), 0), 0);
    // Pagamentos recebidos (pela data do pagamento)
    const recebido = pedidos.reduce((s, p) => s + p.pagamentos.filter((g) => g.status === 'PAGO' && dentro(g.data)).reduce((a, g) => a + g.valor, 0), 0);

    // Estoque (posicao atual)
    const saldos = Object.values(ST.saldos()).filter((s) => !modeloSel || s.modeloId === modeloSel);
    const tot = saldos.reduce((a, s) => ({ cd: a.cd + s.disp, resD: a.resD + s.resD, fut: a.fut + s.fut, resF: a.resF + s.resF, livreDisp: a.livreDisp + s.livreDisp }), { cd: 0, resD: 0, fut: 0, resF: 0, livreDisp: 0 });

    // Alertas operacionais
    const sit = (p) => ST.situacaoEstoquePedido(p).cod;
    const semMaquina = pedidos.filter((p) => sit(p) === 'sem');
    const reservaFutura = pedidos.filter((p) => sit(p) === 'futuro');
    const aguardandoPag = pedidos.filter((p) => sit(p) === 'pagamento');
    const chegando = S.invoices.filter(ST.invoiceAberta);
    const comVisiveis = ST.comissoesVisiveis();
    const aPagar = comVisiveis.filter((c) => c.status !== 'PAGA');

    // ---- por estado: vendido, em negociacao e cancelado
    let negs = ST.negociacoesVisiveis().filter(ST.negociacaoAberta);
    if (filtros.vendedor) negs = negs.filter((n) => n.vendedorInternoId === Number(filtros.vendedor) || n.vendedorExternoId === Number(filtros.vendedor));
    if (modeloSel) negs = negs.filter((n) => n.modeloId === modeloSel);
    const porUF = {};
    const reg = (uf) => (porUF[uf || '?'] = porUF[uf || '?'] || { vPed: 0, vMaq: 0, vValor: 0, nNeg: 0, nValor: 0, cPed: 0, cValor: 0 });
    pedidosSemUF.filter((p) => dentro(p.dataPedido)).forEach((p) => {
      const r = reg(ufDe(p));
      const its = p.itens.filter(itemOk);
      if (p.status === 'CANCELADO') {
        r.cPed++;
        r.cValor += its.reduce((a, i) => a + i.valorTotal, 0);
      } else {
        r.vPed++;
        r.vMaq += its.reduce((a, i) => a + i.quantidade - i.qtdCancelada, 0);
        r.vValor += its.reduce((a, i) => a + valorItem(p, i), 0);
      }
    });
    negs.forEach((n) => {
      const r = reg(n.uf || U.ufDoDDD(n.telefone));
      r.nNeg++;
      r.nValor += n.valor || 0;
    });
    const linhasUF = Object.entries(porUF)
      .map(([uf, r]) => ({ uf, ...r }))
      .sort((a, b) => b.vValor - a.vValor || b.nNeg - a.nNeg || b.cPed - a.cPed);
    const tipUF = (uf) => {
      const r = porUF[uf] || reg(uf);
      return `<strong>${U.esc(nomeUF(uf))} (${uf})</strong>
        <div><b>Vendido:</b> ${U.num(r.vPed)} pedido(s) · ${U.num(r.vMaq)} máq. · ${U.brl(r.vValor)}</div>
        <div><b>Em negociação:</b> ${U.num(r.nNeg)} negociação(ões)${r.nValor ? ' · ' + U.brl(r.nValor) + ' estimado' : ''}</div>
        <div><b>Cancelado:</b> ${U.num(r.cPed)} pedido(s)${r.cPed ? ' · ' + U.brl(r.cValor) : ''}</div>
        <div class="sub">Clique para filtrar o dashboard por este estado</div>`;
    };

    const vendedores = ST.vendedoresParaFiltro();
    const proprio = !ST.pode('pedido.ler_todos');

    el.innerHTML = `
      ${proprio ? '<p class="nota">Você está vendo apenas os seus pedidos.</p>' : ''}
      <form class="filtros" id="f-dash" aria-label="Filtros do dashboard">
        <label>Período<select name="periodo">
          ${U.options(PERIODOS, filtros.periodo)}
        </select></label>
        <label class="${filtros.periodo === 'mesesp' ? '' : 'oculto'}">Mês<select name="mesRef">${U.options(U.opcoesMeses(ST.pedidosVisiveis().map((p) => p.dataPedido)), filtros.mesRef || U.today().slice(0, 7))}</select></label>
        <label class="${filtros.periodo === 'custom' ? '' : 'oculto'}">De<input type="date" name="de" value="${filtros.de}"></label>
        <label class="${filtros.periodo === 'custom' ? '' : 'oculto'}">Até<input type="date" name="ate" value="${filtros.ate}"></label>
        ${proprio ? '' : `<label>Vendedor<select name="vendedor">${U.options(vendedores, filtros.vendedor, 'Todos')}</select></label>`}
        <label>Estado<select name="uf">${U.options(estados.map((e) => ({ value: e.uf, label: `${e.nome} (${e.uf})` })), filtros.uf, 'Todos')}</select></label>
        <label>Modelo<select name="modelo">${U.options(S.modelos.filter((m) => m.tipo === 'MAQUINA').map((m) => ({ value: m.id, label: m.codigo })), filtros.modelo, 'Todos')}</select></label>
        <label>Origem<select name="origem">${U.options(ST.ORIGENS, filtros.origem, 'Todas')}</select></label>
        <label>Status do pedido<select name="status">${U.options(Object.entries(ST.STATUS_PEDIDO).map(([value, label]) => ({ value, label })), filtros.status, 'Todos')}</select></label>
        <label>Faturamento<select name="situacao">${U.options(Object.entries(ST.SITUACAO_FAT).map(([value, label]) => ({ value, label })), filtros.situacao, 'Todos')}</select></label>
        <button type="button" class="btn fantasma pequeno" id="f-limpar">Limpar</button>
      </form>
      <p class="periodo-atual">Período: <b>${U.fmtDate(de)}</b> a <b>${U.fmtDate(ate)}</b>${filtros.uf ? ` · Estado: <b>${U.esc(nomeUF(filtros.uf))}</b>` : ''}</p>

      <section aria-labelledby="h-vendas">
        <h2 id="h-vendas" class="secao">Vendas</h2>
        <div class="tiles">
          ${tile('Pedidos realizados', U.num(ativos.length), `${U.num(doPeriodo.length - ativos.length)} cancelado(s) no período`)}
          ${tile('Máquinas vendidas', U.num(qtdMaquinas), `${U.num(qtdFaturada)} faturadas no período`)}
          ${tile('Valor dos pedidos', U.brl(valorPedidos), 'pela data do pedido')}
          ${tile('Valor faturado', U.brl(valorFaturado), 'pela data do faturamento, líquido de cancelamentos', 'destaque')}
          ${tile('Valor não faturado', U.brl(naoFaturado), 'saldo a faturar dos pedidos do período')}
          ${tile('Pagamentos recebidos', U.brl(recebido), 'pela data do pagamento')}
        </div>
      </section>

      <section aria-labelledby="h-mapa">
        <h2 id="h-mapa" class="secao">Vendas por estado <small>passe o cursor sobre um estado para ver o vendido, o que está em negociação e o cancelado</small></h2>
        <div class="cartao">
          <div class="grade-mapa">
            <div id="g-mapa"></div>
            <div>
              <div class="rolagem alta"><table class="tabela compacta tabela-uf">
                <thead><tr><th>Estado</th><th class="num">Pedidos</th><th class="num">Máq.</th><th class="num">Vendido</th><th class="num">Em negoc.</th><th class="num">Cancel.</th></tr></thead>
                <tbody>${linhasUF
                  .map((r) => `<tr data-uf="${r.uf === '?' ? '' : r.uf}" class="${r.uf === filtros.uf ? 'sel' : ''}" tabindex="0">
                    <td>${r.uf === '?' ? '<span class="mudo">Sem UF no cadastro</span>' : `${U.esc(nomeUF(r.uf))} <small class="mudo">${r.uf}</small>`}</td>
                    <td class="num">${U.num(r.vPed)}</td><td class="num">${U.num(r.vMaq)}</td><td class="num">${U.brl(r.vValor)}</td>
                    <td class="num">${U.num(r.nNeg)}</td><td class="num">${U.num(r.cPed)}</td></tr>`)
                  .join('') || '<tr><td colspan="6" class="vazio">Sem dados para os filtros selecionados.</td></tr>'}</tbody>
              </table></div>
              <p class="nota">Vendido e cancelado: pedidos do período, pela data do pedido. Em negociação: negociações em andamento hoje (estado informado ou deduzido do DDD do telefone). Clique em um estado no mapa ou na tabela para filtrar o dashboard; clique de novo para remover o filtro.</p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="h-estoque">
        <h2 id="h-estoque" class="secao">Estoque <small>posição atual${modeloSel ? ' · ' + U.esc(ST.codigoModelo(modeloSel)) : ''}</small></h2>
        <div class="tiles">
          ${tile('Estoque disponível', U.num(tot.livreDisp), 'no CD, aguardando venda', 'destaque')}
          ${tile('Estoque reservado', U.num(tot.resD), 'pago, aguardando faturamento (saída do CD)')}
          ${tile('Estoque futuro', U.num(tot.fut), `a chegar · ${U.num(tot.resF)} já pagas/reservadas`)}
          ${tile('Total no CD', U.num(tot.cd), 'disponível + reservado')}
        </div>
      </section>

      <div class="grade-graficos">
        <div class="cartao largo"><h3>Evolução mensal: pedidos × faturado</h3><div id="g-mensal"></div>
          <details class="tabela-dados"><summary>Ver dados em tabela</summary><div id="t-mensal"></div></details></div>
        <div class="cartao"><h3>Máquinas vendidas por modelo</h3><div id="g-modelo"></div></div>
        <div class="cartao"><h3>Valor por origem da venda</h3><div id="g-origem"></div></div>
        <div class="cartao"><h3>Valor por vendedor interno</h3><div id="g-vend-int"></div></div>
        <div class="cartao"><h3>Valor por vendedor externo (indicações)</h3><div id="g-vend-ext"></div></div>
        <div class="cartao largo"><h3>Estoque por modelo</h3><div id="g-estoque"></div></div>
      </div>

      <section aria-labelledby="h-alertas">
        <h2 id="h-alertas" class="secao">Pontos de atenção</h2>
        <div class="alertas">
          ${alerta(semMaquina.length, 'pedido(s) pagos sem máquina (nem no CD, nem no futuro)', '#/pedidos/aguardando', 'serio')}
          ${alerta(aguardandoPag.length, 'pedido(s) em aberto aguardando pagamento (sem reserva)', '#/pedidos/pagamento', 'atencao')}
          ${alerta(reservaFutura.length, 'pedido(s) pagos reservados no estoque futuro (aguardam chegada)', '#/pedidos/futuro', 'info')}
          ${alerta(chegando.length, 'Invoice(s) a receber', '#/invoices', 'info')}
          ${comVisiveis.length ? alerta(aPagar.length, 'comissão(ões) a pagar', '#/comissoes', 'info') : ''}
        </div>
      </section>`;

    // ---- mapa
    const alternarUF = (uf) => {
      filtros.uf = !uf || filtros.uf === uf ? '' : uf;
      V.atualizar();
    };
    const valoresMapa = {};
    linhasUF.forEach((r) => r.uf !== '?' && (valoresMapa[r.uf] = r.vValor));
    const tips = {};
    estados.forEach((e) => (tips[e.uf] = tipUF(e.uf)));
    C.mapaBrasil(U.$('#g-mapa'), { valores: valoresMapa, tips, selecionado: filtros.uf, aoClicar: alternarUF, moeda: true, tituloLegenda: 'Valor vendido:', titulo: 'Valor vendido por estado' });
    U.$$('.tabela-uf tbody tr[data-uf]').forEach((tr) => {
      if (!tr.dataset.uf) return;
      tr.addEventListener('click', () => alternarUF(tr.dataset.uf));
      tr.addEventListener('keydown', (e) => e.key === 'Enter' && alternarUF(tr.dataset.uf));
    });

    // ---- graficos
    const meses = [];
    for (let m = de.slice(0, 7) + '-01'; m <= ate; m = U.addMonths(m, 1)) meses.push(m.slice(0, 7));
    const porMesPed = meses.map((mk) => ativos.filter((p) => p.dataPedido.startsWith(mk)).reduce((s, p) => s + p.itens.filter(itemOk).reduce((a, i) => a + valorItem(p, i), 0), 0));
    const porMesFat = meses.map((mk) => fatItens.filter((x) => x.f.data.startsWith(mk)).reduce((s, x) => s + x.fi.valor - x.fi.valorCancelado, 0));
    C.barrasAgrupadas(U.$('#g-mensal'), {
      titulo: 'Evolução mensal',
      categorias: meses.map(U.fmtMonth),
      moeda: true,
      series: [
        { nome: 'Valor dos pedidos', valores: porMesPed },
        { nome: 'Valor faturado', valores: porMesFat },
      ],
    });
    U.$('#t-mensal').innerHTML = `<table class="tabela compacta"><thead><tr><th>Mês</th><th class="num">Pedidos</th><th class="num">Faturado</th></tr></thead><tbody>${meses
      .map((mk, i) => `<tr><td>${U.fmtMonth(mk)}</td><td class="num">${U.brl(porMesPed[i])}</td><td class="num">${U.brl(porMesFat[i])}</td></tr>`)
      .join('')}</tbody></table>`;

    const agrupar = (chave, valorFn) => {
      const m = {};
      ativos.forEach((p) => p.itens.filter(itemOk).forEach((i) => {
        const k = chave(p, i);
        if (k == null) return;
        m[k] = (m[k] || 0) + valorFn(p, i);
      }));
      return Object.entries(m).map(([rotulo, valor]) => ({ rotulo, valor })).filter((x) => x.valor > 0).sort((a, b) => b.valor - a.valor);
    };
    C.barrasHorizontais(U.$('#g-modelo'), { itens: agrupar((p, i) => ST.codigoModelo(i.modeloId), (p, i) => i.quantidade - i.qtdCancelada) });
    C.barrasHorizontais(U.$('#g-origem'), { itens: agrupar((p) => ST.rotuloOrigem(p.origem), valorItem), moeda: true });
    C.barrasHorizontais(U.$('#g-vend-int'), { itens: agrupar((p) => ST.nomeVendedor(p.vendedorInternoId), valorItem), moeda: true });
    C.barrasHorizontais(U.$('#g-vend-ext'), { itens: agrupar((p) => (p.vendedorExternoId ? ST.nomeVendedor(p.vendedorExternoId) : null), valorItem), moeda: true });
    C.empilhadas(U.$('#g-estoque'), {
      series: [{ nome: 'Estoque disponível' }, { nome: 'Estoque reservado' }, { nome: 'Estoque futuro' }],
      linhas: saldos
        .filter((s) => s.disp || s.fut)
        .sort((a, b) => b.disp + b.fut - (a.disp + a.fut))
        .map((s) => ({ rotulo: s.codigo, partes: [Math.max(0, s.livreDisp), s.resD, s.fut], extra: `Total no CD ${s.disp} · do futuro, ${s.resF} já pagas/reservadas` })),
    });

    // ---- filtros
    const f = U.$('#f-dash');
    f.addEventListener('change', () => {
      const d = new FormData(f);
      Object.keys(filtros).forEach((k) => {
        if (d.has(k)) filtros[k] = d.get(k);
      });
      V.atualizar();
    });
    U.$('#f-limpar').addEventListener('click', () => {
      Object.assign(filtros, FILTROS_VAZIOS);
      V.atualizar();
    });
  };

  function tile(rotulo, valor, sub, classe) {
    return `<div class="tile ${classe || ''}"><span class="tile-rotulo">${U.esc(rotulo)}</span><span class="tile-valor">${valor}</span><span class="tile-sub">${U.esc(sub || '')}</span></div>`;
  }
  function alerta(n, texto, link, tom) {
    const icone = { serio: '⚠', atencao: '●', info: 'ℹ' }[tom] || 'ℹ';
    return `<a class="alerta ${n ? tom : 'ok'}" href="${link}"><span class="alerta-ico" aria-hidden="true">${n ? icone : '✓'}</span><b>${U.num(n)}</b> ${U.esc(texto)}</a>`;
  }
})(window.VDM);
