/*
 * Comissoes (revisto em 30/11/2026):
 *  - "Por pedido": todos os pedidos (inclusive nao faturados), com a situacao do faturamento, o que o cliente
 *    pagou / falta pagar e a comissao prevista, gerada, paga e a pagar;
 *  - "Lancamentos": as comissoes geradas no faturamento (ciclo 20 -> 19), com registro do pagamento,
 *    ajustes, pendencias, fechamento de ciclo e estornos. Sem as etapas Aprovar / Liberar.
 * Sigilo: o vendedor ve apenas a propria parte (ST.comissoesVisiveis / ST.parteVisivel).
 */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();

  const VAZIOS = { aba: 'pedidos', ciclo: '', vendedor: '', busca: '', fat: '', com: '', status: '', mes: '', de: '', ate: '' };
  const filtros = Object.assign({}, VAZIOS);
  const selecionadas = new Set();
  const TOM = { CALCULADA: 'aviso', EM_VALIDACAO: 'aviso', AJUSTADA: 'aviso', APROVADA: 'aviso', LIBERADA: 'aviso', PAGA: 'ok', PENDENTE: 'erro' };
  const FAT = { NAO_FATURADO: ['Não faturado', 'neutro'], PARCIAL: ['Faturado parcial', 'info'], TOTAL: ['Faturado', 'ok'], CANCELADO: ['Cancelado', 'neutro'] };
  const SIT_COM = { historica: ['Histórico (sem lançamento)', 'neutro'], sem: ['Sem comissão', 'neutro'], aguardando: ['Aguardando faturamento', 'info'], apagar: ['A pagar', 'aviso'], parcial: ['Paga em parte', 'aviso'], paga: ['Paga', 'ok'], pendente: ['Pendente', 'erro'] };
  const situacaoFat = (p) => (p.status === 'CANCELADO' ? 'CANCELADO' : p.situacaoFat);
  /** 09/12/2026: so "Faturado" e "Não faturado" (faturamento parcial conta como faturado e fica indicado). */
  const badgeFat = (p) => {
    const s = situacaoFat(p);
    if (s === 'CANCELADO') return U.badge(...FAT.CANCELADO);
    if (s === 'NAO_FATURADO') return U.badge(...FAT.NAO_FATURADO);
    return U.badge('Faturado', 'ok') + (s === 'PARCIAL' ? ' <small class="mudo">parcial</small>' : '');
  };
  const OPCOES_FAT = [{ value: 'FATURADO', label: 'Faturado' }, { value: 'NAO_FATURADO', label: 'Não faturado' }];
  const fatCombina = (p, filtro) => !filtro || (filtro === 'FATURADO' ? ['TOTAL', 'PARCIAL'].includes(situacaoFat(p)) : situacaoFat(p) === 'NAO_FATURADO');

  /** Linha da visao "por pedido": valores ja filtrados pelo sigilo e pelo vendedor escolhido. */
  const linhaPedido = (p, porVendedor) => {
    const so = (l) => (porVendedor ? l.filter((x) => x.vendedorId === porVendedor) : l);
    const coms = so(ST.comissoesVisiveis().filter((c) => c.pedidoId === p.id));
    const prev = so(ST.parteVisivel(ST.comissaoPrevistaPedido(p)));
    const t = ST.totaisComissao(coms);
    const prevista = U.round2(prev.reduce((s, x) => s + x.valor, 0));
    const ref = so(ST.parteVisivel(ST.comissaoReferenciaPedido(p)));
    const referencia = U.round2(ref.reduce((s, x) => s + x.valor, 0));
    let sit = 'sem';
    if (coms.some((c) => c.status === 'PENDENTE')) sit = 'pendente';
    else if (t.final > 0 && t.aPagar <= 0.009) sit = 'paga';
    else if (t.pago > 0) sit = 'parcial';
    else if (t.aPagar > 0) sit = 'apagar';
    else if (prevista > 0) sit = 'aguardando';
    else if (referencia > 0) sit = 'historica';
    return { p, coms, prev, ref, t, prevista, referencia, sit, recebido: ST.recebidoPedido(p), aReceber: ST.saldoAReceber(p) };
  };

  V.views.comissoes = (el) => {
    const gestor = ['comissao.ajustar', 'comissao.marcar_paga'].some(ST.pode);
    const proprio = !ST.pode('comissao.ler_todas');
    el.innerHTML = `
      ${proprio ? '<p class="nota">Você vê apenas as <b>suas</b> comissões. As comissões dos outros vendedores não aparecem para você.</p>' : ''}
      <div class="abas" role="tablist">
        <button role="tab" class="aba ${filtros.aba === 'pedidos' ? 'sel' : ''}" data-aba="pedidos" aria-selected="${filtros.aba === 'pedidos'}">Por pedido</button>
        <button role="tab" class="aba ${filtros.aba === 'lancamentos' ? 'sel' : ''}" data-aba="lancamentos" aria-selected="${filtros.aba === 'lancamentos'}">Lançamentos e pagamento</button>
      </div>
      <div id="aba-com"></div>`;
    U.$$('[data-aba]', el).forEach((b) =>
      b.addEventListener('click', () => {
        filtros.aba = b.dataset.aba;
        V.atualizar();
      })
    );
    (filtros.aba === 'pedidos' ? porPedido : lancamentos)(U.$('#aba-com'), { gestor, proprio });
  };

  /** Liga um formulario de filtros: change aplica, busca com atraso, "Limpar" volta ao vazio. */
  function ligarFiltros(form, campos, aoAplicar) {
    const aplicar = (ev) => {
      const d = new FormData(form);
      campos.forEach((k) => d.has(k) && (filtros[k] = d.get(k)));
      const mudouPeriodo = U.lerPeriodo(form, filtros);
      if (aoAplicar) aoAplicar(ev, mudouPeriodo);
      V.atualizar();
    };
    U.ligarFiltros(form, aplicar);
    U.$('[data-limpar]', form).addEventListener('click', () => {
      Object.assign(filtros, VAZIOS, { aba: filtros.aba });
      V.atualizar();
    });
  }

  // ================================================================== POR PEDIDO
  function porPedido(el, { proprio }) {
    const busca = U.normaliza(filtros.busca);
    const vend = filtros.vendedor ? Number(filtros.vendedor) : null;
    const linhas = ST.pedidosVisiveis()
      // 10/12/2026: o socio (Gustavo) participa com 1% de toda venda, menos a dele como externo: o filtro mostra todas
      .filter((p) => !vend || p.vendedorInternoId === vend || p.vendedorExternoId === vend || (ST.ehSocio(vend) && !ST.vendaDoSocio(p)))
      .filter((p) => U.noPeriodo(p.dataPedido, filtros))
      .filter((p) => fatCombina(p, filtros.fat))
      .filter((p) => !busca || U.normaliza(`${p.numero} ${ST.cliente(p.clienteId).nome}`).includes(busca))
      .map((p) => linhaPedido(p, vend))
      .filter((l) => !filtros.com || l.sit === filtros.com || (filtros.com === 'apagar' && ['apagar', 'parcial', 'pendente'].includes(l.sit)))
      .sort((a, b) => b.p.dataPedido.localeCompare(a.p.dataPedido) || b.p.id - a.p.id);
    const soma = (f) => U.round2(linhas.reduce((s, l) => s + f(l), 0));
    const tot = { prevista: soma((l) => l.prevista), gerada: soma((l) => l.t.final), paga: soma((l) => l.t.pago), aPagar: soma((l) => l.t.aPagar), referencia: soma((l) => l.referencia), pedidos: soma((l) => (l.p.status === 'CANCELADO' ? 0 : l.p.valorTotal)), recebido: soma((l) => l.recebido), aReceber: soma((l) => l.aReceber) };

    // resumo por vendedor (gestora/ADM): o que ja foi pago e o que falta pagar a cada um
    let resumoVend = '';
    if (!proprio) {
      const pv = {};
      const reg = (id) => (pv[id] = pv[id] || { prevista: 0, gerada: 0, paga: 0, aPagar: 0, referencia: 0 });
      linhas.forEach((l) => {
        l.coms.forEach((c) => {
          const r = reg(c.vendedorId);
          r.gerada += ST.valorFinal(c);
          if (c.status === 'PAGA') r.paga += ST.valorFinal(c);
          else r.aPagar += ST.valorFinal(c);
        });
        l.prev.forEach((x) => (reg(x.vendedorId).prevista += x.valor));
        l.ref.forEach((x) => (reg(x.vendedorId).referencia += x.valor));
      });
      const ids = Object.keys(pv).map(Number).sort((a, b) => pv[b].aPagar - pv[a].aPagar || pv[b].gerada - pv[a].gerada || pv[b].referencia - pv[a].referencia);
      resumoVend = ids.length
        ? `<div class="cartao"><h3>Por vendedor <small>pedidos dos filtros atuais</small></h3><div class="rolagem"><table class="tabela compacta"><thead><tr><th>Vendedor</th><th class="num">Prevista (a faturar)</th><th class="num">Gerada (faturado)</th><th class="num">Referência (histórico)</th><th class="num">Já paga</th><th class="num">Falta pagar</th></tr></thead><tbody>
          ${ids.map((id) => `<tr><td><b>${U.esc(ST.nomeVendedor(id))}</b></td><td class="num">${U.brl(pv[id].prevista)}</td><td class="num">${U.brl(pv[id].gerada)}</td><td class="num mudo">${U.brl(U.round2(pv[id].referencia))}</td><td class="num pos">${U.brl(pv[id].paga)}</td><td class="num"><b>${U.brl(pv[id].aPagar)}</b></td></tr>`).join('')}
          </tbody></table></div></div>`
        : '';
    }

    el.innerHTML = `
      <form class="filtros" id="f-com-ped">
        ${U.camposPeriodo(filtros, ST.pedidosVisiveis().map((p) => p.dataPedido), 'do pedido')}
        ${proprio ? '' : `<label>Vendedor<select name="vendedor">${U.options(ST.vendedoresParaFiltro(), filtros.vendedor, 'Todos')}</select></label>`}
        <label>Faturamento<select name="fat">${U.options(OPCOES_FAT, filtros.fat, 'Todos')}</select></label>
        <label>Comissão<select name="com">${U.options([{ value: 'aguardando', label: 'Aguardando faturamento' }, { value: 'apagar', label: 'Falta pagar' }, { value: 'paga', label: 'Paga' }, { value: 'pendente', label: 'Pendente' }, { value: 'historica', label: 'Histórico (sem lançamento)' }, { value: 'sem', label: 'Sem comissão' }], filtros.com, 'Todas')}</select></label>
        <label class="cresce">Cliente ou pedido<input type="search" name="busca" value="${U.esc(filtros.busca)}"></label>
        <button type="button" class="btn fantasma pequeno" data-limpar>Limpar</button>
      </form>
      <div class="tiles">
        <div class="tile"><span class="tile-rotulo">Pedidos</span><span class="tile-valor">${U.num(linhas.length)}</span><span class="tile-sub">${U.brl(tot.pedidos)} · cliente pagou ${U.brl(tot.recebido)}</span></div>
        <div class="tile"><span class="tile-rotulo">Comissão prevista</span><span class="tile-valor">${U.brl(tot.prevista)}</span><span class="tile-sub">sobre o que ainda não foi faturado</span></div>
        <div class="tile"><span class="tile-rotulo">Comissão gerada</span><span class="tile-valor">${U.brl(tot.gerada)}</span><span class="tile-sub">sobre o valor faturado${tot.referencia ? ` · referência do histórico ${U.brl(tot.referencia)}` : ''}</span></div>
        <div class="tile"><span class="tile-rotulo">Já paga</span><span class="tile-valor">${U.brl(tot.paga)}</span><span class="tile-sub">pagamento registrado</span></div>
        <div class="tile destaque"><span class="tile-rotulo">Falta pagar</span><span class="tile-valor">${U.brl(tot.aPagar)}</span><span class="tile-sub">gerada e ainda não paga</span></div>
      </div>
      ${resumoVend}
      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela" id="t-com-ped">
        <thead><tr><th>Pedido</th><th>Data</th><th>Cliente</th>${proprio ? '' : '<th>Vendedores</th>'}<th class="num">Valor</th><th class="num">Pagamento do cliente</th><th>Faturamento</th><th class="num">Prevista</th><th class="num">Gerada</th><th class="num">Paga</th><th class="num">Falta pagar</th><th>Comissão</th></tr></thead>
        <tbody>${linhas
          .map(
            (l) => `<tr class="clicavel" data-id="${l.p.id}" tabindex="0">
            <td><b>${U.esc(ST.numeroPedido(l.p))}</b></td>
            <td>${U.fmtDate(l.p.dataPedido)}</td>
            <td class="trunca">${U.esc(ST.cliente(l.p.clienteId).nome)}</td>
            ${proprio ? '' : `<td class="nowrap">${U.esc(ST.nomeVendedor(l.p.vendedorInternoId))}${l.p.vendedorExternoId ? `<br><small class="mudo">ext.: ${U.esc(ST.nomeVendedor(l.p.vendedorExternoId))}</small>` : ''}</td>`}
            <td class="num">${U.brl(l.p.valorTotal)}</td>
            <td class="num">${l.p.status === 'CANCELADO' ? '<span class="mudo">—</span>' : l.aReceber > 0 ? `pagou ${U.brl(l.recebido)}<br><small class="neg">deve ${U.brl(l.aReceber)}</small>` : `<span class="pos">quitado</span>`}</td>
            <td>${badgeFat(l.p)}</td>
            <td class="num">${l.prevista ? U.brl(l.prevista) : '<span class="mudo">—</span>'}</td>
            <td class="num">${l.t.final ? U.brl(l.t.final) : l.referencia ? `<span title="Valor pela regra atual sobre o faturado. Faturamento histórico: não gera lançamento de pagamento.">${U.brl(l.referencia)}<br><small class="mudo">referência</small></span>` : '<span class="mudo">—</span>'}</td>
            <td class="num pos">${l.t.pago ? U.brl(l.t.pago) : '<span class="mudo">—</span>'}</td>
            <td class="num"><b>${l.t.aPagar ? U.brl(l.t.aPagar) : '—'}</b></td>
            <td>${U.badge(...SIT_COM[l.sit])}</td>
          </tr>`
          )
          .join('') || `<tr><td colspan="12" class="vazio">Nenhum pedido nos filtros selecionados.</td></tr>`}</tbody>
      </table></div></div>
      <p class="nota"><b>Prevista</b>: comissão que o pedido vai gerar quando for faturado (pela regra atual). <b>Gerada</b>: calculada no faturamento, já com ajustes e estornos; em pedidos faturados pela carga histórica (sem lançamento) aparece o valor de <b>referência</b> pela regra atual, que não entra em “Falta pagar”. <b>Cliente pagou / deve</b>: pagamentos do cliente no pedido. O registro do pagamento das comissões fica na aba <b>Lançamentos e pagamento</b>.</p>`;

    ligarFiltros(U.$('#f-com-ped'), ['vendedor', 'busca', 'fat', 'com']);
    U.linhasClicaveis('#t-com-ped tr.clicavel', (tr) => (location.hash = '#/pedidos/' + tr.dataset.id));
  }

  // ================================================================== LANCAMENTOS
  function lancamentos(el, { gestor, proprio }) {
    const st = S();
    const visiveis = ST.comissoesVisiveis();
    const ciclosComDados = st.ciclos.filter((c) => visiveis.some((x) => x.cicloId === c.id) || c.status === 'ABERTO').sort((a, b) => b.comp.localeCompare(a.comp));
    if (!filtros.ciclo || (filtros.ciclo !== 'todos' && !st.ciclos.some((c) => String(c.id) === String(filtros.ciclo)))) filtros.ciclo = String(ST.cicloAbertoPara(U.today()).id);
    const cic = filtros.ciclo === 'todos' ? null : ST.cicloPorId(filtros.ciclo);
    const busca = U.normaliza(filtros.busca);
    const statusOk = (c) => !filtros.status || (filtros.status === 'CALCULADA' ? ST.comissaoPagavel(c) && c.status !== 'AJUSTADA' : c.status === filtros.status);

    const lista = visiveis
      .filter((c) => (!cic || c.cicloId === cic.id) && (!filtros.vendedor || c.vendedorId === Number(filtros.vendedor)) && statusOk(c) && U.noPeriodo(c.dataFaturamento, filtros))
      .filter((c) => !busca || U.normaliza(`${ST.pedido(c.pedidoId).numero} ${ST.cliente(c.clienteId).nome}`).includes(busca))
      .sort((a, b) => b.dataFaturamento.localeCompare(a.dataFaturamento) || b.id - a.id);
    [...selecionadas].forEach((id) => !lista.some((c) => c.id === id) && selecionadas.delete(id));

    const t = ST.totaisComissao(lista);
    const estornos = ST.parteVisivel(st.estornos).filter((e) => !filtros.vendedor || e.vendedorId === Number(filtros.vendedor));
    const saldoNeg = U.round2(estornos.reduce((s, e) => s + e.valor - ST.compensadoDoEstorno(e.id), 0));
    const porMes = {};
    lista.forEach((c) => {
      const x = (porMes[c.dataFaturamento.slice(0, 7)] = porMes[c.dataFaturamento.slice(0, 7)] || { n: 0, maq: 0, fin: 0, paga: 0 });
      x.n++;
      x.maq += c.baseQtd;
      x.fin += ST.valorFinal(c);
      if (c.status === 'PAGA') x.paga += ST.valorFinal(c);
    });
    const meses = Object.keys(porMes).sort().reverse();

    el.innerHTML = `
      <form class="filtros" id="f-com">
        <label>Ciclo<select name="ciclo">
          <option value="todos" ${filtros.ciclo === 'todos' ? 'selected' : ''}>Todos os ciclos</option>
          ${ciclosComDados.map((c) => `<option value="${c.id}" ${String(c.id) === String(filtros.ciclo) ? 'selected' : ''}>${U.fmtCompetencia(c.comp)} (${U.fmtDate(c.inicio).slice(0, 5)} a ${U.fmtDate(c.fim).slice(0, 5)}) – ${c.status === 'ABERTO' ? 'aberto' : 'fechado'}</option>`).join('')}
        </select></label>
        ${U.camposPeriodo(filtros, visiveis.map((c) => c.dataFaturamento), 'do faturamento')}
        ${proprio ? '' : `<label>Vendedor<select name="vendedor">${U.options(ST.vendedoresParaFiltro(), filtros.vendedor, 'Todos')}</select></label>`}
        <label class="cresce">Cliente ou pedido<input type="search" name="busca" value="${U.esc(filtros.busca)}"></label>
        <label>Status<select name="status">${U.options(Object.entries(ST.STATUS_COMISSAO).map(([value, label]) => ({ value, label })), filtros.status, 'Todos')}</select></label>
        <button type="button" class="btn fantasma pequeno" data-limpar>Limpar</button>
      </form>
      <p class="nota">Use <b>Ciclo</b> para o fechamento (dia 20 ao dia 19) ou <b>Mês / De / Até</b> pela data do faturamento. Ao escolher um mês ou datas, o ciclo passa para “Todos os ciclos”.</p>

      ${cic ? `<div class="faixa-ciclo ${cic.status === 'ABERTO' ? 'aberto' : 'fechado'}">
        <div><b>Ciclo ${U.fmtCompetencia(cic.comp)}</b> · faturamentos de ${U.fmtDate(cic.inicio)} a ${U.fmtDate(cic.fim)} · ${cic.status === 'ABERTO' ? 'ABERTO' : `FECHADO em ${U.fmtDateTime(cic.fechadoEm)} por ${U.esc(ST.nomeUsuario(cic.fechadoPor))}`}</div>
        ${cic.status === 'ABERTO' && ST.pode('comissao.fechar_ciclo') ? '<button class="btn secundario pequeno" id="fechar">Fechar ciclo</button>' : ''}
      </div>` : ''}

      <div class="tiles">
        <div class="tile"><span class="tile-rotulo">Comissões</span><span class="tile-valor">${U.num(lista.length)}</span><span class="tile-sub">calculado ${U.brl(t.calculado)} · ajustes ${U.brl(t.final - t.calculado)}</span></div>
        <div class="tile"><span class="tile-rotulo">Valor final</span><span class="tile-valor">${U.brl(t.final)}</span><span class="tile-sub">com ajustes e estornos</span></div>
        <div class="tile"><span class="tile-rotulo">Já paga</span><span class="tile-valor">${U.brl(t.pago)}</span><span class="tile-sub">pagamento registrado</span></div>
        <div class="tile destaque"><span class="tile-rotulo">Falta pagar</span><span class="tile-valor">${U.brl(t.aPagar)}</span><span class="tile-sub">inclui as pendentes</span></div>
        <div class="tile ${saldoNeg > 0 ? 'alerta-tile' : ''}"><span class="tile-rotulo">Saldo negativo pendente</span><span class="tile-valor">${U.brl(saldoNeg)}</span><span class="tile-sub">estornos a descontar</span></div>
      </div>

      ${meses.length > 1 ? `<div class="cartao"><h3>Por mês do faturamento</h3><div class="rolagem"><table class="tabela compacta resumo-mes"><thead><tr><th>Mês</th><th class="num">Comissões</th><th class="num">Máquinas</th><th class="num">Valor final</th><th class="num">Já pago</th><th class="num">Falta pagar</th><th></th></tr></thead><tbody>
        ${meses.map((k) => `<tr><td><b>${U.fmtCompetencia(k + '-01')}</b></td><td class="num">${U.num(porMes[k].n)}</td><td class="num">${U.num(porMes[k].maq)}</td><td class="num">${U.brl(porMes[k].fin)}</td><td class="num">${U.brl(porMes[k].paga)}</td><td class="num"><b>${U.brl(porMes[k].fin - porMes[k].paga)}</b></td><td><button type="button" class="btn fantasma pequeno" data-mes="${k}">Ver só este mês</button></td></tr>`).join('')}
      </tbody></table></div></div>` : ''}

      ${cic && cic.status === 'FECHADO' && cic.extratos.length ? extratoCiclo(cic) : ''}

      ${gestor ? `<div class="barra-lote">
        <span><b id="n-sel">${selecionadas.size}</b> selecionada(s)</span>
        ${ST.pode('comissao.marcar_paga') ? '<button class="btn primario pequeno" data-acao="pagar">Registrar pagamento</button>' : ''}
        ${ST.pode('comissao.ajustar') ? '<button class="btn fantasma pequeno" data-acao="ajustar-lote">Ajustar em lote</button>' : ''}
        ${ST.pode('comissao.marcar_paga') ? '<button class="btn fantasma pequeno" data-acao="pendente" title="Coloca em espera (com motivo): não pode ser ajustada nem paga até sair de Pendente">Colocar em espera</button><button class="btn fantasma pequeno" data-acao="retirar-pendente" title="Volta ao status anterior">Retirar da espera</button>' : ''}
        <span class="nota">O pagamento é feito pelo Financeiro, fora do sistema: aqui só se registra a data.</span>
      </div>` : ''}

      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela" id="t-com">
        <thead><tr>
          ${gestor ? '<th><input type="checkbox" id="sel-todas" aria-label="Selecionar todas"></th>' : ''}
          <th>Vendedor</th><th>Cliente</th><th>Pedido</th><th>Origem</th><th class="num">Qtd fat.</th><th class="num">Valor fat.</th><th>Regra</th><th class="num">Calculada</th><th class="num">Final</th><th>Faturamento</th><th>Status</th><th>Pagamento</th><th></th>
        </tr></thead>
        <tbody>${lista
          .map((c) => {
            const p = ST.pedido(c.pedidoId);
            return `<tr>
              ${gestor ? `<td><input type="checkbox" data-sel="${c.id}" ${selecionadas.has(c.id) ? 'checked' : ''} aria-label="Selecionar"></td>` : ''}
              <td><b>${U.esc(ST.nomeVendedor(c.vendedorId))}</b><br><small class="mudo">${ST.rotuloPapel(c.papel).toLowerCase()}</small></td>
              <td class="trunca">${U.esc(ST.cliente(c.clienteId).nome)}</td>
              <td>${ST.pedidosVisiveis().includes(p) ? `<a href="#/pedidos/${p.id}">${U.esc(ST.numeroPedido(p))}</a>` : U.esc(ST.numeroPedido(p))}</td>
              <td class="nowrap">${U.esc(ST.rotuloOrigemCurto(c.origem))}</td>
              <td class="num">${c.baseQtd}</td><td class="num">${U.brl(c.baseValor)}</td>
              <td class="nowrap" title="${U.esc(ST.descricaoRegra(c))}">${U.esc(c.regra)} · ${c.tipo === 'PERCENTUAL' ? U.pct(c.paramValor) : U.brl(c.paramValor) + '/máq.'}</td>
              <td class="num">${U.brl(c.valorCalculado)}</td>
              <td class="num"><b>${U.brl(ST.valorFinal(c))}</b>${c.valorAjustado != null ? '<br><small class="mudo">ajustada</small>' : ''}</td>
              <td>${U.fmtDate(c.dataFaturamento)}</td>
              <td>${U.badge(ST.rotuloStatusComissao(c.status), TOM[c.status])}</td>
              <td><small>${c.status === 'PENDENTE' ? `<b>Em espera desde ${U.fmtDate(c.pendenteEm)}</b>: ${U.esc(c.pendenteMotivo || '')}` : c.dataPagamento ? 'Paga em ' + U.fmtDate(c.dataPagamento) : '<span class="mudo">—</span>'}</small></td>
              <td class="acoes-linha">${ST.pode('comissao.ajustar') && ST.comissaoPagavel(c) && ST.cicloPorId(c.cicloId).status === 'ABERTO' ? `<button class="btn fantasma pequeno" data-ajustar="${c.id}">Ajustar</button>` : ''}<button class="btn-icone" data-hist="${c.id}" title="Histórico" aria-label="Histórico">🕘</button></td>
            </tr>`;
          })
          .join('') || `<tr><td colspan="14" class="vazio">Nenhuma comissão nos filtros selecionados. Comissões só existem para pedidos efetivamente faturados (veja a aba “Por pedido”).</td></tr>`}
        </tbody></table></div></div>

      ${estornos.length ? `<div class="cartao"><h3>Estornos por cancelamento após faturamento</h3>
        <p class="nota">Descontados do próximo ciclo do vendedor. Se não houver comissão suficiente, o saldo negativo é transportado automaticamente, sem prazo, até a compensação integral.</p>
        <table class="tabela compacta"><thead><tr><th>Vendedor</th><th>Pedido de origem</th><th>Motivo</th><th>Lançado em</th><th class="num">Valor</th><th class="num">Compensado</th><th class="num">Saldo pendente</th><th>Compensações</th></tr></thead><tbody>
        ${estornos
          .map((e) => {
            const c = ST.porId('comissoes', e.comissaoId);
            const comp = ST.compensadoDoEstorno(e.id);
            const comps = st.compensacoes.filter((x) => x.estornoId === e.id).map((x) => `${U.fmtCompetencia(ST.cicloPorId(x.cicloId).comp)}: ${U.brl(x.valor)}`).join('<br>');
            return `<tr><td>${U.esc(ST.nomeVendedor(e.vendedorId))}</td><td>${U.esc(ST.numeroPedido(ST.pedido(c.pedidoId)))}</td><td>${U.esc(e.motivo)}</td><td>${U.fmtCompetencia(ST.cicloPorId(e.cicloId).comp)}</td><td class="num neg">−${U.brl(e.valor)}</td><td class="num">${U.brl(comp)}</td><td class="num ${e.valor - comp > 0 ? 'negativo' : ''}"><b>${U.brl(e.valor - comp)}</b></td><td><small>${comps || '—'}</small></td></tr>`;
          })
          .join('')}
        </tbody></table></div>` : ''}`;

    ligarFiltros(U.$('#f-com'), ['ciclo', 'vendedor', 'busca', 'status'], (ev, mudouPeriodo) => {
      if (mudouPeriodo && (filtros.de || filtros.ate)) filtros.ciclo = 'todos';
      else if (ev && ev.target && ev.target.name === 'ciclo' && filtros.ciclo !== 'todos') Object.assign(filtros, { mes: '', de: '', ate: '' });
    });
    U.$$('[data-mes]', el).forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.mes;
        Object.assign(filtros, { ciclo: 'todos', mes: k, de: k + '-01', ate: U.fimDoMes(k) });
        V.atualizar();
      })
    );
    const fechar = U.$('#fechar');
    if (fechar)
      fechar.addEventListener('click', () =>
        U.confirmar(
          'Fechar ciclo ' + U.fmtCompetencia(cic.comp),
          `${U.today() <= cic.fim ? `<b>Atenção:</b> o ciclo vai até ${U.fmtDate(cic.fim)}. Faturamentos posteriores ao fechamento entrarão no próximo ciclo.<br><br>` : ''}O fechamento consolida o ciclo por vendedor, desconta estornos pendentes e bloqueia ajustes. Depois disso, só fica permitido registrar o pagamento.`,
          () => {
            ST.fecharCiclo(cic.id);
            U.toast('Ciclo fechado.');
            V.atualizar();
          },
          'Fechar ciclo'
        )
      );
    const atualizarSel = () => {
      const n = U.$('#n-sel');
      if (n) n.textContent = selecionadas.size;
    };
    U.$$('[data-sel]', el).forEach((cb) =>
      cb.addEventListener('change', () => {
        cb.checked ? selecionadas.add(Number(cb.dataset.sel)) : selecionadas.delete(Number(cb.dataset.sel));
        atualizarSel();
      })
    );
    const todas = U.$('#sel-todas');
    if (todas)
      todas.addEventListener('change', () => {
        U.$$('[data-sel]', el).forEach((cb) => {
          cb.checked = todas.checked;
          todas.checked ? selecionadas.add(Number(cb.dataset.sel)) : selecionadas.delete(Number(cb.dataset.sel));
        });
        atualizarSel();
      });
    U.$$('[data-acao]', el).forEach((b) => b.addEventListener('click', () => acaoLote(b.dataset.acao)));
    U.$$('[data-ajustar]', el).forEach((b) => b.addEventListener('click', () => modalAjuste(Number(b.dataset.ajustar))));
    U.$$('[data-hist]', el).forEach((b) => b.addEventListener('click', () => modalHistorico(Number(b.dataset.hist))));
  }

  function extratoCiclo(cic) {
    const vis = new Set(ST.comissoesVisiveis().map((c) => c.vendedorId));
    const linhas = cic.extratos.filter((x) => ST.pode('comissao.ler_todas') || vis.has(x.vendedorId));
    if (!linhas.length) return '';
    return `<div class="cartao"><h3>Fechamento do ciclo por vendedor</h3><table class="tabela compacta"><thead><tr><th>Vendedor</th><th class="num">Comissões do ciclo</th><th class="num">Estornos compensados</th><th class="num">Líquido a pagar</th><th class="num">Saldo negativo transportado</th></tr></thead><tbody>
      ${linhas.map((x) => `<tr><td>${U.esc(ST.nomeVendedor(x.vendedorId))}</td><td class="num">${U.brl(x.total)}</td><td class="num">${x.compensado ? '−' + U.brl(x.compensado) : '—'}</td><td class="num"><b>${U.brl(x.liquido)}</b></td><td class="num ${x.saldoTransportado > 0 ? 'negativo' : ''}">${x.saldoTransportado > 0 ? U.brl(x.saldoTransportado) : '—'}</td></tr>`).join('')}
    </tbody></table></div>`;
  }

  const concluir = (msg, tom) => {
    U.toast(msg, tom);
    selecionadas.clear();
    V.atualizar();
  };
  function acaoLote(acao) {
    const ids = [...selecionadas];
    if (!ids.length) return U.toast('Selecione ao menos uma comissão.', 'aviso');
    if (acao === 'pagar')
      return U.modal(
        `Registrar pagamento (${ids.length} selecionada(s))`,
        `<p>Registre somente após a confirmação do pagamento pelo Financeiro. Comissões pendentes ou já pagas não mudam.</p><label class="campo"><span>Data do pagamento</span><input type="date" name="data" value="${U.today()}"></label>`,
        [
          { rotulo: 'Cancelar', classe: 'secundario' },
          { rotulo: 'Registrar pagamento', onClick: (dlg) => concluir(`${ST.registrarPagamentoComissoes(ids, U.$('[name=data]', dlg).value)} comissão(ões) registradas como pagas.`) },
        ]
      );
    if (acao === 'pendente')
      return U.pedirJustificativa(`Colocar em espera (${ids.length} selecionada(s))`, 'A comissão fica <b>pendente</b>: não pode ser ajustada nem paga até sair da espera. Comissões já pagas não mudam.', (j) => concluir(`${ST.marcarPendente(ids, j)} comissão(ões) colocadas em espera.`, 'aviso'));
    if (acao === 'retirar-pendente')
      return U.pedirJustificativa('Retirar da espera', 'Cada comissão volta ao status que tinha antes. Informe como a pendência foi resolvida.', (j) => concluir(`${ST.retirarPendente(ids, j)} comissão(ões) retiradas da espera.`));
    if (acao === 'ajustar-lote')
      return U.pedirJustificativa(
        `Ajuste em lote (${ids.length} comissões)`,
        'Aumenta ou reduz por vendedor ou cliente (filtre e selecione). Cada comissão recebe um registro de ajuste próprio; o valor original é preservado. Só comissões a pagar, de ciclo aberto, são ajustadas.',
        (j, dlg) => {
          const tipo = U.$('[name=tipo]', dlg).value;
          const n = ST.ajustarComissoesEmLote(ids, tipo, U.$('[name=valor]', dlg).value, j);
          concluir(`${n} comissão(ões) ajustada(s).`);
        },
        `<div class="grade-campos"><label class="campo"><span>Tipo</span><select name="tipo"><option value="pct">Percentual (%)</option><option value="valor">Valor por comissão (R$)</option></select></label><label class="campo"><span>Ajuste (+ aumenta / − reduz)</span><input type="number" step="0.01" name="valor"></label></div>`
      );
  }

  function modalAjuste(id) {
    const c = ST.porId('comissoes', id);
    U.pedirJustificativa(
      'Ajustar comissão',
      `${U.esc(ST.nomeVendedor(c.vendedorId))} · pedido ${U.esc(ST.numeroPedido(ST.pedido(c.pedidoId)))} · calculado <b>${U.brl(c.valorCalculado)}</b> · atual <b>${U.brl(ST.valorFinal(c))}</b>`,
      (j, dlg) => {
        ST.ajustarComissao(id, U.$('[name=novo]', dlg).value, j);
        U.toast('Ajuste registrado. Valor original preservado.');
        V.atualizar();
      },
      `<label class="campo"><span>Novo valor (R$)</span><input type="number" step="0.01" min="0" name="novo" value="${ST.valorFinal(c).toFixed(2)}"></label>`
    );
  }

  function modalHistorico(id) {
    const st = S();
    const c = ST.porId('comissoes', id);
    const ajustes = st.ajustes.filter((a) => a.comissaoId === id);
    const aud = st.auditoria.filter((a) => a.entidade === 'comissao' && a.entidadeId === id);
    U.modal(
      'Histórico da comissão',
      `<dl class="dados">
        <dt>Vendedor</dt><dd>${U.esc(ST.nomeVendedor(c.vendedorId))} (${ST.rotuloPapel(c.papel).toLowerCase()})</dd>
        <dt>Pedido / cliente</dt><dd>${U.esc(ST.numeroPedido(ST.pedido(c.pedidoId)))} – ${U.esc(ST.cliente(c.clienteId).nome)}</dd>
        <dt>Regra</dt><dd>${U.esc(ST.descricaoRegra(c))}</dd>
        <dt>Base</dt><dd>${c.baseQtd} máquina(s) · ${U.brl(c.baseValor)} faturados em ${U.fmtDate(c.dataFaturamento)}</dd>
        <dt>Ciclo</dt><dd>${U.fmtCompetencia(ST.cicloPorId(c.cicloId).comp)}</dd>
        <dt>Calculado</dt><dd>${U.brl(c.valorCalculado)}</dd><dt>Final</dt><dd><b>${U.brl(ST.valorFinal(c))}</b></dd>
        <dt>Situação</dt><dd>${U.esc(ST.rotuloStatusComissao(c.status))}${c.dataPagamento ? ' · paga em ' + U.fmtDate(c.dataPagamento) : ''}</dd>
      </dl>
      <h4>Ajustes</h4>
      ${ajustes.length ? `<table class="tabela compacta"><thead><tr><th>Data</th><th>Usuário</th><th class="num">Anterior</th><th class="num">Novo</th><th class="num">Diferença</th><th>Justificativa</th></tr></thead><tbody>${ajustes.map((a) => `<tr><td>${U.fmtDateTime(a.em)}</td><td>${U.esc(ST.nomeUsuario(a.usuarioId))}${a.automatico ? ' <small>(automático)</small>' : ''}</td><td class="num">${U.brl(a.anterior)}</td><td class="num">${U.brl(a.novo)}</td><td class="num">${U.brl(a.novo - a.anterior)}</td><td>${U.esc(a.justificativa)}</td></tr>`).join('')}</tbody></table>` : '<p class="mudo">Sem ajustes.</p>'}
      <h4>Eventos</h4>
      <ul class="historico">${aud.map((a) => `<li><small class="mudo">${U.fmtDateTime(a.em)} · ${U.esc(ST.nomeUsuario(a.usuarioId))}</small> — ${U.esc(a.operacao)} ${a.antes ? U.esc(a.antes) + ' → ' : ''}${U.esc(a.depois || '')}${a.justificativa ? ` <i>(“${U.esc(a.justificativa)}”)</i>` : ''}</li>`).join('')}</ul>`,
      null,
      { largo: true }
    );
  }
})(window.VDM);
