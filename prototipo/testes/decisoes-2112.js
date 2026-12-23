/* Testes das decisoes de 21/12/2026. Abra testes.html no navegador. */
(function (V) {
  'use strict';
  const ST = V.store;
  const U = V.util;
  const { teste, igual, falha, montar, M, comoUsuario, pedidoBase } = V.testes;

  const executar = () => {
    ST.modoGeracao(false);

    teste('Editar pedido: alterar o valor do item antes de faturar; bloqueado após faturado ou abaixo do já pago', () => {
      montar();
      comoUsuario(1);
      ST.definirRelogio('2026-03-02');
      const p = ST.criarPedido(pedidoBase({ itens: [{ modeloId: M('PEÇA'), quantidade: 2, valorTotal: 10000 }], pagamentos: [{ forma: 'PIX', valor: 3000, status: 'PAGO' }] }));
      const itemId = p.itens[0].id;
      // valor invalido
      falha(() => ST.editarPedido(p.id, { valores: { [itemId]: -10 } }), 'inválido');
      // novo total nao pode ficar abaixo do ja lancado em pagamentos (3000)
      falha(() => ST.editarPedido(p.id, { valores: { [itemId]: 2000 } }), 'abaixo do que já foi lançado');
      // alteracao valida: recalcula valorUnitario e o total do pedido
      ST.editarPedido(p.id, { valores: { [itemId]: 9000 } });
      const pAtt = ST.pedido(p.id);
      igual([pAtt.itens[0].valorTotal, pAtt.itens[0].valorUnitario, pAtt.valorTotal], [9000, 4500, 9000]);
      const aud = ST.estado().auditoria.find((a) => a.entidade === 'pedido' && a.entidadeId === p.id && /^valor de /.test(a.campo || ''));
      igual([!!aud, aud && aud.antes, aud && aud.depois], [true, U.brl(10000), U.brl(9000)]);
      // sem mudanca real: nao gera auditoria nova
      const nAud = ST.estado().auditoria.length;
      ST.editarPedido(p.id, { valores: { [itemId]: 9000 } });
      igual(ST.estado().auditoria.length, nAud);
      // fatura o item: valor some bloqueado
      ST.registrarPagamento(p.id, { forma: 'PIX', valor: 6000, status: 'PAGO' });
      ST.faturar(p.id, [{ itemId, qtd: 2 }]);
      falha(() => ST.editarPedido(p.id, { valores: { [itemId]: 5000 } }), 'já foi faturado');
      // pedido cancelado tambem nao aceita
      const q = ST.criarPedido(pedidoBase({ itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 1000 }], pagamentos: [] }));
      ST.cancelarPedido(q.id, 'Cliente desistiu da compra');
      falha(() => ST.editarPedido(q.id, { valores: { [q.itens[0].id]: 2000 } }), 'cancelado');
    });
  };
  V.testes.pronto = V.testes.pronto.then(executar);
})(window.VDM);
