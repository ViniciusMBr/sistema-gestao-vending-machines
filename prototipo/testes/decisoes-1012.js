/* Testes das decisoes de 10/12/2026: planilha de leads do Marcelo, importacao de vendas sem empresa ou sem
   numero do pedido, e vinculo de pedido em lead convertido sem pedido. (Relatorios para vendedores: regras.js.) */
(function (V) {
  'use strict';
  const ST = V.store;
  const { teste, igual, falha, montar, M, comoUsuario, pedidoBase } = V.testes;

  const JUST = 'Justificativa usada nos testes';
  const por = (nome, cat) => ST.vendedorPorNome(nome, cat);

  const executar = () => {
    ST.modoGeracao(false);

    teste('Leads: formato da planilha do Marcelo (data “Clientes enviados dia:”, Vendedor = interno, status próprios)', () => {
      montar();
      ST.definirRelogio('2026-12-09');
      const marcelo = por('Marcelo', 'EXTERNO').id;
      // 46328 = 02/11/2026 (serial do Excel)
      const linhas = [
        ['Clientes enviados dia:', 'Cliente', 'Telefone', 'Whatsapp ou Conversas', 'Status', 'Vendedor', 'Observação'],
        ['46328', 'Lead Aurora RS', '54 9000-0001', 'Conversas', 'Negociando', 'Luana', 'quer 2 máquinas'],
        ['', '', '', '', '', '', 'continuação da conversa'],
        ['46329', 'Lead Beta', '79 9000-0002', 'Conversas', 'Venda Cancelada', 'Helena', 'cancelou'],
        ['46329', 'Lead Beta - Contato duplicado', '79 9000-0002', '', '', '', ''],
        ['', 'Lead Gama', '11 90000-0003', 'Whatsapp', 'Não responde', 'Rodrigo', ''],
        ['V22', 'Lead Delta', '41 9000-0004', 'Conversas', 'Tentando contato', 'Sem nome', ''],
        ['46330', 'Lead Épsilon', '47 9000-0005', 'Conversas', 'Venda Realizada', 'Rodrigo', 'coletada'],
        ['46331', 'Lead Zeta', '21 90000-0006', 'Conversas', 'Cliente interessado', 'Rodrigo', 'proposta'],
        ['46333', 'Lead Zeta', '21 90000-0006', 'Conversas', 'Venda Realizada', 'Rodrigo', 'fechou'],
        ['46334', 'Lead Eta', '61 9000-0007', 'Conversas', 'Comprou com o concorrente', 'Fulano de Tal', ''],
      ];
      const an = V.importacaoInterno.analisarLeads(linhas, { externoPadraoId: marcelo });
      igual(an.regs.map((r) => r.status), ['OK', 'IGNORADA', 'OK', 'IGNORADA', 'OK', 'OK', 'OK', 'OK', 'IGNORADA', 'PENDENTE']);
      igual(an.regs.map((r) => r.statusNeg), ['EM_NEGOCIACAO', null, 'PERDIDO', 'NOVO_LEAD', 'AGUARDANDO_RETORNO', 'EM_CONTATO', 'CONVERTIDO', 'CONVERTIDO', 'CONVERTIDO', 'PERDIDO']);
      const nomeInt = (r) => (r.internoId ? ST.nomeVendedor(r.internoId) : '');
      igual([0, 2, 4, 5, 6].map((i) => nomeInt(an.regs[i])), ['Luana', 'Helena', 'Rodrigo', '', 'Rodrigo'], 'coluna Vendedor = vendedor interno');
      igual(an.regs.filter((r) => r.status === 'OK').map((r) => [r.origem, ST.nomeVendedor(r.externoId)])[0], ['VENDEDOR_EXTERNO', 'Marcelo']);
      // datas: serial do Excel, vazia e invalida herdam a da linha anterior
      igual([an.regs[0].dataEnvio, an.regs[4].dataEnvio, an.regs[5].dataEnvio], ['2026-11-02', '2026-11-03', '2026-11-03']);
      // continuacao juntada ao lead de cima; canal e status original na observacao
      const obs0 = an.regs[0].dados.obs;
      ['quer 2 máquinas', 'Canal: Conversas', 'Status na planilha: Negociando', 'continuação da conversa'].forEach((t) => {
        if (!obs0.includes(t)) throw new Error(`observação sem “${t}”: ${obs0}`);
      });
      // repeticao com status mais recente atualiza o lead de cima
      igual(an.regs[7].dados.status, 'CONVERTIDO', 'status da linha mais recente prevalece');
      if (!an.regs[7].dados.obs.includes('fechou')) throw new Error('observação da linha repetida não foi juntada');
      if (!an.regs[9].msg.some((m) => m.includes('Fulano de Tal'))) throw new Error('vendedor desconhecido não ficou pendente');
      const msg = ST.importarNegociacoes(an.regs, 'Leads externos.xlsx');
      const ns = ST.estado().negociacoes;
      igual(ns.length, 6, msg);
      igual(ns.filter((n) => n.status === 'CONVERTIDO').map((n) => [n.clienteNome, n.pedidoId]), [['Lead Épsilon', null], ['Lead Zeta', null]]);
      igual(ST.estado().pedidos.length, 0, 'nenhum pedido criado');
    });

    teste('Leads: lead importado como convertido sem pedido pode ser vinculado a um pedido uma única vez', () => {
      montar();
      ST.definirRelogio('2026-03-02');
      ST.inserirEstoque([{ modeloId: M('6N'), qtd: 5 }], null, JUST);
      const an = V.importacaoInterno.analisarLeads([['Cliente', 'Status', 'Vendedor'], ['Cliente Convertido', 'Venda Realizada', 'Rodrigo']], {});
      ST.importarNegociacoes(an.regs, 'x.xlsx');
      const n = ST.estado().negociacoes[0];
      igual([n.status, n.pedidoId], ['CONVERTIDO', null]);
      const p = ST.criarPedido(pedidoBase({ origem: 'PROPRIA', vendedorExternoId: null, vendedorInternoId: por('Rodrigo', 'INTERNO').id, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 10000 }] }));
      ST.converterNegociacao(n.id, p.id);
      igual([n.status, n.pedidoId, p.negociacaoId], ['CONVERTIDO', p.id, n.id]);
      falha(() => ST.converterNegociacao(n.id, p.id), 'já convertida');
      // cadastro manual nunca nasce convertido
      const m = ST.criarNegociacao({ origem: 'OUTRA', clienteNome: 'Manual', status: 'CONVERTIDO' });
      igual(m.status, 'NOVO_LEAD');
    });

    teste('Importação de vendas: carga histórica sem empresa ou sem nº entra em branco e é completada depois; pedido novo continua exigindo', () => {
      montar();
      ST.definirRelogio('2026-03-02');
      const ex = V.importacao.exemploVendas();
      const cab = ex[0].map((c) => c.trim());
      const col = (nome) => cab.indexOf(nome);
      const l1 = ex[1].slice();
      const l2 = ex[1].slice();
      l1[col('Empresa vendedora')] = '';
      l1[col('Nº do Pedido')] = '';
      l1[col('Cliente')] = 'Cliente Sem Número A';
      l2[col('Empresa vendedora')] = '';
      l2[col('Nº do Pedido')] = '';
      l2[col('Cliente')] = 'Cliente Sem Número B';
      l2[col('CNPJ / CPF')] = '22.222.222/0001-22';
      const linhas = [ex[0], l1, l2];
      // as duas linhas sem numero entram em branco e NAO se juntam (antes: "mesmo nº com clientes diferentes")
      const a1 = V.importacao.analisarVendas(linhas);
      igual(a1.regs.map((r) => [r.status, r.numero, r.empresaId]), [['OK', '', null], ['OK', '', null]]);
      if (a1.regs.some((r) => r.msg.some((m) => m.includes('clientes diferentes')))) throw new Error('linhas sem número agrupadas como um pedido');
      V.importacao.aplicarVendas(a1);
      const ps = ST.estado().pedidos;
      igual(ps.map((p) => [p.numero, p.empresaId, ST.pedidoIncompleto(p)]), [['', null, true], ['', null, true]]);
      igual(ST.numeroPedido(ps[0]), `Sem nº (#${ps[0].id})`);
      if (!ps[0].observacoes.includes('em branco na planilha')) throw new Error('observação sem o registro: ' + ps[0].observacoes);
      // reimportar: reconhecidos (cliente, data e total)
      igual(V.importacao.analisarVendas(linhas).regs.map((r) => r.status), ['IGNORADA', 'IGNORADA']);
      // completar a mao: so o que esta em branco, com unicidade (empresa, numero) e auditoria
      const vtr = ST.estado().empresas.find((e) => e.nome === 'VTR SP');
      const orb = ST.estado().empresas.find((e) => e.nome === 'ORB');
      ST.completarPedido(ps[0].id, { empresaId: vtr.id, numero: '19990' });
      igual([ps[0].empresaId, ps[0].numero, ST.pedidoIncompleto(ps[0])], [vtr.id, '19990', false]);
      falha(() => ST.completarPedido(ps[0].id, { empresaId: orb.id }), 'já está preenchida');
      falha(() => ST.completarPedido(ps[0].id, { numero: '1' }), 'já está preenchido');
      ST.completarPedido(ps[1].id, { empresaId: vtr.id });
      falha(() => ST.completarPedido(ps[1].id, { numero: '19990' }), 'Já existe o pedido 19990');
      ST.completarPedido(ps[1].id, { numero: '19991' });
      igual(ST.estado().auditoria.filter((a) => a.operacao === 'COMPLETAR_DADOS').length, 4);
      // depois de completado, reimportar continua reconhecendo os pedidos
      igual(V.importacao.analisarVendas(linhas).regs.map((r) => r.status), ['IGNORADA', 'IGNORADA']);
      // pedido novo pela tela continua exigindo empresa e numero
      falha(() => ST.criarPedido(pedidoBase({ empresaId: null, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1000 }] })), 'empresa vendedora');
      falha(() => ST.criarPedido(pedidoBase({ numero: '', historico: true, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1000 }] })), 'número do pedido');
    });

    teste('Endereços: pedido novo exige o endereço do cliente; coleta adicional opcional; todos os perfis editam os pedidos que veem', () => {
      montar();
      ST.definirRelogio('2026-03-02');
      const item = () => [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 1000 }];
      falha(() => ST.criarPedido(pedidoBase({ enderecos: [], itens: item() })), 'pelo menos um endereço');
      falha(() => ST.criarPedido(pedidoBase({ enderecos: ['', 'Galpão B, Rua 2, 50 – Serra/ES'], itens: item() })), 'endereço do cliente');
      falha(() => ST.criarPedido(pedidoBase({ enderecos: ['Rua X'], itens: item() })), 'muito curto');
      falha(() => ST.criarPedido(pedidoBase({ enderecos: ['Rua A, 10 – Centro – Serra/ES', 'rua a, 10 – centro – serra/es'], itens: item() })), 'repetidos');
      const p = ST.criarPedido(pedidoBase({ clienteNome: 'Cliente Endereço', enderecos: ['Rua A, 10 – Centro – Serra/ES', '  Galpão B,  Rua 2, 50 – Serra/ES ', ''], itens: item() }));
      igual(ST.enderecosPedido(p).map((e) => [e.tipo, e.texto]), [['CLIENTE', 'Rua A, 10 – Centro – Serra/ES'], ['COLETA', 'Galpão B, Rua 2, 50 – Serra/ES']]);
      igual([ST.rotuloEndereco(null, 0), ST.rotuloEndereco(null, 1)], ['Endereço do cliente', 'Endereço de coleta 2']);
      const cli = ST.cliente(p.clienteId);
      igual([cli.endereco, cli.enderecos.length], ['Rua A, 10 – Centro – Serra/ES', 2]);
      // vendedor externo do pedido (perfil sem edicao de pedido) tambem informa enderecos
      const S = ST.estado();
      const ext = { id: ST.novoId('usuario'), nome: 'Externo', perfil: 'VENDEDOR_EXTERNO', vendedorId: 4, ativo: true, extras: {} };
      const outroExt = { id: ST.novoId('usuario'), nome: 'Outro externo', perfil: 'VENDEDOR_EXTERNO', vendedorId: 999, ativo: true, extras: {} };
      S.usuarios.push(ext, outroExt);
      comoUsuario(ext.id);
      ST.salvarEnderecos(p.id, ['Rua A, 10 – Centro – Serra/ES', 'Galpão C, Rod. BR-101, km 5 – Serra/ES', 'Depósito D, Av. Norte, 900 – Vitória/ES']);
      igual(ST.enderecosPedido(ST.pedido(p.id)).length, 3);
      falha(() => ST.salvarEnderecos(p.id, ['']), 'endereço do cliente');
      comoUsuario(outroExt.id);
      falha(() => ST.salvarEnderecos(p.id, ['Rua Z, 1 – Centro – Serra/ES']), 'Sem permissão');
      // vendedor interno responsavel retira um endereco de coleta
      comoUsuario(3);
      ST.salvarEnderecos(p.id, ['Rua A, 10 – Centro – Serra/ES', 'Depósito D, Av. Norte, 900 – Vitória/ES']);
      igual(ST.enderecosPedido(ST.pedido(p.id)).map((e) => e.texto), ['Rua A, 10 – Centro – Serra/ES', 'Depósito D, Av. Norte, 900 – Vitória/ES']);
      comoUsuario(1);
      const aud = ST.estado().auditoria.filter((a) => a.entidade === 'pedido' && a.entidadeId === p.id && /endereço/.test(a.campo || ''));
      igual(aud.length, 4, 'externo: troca da coleta 2 e inclusão da coleta 3; interno: troca da coleta 2 e retirada da coleta 3');
      // sem alteracao: nada na auditoria
      ST.salvarEnderecos(p.id, ['Rua A, 10 – Centro – Serra/ES', 'Depósito D, Av. Norte, 900 – Vitória/ES']);
      igual(ST.estado().auditoria.filter((a) => a.entidade === 'pedido' && a.entidadeId === p.id && /endereço/.test(a.campo || '')).length, 4);
      // carga historica: endereco da planilha; linhas do mesmo pedido com enderecos diferentes viram coleta; vazio fica "sem endereço"
      const ex = V.importacao.exemploVendas();
      const cab = ex[0].map((c) => c.trim());
      const col = (nome) => cab.indexOf(nome);
      const l1 = ex[1].slice(), l2 = ex[1].slice(), l3 = ex[1].slice();
      [l1, l2].forEach((l) => { l[col('Nº do Pedido')] = '77001'; l[col('Cliente')] = 'Cliente Import'; });
      l1[col('Endereço')] = 'Rua Um, 1 – Centro – Linhares/ES';
      l2[col('Endereço')] = 'Galpão Dois, 2 – Linhares/ES';
      l2[col('Modelo')] = '8G'; // outra maquina do mesmo pedido (senao e duplicata da linha 1)
      l3[col('Nº do Pedido')] = '77002'; l3[col('Cliente')] = 'Cliente Sem Endereço'; l3[col('CNPJ / CPF')] = '33.333.333/0001-33'; l3[col('Endereço')] = '';
      const an = V.importacao.analisarVendas([ex[0], l1, l2, l3]);
      igual(an.regs.map((r) => r.status), ['OK', 'OK', 'OK'], JSON.stringify(an.regs.map((r) => r.msg)));
      V.importacao.aplicarVendas(an);
      const pi = ST.estado().pedidos.find((x) => x.numero === '77001');
      const ps = ST.estado().pedidos.find((x) => x.numero === '77002');
      // 18/12/2026: cada linha e um pedido (mesmo nº repetido): cada um com o seu endereco
      igual(ST.estado().pedidos.filter((x) => x.numero === '77001').map((x) => ST.enderecosPedido(x).map((e) => e.texto).join()), ['Rua Um, 1 – Centro – Linhares/ES', 'Galpão Dois, 2 – Linhares/ES']);
      igual([ST.pedidoSemEndereco(ps), ST.pedidoSemEndereco(pi)], [true, false]);
      ST.salvarEnderecos(ps.id, ['Av. Central, 500 – Colatina/ES']);
      igual(ST.pedidoSemEndereco(ps), false);
      // pedido cancelado nao muda
      ST.cancelarPedido(p.id, 'Cliente desistiu da compra');
      falha(() => ST.salvarEnderecos(p.id, ['Rua Nova, 2 – Centro – Serra/ES']), 'cancelado');
    });

    teste('Sócio (10/12/2026): Gustavo recebe 1% de toda venda, somado às demais; na venda dele como externo (interna Nexa) ninguém recebe', () => {
      montar();
      comoUsuario(1);
      ST.definirRelogio('2026-03-02');
      ST.modelo(M('PEÇA')).geraComissao = true; // "maquina" sem controle de estoque
      const gustavo = por('Gustavo', 'EXTERNO').id;
      const nexa = por('Nexa', 'INTERNO').id;
      const venda = (o) => ST.criarPedido(pedidoBase(Object.assign({ itens: [{ modeloId: M('PEÇA'), quantidade: 2, valorTotal: 10000 }], pagamentos: [{ forma: 'PIX', valor: 10000, status: 'PAGO' }] }, o)));
      const doPedido = (p) => ST.estado().comissoes.filter((c) => c.pedidoId === p.id).map((c) => `${ST.nomeVendedor(c.vendedorId)}:${c.papel}:${ST.valorFinal(c)}`);
      // Lead Meta: interno 1% + socio 1%
      const lead = venda({ origem: 'LEAD_META', vendedorExternoId: null });
      igual(ST.comissaoPrevistaPedido(lead).map((x) => `${ST.nomeVendedor(x.vendedorId)}:${x.valor}`), ['Rodrigo:100', 'Gustavo:100'], 'previsão');
      const fat = ST.faturar(lead.id, [{ itemId: lead.itens[0].id, qtd: 2 }]);
      igual(doPedido(lead), ['Rodrigo:INTERNO:100', 'Gustavo:SOCIO:100']);
      // indicacao de outro externo: 5% + R$ 50/maq + 1% do socio
      const ind = venda({ origem: 'INDICACAO_EXTERNA', vendedorExternoId: 4 });
      ST.faturar(ind.id, [{ itemId: ind.itens[0].id, qtd: 2 }]);
      igual(doPedido(ind), ['Marcelo:EXTERNO:500', 'Rodrigo:INTERNO:100', 'Gustavo:SOCIO:100']);
      // venda do Gustavo como externo: a interna vira Nexa e ninguem recebe, nem ele
      const dele = venda({ origem: 'INDICACAO_EXTERNA', vendedorExternoId: gustavo });
      igual([dele.vendedorInternoId, ST.regraDoPedido(dele), ST.vendaDoSocio(dele)], [nexa, 'SEM', true]);
      igual(ST.comissaoPrevistaPedido(dele), []);
      ST.faturar(dele.id, [{ itemId: dele.itens[0].id, qtd: 2 }]);
      igual(doPedido(dele), []);
      // cancelamento parcial: o 1% do socio tambem e estornado na proporcao
      ST.cancelarFaturamento(fat.id, [{ fatItemId: fat.itens[0].id, qtd: 1 }], 'Cliente devolveu uma unidade');
      igual(doPedido(lead), ['Rodrigo:INTERNO:50', 'Gustavo:SOCIO:50']);
      // sigilo: o vendedor nao ve o 1% do socio
      comoUsuario(3);
      igual(ST.comissoesVisiveis().some((c) => c.papel === 'SOCIO'), false);
      igual(ST.parteVisivel(ST.comissaoPrevistaPedido(venda({ origem: 'LEAD_META', vendedorExternoId: null }))).map((x) => x.valor), [100]);
      comoUsuario(1);
      igual(ST.rotuloPapel('SOCIO'), 'Sócio');
      ST.modelo(M('PEÇA')).geraComissao = false;
    });

    teste('Importação: o tipo vem do cabeçalho (vendas lida com “Invoices” marcado não fica toda pendente); modelo vazio não é reconhecido', () => {
      montar();
      const I = V.importacaoInterno;
      igual([I.detectarTipo(V.importacao.exemploVendas()), I.detectarTipo(I.exemploInvoice()), I.detectarTipo([['Nome', 'Telefone']])], ['VENDAS', 'INVOICE', null]);
      igual(I.modeloDe(''), null);
      igual(I.modeloDe('  '), null);
      const an = I.analisarInvoice([['Processo', 'Invoice', 'Modelo', 'Quantidade'], ['P1', 'INV-1', '', '2']]);
      igual([an.regs[0].status, an.regs[0].msg.some((t) => /reconhecido/.test(t)), an.regs[0].msg.includes('Modelo vazio')], ['PENDENTE', false, true]);
    });
  };
  V.testes.pronto = V.testes.pronto.then(executar);
})(window.VDM);
