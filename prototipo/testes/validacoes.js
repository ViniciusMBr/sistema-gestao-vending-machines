/* Testes das validacoes do store: entradas invalidas, registros inexistentes e permissoes. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const { teste, igual, falha, montar, M, comoUsuario, pedidoBase } = V.testes;

  const HOJE = '2026-03-02';
  const JUST = 'Justificativa usada nos testes';

  /** Base nova com estoque no CD e um pedido pago de 4 maquinas. */
  const cenario = () => {
    montar();
    ST.inserirEstoque([{ modeloId: M('6N'), qtd: 10 }], null, JUST);
    const pedido = ST.criarPedido(pedidoBase({ itens: [{ modeloId: M('6N'), quantidade: 4, valorTotal: 4000 }] }));
    return { pedido, item: pedido.itens[0] };
  };
  const atual = (pedido) => ST.pedido(pedido.id); // um erro desfaz a transacao e recria os objetos

  const executar = () => {
    ST.modoGeracao(false); // com transacao de verdade: o erro precisa desfazer tudo
    ST.definirRelogio(HOJE);

    teste('Faturamento: linhas repetidas do mesmo item são recusadas (não fatura além do pedido)', () => {
      const { pedido, item } = cenario();
      falha(() => ST.faturar(pedido.id, [{ itemId: item.id, qtd: 3 }, { itemId: item.id, qtd: 3 }]), 'repetido');
      igual([atual(pedido).itens[0].qtdFaturada, ST.saldoModelo(M('6N')).disp], [0, 10]);
    });

    teste('Faturamento: pedido, item e data inválidos são recusados', () => {
      const { pedido, item } = cenario();
      falha(() => ST.faturar(999, [{ itemId: item.id, qtd: 1 }]), 'Pedido não encontrado');
      falha(() => ST.faturar(pedido.id, [{ itemId: 999, qtd: 1 }]), 'não pertence');
      falha(() => ST.faturar(pedido.id, [{ itemId: item.id, qtd: 1 }], { data: '2026-02-31' }), 'Data do faturamento inválida');
    });

    teste('Cancelamento de faturamento: quantidade fracionada ou item de outro faturamento são recusados', () => {
      const { pedido, item } = cenario();
      const fat = ST.faturar(pedido.id, [{ itemId: item.id, qtd: 2 }]);
      falha(() => ST.cancelarFaturamento(fat.id, [{ fatItemId: fat.itens[0].id, qtd: 1.5 }], JUST), 'inteira');
      falha(() => ST.cancelarFaturamento(fat.id, [{ fatItemId: 999, qtd: 1 }], JUST), 'não pertence');
      falha(() => ST.cancelarFaturamento(999, [{ fatItemId: 1, qtd: 1 }], JUST), 'não encontrado');
      falha(() => ST.cancelarFaturamento(fat.id, [{ fatItemId: fat.itens[0].id, qtd: 1 }], '              '), 'Motivo obrigatório');
      igual(ST.saldoModelo(M('6N')).disp, 8);
    });

    teste('Pedido já cancelado não é cancelado de novo (sem registro duplicado)', () => {
      const { pedido } = cenario();
      ST.cancelarPedido(pedido.id, JUST);
      falha(() => ST.cancelarPedido(pedido.id, JUST), 'já está cancelado');
      igual(ST.estado().cancelamentos.filter((c) => c.pedidoId === pedido.id).length, 1);
    });

    teste('Edição do pedido só altera os campos permitidos', () => {
      const { pedido } = cenario();
      falha(() => ST.editarPedido(pedido.id, { status: 'FATURADO' }), 'não pode ser alterado');
      falha(() => ST.editarPedido(pedido.id, { valorTotal: 1 }), 'não pode ser alterado');
      falha(() => ST.editarPedido(pedido.id, { vendedorInternoId: 4 }), 'como interno'); // 4 e um externo
      falha(() => ST.editarPedido(999, { processo: 'x' }), 'Pedido não encontrado');
      ST.editarPedido(pedido.id, { processo: 'VDM 9/26' });
      igual([atual(pedido).processo, atual(pedido).status, atual(pedido).valorTotal], ['VDM 9/26', 'EM_ABERTO', 4000]);
    });

    teste('Invoice: registro inexistente, item estranho e datas inválidas são recusados', () => {
      cenario();
      const dados = { identificacao: 'INV-V', itens: [{ modeloId: M('6N'), prevista: 2 }] };
      falha(() => ST.criarInvoice({ ...dados, previsao: '2026-13-01' }), 'Previsão de chegada inválida');
      const inv = ST.criarInvoice(dados);
      falha(() => ST.marcarEmTransito(999), 'Invoice não encontrada');
      falha(() => ST.encerrarInvoice(999, JUST), 'Invoice não encontrada');
      falha(() => ST.confirmarRecebimento(inv.id, [{ itemId: 999, qtd: 1 }]), 'não pertence');
      falha(() => ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 1 }], 'ontem'), 'Data do recebimento inválida');
      falha(() => ST.inserirEstoque([{ modeloId: M('6N'), qtd: 1 }], '2026-02-30', JUST), 'Data da entrada inválida');
    });

    teste('Saldos refletem na hora cada movimentação e o desfazer de um erro', () => {
      cenario();
      const antes = ST.saldoModelo(M('6N')).disp;
      ST.inserirEstoque([{ modeloId: M('6N'), qtd: 5 }], null, JUST);
      igual(ST.saldoModelo(M('6N')).disp, antes + 5);
      falha(() => ST.tx(() => {
        ST.inserirEstoque([{ modeloId: M('6N'), qtd: 7 }], null, JUST);
        igual(ST.saldoModelo(M('6N')).disp, antes + 12);
        throw new Error('desfazer');
      }), 'desfazer');
      igual(ST.saldoModelo(M('6N')).disp, antes + 5);
    });

    teste('Comissão: ajuste com valor vazio é recusado (não zera a comissão)', () => {
      const { pedido, item } = cenario();
      ST.faturar(pedido.id, [{ itemId: item.id, qtd: 4 }]);
      const c = ST.estado().comissoes[0];
      falha(() => ST.ajustarComissao(c.id, '', JUST), 'Valor inválido');
      igual(ST.porId('comissoes', c.id).valorAjustado, null);
    });

    teste('Comissão: ajuste em lote aplica a cada comissão a pagar e exige permissão', () => {
      const { pedido, item } = cenario();
      ST.faturar(pedido.id, [{ itemId: item.id, qtd: 4 }]); // externo 200,00 e interno 200,00
      const ids = ST.estado().comissoes.map((c) => c.id);
      comoUsuario(3);
      falha(() => ST.ajustarComissoesEmLote(ids, 'pct', 10, JUST), 'Sem permissão');
      comoUsuario(1);
      falha(() => ST.ajustarComissoesEmLote(ids, 'pct', 0, JUST), 'valor do ajuste');
      igual(ST.ajustarComissoesEmLote(ids, 'pct', 10, JUST), 3); // externo, interno e o 1% do sócio (10/12/2026)
      igual(ST.estado().comissoes.map((c) => ST.valorFinal(c)), [220, 220, 44]);
      igual(ST.estado().comissoes.map((c) => c.valorCalculado), [200, 200, 40]);
    });

    teste('Cadastros: lista, categoria, apelido e nome inválidos são recusados', () => {
      montar();
      falha(() => ST.alternarAtivo('usuarios', 1), 'Cadastro inválido');
      falha(() => ST.alternarAtivo('vendedores', 999), 'não encontrado');
      falha(() => ST.criarVendedor({ nome: '   ', categoria: 'INTERNO' }), 'Informe o nome');
      falha(() => ST.criarVendedor({ nome: 'Novo', categoria: 'OUTRA' }), 'interno ou externo');
      falha(() => ST.adicionarAlias(M('6N'), '  '), 'Informe o apelido');
      falha(() => ST.criarModelo({ codigo: '  ' }), 'Informe o código');
    });

    teste('Negociações visíveis: vendedor só vê as próprias', () => {
      montar();
      ST.criarNegociacao({ origem: 'LEAD_META', clienteNome: 'Minha', vendedorInternoId: 1 });
      ST.criarNegociacao({ origem: 'LEAD_META', clienteNome: 'De outro', vendedorInternoId: 2 });
      igual(ST.negociacoesVisiveis().length, 2);
      comoUsuario(3); // Rodrigo, vendedor 1
      igual(ST.negociacoesVisiveis().map((n) => n.clienteNome), ['Minha']);
    });

    teste('Importação: registrar histórico e apelido exige a permissão de importar', () => {
      montar();
      comoUsuario(3);
      falha(() => ST.registrarImportacao({ tipo: 'INVOICE', arquivo: 'a.csv', resumo: {}, mensagem: 'ok' }), 'Sem permissão');
      falha(() => ST.adicionarApelidoImportado(M('6N'), '6 N'), 'Sem permissão');
      comoUsuario(1);
      ST.adicionarApelidoImportado(M('6N'), 'MAQ 6N');
      igual(ST.modeloPorTexto('maq 6n').codigo, '6N');
      ST.registrarImportacao({ tipo: 'INVOICE', arquivo: 'a.csv', resumo: { OK: 1 }, mensagem: 'ok' });
      igual(ST.estado().importacoes.length, 1);
    });

    teste('Datas da planilha: data que não existe no calendário não é aceita', () => {
      igual(U.parseDataFlex('29/02/2028'), '2028-02-29');
      igual(U.parseDataFlex('31/02/2026'), null);
      igual(U.parseDataFlex('2026-13-01'), null);
    });

    ST.definirRelogio(null);
  };

  V.testes.pronto = V.testes.pronto.then(executar);
})(window.VDM);
