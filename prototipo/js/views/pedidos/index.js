/* Pedidos: roteamento da aba (lista, novo, detalhe e atalhos de filtro). */
(function (V) {
  'use strict';
  const ST = V.store;
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});
  const { detalhe, filtros, FILTROS_VAZIOS, formNovo, lista } = telaPedidos;

  V.views.pedidos = (el, params) => {
    if (params[0] === 'novo') return formNovo(el);
    const atalhos = { aguardando: { status: 'EM_ABERTO', estoque: 'sem' }, futuro: { status: '', estoque: 'futuro' }, pagamento: { status: 'EM_ABERTO', estoque: 'pagamento' }, recompra: { recompra: 'sim' }, receber: { pagamento: 'saldo' } };
    if (atalhos[params[0]]) {
      Object.assign(filtros, FILTROS_VAZIOS, atalhos[params[0]]);
      location.hash = '#/pedidos';
      return;
    }
    if (params[0]) return detalhe(el, Number(params[0]));
    lista(el);
  };
})(window.VDM);
