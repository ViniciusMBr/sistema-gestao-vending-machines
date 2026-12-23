/* Testes das regras de negocio do prototipo. Abra testes.html no navegador. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const { resultados, teste, igual, falha, montar, M, comoUsuario, pedidoBase } = V.testes;

  // ---------------------------------------------------------------- 1. Ciclo de comissao
  teste('Ciclo: 20/10 a 19/11 pertence à competência de novembro', () => {
    igual(U.competencia('2026-10-20'), '2026-11-01');
    igual(U.competencia('2026-11-19'), '2026-11-01');
    igual(U.competencia('2026-11-20'), '2026-12-01');
    igual(U.competencia('2026-12-25'), '2027-01-01');
    igual([U.cicloInicio('2026-11-01'), U.cicloFim('2026-11-01')], ['2026-10-20', '2026-11-19']);
    igual([U.cicloInicio('2026-03-01'), U.cicloFim('2026-03-01')], ['2026-02-20', '2026-03-19']);
  });

  // ---------------------------------------------------------------- 2. Estoque futuro -> reserva -> recebimento -> faturamento
  ST.modoGeracao(true);
  montar();
  ST.definirRelogio('2026-03-02');
  let pedA;
  teste('Invoice cadastrada entra no ESTOQUE FUTURO (não no disponível)', () => {
    ST.criarInvoice({ processo: 'VDM 0001/26', identificacao: 'INV-1', itens: [{ modeloId: M('6N'), prevista: 10 }] });
    const s = ST.saldoModelo(M('6N'));
    igual([s.fut, s.disp], [10, 0]);
  });
  teste('Invoice duplicada é bloqueada', () => falha(() => ST.criarInvoice({ processo: 'VDM 0001/26', identificacao: 'INV-1', itens: [{ modeloId: M('6N'), prevista: 1 }] }), 'Já existe'));
  teste('Pedido SEM pagamento não reserva estoque (aguardando pagamento)', () => {
    pedA = ST.criarPedido(pedidoBase({ numero: '1001', pagamentos: [], itens: [{ modeloId: M('6N'), quantidade: 3, valorTotal: 30000 }] }));
    const s = ST.saldoModelo(M('6N'));
    igual([s.fut, s.disp, s.resD, s.resF, s.livreFut], [10, 0, 0, 0, 10]);
    igual(ST.situacaoEstoquePedido(pedA).cod, 'pagamento');
  });
  teste('Pagamento PARCIAL reserva o pedido inteiro (no estoque futuro quando não há disponível)', () => {
    const r = ST.registrarPagamento(pedA.id, { forma: 'PIX', valor: 5000, status: 'PAGO' });
    igual([r.d, r.f, r.falta], [0, 3, 0]);
    const s = ST.saldoModelo(M('6N'));
    igual([s.fut, s.disp, s.resD, s.resF, s.livreFut], [10, 0, 0, 3, 7]);
    igual(ST.situacaoEstoquePedido(ST.pedido(pedA.id)).cod, 'futuro');
  });
  teste('Faturar sem máquina recebida é bloqueado', () => falha(() => ST.faturar(pedA.id, [{ itemId: pedA.itens[0].id, qtd: 1 }]), 'insuficiente'));
  teste('Recebimento: futuro → disponível e reserva futura vira reserva no disponível', () => {
    const inv = ST.estado().invoices[0];
    ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 10 }], '2026-03-03');
    const s = ST.saldoModelo(M('6N'));
    igual([s.fut, s.disp, s.resD, s.resF, s.livreDisp], [0, 10, 3, 0, 7]);
    igual(inv.status, 'RECEBIDA');
  });
  teste('Recebimento confirmado duas vezes é bloqueado', () => {
    const inv = ST.estado().invoices[0];
    falha(() => ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 10 }]), 'encerrada');
  });
  teste('Faturamento PARCIAL = saída do CD: sai do reservado e do físico; comissão só sobre o faturado', () => {
    ST.faturar(pedA.id, [{ itemId: pedA.itens[0].id, qtd: 2, valor: 20000 }], { data: '2026-03-05' });
    const s = ST.saldoModelo(M('6N'));
    igual([s.disp, s.resD, s.livreDisp, s.retirado], [8, 1, 7, 2]);
    const p = ST.pedido(pedA.id);
    igual([p.status, p.situacaoFat], ['EM_ABERTO', 'PARCIAL']);
    const c = ST.estado().comissoes.filter((x) => x.pedidoId === pedA.id);
    igual(c.map((x) => [x.papel, x.valorCalculado]).sort(), [['EXTERNO', 1000], ['INTERNO', 100], ['SOCIO', 200]]); // 10/12/2026: + 1% do sócio
    igual(ST.estado().movimentos.filter((m) => m.tipo === 'SAIDA_FATURAMENTO').length, 1);
  });
  teste('Exemplo validado do documento: 10 máquinas / R$ 20.000 → R$ 1.000 + R$ 500', () => {
    const inv = ST.criarInvoice({ processo: 'VDM 0002/26', identificacao: 'INV-2', itens: [{ modeloId: M('8G'), prevista: 10 }] });
    ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 10 }]);
    const p = ST.criarPedido(pedidoBase({ numero: '1002', itens: [{ modeloId: M('8G'), quantidade: 10, valorTotal: 20000 }] }));
    ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 10 }], { data: '2026-03-06' });
    const c = ST.estado().comissoes.filter((x) => x.pedidoId === p.id);
    const rb = c.filter((x) => x.regra === 'B');
    igual(rb.map((x) => x.valorCalculado).sort((a, b) => a - b), [500, 1000]);
    igual(U.round2(rb.reduce((s, x) => s + x.valorCalculado, 0)), 1500);
    igual(c.filter((x) => x.papel === 'SOCIO').map((x) => x.valorCalculado), [200], '10/12/2026: + 1% do sócio');
    const s = ST.saldoModelo(M('8G'));
    igual([s.livreDisp, s.resD, s.disp], [0, 0, 0]); // faturadas = saíram do CD
  });
  teste('Regra A (Lead Meta) = 1% para o vendedor interno', () => {
    const p = ST.criarPedido(pedidoBase({ numero: '1003', origem: 'LEAD_META', vendedorExternoId: null, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 12000 }] }));
    ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }], { data: '2026-03-07' });
    const c = ST.estado().comissoes.filter((x) => x.pedidoId === p.id);
    igual(c.map((x) => [x.papel, x.regra, x.valorCalculado]), [['INTERNO', 'A', 120], ['SOCIO', 'S', 120]]);
  });
  teste('Vendedor externo é opcional: indicação sem externo vira venda do interno (Regra A, 1%)', () => {
    const p = ST.criarPedido(pedidoBase({ numero: '1004', vendedorExternoId: null, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 10000 }] }));
    igual(ST.regraDoPedido(p), 'A');
    ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }], { data: '2026-03-07' });
    const c = ST.estado().comissoes.filter((x) => x.pedidoId === p.id);
    igual(c.map((x) => [x.papel, x.regra, x.valorCalculado]), [['INTERNO', 'A', 100], ['SOCIO', 'S', 100]]);
  });
  teste('“Demais origens” e “Aluguel” não são mais aceitos; Transferência é aceita', () => {
    falha(() => ST.criarPedido(pedidoBase({ numero: '1090', origem: 'OUTRAS', itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] })), 'Origem');
    falha(() => ST.criarPedido(pedidoBase({ numero: '1091', tipoNegocio: 'ALUGUEL', itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] })), 'Tipo de negócio');
    const p = ST.criarPedido(pedidoBase({ numero: '1092', tipoNegocio: 'TRANSFERENCIA', reservar: false, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] }));
    igual(ST.rotuloTipoNegocio(p.tipoNegocio), 'Transferência');
    igual(ST.estado().params.some((x) => x.regra === 'C'), false);
  });
  teste('Nº de pedido repetido na mesma empresa é bloqueado; em outra empresa é permitido', () => {
    falha(() => ST.criarPedido(pedidoBase({ numero: '1001', itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] })), 'Já existe');
    ST.criarPedido(pedidoBase({ numero: '1001', empresaId: 3, reservar: false, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] }));
  });
  teste('Movimentação duplicada é bloqueada (chave de idempotência)', () => {
    ST.saldoInicial(M('12N'), 5);
    falha(() => ST.saldoInicial(M('12N'), 5), 'duplicada');
    igual(ST.saldoModelo(M('12N')).disp, 5);
  });
  teste('Faturamento com valor diferente do pedido exige justificativa do ADM', () => {
    const p = ST.criarPedido(pedidoBase({ numero: '1005', itens: [{ modeloId: M('12N'), quantidade: 1, valorTotal: 22000 }] }));
    falha(() => ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1, valor: 20000 }]), 'justificativa');
    const f = ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1, valor: 20000 }], { justificativa: 'Desconto comercial aprovado pela diretoria' });
    igual(f.divergente, true);
  });
  teste('Editar pedido: troca do modelo da VDM move a reserva para o novo modelo; bloqueada após faturar', () => {
    const inv = ST.criarInvoice({ processo: 'VDM 0009/26', identificacao: 'INV-9', itens: [{ modeloId: M('6G V10'), prevista: 2 }] });
    ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 2 }]);
    const p = ST.criarPedido(pedidoBase({ numero: '1007', itens: [{ modeloId: M('6G V10'), quantidade: 1, valorTotal: 15000 }] }));
    igual(ST.saldoModelo(M('6G V10')).resD, 1);
    ST.editarPedido(p.id, { modelos: { [p.itens[0].id]: M('12N') } });
    igual([ST.saldoModelo(M('6G V10')).resD, ST.saldoModelo(M('12N')).resD], [0, 1]);
    igual(ST.pedido(p.id).itens[0].modeloId, M('12N'));
    igual(ST.estado().auditoria.some((a) => a.entidadeId === p.id && a.campo === 'modelo da VDM' && a.antes === '6G V10' && a.depois === '12N'), true);
    ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }]);
    falha(() => ST.editarPedido(p.id, { modelos: { [p.itens[0].id]: M('6G V10') } }), 'já foi faturado');
  });
  teste('Cancelamento parcial em ciclo aberto: máquina faturada volta ao CD (devolução) e comissão é reduzida', () => {
    const fat = ST.estado().faturamentos.find((f) => f.pedidoId === pedA.id);
    ST.cancelarFaturamento(fat.id, [{ fatItemId: fat.itens[0].id, qtd: 1 }], 'Cliente devolveu uma das máquinas');
    const s = ST.saldoModelo(M('6N'));
    // 6 no CD (10 - 2 - 1 - 1 faturadas) + 1 devolvida; reservado: 1 do pedido A ainda a faturar
    igual([s.disp, s.resD], [7, 1]);
    const c = ST.estado().comissoes.filter((x) => x.pedidoId === pedA.id);
    igual(c.map((x) => [x.papel, x.valorCalculado, ST.valorFinal(x)]).sort(), [['EXTERNO', 1000, 500], ['INTERNO', 100, 50], ['SOCIO', 200, 100]]);
    igual(ST.estado().estornos.length, 0);
  });
  teste('Vendedor externo só em indicação: Lead Meta e venda própria com externo são bloqueadas', () => {
    falha(() => ST.criarPedido(pedidoBase({ numero: '1100', origem: 'LEAD_META', itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] })), 'Indicação de vendedor externo');
    falha(() => ST.criarPedido(pedidoBase({ numero: '1101', origem: 'PROPRIA', itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] })), 'Indicação de vendedor externo');
    const p = ST.criarPedido(pedidoBase({ numero: '1102', reservar: false, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] }));
    falha(() => ST.editarPedido(p.id, { origem: 'PROPRIA' }), 'Indicação de vendedor externo');
    ST.editarPedido(p.id, { origem: 'PROPRIA', vendedorExternoId: null });
    igual([ST.pedido(p.id).origem, ST.pedido(p.id).vendedorExternoId, ST.regraDoPedido(ST.pedido(p.id))], ['PROPRIA', null, 'A']);
  });
  teste('Sem pagamento não fatura; pagamento acima do total é bloqueado; pago sem máquina é reservado automaticamente quando entra Invoice', () => {
    const p = ST.criarPedido(pedidoBase({ numero: '1103', pagamentos: [], transportadora: 'TransRápida', itens: [{ modeloId: M('10N V10'), quantidade: 2, valorTotal: 40000 }] }));
    igual(ST.pedido(p.id).transportadora, 'TransRápida');
    falha(() => ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }]), 'sem pagamento');
    falha(() => ST.registrarPagamento(p.id, { forma: 'PIX', valor: 40000.5, status: 'PAGO' }), 'passaria');
    const r = ST.registrarPagamento(p.id, { forma: 'PIX', valor: 10000, status: 'PAGO' });
    igual([r.d, r.f, r.falta], [0, 0, 2]);
    igual(ST.situacaoEstoquePedido(ST.pedido(p.id)).cod, 'sem');
    ST.criarInvoice({ processo: 'VDM 0010/26', identificacao: 'INV-10', itens: [{ modeloId: M('10N V10'), prevista: 5 }] });
    const s = ST.saldoModelo(M('10N V10'));
    igual([s.fut, s.resF, s.livreFut], [5, 2, 3]);
    igual(ST.situacaoEstoquePedido(ST.pedido(p.id)).cod, 'futuro');
    igual(ST.estado().auditoria.some((a) => a.operacao === 'RESERVA_AUTOMATICA' && a.entidadeId === p.id), true);
  });
  teste('UF pelo DDD do telefone (usada no mapa para negociações)', () => {
    igual([U.ufDoDDD('(11) 98888-7777'), U.ufDoDDD('+55 71 3333-4444'), U.ufDoDDD('61912345678'), U.ufDoDDD('123')], ['SP', 'BA', 'DF', '']);
  });

  // ---------------------------------------------------------------- 3. Fluxo de aprovacao, fechamento, estorno e saldo negativo
  let pedGrande;
  teste('Comissão A pagar → Paga, sem Aprovar/Liberar (gestora); vendedor não registra pagamento', () => {
    comoUsuario(3);
    falha(() => ST.registrarPagamentoComissoes(ST.estado().comissoes.map((c) => c.id)), 'Sem permissão');
    comoUsuario(2);
    const cic = ST.cicloAbertoPara('2026-03-05');
    const ids = ST.estado().comissoes.filter((c) => c.cicloId === cic.id).map((c) => c.id);
    igual(ST.rotuloStatusComissao(ST.porId('comissoes', ids[0]).status), 'A pagar');
    ST.ajustarComissao(ids[0], ST.valorFinal(ST.porId('comissoes', ids[0])) + 10, 'Bonificação de teste aprovada');
    falha(() => ST.ajustarComissao(ids[0], 1, 'curta'), 'Justificativa');
    ST.definirRelogio('2026-03-20');
    ST.fecharCiclo(cic.id);
    falha(() => ST.ajustarComissao(ids[0], 5, 'Tentativa após o fechamento do ciclo'), 'Ciclo fechado');
    falha(() => ST.registrarPagamentoComissoes(ids, '25/03/2026'), 'Data do pagamento');
    igual(ST.registrarPagamentoComissoes(ids, '2026-03-25'), ids.length);
    const cs = ST.estado().comissoes.filter((c) => c.cicloId === cic.id);
    igual([cs.every((c) => c.status === 'PAGA'), cs.every((c) => c.dataPagamento === '2026-03-25')], [true, true]);
    falha(() => ST.registrarPagamentoComissoes(ids), 'a pagar');
    const t = ST.totaisComissao(cs);
    igual([t.aPagar, t.pago > 0], [0, true]);
    pedGrande = ST.estado().pedidos.find((p) => p.numero === '1002');
  });
  teste('Cancelamento após pagamento gera estorno no próximo ciclo (sem duplicidade)', () => {
    comoUsuario(1);
    ST.definirRelogio('2026-03-26');
    const fat = ST.estado().faturamentos.find((f) => f.pedidoId === pedGrande.id);
    ST.cancelarFaturamento(fat.id, [{ fatItemId: fat.itens[0].id, qtd: 10 }], 'Cliente devolveu todo o lote');
    const est = ST.estado().estornos;
    igual(est.map((e) => e.valor).sort((a, b) => a - b), [200, 500, 1000]);
    // faturadas = tinham saído do CD: voltam ao disponível (devolução)
    const s = ST.saldoModelo(M('8G'));
    igual([s.disp, s.resD, s.livreDisp], [10, 0, 10]);
    igual(est.every((e) => ST.cicloPorId(e.cicloId).comp === '2026-04-01'), true);
    igual(ST.saldoNegativoVendedor(4), 1000);
  });
  teste('Fechamento compensa estorno e transporta saldo negativo sem expirar', () => {
    // Marcelo (id 4) tem nova venda pequena no ciclo de abril: 5% de 4.000 = 200
    const inv = ST.criarInvoice({ processo: 'VDM 0003/26', identificacao: 'INV-3', itens: [{ modeloId: M('10N'), prevista: 2 }] });
    ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 2 }]);
    const p = ST.criarPedido(pedidoBase({ numero: '1006', itens: [{ modeloId: M('10N'), quantidade: 1, valorTotal: 4000 }] }));
    ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }], { data: '2026-04-02' });
    comoUsuario(2);
    ST.definirRelogio('2026-04-20');
    const abr = ST.ciclo('2026-04-01');
    ST.fecharCiclo(abr.id);
    const ext = abr.extratos.find((x) => x.vendedorId === 4);
    igual([ext.total, ext.compensado, ext.liquido, ext.saldoTransportado], [200, 200, 0, 800]);
    falha(() => ST.fecharCiclo(abr.id), 'fechado');
    // ciclo seguinte sem vendas: saldo continua pendente
    const mai = ST.ciclo('2026-05-01');
    ST.definirRelogio('2026-05-20');
    ST.fecharCiclo(mai.id);
    igual(ST.saldoNegativoVendedor(4), 800);
    igual(ST.estado().compensacoes.length, new Set(ST.estado().compensacoes.map((c) => c.estornoId + '|' + c.cicloId)).size);
  });

  // ---------------------------------------------------------------- 4. Permissoes
  teste('Vendedor vê só os próprios pedidos e não confirma faturamento', () => {
    comoUsuario(3);
    igual(ST.pedidosVisiveis().every((p) => p.vendedorInternoId === 1), true);
    const p = ST.pedidosVisiveis().find((x) => x.status === 'EM_ABERTO');
    falha(() => ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }]), 'Sem permissão');
    falha(() => ST.criarPedido(pedidoBase({ numero: '2001', vendedorInternoId: 2, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1 }] })), 'própria');
  });
  teste('Permissão individual: ADM concede confirmação de faturamento a um usuário', () => {
    comoUsuario(1);
    ST.definirPermissaoExtra(2, 'faturamento.confirmar', true);
    igual(ST.permissoesDe(ST.usuario(2)).has('faturamento.confirmar'), true);
    ST.definirPermissaoExtra(2, 'faturamento.confirmar', false);
    igual(ST.permissoesDe(ST.usuario(2)).has('faturamento.confirmar'), false);
  });
  teste('Operação com erro é desfeita por inteiro (transação)', () => {
    ST.modoGeracao(false);
    const inv = ST.criarInvoice({ processo: 'X', identificacao: 'INV-X', itens: [{ modeloId: M('6N'), prevista: 1 }, { modeloId: M('8G'), prevista: 2 }] });
    const antes = ST.estado().movimentos.length;
    const dispAntes = ST.saldoModelo(M('6N')).disp;
    // a 1a linha chega a ser gravada; a 2a e invalida -> tudo deve ser desfeito
    falha(() => ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 1 }, { itemId: inv.itens[1].id, qtd: 1.5 }]), 'inválida');
    igual(ST.estado().movimentos.length, antes);
    igual(ST.saldoModelo(M('6N')).disp, dispAntes);
    igual(ST.porId('invoices', inv.id).itens[0].recebida, 0);
    ST.modoGeracao(true);
  });

  teste('Pedido: dados inválidos são recusados no backend (quantidade, modelo, vendedor, empresa, data, pagamentos)', () => {
    comoUsuario(1);
    const um = () => [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1000 }];
    const tenta = (mudanca, trecho) => falha(() => ST.criarPedido(pedidoBase(Object.assign({ numero: 'INV' + Math.random(), reservar: false, itens: um(), pagamentos: [] }, mudanca))), trecho);
    tenta({ itens: [{ modeloId: M('6N'), quantidade: 1.5, valorTotal: 100 }] }, 'inteiro');
    tenta({ itens: [{ modeloId: M('6N'), quantidade: 0, valorTotal: 100 }] }, 'inteiro');
    tenta({ itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: -5 }] }, 'Valor do item');
    tenta({ itens: [{ modeloId: 999999, quantidade: 1, valorTotal: 100 }] }, 'Modelo');
    tenta({ vendedorInternoId: 999999 }, 'vendedor interno');
    tenta({ empresaId: 999999 }, 'Empresa');
    tenta({ dataPedido: '2026-02-31' }, 'Data do pedido');
    tenta({ pagamentos: [{ forma: 'PIX', valor: 5000, status: 'PAGO' }] }, 'soma dos pagamentos');
    tenta({ pagamentos: [{ forma: 'FIADO', valor: 10, status: 'PAGO' }] }, 'Forma de pagamento');
    tenta({ pagamentos: [{ forma: 'PIX', valor: 10, status: 'TALVEZ' }] }, 'Status do pagamento');
    tenta({ pagamentos: [{ forma: 'PIX', valor: -10, status: 'PAGO' }] }, 'inválido');
  });
  teste('Pedido de outro vendedor: anexar, reservar e liberar reserva são negados no backend', () => {
    comoUsuario(1);
    const alheio = ST.criarPedido(pedidoBase({ numero: 'ALHEIO-' + Math.random(), origem: 'PROPRIA', vendedorInternoId: 2, vendedorExternoId: null, reservar: false, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1000 }], pagamentos: [] }));
    comoUsuario(3);
    falha(() => ST.anexar('pedido', alheio.id, 'CONTRATO', 'x.pdf'), 'Sem permissão');
    falha(() => ST.liberarReservasPedido(alheio.id, 'tentando liberar reserva alheia'), 'Sem permissão');
    falha(() => ST.reservarPedido(alheio.id), 'Sem permissão');
    comoUsuario(1);
    ST.anexar('pedido', alheio.id, 'CONTRATO', 'contrato.pdf');
    falha(() => ST.anexar('pedido', alheio.id, 'TIPO_FALSO', 'x.pdf'), 'Tipo de anexo');
    falha(() => ST.anexar('pedido', 999999, 'CONTRATO', 'x.pdf'), 'não encontrado');
    falha(() => ST.liberarReservasPedido(alheio.id, 'curto'), 'mínimo 10');
  });
  teste('Negociação: vendedor não altera a de outro; status/quantidade inválidos; converter duas vezes é bloqueado', () => {
    comoUsuario(1);
    const alheia = ST.criarNegociacao({ origem: 'LEAD_META', clienteNome: 'Lead de outro vendedor', vendedorInternoId: 2, telefone: '11999990000' });
    comoUsuario(3);
    falha(() => ST.mudarStatusNegociacao(alheia.id, 'EM_CONTATO', 'x'), 'Sem permissão');
    comoUsuario(1);
    falha(() => ST.mudarStatusNegociacao(alheia.id, 'STATUS_FALSO', ''), 'inválido');
    falha(() => ST.criarNegociacao({ origem: 'LEAD_META', clienteNome: 'X', vendedorInternoId: 1, quantidade: 1.5 }), 'inteiro');
    falha(() => ST.criarNegociacao({ origem: 'INVENTADA', clienteNome: 'X', vendedorInternoId: 1 }), 'Origem');
    const p1 = ST.criarPedido(pedidoBase({ numero: 'CONV-1-' + Math.random(), origem: 'PROPRIA', vendedorInternoId: 2, vendedorExternoId: null, reservar: false, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1000 }], pagamentos: [] }));
    const p2 = ST.criarPedido(pedidoBase({ numero: 'CONV-2-' + Math.random(), origem: 'PROPRIA', vendedorInternoId: 2, vendedorExternoId: null, reservar: false, itens: [{ modeloId: M('6N'), quantidade: 1, valorTotal: 1000 }], pagamentos: [] }));
    ST.converterNegociacao(alheia.id, p1.id);
    falha(() => ST.converterNegociacao(alheia.id, p2.id), 'já convertida');
    igual(ST.porId('negociacoes', alheia.id).pedidoId, p1.id, 'vínculo original preservado');
  });

  // ---------------------------------------------------------------- 4b. Decisoes de 26/11/2026
  teste('Origem Nexa: não gera comissão e não aceita vendedor externo', () => {
    comoUsuario(1);
    ST.definirRelogio(null);
    const nexa = ST.vendedorPorNome('Nexa', 'INTERNO').id;
    falha(() => ST.criarPedido(pedidoBase({ origem: 'NEXA', vendedorInternoId: nexa, vendedorExternoId: 4, itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 500 }] })), 'Indicação de vendedor externo');
    ST.inserirEstoque([{ modeloId: M('10N V10'), qtd: 2 }], ST.hoje(), 'Estoque para o teste da origem Nexa');
    const p = ST.criarPedido(pedidoBase({ origem: 'NEXA', vendedorInternoId: nexa, vendedorExternoId: null, itens: [{ modeloId: M('10N V10'), quantidade: 2, valorTotal: 40000 }], pagamentos: [{ forma: 'PIX', valor: 40000, status: 'PAGO' }] }));
    igual(ST.regraDoPedido(p), 'SEM');
    const n = ST.estado().comissoes.length;
    ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 2 }]);
    igual(p.status, 'FATURADO');
    igual(ST.estado().comissoes.filter((c) => c.pedidoId === p.id).map((c) => [ST.nomeVendedor(c.vendedorId), c.papel, c.valorCalculado]), [['Gustavo', 'SOCIO', 400]], 'origem Nexa: só o 1% do sócio');
    igual(ST.estado().comissoes.length, n + 1);
    igual(ST.rotuloOrigem('NEXA'), 'Nexa');
  });
  teste('Gustavo (sócio) como externo: interna sempre Nexa; ninguém recebe (10/12/2026)', () => {
    comoUsuario(1);
    ST.definirRelogio(null);
    const gustavo = ST.vendedorPorNome('Gustavo', 'EXTERNO').id;
    const nexa = ST.vendedorPorNome('Nexa', 'INTERNO').id;
    ST.inserirEstoque([{ modeloId: M('8G V10'), qtd: 2 }], ST.hoje(), 'Estoque para o teste do sócio');
    const p = ST.criarPedido(pedidoBase({ origem: 'INDICACAO_EXTERNA', vendedorInternoId: 1, vendedorExternoId: gustavo, itens: [{ modeloId: M('8G V10'), quantidade: 2, valorTotal: 40000 }], pagamentos: [{ forma: 'PIX', valor: 40000, status: 'PAGO' }] }));
    igual([p.vendedorInternoId, ST.regraDoPedido(p)], [nexa, 'SEM'], 'interno trocado para a Nexa');
    const fat = ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 2 }]);
    const cs = ST.estado().comissoes.filter((c) => c.faturamentoId === fat.id);
    igual(cs.map((c) => [ST.nomeVendedor(c.vendedorId), c.papel, c.valorCalculado]), [], 'venda do Gustavo com a Nexa: nem o Gustavo recebe');
    igual(ST.comissaoPrevistaPedido(p), []);
    // vendedor nao consegue registrar venda do Gustavo em nome proprio
    comoUsuario(3);
    falha(() => ST.criarPedido(pedidoBase({ origem: 'INDICACAO_EXTERNA', vendedorInternoId: 1, vendedorExternoId: gustavo, itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 100 }] })), 'Nexa');
    comoUsuario(1);
    // editar: trocar o externo para o Gustavo leva a Nexa para interna
    const q = ST.criarPedido(pedidoBase({ origem: 'INDICACAO_EXTERNA', vendedorInternoId: 2, vendedorExternoId: 4, itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 100 }] }));
    ST.editarPedido(q.id, { vendedorExternoId: gustavo });
    igual(ST.pedido(q.id).vendedorInternoId, nexa);
  });
  teste('Nexa não recebe comissão: como externa ninguém recebe; como interna só o externo (5%)', () => {
    comoUsuario(1);
    const nexaExt = ST.vendedorPorNome('Nexa', 'EXTERNO').id;
    const nexaInt = ST.vendedorPorNome('Nexa', 'INTERNO').id;
    const fatura = (o) => {
      const p = ST.criarPedido(pedidoBase(Object.assign({ itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 10000 }], pagamentos: [{ forma: 'PIX', valor: 10000, status: 'PAGO' }] }, o)));
      // PEÇA nao gera comissao: troca para um "modelo" que gera, sem controlar estoque
      ST.modelo(M('PEÇA')).geraComissao = true;
      const f = ST.faturar(p.id, [{ itemId: p.itens[0].id, qtd: 1 }]);
      ST.modelo(M('PEÇA')).geraComissao = false;
      return [ST.regraDoPedido(p), ST.estado().comissoes.filter((c) => c.faturamentoId === f.id).map((c) => `${ST.nomeVendedor(c.vendedorId)}:${c.valorCalculado}`)];
    };
    igual(fatura({ origem: 'INDICACAO_EXTERNA', vendedorInternoId: 1, vendedorExternoId: nexaExt }), ['SEM', ['Gustavo:100']], 'Nexa externa: só o sócio');
    igual(fatura({ origem: 'INDICACAO_EXTERNA', vendedorInternoId: nexaInt, vendedorExternoId: 4 }), ['B', ['Marcelo:500', 'Gustavo:100']], 'Nexa interna + Marcelo');
    igual(fatura({ origem: 'PROPRIA', vendedorInternoId: nexaInt, vendedorExternoId: null }), ['SEM', ['Gustavo:100']], 'Nexa em venda própria: só o sócio');
  });
  teste('Comissão Pendente: em espera com motivo; bloqueia ajustar e pagar; ao retirar volta ao status anterior', () => {
    comoUsuario(1);
    const c = ST.estado().comissoes.find((x) => x.status === 'CALCULADA');
    falha(() => ST.marcarPendente([c.id], 'curto'), 'motivo');
    ST.marcarPendente([c.id], 'Aguardando nota fiscal do vendedor');
    igual([c.status, c.pendenteMotivo], ['PENDENTE', 'Aguardando nota fiscal do vendedor']);
    falha(() => ST.registrarPagamentoComissoes([c.id]), 'a pagar');
    falha(() => ST.ajustarComissao(c.id, 1, 'Ajuste durante pendência'), 'pendente');
    falha(() => ST.marcarPendente([c.id], 'Marcando pendente de novo'), 'pendente');
    comoUsuario(3); // vendedor
    falha(() => ST.retirarPendente([c.id], 'Vendedor tentando retirar'), 'Sem permissão');
    comoUsuario(1);
    ST.retirarPendente([c.id], 'Nota fiscal recebida em 26/11');
    igual(c.status, 'CALCULADA');
    ST.marcarPendente([c.id], 'Dados bancários incorretos');
    ST.retirarPendente([c.id], 'Dados bancários corrigidos');
    igual(c.status, 'CALCULADA');
    ST.registrarPagamentoComissoes([c.id]);
    falha(() => ST.marcarPendente([c.id], 'Já paga não pode ficar pendente'), 'pagas');
    igual(ST.estado().auditoria.filter((a) => a.entidade === 'comissao' && a.entidadeId === c.id && /PENDENTE/.test(a.operacao)).length, 4);
  });
  teste('Estoque: alterar a quantidade só pelo perfil Administrador; vendidas incluem a carga histórica', () => {
    comoUsuario(1);
    ST.definirRelogio(null);
    const m = M('12N');
    const base = ST.saldoModelo(m).livreDisp;
    const fx0 = ST.fluxosEstoque()[m];
    ST.inserirEstoque([{ modeloId: m, qtd: 4 }], ST.hoje(), 'Contagem física do CD (teste)');
    igual(ST.saldoModelo(m).livreDisp, base + 4);
    ST.definirEstoqueDisponivel(m, 6, 'Contagem física encontrou 6 unidades');
    igual(ST.saldoModelo(m).livreDisp, 6);
    falha(() => ST.definirEstoqueDisponivel(m, 6, 'Mesma quantidade de antes'), 'igual');
    falha(() => ST.definirEstoqueDisponivel(m, -1, 'Quantidade negativa'), 'nova quantidade');
    falha(() => ST.definirEstoqueDisponivel(m, 5, 'curta'), 'Justificativa');
    comoUsuario(3); // vendedor interno
    falha(() => ST.definirEstoqueDisponivel(m, 1, 'Vendedor tentando alterar'), 'Sem permissão');
    // mesmo com a permissao concedida individualmente, so o perfil ADM altera
    const vend = ST.estado().usuarios[2];
    vend.extras['estoque.ajustar'] = true;
    falha(() => ST.ajustarEstoque(m, 1, 'Vendedor com permissão extra'), 'somente o Administrador');
    falha(() => ST.inserirEstoque([{ modeloId: m, qtd: 1 }], null, 'Vendedor tentando inserir'), 'Sem permissão');
    delete vend.extras['estoque.ajustar'];
    comoUsuario(1);
    igual(ST.saldoModelo(m).livreDisp, 6, 'tentativas negadas não alteram o estoque');
    // faturamento historico (carga da planilha) nao movimenta estoque, mas conta como vendida
    const antes = ST.fluxosEstoque()[m];
    const marco = { de: '2026-03-01', ate: '2026-03-31' };
    const abril = { de: '2026-04-01', ate: '2026-04-30' };
    const [marcoAntes, abrilAntes] = [ST.fluxosEstoque(marco)[m].vendidas, ST.fluxosEstoque(abril)[m].vendidas];
    const p = ST.criarPedidoInterno(pedidoBase({ origem: 'LEAD_META', vendedorExternoId: null, itens: [{ modeloId: m, quantidade: 3, valorTotal: 60000 }], pagamentos: [{ forma: 'PIX', valor: 60000, status: 'PAGO', data: '2026-03-10' }], reservar: false, dataPedido: '2026-03-10' }));
    ST.faturarInterno(p.id, [{ itemId: p.itens[0].id, qtd: 3 }], { data: '2026-03-15', legado: true, ignorarEstoque: true, gerarComissao: false });
    const depois = ST.fluxosEstoque()[m];
    igual([depois.vendidas - antes.vendidas, depois.vendidasHistorico - antes.vendidasHistorico, depois.inseridas - fx0.inseridas, depois.totalRecebido - fx0.totalRecebido], [3, 3, 4, 4]);
    igual(ST.saldoModelo(m).livreDisp, 6, 'carga histórica não mexe no estoque');
    igual(ST.fluxosEstoque(marco)[m].vendidas - marcoAntes, 3, 'vendidas no mês do faturamento');
    igual(ST.fluxosEstoque(abril)[m].vendidas - abrilAntes, 0, 'nada em outro mês');
  });
  teste('Estoque: Invoices a chegar por modelo', () => {
    comoUsuario(1);
    const m = M('10C V22');
    const inv = ST.criarInvoice({ processo: 'VDM 0090/26', identificacao: 'INV-T-2611', previsao: '2026-12-20', itens: [{ modeloId: m, prevista: 7 }] });
    const x = ST.invoicesDoModelo(m).find((i) => i.inv.id === inv.id);
    igual([x.prevista, x.recebida, x.aChegar, x.aberta], [7, 0, 7, true]);
    ST.confirmarRecebimento(inv.id, [{ itemId: inv.itens[0].id, qtd: 2 }], ST.hoje(), '');
    igual(ST.invoicesDoModelo(m).find((i) => i.inv.id === inv.id).aChegar, 5);
    igual(ST.fluxosEstoque()[m].recebidas >= 2, true);
  });
  teste('Pagamento: entrada paga reserva; saldo a receber com previsão; marcar pago com a data informada', () => {
    comoUsuario(1);
    const p = ST.criarPedido(pedidoBase({ origem: 'LEAD_META', vendedorExternoId: null, itens: [{ modeloId: M('6G V10'), quantidade: 1, valorTotal: 15000 }], pagamentos: [{ forma: 'PIX', valor: 3000, status: 'PAGO', data: '2026-05-03' }, { forma: 'PIX', valor: 12000, status: 'PENDENTE', previsao: '2026-11-20' }] }));
    igual([ST.pedidoPago(p), ST.recebidoPedido(p), ST.saldoAReceber(p), ST.previsaoSaldo(p)], [true, 3000, 12000, '2026-11-20']);
    igual(p.pagamentos[0].data, '2026-05-03', 'data da entrada preservada');
    falha(() => ST.criarPedido(pedidoBase({ itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 100 }], pagamentos: [{ forma: 'PIX', valor: 50, status: 'PENDENTE', previsao: '2026-02-31' }] })), 'Previsão');
    falha(() => ST.marcarPagamentoPago(p.id, p.pagamentos[1].id, '20/11/2026'), 'Data do pagamento');
    ST.marcarPagamentoPago(p.id, p.pagamentos[1].id, '2026-11-20');
    igual([p.pagamentos[1].status, p.pagamentos[1].data, ST.saldoAReceber(p)], ['PAGO', '2026-11-20', 0]);
    const p2 = ST.criarPedido(pedidoBase({ itens: [{ modeloId: M('PEÇA'), quantidade: 1, valorTotal: 900 }], pagamentos: [] }));
    ST.registrarPagamento(p2.id, { forma: 'BOLETO', valor: 400, parcelas: 1, status: 'PENDENTE', data: '2026-12-05' });
    igual([p2.pagamentos[0].previsao, p2.pagamentos[0].data, ST.saldoAReceber(p2)], ['2026-12-05', '', 900]);
  });
  teste('Anexo guarda a referência do arquivo (para abrir depois); vendedor não abre anexo de pedido alheio', () => {
    comoUsuario(1);
    const p = ST.estado().pedidos.find((x) => x.status !== 'CANCELADO' && x.vendedorInternoId !== 1);
    const a = ST.anexar('pedido', p.id, 'CONTRATO', 'contrato.pdf', { chave: 'arq-teste', tamanho: 2048, mime: 'application/pdf', sha256: 'abc123' });
    igual([a.chave, a.tamanho, a.mime], ['arq-teste', 2048, 'application/pdf']);
    igual(ST.anexoDoPedido(p.id, a.id).nome, 'contrato.pdf');
    comoUsuario(3); // Rodrigo (vendedorId 1): pedido de outro vendedor
    falha(() => ST.anexoDoPedido(p.id, a.id), 'Sem permissão');
    comoUsuario(1);
    falha(() => ST.anexoDoPedido(p.id, 999999), 'não encontrado');
  });
  teste('Excluir anexo: some do pedido, o registro fica preservado e vai para a auditoria', () => {
    comoUsuario(1);
    const p = ST.estado().pedidos.find((x) => x.status !== 'CANCELADO' && x.vendedorInternoId !== 1);
    const a = ST.anexar('pedido', p.id, 'CONTRATO', 'errado.pdf');
    const antes = ST.anexosAtivos(p).length;
    comoUsuario(3); // vendedor sem permissão sobre o pedido
    falha(() => ST.salvarAnexos(p.id, { excluir: [a.id] }), 'Sem permissão');
    comoUsuario(1);
    ST.salvarAnexos(p.id, { excluir: [a.id], incluir: [{ tipo: 'CONTRATO', nome: 'certo.pdf' }] });
    igual(ST.anexosAtivos(p).length, antes);
    igual(!!p.anexos.find((x) => x.id === a.id).excluidoEm, true);
    igual(ST.estado().auditoria.some((x) => x.operacao === 'EXCLUIR_ANEXO' && x.entidadeId === p.id && x.antes === 'errado.pdf'), true);
    falha(() => ST.anexoDoPedido(p.id, a.id), 'não encontrado');
    falha(() => ST.salvarAnexos(p.id, { excluir: [a.id] }), 'não encontrado');
  });
  teste('Filtro de período: mês preenche De/Até; datas fora do período são excluídas', () => {
    const f = { mes: '', de: '', ate: '' };
    U.lerPeriodo({ mes: { value: '2026-02' }, de: { value: '' }, ate: { value: '' } }, f);
    igual([f.de, f.ate], ['2026-02-01', '2026-02-28']);
    igual([U.noPeriodo('2026-02-28', f), U.noPeriodo('2026-03-01', f), U.noPeriodo('', f)], [true, false, false]);
    U.lerPeriodo({ mes: { value: '2026-02' }, de: { value: '2026-02-10' }, ate: { value: '2026-02-28' } }, f);
    igual(f.mes, '', 'mudar a data desmarca o mês');
    igual(U.noPeriodo('', { de: '', ate: '' }), true, 'sem período aceita tudo');
  });

  // ---------------------------------------------------------------- 4c. Decisoes de 30/11/2026
  teste('Rastreio por Invoice: sai do lote escolhido ou da Invoice mais antiga; devolução volta ao lote de origem', () => {
    comoUsuario(1);
    ST.definirRelogio(null);
    const m = ST.criarModelo({ codigo: 'TST1', descricao: 'modelo de teste', tipo: 'MAQUINA' }).id;
    const a = ST.criarInvoice({ processo: 'PROC-A', identificacao: 'INV-A', itens: [{ modeloId: m, prevista: 3 }] });
    const b = ST.criarInvoice({ processo: 'PROC-B', identificacao: 'INV-B', itens: [{ modeloId: m, prevista: 2 }] });
    ST.confirmarRecebimento(a.id, [{ itemId: a.itens[0].id, qtd: 3 }]);
    ST.confirmarRecebimento(b.id, [{ itemId: b.itens[0].id, qtd: 2 }]);
    const lotes = ST.lotesNoCD(m);
    igual(lotes.map((l) => [l.identificacao, l.saldo]), [['INV-A', 3], ['INV-B', 2]]);
    const p = ST.criarPedido(pedidoBase({ origem: 'LEAD_META', vendedorExternoId: null, itens: [{ modeloId: m, quantidade: 4, valorTotal: 40000 }], pagamentos: [{ forma: 'PIX', valor: 40000, status: 'PAGO' }] }));
    const it = p.itens[0].id;
    falha(() => ST.faturar(p.id, [{ itemId: it, qtd: 1, lote: 999999 }]), 'escolhido');
    const f1 = ST.faturar(p.id, [{ itemId: it, qtd: 1, lote: lotes[1].id }]);
    igual(ST.origemFaturamentoItem(f1.id, it).map((o) => [o.rotulo, o.qtd]), [['Invoice INV-B · PROC-B', 1]]);
    const f2 = ST.faturar(p.id, [{ itemId: it, qtd: 3 }]); // sem escolha: a mais antiga
    igual(ST.origemFaturamentoItem(f2.id, it).map((o) => [o.rotulo, o.qtd]), [['Invoice INV-A · PROC-A', 3]]);
    igual(ST.lotesNoCD(m).map((l) => [l.identificacao, l.saldo]), [['INV-B', 1]]);
    igual(ST.saidasComOrigem().filter((s) => s.invoiceId === a.id).map((s) => [s.pedido.numero, s.qtd]), [[p.numero, 3]]);
    ST.cancelarFaturamento(f2.id, [{ fatItemId: f2.itens[0].id, qtd: 1 }], 'Cliente devolveu uma máquina');
    igual(ST.lotesNoCD(m).map((l) => [l.identificacao, l.saldo]), [['INV-A', 1], ['INV-B', 1]], 'devolução volta à INV-A');
    igual(ST.saldoModelo(m).disp, ST.lotesNoCD(m).reduce((s, l) => s + l.saldo, 0), 'lotes batem com o estoque no CD');
  });
  teste('Alterar Invoice: quantidade e modelo ajustam o estoque futuro; reserva sem cobertura é liberada; recebido trava', () => {
    comoUsuario(1);
    const m1 = ST.criarModelo({ codigo: 'TST2', tipo: 'MAQUINA' }).id;
    const m2 = ST.criarModelo({ codigo: 'TST3', tipo: 'MAQUINA' }).id;
    const inv = ST.criarInvoice({ processo: 'PROC-E', identificacao: 'INV-E', previsao: '2026-12-10', itens: [{ modeloId: m1, prevista: 5 }] });
    const p = ST.criarPedido(pedidoBase({ origem: 'LEAD_META', vendedorExternoId: null, itens: [{ modeloId: m1, quantidade: 4, valorTotal: 4000 }], pagamentos: [{ forma: 'PIX', valor: 1000, status: 'PAGO' }] }));
    igual(ST.saldoModelo(m1).resF, 4);
    const it = inv.itens[0];
    comoUsuario(3); // vendedor
    falha(() => ST.editarInvoice(inv.id, { identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m1, prevista: 1 }] }), 'Sem permissão');
    comoUsuario(1);
    falha(() => ST.editarInvoice(inv.id, { identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m1, prevista: 2 }, { modeloId: m1, prevista: 1 }] }), 'repetido');
    ST.editarInvoice(inv.id, { processo: 'PROC-E2', identificacao: 'INV-E', previsao: '2026-12-15', itens: [{ itemId: it.id, modeloId: m1, prevista: 3 }, { modeloId: m2, prevista: 2 }] });
    igual([ST.saldoModelo(m1).fut, ST.saldoModelo(m1).resF, ST.saldoModelo(m2).fut], [3, 3, 2]);
    igual(ST.situacaoEstoquePedido(ST.pedido(p.id)).cod, 'sem', 'uma máquina ficou sem cobertura');
    igual([ST.porId('invoices', inv.id).processo, ST.porId('invoices', inv.id).previsao], ['PROC-E2', '2026-12-15']);
    igual(ST.estado().auditoria.some((a) => a.entidade === 'invoice' && a.entidadeId === inv.id && a.campo === 'quantidade'), true);
    // troca o modelo do item e retira o outro item
    ST.editarInvoice(inv.id, { processo: 'PROC-E2', identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m2, prevista: 4 }] });
    igual([ST.saldoModelo(m1).fut, ST.saldoModelo(m1).resF, ST.saldoModelo(m2).fut], [0, 0, 4]);
    ST.confirmarRecebimento(inv.id, [{ itemId: it.id, qtd: 2 }]);
    falha(() => ST.editarInvoice(inv.id, { identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m1, prevista: 4 }] }), 'recebidas');
    falha(() => ST.editarInvoice(inv.id, { identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m2, prevista: 1 }] }), 'já recebida');
    ST.editarInvoice(inv.id, { identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m2, prevista: 2 }] });
    igual([ST.porId('invoices', inv.id).status, ST.saldoModelo(m2).fut], ['RECEBIDA', 0], 'reduzida ao recebido: encerra');
    falha(() => ST.editarInvoice(inv.id, { identificacao: 'INV-E', itens: [{ itemId: it.id, modeloId: m2, prevista: 3 }] }), 'aberta');
  });
  teste('Sigilo: vendedor vê só a própria comissão (gerada e prevista); a gestora vê todas', () => {
    comoUsuario(1);
    ST.modelo(M('PEÇA')).geraComissao = true;
    const p = ST.criarPedido(pedidoBase({ itens: [{ modeloId: M('PEÇA'), quantidade: 2, valorTotal: 10000 }], pagamentos: [] })); // Rodrigo + Marcelo (Regra B)
    const prev = ST.comissaoPrevistaPedido(p);
    igual(prev.map((x) => [ST.nomeVendedor(x.vendedorId), x.valor]), [['Marcelo', 500], ['Rodrigo', 100], ['Gustavo', 100]]);
    comoUsuario(3); // Rodrigo
    igual(ST.parteVisivel(prev).map((x) => x.valor), [100]);
    igual(ST.comissoesVisiveis().every((c) => c.vendedorId === 1), true);
    comoUsuario(2); // Regina (gestão de comissões)
    igual(ST.parteVisivel(prev).length, 3);
    comoUsuario(1);
    ST.modelo(M('PEÇA')).geraComissao = false;
  });
  teste('Cadastros: excluir vendedor só sem histórico; editar modelo mantém o código antigo como apelido', () => {
    comoUsuario(1);
    const v = ST.criarVendedor({ nome: 'Fulano Sem Venda', categoria: 'EXTERNO' });
    falha(() => ST.excluirVendedor(v.id, 'curto'), 'motivo');
    ST.excluirVendedor(v.id, 'Cadastrado por engano no teste');
    igual([ST.vendedor(v.id), ST.nomeVendedor(v.id)], [undefined, 'Fulano Sem Venda (excluído)']);
    falha(() => ST.excluirVendedor(1, 'Rodrigo tem pedidos e comissões'), 'Inativar');
    comoUsuario(3);
    falha(() => ST.excluirVendedor(2, 'Vendedor tentando excluir'), 'Sem permissão');
    comoUsuario(1);
    const m = M('TST1');
    ST.editarModelo(m, { codigo: 'tst1x', descricao: 'renomeado' });
    igual([ST.codigoModelo(m), ST.modeloPorTexto('TST1').id], ['TST1X', m]);
    falha(() => ST.editarModelo(m, { codigo: '6N' }), 'já corresponde');
    igual(U.intervaloPeriodo({ periodo: 'dia', dia: '2026-11-30' }), ['2026-11-30', '2026-11-30']);
  });

  // ---------------------------------------------------------------- 5. Importacao
  teste('Importação de Invoices: alimenta o estoque futuro, aplica de-para e ignora duplicadas', () => {
    comoUsuario(1);
    ST.definirRelogio(null);
    const I = V.importacao;
    I.limparMapa();
    // cria a Invoice "ja existente" do exemplo
    const a = U.today().slice(2, 4);
    ST.criarInvoice({ processo: `VDM 0007/${a}`, identificacao: `INV-${a}091`, itens: [{ modeloId: M('6N'), prevista: 30 }] });
    let an = I.analisarInvoice(I.exemploInvoice());
    const cont = (st) => an.regs.filter((r) => r.status === st).length;
    igual([cont('OK'), cont('PENDENTE'), cont('BLOQUEADA'), cont('IGNORADA')], [3, 2, 4, 1], 'situação das linhas:');
    I.mapear('10C V10 - VINHO', M('10C V22'));
    an = I.analisarInvoice(I.exemploInvoice());
    igual([cont('OK'), cont('PENDENTE'), cont('BLOQUEADA')], [8, 1, 0]);
    const futAntes = ST.saldoModelo(M('6N')).fut;
    I.aplicarInvoice(an);
    igual(ST.saldoModelo(M('6N')).fut - futAntes, 25);
    igual(ST.saldoModelo(M('6G V10')).fut, 3);
    an = I.analisarInvoice(I.exemploInvoice());
    igual(an.regs.filter((r) => r.invoice === `INV-${a}201`).every((r) => r.status === 'IGNORADA'), true);
  });
  teste('Importação de vendas (carga forçada, 18/12/2026): uma linha = um pedido, modelo novo cadastrado, empresa combinada, reservas', () => {
    const I = V.importacao;
    I.limparMapa();
    const an = I.analisarVendas(I.exemploVendas());
    const st = (n) => an.regs.filter((r) => r.numero === n).map((r) => r.status);
    igual(st('19501'), ['OK']);
    igual(st('19502'), ['OK', 'OK']); // mesmo nº em duas linhas: dois pedidos
    igual(st('18901'), ['OK', 'OK']); // mesmo cliente pode ter varias compras: nao e duplicata
    igual(st('502'), ['OK']); // modelo desconhecido: cadastrado na importacao
    igual(st('18903'), ['OK']); // Vendedor = Nexa: origem Nexa (26/11/2026)
    igual(an.regs.find((r) => r.numero === '18903').origem, 'NEXA');
    igual(st('19504'), ['OK']); // empresa combinada: primeira empresa e primeiro numero
    igual(an.regs.filter((r) => r.status === 'IGNORADA').length, 1); // linha so com endereco
    igual(an.regs.find((r) => r.numero === '19503').origem, 'LEAD_META');
    igual(an.regs.find((r) => r.numero === '18902').origem, 'PROPRIA');
    const n = ST.estado().pedidos.length;
    I.aplicarVendas(an);
    const okN = an.regs.filter((r) => r.status === 'OK').length;
    igual(ST.estado().pedidos.length - n, okN, 'um pedido por linha pronta');
    const ps = ST.estado().pedidos.filter((x) => x.numero === '19502');
    igual([ps.length, ps.every((x) => x.itens.length === 1 && x.status === 'EM_ABERTO')], [2, true]);
    const novo = an.regs.find((r) => r.numero === '502');
    igual(!!ST.modeloPorTexto(novo.modeloTxt), true, 'modelo novo cadastrado');
    const comb = ST.estado().pedidos.find((x) => /considerados a primeira empresa/.test(x.observacoes));
    igual(!!(comb && comb.empresaId), true, 'empresa combinada: primeira empresa');
    // reimportar o mesmo arquivo nao duplica nada
    igual(I.analisarVendas(I.exemploVendas()).regs.filter((r) => r.status === 'OK').length, 0);
    // faturado na planilha = já saiu do CD: entra como histórico, sem reserva e sem movimentar estoque
    const f = ST.estado().pedidos.find((x) => x.numero === '18902');
    igual([f.status, ST.pendenteItem(f.itens[0]), ST.reservadoItem(f.itens[0].id)], ['FATURADO', 0, 0]);
    igual(ST.estado().movimentos.some((m) => m.origem.includes('Pedido 18902')), false);
  });

  // ---------------------------------------------------------------- 6. Dados de exemplo
  teste('Dados fictícios são gerados sem inconsistências de estoque', () => {
    ST.definirRelogio(null);
    ST.modoGeracao(false);
    const S = V.seedExemplo();
    const saldos = Object.values(ST.saldos());
    saldos.forEach((s) => {
      if (s.disp < 0 || s.fut < 0 || s.resD < 0 || s.resF < 0) throw new Error('saldo negativo em ' + s.codigo);
      if (s.resD > s.disp) throw new Error('reservado no disponível maior que o disponível em ' + s.codigo);
    });
    const porModelo = {};
    S.reservas.filter((r) => r.ativa).forEach((r) => (porModelo[r.modeloId] = (porModelo[r.modeloId] || 0) + r.qtd));
    saldos.forEach((s) => igual(porModelo[s.modeloId] || 0, s.reservado, 'reservas de ' + s.codigo));
    // reserva so em pedido pago e nunca acima do que falta faturar; cancelado nao reserva
    S.pedidos.forEach((p) =>
      p.itens.forEach((it) => {
        if (!ST.modelo(it.modeloId).controlaEstoque) return;
        const res = ST.reservadoItem(it.id);
        if (res > Math.max(0, ST.pendenteItem(it))) throw new Error('reserva acima do que falta faturar: pedido ' + p.numero);
        if (res && (!ST.pedidoPago(p) || p.status === 'CANCELADO')) throw new Error('reserva sem pagamento ou em pedido cancelado: pedido ' + p.numero);
      })
    );
    const cods = new Set(S.pedidos.map((p) => ST.situacaoEstoquePedido(p).cod));
    ['pagamento', 'cd', 'futuro', 'saiu'].forEach((c) => {
      if (!cods.has(c)) throw new Error('nenhum pedido na situação ' + c);
    });
    if (S.negociacoes.some((n) => !n.uf)) throw new Error('negociação sem UF');
    if (S.comissoes.some((c) => c.regra === 'C')) throw new Error('comissão com a Regra C (retirada)');
    if (S.pedidos.some((p) => p.origem === 'OUTRAS' || p.tipoNegocio === 'ALUGUEL')) throw new Error('origem/tipo de negócio retirado nos dados de exemplo');
    if (S.pedidos.length < 100) throw new Error('poucos pedidos gerados: ' + S.pedidos.length);
    if (!S.estornos.length) throw new Error('nenhum estorno de exemplo gerado');
    if (!S.invoices.some((i) => i.status === 'EM_TRANSITO')) throw new Error('sem invoice em trânsito');
    if (!S.ciclos.some((c) => c.status === 'FECHADO')) throw new Error('nenhum ciclo fechado');
    if (S.comissoes.some((c) => c.valorCalculado < 0)) throw new Error('comissão negativa');
  });


  // ---------------------------------------------------------------- 6b. Relatorios
  teste('Relatórios: todos montam sem erro, vários de uma vez; a emissão vai para a auditoria; vendedor só com os próprios dados', () => {
    const RL = V.relatorios;
    const adm = ST.estado().usuarios.find((u) => u.perfil === 'ADM' && u.ativo && !u.sistema);
    const vend = { id: 99999, nome: 'Vendedor Teste', email: 'vt@teste.com', perfil: 'VENDEDOR_INTERNO', vendedorId: 1, ativo: true, extras: {} };
    ST.estado().usuarios.push(vend);
    const ids = RL.catalogo().map((r) => r.id);
    if (ids.length < 15) throw new Error('poucos relatórios no catálogo: ' + ids.length);
    comoUsuario(adm.id);
    RL.filtros.periodo = 'tudo';
    const html = RL.montar(ids);
    if (html.includes('Não foi possível montar')) throw new Error('algum relatório falhou: ' + (html.match(/Não foi possível montar este relatório: [^<]*/) || [''])[0]);
    igual((html.match(/class="rel-secao/g) || []).length, ids.length, 'uma seção por relatório');
    // o total faturado do resumo bate com a soma dos faturamentos liquidos
    const S = ST.estado();
    const fat = S.faturamentos.reduce((s, f) => s + f.itens.reduce((a, i) => a + i.valor - i.valorCancelado, 0), 0);
    if (!RL.montar(['resumo']).includes(U.brl(fat))) throw new Error('valor faturado do resumo diferente da soma dos faturamentos');
    // saidas de maquinas de um dia especifico (30/11/2026)
    const fx = S.faturamentos.find((x) => !x.legado && x.status === 'CONFIRMADO');
    Object.assign(RL.filtros, { periodo: 'dia', dia: fx.data });
    const doDia = RL.montar(['saidasDia']);
    if (!doDia.includes(U.esc(ST.pedido(fx.pedidoId).numero)) || !doDia.includes('Invoice')) throw new Error('saídas do dia sem o pedido ou sem a Invoice de origem');
    RL.filtros.periodo = 'tudo';
    const antes = S.auditoria.length;
    ST.registrarRelatorio(['Resumo gerencial', 'Pedidos do período'], 'Período: todo o histórico');
    igual(S.auditoria.length, antes + 1);
    igual(S.auditoria[S.auditoria.length - 1].operacao, 'GERAR_RELATORIO');
    falha(() => ST.registrarRelatorio([], ''), 'Selecione');
    // 10/12/2026: vendedor interno tambem gera relatorios, mas so com os proprios dados
    comoUsuario(vend.id);
    falha(() => ST.registrarRelatorio(['Auditoria'], '', ['auditoria']), 'Sem permissão');
    ST.registrarRelatorio(['Resumo gerencial'], '', ['resumo']);
    const disp = ids.filter((id) => ST.relatorioPermitido(id));
    ['auditoria', 'acessos', 'movimentos'].forEach((id) => {
      if (disp.includes(id)) throw new Error('vendedor com acesso ao relatório ' + id);
    });
    const doc = RL.montar(ids);
    if (doc.includes('Não foi possível montar')) throw new Error('relatório do vendedor falhou: ' + (doc.match(/Não foi possível montar este relatório: [^<]*/) || [''])[0]);
    igual((doc.match(/class="rel-secao/g) || []).length, disp.length, 'só os relatórios permitidos');
    const cv = V.relatoriosInterno.contexto();
    if (!cv.pedidos.length) throw new Error('cenário sem pedidos do vendedor');
    if (cv.pedidos.some((p) => p.vendedorInternoId !== 1 && p.vendedorExternoId !== 1)) throw new Error('pedido de outro vendedor no relatório');
    if (cv.comissoes.some((c) => c.vendedorId !== 1)) throw new Error('comissão de outro vendedor no relatório (sigilo)');
    if (cv.S.auditoria.length || cv.S.usuarios.length || cv.S.movimentos.length) throw new Error('dados de controle no escopo do vendedor');
    // (o falha() acima desfez uma transacao: o estado e lido de novo com ST.estado())
    const S2 = ST.estado();
    const outraCom = S2.comissoes.find((c) => c.vendedorId !== 1 && cv.pedidos.some((p) => p.id === c.pedidoId));
    if (!outraCom) throw new Error('cenário sem comissão de outro vendedor em pedido do vendedor');
    if (cv.comissoes.some((c) => c.id === outraCom.id)) throw new Error('comissão do outro vendedor do mesmo pedido');
    // externo nao ve a posicao de estoque
    const ext = { id: 99998, nome: 'Externo Teste', email: 'et@teste.com', perfil: 'VENDEDOR_EXTERNO', vendedorId: (S2.vendedores.find((v) => v.categoria === 'EXTERNO') || {}).id, ativo: true, extras: {} };
    S2.usuarios.push(ext);
    comoUsuario(ext.id);
    if (ST.relatorioPermitido('estoque') || RL.montar(['resumo']).includes('Estoque (posição atual)')) throw new Error('vendedor externo vendo o estoque');
    comoUsuario(adm.id);
    S2.usuarios.splice(S2.usuarios.indexOf(ext), 1);
    RL.filtros.periodo = '12m';
    ST.estado().usuarios.splice(ST.estado().usuarios.findIndex((u) => u.id === vend.id), 1);
  });

  // ---------------------------------------------------------------- 6c. Base zerada (23/11/2026)
  teste('Base zerada mantém só vendedores, regra de comissão, modelos, empresas e administradores', () => {
    ST.definirRelogio(null);
    ST.modoGeracao(false);
    try {
      baseZerada();
    } finally {
      V.seedExemplo(); // os testes de acesso a seguir usam os pedidos ficticios
    }
  });
  function baseZerada() {
    const S = V.seed();
    ['clientes', 'pedidos', 'reservas', 'faturamentos', 'cancelamentos', 'invoices', 'movimentos', 'ciclos', 'comissoes', 'ajustes', 'estornos', 'compensacoes', 'negociacoes', 'auditoria', 'importacoes'].forEach((k) => igual(S[k].length, 0, k));
    igual(S.vendedores.map((v) => `${v.nome}/${v.categoria === 'INTERNO' ? 'I' : 'E'}`).join(','), 'Rodrigo/I,Helena/I,Luana/I,Nexa/I,Marcelo/E,Renato/E,Jordana/E,Bianca/E,Otto/E,Valmir/E,Gustavo/E,Nexa/E,Regina/E,Caio/E');
    igual(S.vendedores.filter((v) => v.internoNexa).map((v) => v.nome), ['Jordana', 'Regina', 'Caio'], 'externos que levam a Nexa como interna (09/12/2026)');
    igual(S.vendedores.filter((v) => v.semComissao && v.categoria === 'EXTERNO').map((v) => v.nome), ['Nexa', 'Regina', 'Caio'], 'externos sem comissão');
    igual(S.vendedores.filter((v) => v.semComissao).map((v) => v.nome + '/' + v.categoria), ['Nexa/INTERNO', 'Nexa/EXTERNO', 'Regina/EXTERNO', 'Caio/EXTERNO'], 'Nexa, Regina e Caio sem comissão');
    igual(S.vendedores.filter((v) => v.socio).map((v) => v.nome), ['Gustavo'], 'Gustavo sócio');
    igual(S.params.map((p) => `${p.regra}/${p.papel}/${p.valor}`).join(','), 'A/INTERNO/0.01,B/EXTERNO/0.05,B/INTERNO/50,S/SOCIO/0.01');
    igual(S.empresas.length, 3);
    igual(S.modelos.length, 11);
    igual(S.usuarios.map((u) => u.perfil + ':' + u.email).join(','), 'ADM:admin@exemplo.com,ADM:gestao@exemplo.com,VENDEDOR_INTERNO:vendedor@exemplo.com', 'somente os três acessos (08/12/2026)');
    igual(S.usuarios.map((u) => u.vendedorId), [null, null, ST.vendedorPorNome('Rodrigo', 'INTERNO').id], 'só o vendedor é vinculado a um cadastro');
    Object.values(ST.saldos()).forEach((s) => igual([s.disp, s.fut, s.reservado], [0, 0, 0], 'estoque de ' + s.codigo));
    // inserir estoque: somente Administrador, entra no disponivel, com historico, auditoria e sem duplicidade
    const m6 = ST.modeloPorTexto('6N').id;
    const m8 = ST.modeloPorTexto('8G').id;
    const vend = { id: 99998, nome: 'Vendedor de teste', perfil: 'VENDEDOR_INTERNO', vendedorId: S.vendedores[0].id, ativo: true, extras: {} };
    ST.estado().usuarios.push(vend);
    comoUsuario(vend.id); // vendedor interno
    falha(() => ST.inserirEstoque([{ modeloId: m6, qtd: 5 }], null, 'Contagem física do CD'), 'Sem permissão');
    // (operacao recusada desfaz a transacao e troca o objeto de estado: sempre reler ST.estado())
    ST.estado().usuarios = ST.estado().usuarios.filter((u) => u.id !== vend.id);
    igual(ST.estado().movimentos.length, 0);
    comoUsuario(ST.estado().usuarios[0].id);
    falha(() => ST.inserirEstoque([{ modeloId: m6, qtd: 5 }], null, 'curto'), 'justificativa');
    falha(() => ST.inserirEstoque([{ modeloId: m6, qtd: 0 }], null, 'Contagem física do CD'), 'maior que zero');
    falha(() => ST.inserirEstoque([{ modeloId: m6, qtd: 2 }, { modeloId: m6, qtd: 3 }], null, 'Contagem física do CD'), 'repetido');
    falha(() => ST.inserirEstoque([{ modeloId: ST.modeloPorTexto('PEÇA').id, qtd: 1 }], null, 'Contagem física do CD'), 'controle estoque');
    igual(ST.estado().movimentos.length, 0, 'entradas recusadas não movimentam estoque');
    ST.inserirEstoque([{ modeloId: m6, qtd: 5 }, { modeloId: m8, qtd: 3 }], '2026-11-23', 'Contagem física do CD em 23/11');
    ST.inserirEstoque([{ modeloId: m6, qtd: 2 }], '2026-11-23', 'Segunda entrada do mesmo modelo');
    igual([ST.saldoModelo(m6).livreDisp, ST.saldoModelo(m6).fut, ST.saldoModelo(m8).livreDisp], [7, 0, 3]);
    igual(ST.estado().movimentos.filter((m) => m.tipo === 'ENTRADA_MANUAL').length, 3);
    igual(ST.estado().auditoria.filter((a) => a.operacao === 'INSERIR_ESTOQUE').length, 2);
    // (a base zerada é descartada logo depois)
    // relatorios precisam montar mesmo sem nenhum dado
    comoUsuario(S.usuarios[0].id);
    const RL = V.relatorios;
    RL.filtros.periodo = 'tudo';
    const html = RL.montar(RL.catalogo().map((r) => r.id));
    if (html.includes('Não foi possível montar')) throw new Error('relatório falhou na base vazia: ' + (html.match(/Não foi possível montar este relatório: [^<]*/) || [''])[0]);
    RL.filtros.periodo = '12m';
    // 08/12/2026: base salva fica somente com os tres acessos, uma unica vez
    const acesso = (email) => ST.estado().usuarios.find((u) => u.email === email);
    const hashNovo = acesso('admin@exemplo.com').senha.hash;
    const outro = { id: ST.novoId('usuario'), nome: 'Acesso antigo', email: 'antigo@teste.com', perfil: 'ADM', vendedorId: null, ativo: true, extras: {} };
    ST.estado().usuarios.push(outro);
    Object.assign(acesso('admin@exemplo.com'), { ativo: false, senha: { alg: 'PBKDF2-SHA256', iter: 100000, salt: 'aa', hash: 'antigo' } });
    delete ST.estado().migracoes['2026-12-08-somente-tres-acessos'];
    V.completarAcessosBase();
    igual(ST.estado().usuarios.map((u) => u.email).sort(), ['admin@exemplo.com', 'gestao@exemplo.com', 'vendedor@exemplo.com'], 'demais acessos excluídos');
    igual([acesso('admin@exemplo.com').ativo, acesso('admin@exemplo.com').senha.hash], [true, hashNovo], 'perfil e senha redefinidos');
    igual(ST.nomeUsuario(outro.id), 'Acesso antigo (excluído)', 'nome preservado na auditoria');
    acesso('admin@exemplo.com').senha.hash = 'trocada depois';
    ST.estado().usuarios.push(outro);
    V.completarAcessosBase();
    igual([acesso('admin@exemplo.com').senha.hash, !!acesso('antigo@teste.com')], ['trocada depois', true], 'não roda de novo');
    ST.estado().usuarios = ST.estado().usuarios.filter((u) => u.id !== outro.id);
    ST.estado().auditoria = ST.estado().auditoria.filter((a) => !String(a.justificativa || '').includes('três acessos'));
    // base salva antes de 26/11/2026: ganha Nexa e Gustavo (uma vez so)
    const SA = ST.estado(); // estado atual (as transacoes recusadas acima trocaram o objeto)
    delete SA.migracoes;
    SA.vendedores = SA.vendedores.filter((v) => !['Nexa', 'Gustavo', 'Regina', 'Caio'].includes(v.nome));
    ST.vendedorPorNome('Jordana', 'EXTERNO').internoNexa = false; // base anterior a 09/12/2026
    SA.params = SA.params.filter((p) => p.regra !== 'S');
    // 30/11/2026: o "Vendedor Teste" e o acesso dele sao EXCLUIDOS (nao so inativados)
    const vt = { id: ST.novoId('vendedor'), nome: 'Vendedor Teste', categoria: 'INTERNO', ativo: false };
    SA.vendedores.push(vt);
    SA.usuarios.push({ id: ST.novoId('usuario'), nome: 'Vendedor Teste', email: 'vendedor.teste@exemplo.com', perfil: 'VENDEDOR_INTERNO', vendedorId: vt.id, ativo: false, extras: {} });
    V.completarAcessosBase();
    igual([!!ST.vendedorPorNome('Nexa', 'INTERNO'), !!ST.vendedorPorNome('Gustavo', 'EXTERNO')], [true, true]);
    igual([ST.vendedorPorNome('Nexa', 'INTERNO').semComissao, ST.vendedorPorNome('Nexa', 'EXTERNO').semComissao, ST.vendedorPorNome('Gustavo', 'EXTERNO').socio, ST.estado().params.filter((p) => p.regra === 'S').length], [true, true, true, 1], 'regras do sócio/Nexa aplicadas na base salva');
    igual(['Jordana', 'Regina', 'Caio'].map((n) => !!ST.vendedorPorNome(n, 'EXTERNO').internoNexa), [true, true, true], 'Jordana, Regina e Caio ganham a regra da Nexa na base salva');
    igual(['Regina', 'Caio'].map((n) => !!ST.vendedorPorNome(n, 'EXTERNO').semComissao), [true, true]);
    igual([ST.vendedorPorNome('Vendedor Teste'), ST.estado().usuarios.some((u) => u.email === 'vendedor.teste@exemplo.com')], [undefined, false], 'vendedor e acesso de teste excluídos');
    igual(ST.nomeVendedor(vt.id), 'Vendedor Teste (excluído)', 'nome preservado na auditoria da exclusão');
    igual(ST.estado().auditoria.filter((a) => a.operacao === 'EXCLUIR').length, 2);
    const nVend = ST.estado().vendedores.length;
    V.completarAcessosBase(); // idempotente
    igual(ST.estado().vendedores.length, nVend);
    // com pedido vinculado o cadastro de vendedor nao e apagado (fica inativo); o acesso sai
    const vt2 = { id: ST.novoId('vendedor'), nome: 'Vendedor Teste', categoria: 'INTERNO', ativo: true };
    ST.estado().vendedores.push(vt2);
    ST.estado().pedidos.push({ id: 999999, vendedorInternoId: vt2.id, vendedorExternoId: null, itens: [], pagamentos: [] });
    V.completarAcessosBase();
    igual([!!ST.vendedor(vt2.id), ST.vendedor(vt2.id).ativo], [true, false], 'com histórico: só inativado');
    ST.estado().pedidos.pop();
  }

  // ---------------------------------------------------------------- 7. Login e acessos (assincrono)
  const testeAsync = async (nome, fn) => {
    try {
      await fn();
      resultados.push({ nome, ok: true });
    } catch (e) {
      resultados.push({ nome, ok: false, msg: e.message });
      console.error(nome, e);
    }
  };
  const falhaAsync = async (fn, trecho) => {
    try {
      await fn();
    } catch (e) {
      if (trecho && !e.message.includes(trecho)) throw new Error(`erro inesperado: ${e.message}`);
      return;
    }
    throw new Error('deveria ter sido bloqueado');
  };
  const ADM_EMAIL = 'adm@teste.com'; // acesso criado so para os testes (nenhuma senha real no codigo)

  V.testes.pronto = (async () => {
    await testeAsync('Login: somente os três acessos iniciais; senha guardada apenas como hash', async () => {
      const S = ST.estado();
      igual(ST.acessos().map((u) => u.email).sort(), ['admin@exemplo.com', 'gestao@exemplo.com', 'vendedor@exemplo.com']);
      comoUsuario(ST.acessos().find((x) => x.perfil === 'ADM').id);
      await ST.criarAcesso({ nome: 'Administrador dos testes', email: ADM_EMAIL, senha: 'Admin1234', perfil: 'ADM' });
      await falhaAsync(() => ST.autenticar('vendedor.teste@exemplo.com', 'Vendedor1234'), 'inválidos'); // retirado em 26/11/2026
      if (JSON.stringify(S).includes('Admin1234')) throw new Error('senha em texto puro encontrada nos dados');
      ST.sair();
      await falhaAsync(() => ST.autenticar(ADM_EMAIL, 'errada'), 'inválidos');
      await falhaAsync(() => ST.autenticar('naoexiste@x.com', 'Admin1234'), 'inválidos');
      const u = await ST.autenticar('  Adm@Teste.com ', 'Admin1234');
      igual([u.perfil, ST.usuarioAtual().email], ['ADM', ADM_EMAIL]);
    });
    await testeAsync('Login: 5 tentativas inválidas bloqueiam o acesso', async () => {
      const novo = await ST.criarAcesso({ nome: 'Teste Bloqueio', email: 'bloqueio@teste.com', senha: 'abcd', perfil: 'VENDEDOR_INTERNO' });
      for (let i = 0; i < 4; i++) await falhaAsync(() => ST.autenticar('bloqueio@teste.com', 'x'), 'inválidos');
      await falhaAsync(() => ST.autenticar('bloqueio@teste.com', 'x'), 'bloqueado');
      await falhaAsync(() => ST.autenticar('bloqueio@teste.com', 'abcd'), 'bloqueado');
      await ST.autenticar(ADM_EMAIL, 'Admin1234');
      ST.reativarAcesso(novo.id); // reativar tambem desbloqueia
      await ST.autenticar('bloqueio@teste.com', 'abcd');
      await ST.autenticar(ADM_EMAIL, 'Admin1234');
    });
    await testeAsync('Acessos: ADM adiciona vendedor externo, que vê só as próprias indicações', async () => {
      const marcelo = ST.vendedorPorNome('Marcelo', 'EXTERNO');
      await falhaAsync(() => ST.criarAcesso({ nome: 'X', email: ADM_EMAIL, senha: 'abcd', perfil: 'ADM' }), 'e-mail');
      await falhaAsync(() => ST.criarAcesso({ nome: 'Marcelo', email: 'marcelo@teste.com', senha: '12', perfil: 'VENDEDOR_EXTERNO', vendedorId: marcelo.id }), '4 caracteres');
      await ST.criarAcesso({ nome: 'Marcelo', email: 'marcelo@teste.com', senha: 'senha123', perfil: 'VENDEDOR_EXTERNO', vendedorId: marcelo.id });
      await falhaAsync(() => ST.criarAcesso({ nome: 'Outro', email: 'outro@teste.com', senha: 'abcd', perfil: 'VENDEDOR_EXTERNO', vendedorId: marcelo.id }), 'já está vinculado');
      await ST.autenticar('marcelo@teste.com', 'senha123');
      const vis = ST.pedidosVisiveis();
      if (!vis.length) throw new Error('vendedor externo sem pedidos visíveis');
      igual(vis.every((p) => p.vendedorExternoId === marcelo.id), true);
      igual(ST.comissoesVisiveis().every((c) => c.vendedorId === marcelo.id), true);
      igual([ST.pode('pedido.criar'), ST.pode('faturamento.confirmar'), ST.pode('usuario.gerenciar')], [false, false, false]);
      await ST.autenticar(ADM_EMAIL, 'Admin1234');
    });
    await testeAsync('Acessos: novo vendedor interno cria cadastro de vendedor; permissões adicionais', async () => {
      const u = await ST.criarAcesso({ nome: 'Regina Teste', email: 'regina@teste.com', senha: 'abcd', perfil: 'VENDEDOR_INTERNO', adicionais: ['comissoes'] });
      igual(ST.vendedor(u.vendedorId).categoria, 'INTERNO');
      igual(ST.adicionaisDe(u), ['comissoes']);
      igual(ST.permissoesDe(u).has('comissao.marcar_paga'), true);
      igual(ST.permissoesDe(u).has('usuario.gerenciar'), false);
    });
    await testeAsync('Acessos: remover impede o login; não remove a si mesmo nem o último ADM', async () => {
      const d = ST.acessos().find((u) => u.email === 'marcelo@teste.com');
      ST.removerAcesso(d.id, 'Encerrou a parceria comercial');
      await falhaAsync(() => ST.autenticar('marcelo@teste.com', 'senha123'), 'removido');
      await ST.autenticar(ADM_EMAIL, 'Admin1234');
      const eu = ST.usuarioAtual();
      falha(() => ST.removerAcesso(eu.id, 'Teste de auto remoção'), 'próprio');
      falha(() => ST.editarAcesso(eu.id, { perfil: 'VENDEDOR_INTERNO' }), 'Administrador');
      igual(ST.estado().auditoria.some((a) => a.operacao === 'REMOVER_ACESSO' && a.entidadeId === d.id), true);
    });
    await testeAsync('Alterar a própria senha exige a senha atual', async () => {
      await falhaAsync(() => ST.alterarMinhaSenha('errada', 'nova1', 'nova1'), 'atual');
      await falhaAsync(() => ST.alterarMinhaSenha('Admin1234', 'nova1', 'outra'), 'confirmação');
      await ST.alterarMinhaSenha('Admin1234', 'nova1', 'nova1');
      ST.sair();
      await falhaAsync(() => ST.autenticar(ADM_EMAIL, 'Admin1234'), 'inválidos');
      await ST.autenticar(ADM_EMAIL, 'nova1');
    });
  })()
    .catch((e) => resultados.push({ nome: 'Execução dos testes assíncronos', ok: false, msg: e.message }));
})(window.VDM);
