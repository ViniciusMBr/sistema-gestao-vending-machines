/* Relatorios: filtros, utilitarios de montagem, contexto filtrado e registro do catalogo. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { e } = relatoriosInterno;

  // ---------------------------------------------------------------------------
  // Estado da tela (mantido enquanto a pagina estiver aberta)
  // ---------------------------------------------------------------------------
  const F_VAZIOS = { periodo: '12m', mesRef: '', dia: '', de: '', ate: '', vendedor: '', modelo: '', origem: '', uf: '' };
  const f = Object.assign({}, F_VAZIOS);
  const opcoes = { orientacao: 'landscape', novaPagina: true };
  const selecionados = new Set(['resumo', 'pedidos']);
  const LIMITE_AUDITORIA = 1500;

  const ORIG_NEG = ST.ORIGENS_NEGOCIACAO;
  // filtro "Origem da venda" aplicado as negociacoes (que tem origens proprias); Nexa nao tem negociacao
  const ORIGEM_PARA_NEG = { LEAD_META: 'LEAD_META', INDICACAO_EXTERNA: 'VENDEDOR_EXTERNO', PROPRIA: 'OUTRA', NEXA: '—' };
  const SIT_FAT = { CONFIRMADO: 'Confirmado', CANCELADO_PARCIAL: 'Cancelado parcial', CANCELADO: 'Cancelado' };

  /** Meses que podem ser escolhidos em "Mes especifico": os que tem pedidos, faturamentos ou comissoes. */
  const mesesComDados = () => {
    const S = ST.escopoRelatorio().S;
    return U.opcoesMeses([].concat(S.pedidos.map((p) => p.dataPedido), S.faturamentos.map((x) => x.data), S.comissoes.map((c) => c.dataFaturamento), S.invoices.map((i) => i.previsao)));
  };
  const intervalo = () => U.intervaloPeriodo(f);

  // ---------------------------------------------------------------------------
  // Utilitarios de montagem
  // ---------------------------------------------------------------------------
  const soma = (lista, fn) => lista.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
  const nomeCliente = (id) => (ST.cliente(id) || {}).nome || '—';
  const numPedido = (id) => ST.numeroPedido(ST.pedido(id));
  const valorAtivoItem = (i) => (i.valorTotal * (i.quantidade - i.qtdCancelada)) / i.quantidade;
  const data = (iso) => (iso ? U.fmtDate(String(iso).slice(0, 10)) : '—');
  const sinal = (n) => (n > 0 ? '+' + U.num(n) : n < 0 ? '−' + U.num(-n) : '—');
  const { estadosBR: estados, nomeUF } = V;
  const pct = (v, total) => (total > 0 ? U.pct(v / total) : '—');
  const barra = (v, max) => `<span class="rel-barra" aria-hidden="true"><i style="width:${max > 0 ? Math.max(1, Math.round((v / max) * 100)) : 0}%"></i></span>`;

  /**
   * Tabela do relatorio. cols: 'Titulo|#Numerica|...' ('#' = coluna numerica, alinhada a direita).
   * linhas: arrays de celulas ja escapadas. rodape: array de celulas (opcional).
   */
  const tabela = (cols, linhas, rodape) => {
    const cs = cols.split('|').map((c) => ({ num: c.startsWith('#'), t: c.replace(/^#/, '') }));
    if (!linhas.length) return '<p class="rel-vazio">Nenhum registro para os filtros selecionados.</p>';
    const td = (v, i) => `<td${cs[i] && cs[i].num ? ' class="num"' : ''}>${v == null ? '' : v}</td>`;
    return `<table class="rel-tabela">
      <thead><tr>${cs.map((c) => `<th${c.num ? ' class="num"' : ''}>${e(c.t)}</th>`).join('')}</tr></thead>
      <tbody>${linhas.map((l) => `<tr>${l.map(td).join('')}</tr>`).join('')}</tbody>
      ${rodape ? `<tfoot><tr>${rodape.map(td).join('')}</tr></tfoot>` : ''}
    </table>`;
  };
  /** Quadro de indicadores (rotulo, valor, detalhe). */
  const indicadores = (lista) =>
    `<div class="rel-kpis">${lista.map(([r, v, d]) => `<div class="rel-kpi"><span>${e(r)}</span><b>${v}</b>${d ? `<small>${e(d)}</small>` : ''}</div>`).join('')}</div>`;

  // ---------------------------------------------------------------------------
  // Contexto com os filtros aplicados
  // ---------------------------------------------------------------------------
  const contexto = () => {
    // vendedor so recebe os proprios dados (o escopo vem do store, que valida a permissao)
    const escopo = ST.escopoRelatorio();
    const S = escopo.S;
    const [de, ate] = intervalo();
    const dentro = (d) => !!d && String(d).slice(0, 10) >= de && String(d).slice(0, 10) <= ate;
    const modeloSel = f.modelo ? Number(f.modelo) : null;
    const vendSel = escopo.restrito ? escopo.vendedorId : f.vendedor ? Number(f.vendedor) : null;
    const itemOk = (i) => !modeloSel || i.modeloId === modeloSel;
    const ufCliente = (clienteId) => (ST.cliente(clienteId) || {}).uf || '';
    const pedidos = S.pedidos.filter(
      (p) =>
        (!vendSel || p.vendedorInternoId === vendSel || p.vendedorExternoId === vendSel) &&
        (!f.origem || p.origem === f.origem) &&
        (!f.uf || ufCliente(p.clienteId) === f.uf) &&
        (!modeloSel || p.itens.some(itemOk))
    );
    const idsPed = new Set(pedidos.map((p) => p.id));
    const doPeriodo = pedidos.filter((p) => dentro(p.dataPedido)).sort((a, b) => a.dataPedido.localeCompare(b.dataPedido) || a.id - b.id);
    const ativos = doPeriodo.filter((p) => p.status !== 'CANCELADO');
    const fatItens = S.faturamentos
      .filter((x) => idsPed.has(x.pedidoId) && dentro(x.data))
      .flatMap((fat) => fat.itens.filter(itemOk).map((fi) => ({ fat, fi, p: ST.pedido(fat.pedidoId) })));
    const comissoes = S.comissoes.filter(
      (c) =>
        (!vendSel || c.vendedorId === vendSel) &&
        (!f.origem || c.origem === f.origem) &&
        (!f.uf || ufCliente(c.clienteId) === f.uf) &&
        (!modeloSel || (ST.pedido(c.pedidoId) || { itens: [] }).itens.some(itemOk))
    );
    const negociacoes = S.negociacoes.filter(
      (n) =>
        (!vendSel || n.vendedorInternoId === vendSel || n.vendedorExternoId === vendSel) &&
        (!modeloSel || n.modeloId === modeloSel) &&
        (!f.uf || (n.uf || U.ufDoDDD(n.telefone)) === f.uf)
    );
    return { S, restrito: escopo.restrito, de, ate, dentro, modeloSel, vendSel, itemOk, ufCliente, pedidos, idsPed, doPeriodo, ativos, fatItens, comissoes, negociacoes };
  };
  const maqItens = (p, c) => soma(p.itens.filter(c.itemOk), (i) => i.quantidade - i.qtdCancelada);
  const valorItens = (p, c) => soma(p.itens.filter(c.itemOk), valorAtivoItem);
  const pagoPedido = (p) => soma(p.pagamentos.filter((g) => g.status === 'PAGO'), (g) => g.valor);

  // ---------------------------------------------------------------------------
  // Catalogo de relatorios
  // ---------------------------------------------------------------------------
  const R = [];
  const def = (grupo, id, titulo, desc, escopo, gerar) => R.push({ grupo, id, titulo, desc, escopo, gerar });
  /** Relatorios que o usuario atual pode gerar (ST.PERM_RELATORIO). */
  const disponiveis = () => R.filter((r) => ST.relatorioPermitido(r.id));

  Object.assign(relatoriosInterno, { disponiveis, F_VAZIOS, f, opcoes, selecionados, LIMITE_AUDITORIA, ORIG_NEG, ORIGEM_PARA_NEG, SIT_FAT, mesesComDados, intervalo, soma, nomeCliente, numPedido, valorAtivoItem, data, sinal, estados, nomeUF, pct, barra, tabela, indicadores, contexto, maqItens, valorItens, pagoPedido, R, def });
})(window.VDM);
