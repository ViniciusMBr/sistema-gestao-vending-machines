/* Testes das decisoes de 09/12/2026: vendedores externos com a Nexa como interna, comissao de referencia
   no faturado e importacao de leads (controle separado dos pedidos). */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const { teste, igual, falha, montar, M, comoUsuario, pedidoBase } = V.testes;

  const JUST = 'Justificativa usada nos testes';
  const por = (nome, cat) => ST.vendedorPorNome(nome, cat);

  /** Base de teste com Jordana (5%, interna Nexa) e Regina/Caio (sem comissao, interna Nexa). */
  const cenario = () => {
    montar();
    por('Jordana', 'EXTERNO').internoNexa = true;
    ['Regina', 'Caio'].forEach((nome) => ST.estado().vendedores.push({ id: ST.novoId('vendedor'), nome, categoria: 'EXTERNO', ativo: true, semComissao: true, internoNexa: true }));
    ST.definirRelogio('2026-03-02');
    ST.inserirEstoque([{ modeloId: M('6N'), qtd: 10 }], null, JUST);
  };
  const venda = (externoNome, o) =>
    ST.criarPedido(pedidoBase(Object.assign({ origem: 'INDICACAO_EXTERNA', vendedorInternoId: por('Rodrigo', 'INTERNO').id, vendedorExternoId: por(externoNome, 'EXTERNO').id, itens: [{ modeloId: M('6N'), quantidade: 2, valorTotal: 20000 }], pagamentos: [{ forma: 'PIX', valor: 20000, status: 'PAGO' }] }, o || {})));
  const comissoesDe = (pedido) => ST.estado().comissoes.filter((c) => c.pedidoId === pedido.id).map((c) => `${ST.nomeVendedor(c.vendedorId)}:${c.papel}:${c.valorCalculado}`);

  const executar = () => {
    ST.modoGeracao(false);

    teste('Jordana: vendedora interna sempre Nexa; Jordana recebe 5% e a Nexa nada', () => {
      cenario();
      const nexa = por('Nexa', 'INTERNO').id;
      const p = venda('Jordana'); // o formulario mandou Rodrigo: o store troca por Nexa
      igual([p.vendedorInternoId, ST.regraDoPedido(p)], [nexa, 'B']);
      ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 2 }]);
      igual(comissoesDe(p), ['Jordana:EXTERNO:1000', 'Gustavo:SOCIO:200'], 'Jordana 5% e o sócio 1%; a Nexa nada');
      // vendedor interno comum nao registra venda da Jordana sob outra responsavel
      const u = { id: 99001, nome: 'Rodrigo', perfil: 'VENDEDOR_INTERNO', vendedorId: por('Rodrigo', 'INTERNO').id, ativo: true, extras: {} };
      ST.estado().usuarios.push(u);
      comoUsuario(u.id);
      falha(() => venda('Jordana'), 'Nexa');
      // outro externo continua livre: o interno e quem a pessoa escolher
      comoUsuario(1);
      igual(venda('Marcelo').vendedorInternoId, por('Rodrigo', 'INTERNO').id);
    });

    teste('Regina e Caio: interna Nexa, externo sem comissão; só o sócio recebe (1%)', () => {
      cenario();
      const nexa = por('Nexa', 'INTERNO').id;
      ['Regina', 'Caio'].forEach((nome) => {
        const p = venda(nome);
        igual([p.vendedorInternoId, ST.regraDoPedido(p)], [nexa, 'SEM'], nome);
        ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 2 }]);
        igual(comissoesDe(p), ['Gustavo:SOCIO:200'], `${nome}: só o 1% do sócio (10/12/2026)`);
        igual(ST.comissaoPrevistaPedido(p), [], `${nome}: nenhuma comissão prevista`);
      });
      // editar o pedido para um desses externos leva a Nexa para interna
      const q = venda('Marcelo');
      ST.editarPedido(q.id, { vendedorExternoId: por('Regina', 'EXTERNO').id });
      igual(ST.pedido(q.id).vendedorInternoId, nexa);
      // e o cadastro desses vendedores nao pode ser excluido
      const regina = por('Regina', 'EXTERNO');
      ST.estado().pedidos = ST.estado().pedidos.filter((x) => x.vendedorExternoId !== regina.id);
      falha(() => ST.excluirVendedor(regina.id, JUST), 'regra de comissão');
    });

    teste('Comissão de referência: pedido faturado pela carga histórica mostra o valor sem criar lançamento', () => {
      cenario();
      const p = venda('Marcelo');
      ST.faturarInterno(p.id, [{ itemId: p.itens[0].id, qtd: 2 }], { data: '2026-03-01', legado: true, ignorarEstoque: true, gerarComissao: false });
      igual(ST.estado().comissoes.filter((c) => c.pedidoId === p.id).length, 0, 'sem lançamento');
      igual(ST.comissaoReferenciaPedido(ST.pedido(p.id)).map((x) => `${ST.nomeVendedor(x.vendedorId)}:${x.valor}`), ['Marcelo:1000', 'Rodrigo:100', 'Gustavo:200'], '5% do externo, R$ 50 por máquina e 1% do sócio');
      // pedido faturado de verdade ja tem lancamento: nao ha referencia
      const q = venda('Marcelo');
      ST.faturar(q.id, [{ itemId: q.itens[0].id, qtd: 2 }]);
      igual(ST.comissaoReferenciaPedido(ST.pedido(q.id)), []);
      // cancelamento do faturamento historico tira o valor de referencia
      const fat = ST.estado().faturamentos.find((f) => f.pedidoId === p.id);
      ST.cancelarFaturamento(fat.id, [{ fatItemId: fat.itens[0].id, qtd: 2 }], JUST);
      igual(ST.comissaoReferenciaPedido(ST.pedido(p.id)), []);
    });

    teste('Leads externos: importar a planilha cria só negociações (nenhum pedido, cliente ou reserva)', () => {
      cenario();
      const marcelo = por('Marcelo', 'EXTERNO').id;
      const cab = ['Data de envio', 'Cliente', 'Telefone', 'Estado', 'Modelo', 'Quantidade', 'Valor', 'Vendedor externo', 'Vendedor interno', 'Origem', 'Status', 'Início da negociação', 'Observações'];
      const linhas = [
        ['planilha de leads'],
        cab,
        ['01/03/2026', 'Padaria Aurora', '(11) 98888-0001', 'SP', '6N', '1', '12.000,00', 'Renato', 'Rodrigo', '', 'Em contato', '02/03/2026', 'obs 1'],
        ['', 'Academia Forte', '(41) 97777-0002', '', '8G', 'dois', '', '', '', 'Lead Meta', '', '', ''],
        ['', 'Café Central', '(31) 96666-0003', '', 'XYZ', '', '', '', '', '', '', '', ''], // sem vendedor: usa o padrao (Marcelo)
        ['', '', '(21) 95555-0004', '', '', '', '', '', '', '', '', '', ''],
        ['', 'Mercado Bom Preço', '(62) 94444-0005', '', '', '', '', '', '', '', 'Convertido em venda', '', ''],
        ['', 'Outro nome', '(11) 98888-0001', '', '', '', '', '', '', '', '', '', ''], // mesmo telefone da linha 3
        ['32/13/2026', 'Data ruim', '', '', '', '', '', '', '', '', '', '', ''],
        ['', 'Hotel Litoral', '', '', '', '', '', 'Fulano', '', '', '', '', ''],
      ];
      const an = V.importacaoInterno.analisarLeads(linhas, { externoPadraoId: marcelo });
      // 10/12/2026: "Convertido em venda" entra sem pedido (vincula depois) e data invalida usa a da linha anterior
      igual(an.regs.map((r) => r.status), ['OK', 'OK', 'OK', 'PENDENTE', 'OK', 'IGNORADA', 'OK', 'PENDENTE']);
      igual(an.regs.map((r) => [r.origem, r.externoId ? ST.nomeVendedor(r.externoId) : '']).slice(0, 3), [['VENDEDOR_EXTERNO', 'Renato'], ['LEAD_META', ''], ['VENDEDOR_EXTERNO', 'Marcelo']]);
      igual(an.regs[6].dataEnvio, '2026-03-01', 'data inválida usa a da linha anterior');
      const antes = { pedidos: ST.estado().pedidos.length, clientes: ST.estado().clientes.length, reservas: ST.estado().reservas.length };
      const msg = ST.importarNegociacoes(an.regs, 'leads.xlsx');
      igual(ST.estado().negociacoes.length, 5, msg);
      const conv = ST.estado().negociacoes.find((x) => x.clienteNome === 'Mercado Bom Preço');
      igual([conv.status, conv.pedidoId], ['CONVERTIDO', null]);
      igual([ST.estado().pedidos.length, ST.estado().clientes.length, ST.estado().reservas.length], [antes.pedidos, antes.clientes, antes.reservas], 'nenhum pedido, cliente ou reserva');
      const n = ST.estado().negociacoes[0];
      igual([n.clienteNome, n.telefone, n.status, n.dataEnvio, n.dataInicio, n.valor, ST.codigoModelo(n.modeloId), n.uf], ['Padaria Aurora', '11988880001', 'EM_CONTATO', '2026-03-01', '2026-03-02', 12000, '6N', 'SP']);
      igual(ST.estado().importacoes.map((i) => [i.tipo, i.resumo.OK]), [['LEADS', 5]]);
      // importar de novo: tudo ja existe
      const de_novo = V.importacaoInterno.analisarLeads(linhas, { externoPadraoId: marcelo });
      igual(de_novo.regs.filter((r) => r.status === 'OK').length, 0);
      falha(() => ST.importarNegociacoes(de_novo.regs, 'leads.xlsx'), 'Nenhuma linha');
      // sem coluna Cliente
      falha(() => V.importacaoInterno.analisarLeads([['Nome do contato', 'Valor'], ['x', '1']].map((l) => l.map((c) => (c === 'Nome do contato' ? 'Contato X' : c)))), 'Cliente');
    });

    teste('Leads externos: vendedor externo não importa planilha e linha adulterada é recusada', () => {
      cenario();
      const marcelo = por('Marcelo', 'EXTERNO').id;
      const an = V.importacaoInterno.analisarLeads([['Cliente'], ['Lead Um']], {});
      const ext = { id: 99002, nome: 'Marcelo', perfil: 'VENDEDOR_EXTERNO', vendedorId: marcelo, ativo: true, extras: {} };
      ST.estado().usuarios.push(ext);
      comoUsuario(ext.id);
      falha(() => ST.importarNegociacoes(an.regs, 'x.csv'), 'Sem permissão');
      comoUsuario(1);
      an.regs[0].dados.vendedorExternoId = por('Rodrigo', 'INTERNO').id; // interno passado como externo
      falha(() => ST.importarNegociacoes(an.regs, 'x.csv'), 'externo');
      igual(ST.estado().negociacoes.length, 0);
    });
  };
  V.testes.pronto = V.testes.pronto.then(executar);
})(window.VDM);
