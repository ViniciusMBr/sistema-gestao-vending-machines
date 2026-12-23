/*
 * Pedidos: validacao, criacao, edicao, pagamentos, situacao e cancelamento.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, exigir, uid } = N;

  // --------------------------------------------------------------------------
  // PEDIDOS
  // --------------------------------------------------------------------------
  /**
   * Vendedor externo (decisoes de 19/11/2026): opcional; quando existe, a venda e sempre uma indicacao
   * (Regra B). Lead Meta e venda propria nao tem vendedor externo. Indicacao sem externo = venda do interno.
   */
  const validarExterno = (origem, externoId) => {
    if (!externoId) return;
    if ((ST.vendedor(externoId) || {}).categoria !== 'EXTERNO') throw new Error('O vendedor externo informado não está cadastrado como externo.');
    if (origem !== 'INDICACAO_EXTERNA') throw new Error('Pedido com vendedor externo deve ter a origem “Indicação de vendedor externo”. Lead Meta, venda própria e Nexa não têm vendedor externo.');
  };
  /** Venda do Gustavo, da Jordana, da Regina ou do Caio (externos): o vendedor interno e sempre a Nexa (26/11 e 09/12/2026). */
  const aplicarRegraSocio = (d) => {
    if (!d.vendedorExternoId || !ST.exigeInternoNexa(d.vendedorExternoId)) return;
    const nexa = ST.internoDoSocio();
    if (!nexa) throw new Error(`Venda de ${ST.nomeVendedor(d.vendedorExternoId)} exige a Nexa como vendedora interna, mas ela não está cadastrada/ativa.`);
    d.vendedorInternoId = nexa.id;
  };
  /**
   * d.historico (10/12/2026, so a carga historica da planilha): empresa vendedora e/ou numero do pedido podem
   * vir em branco; o pedido fica marcado e os campos sao preenchidos depois em "Completar dados"
   * (ST.completarPedido). Pedido novo (tela/API) continua exigindo os dois.
   */
  const validarPedido = (d) => {
    aplicarRegraSocio(d);
    if (!d.empresaId && !d.historico) throw new Error('Informe a empresa vendedora.');
    if (d.empresaId && !ST.empresa(d.empresaId)) throw new Error('Empresa vendedora inválida.');
    if (!String(d.numero || '').trim() && !d.historico) throw new Error('Informe o número do pedido.');
    if (!d.dataPedido) throw new Error('Informe a data do pedido.');
    if (!U.dataIsoValida(d.dataPedido)) throw new Error('Data do pedido inválida.');
    if (!d.clienteNome && !d.clienteId) throw new Error('Informe o cliente.');
    if (!d.origem) throw new Error('Informe a origem da venda.');
    if (!ST.ORIGENS.some((o) => o.value === d.origem)) throw new Error('Origem da venda inválida.');
    // carga historica (18/12/2026): a planilha tem pedido sem vendedor (ex.: comodato de projeto)
    if (!d.vendedorInternoId && !d.historico) throw new Error('Informe o vendedor interno responsável.');
    const interno = d.vendedorInternoId ? ST.vendedor(d.vendedorInternoId) : null;
    if (d.vendedorInternoId && (!interno || interno.categoria !== 'INTERNO')) throw new Error('O vendedor interno informado não está cadastrado como interno.');
    validarExterno(d.origem, d.vendedorExternoId);
    if (d.tipoNegocio && !ST.TIPOS_NEGOCIO.some((t) => t.value === d.tipoNegocio)) throw new Error('Tipo de negócio inválido.');
    if (!d.itens || !d.itens.length) throw new Error('Informe ao menos um item.');
    d.itens.forEach((i) => {
      if (!i.modeloId) throw new Error('Item sem modelo.');
      if (!ST.modelo(i.modeloId)) throw new Error('Modelo do item não cadastrado.');
      const q = Number(i.quantidade);
      if (!Number.isInteger(q) || q <= 0) throw new Error('A quantidade deve ser um número inteiro maior que zero.');
      const v = Number(i.valorTotal);
      if (!Number.isFinite(v) || v < 0) throw new Error('Valor do item inválido.');
    });
    // carga historica (18/12/2026): cada linha da planilha e um pedido, mesmo com o nº repetido
    if (d.empresaId && String(d.numero || '').trim() && !d.historico) {
      const dup = N.S.pedidos.find((p) => p.empresaId === Number(d.empresaId) && U.normaliza(p.numero) === U.normaliza(d.numero));
      if (dup) throw new Error(`Já existe o pedido ${d.numero} para esta empresa vendedora.`);
    }
  };
  /** Numero para exibir: pedido historico sem numero aparece como "Sem nº" (com o id interno). */
  ST.numeroPedido = (p) => (!p ? '—' : p.numero || `Sem nº (#${p.id})`);
  ST.nomeEmpresa = (id) => (ST.empresa(id) || {}).nome || 'Em branco';
  /** Pedido da carga historica com empresa vendedora ou numero do pedido em branco. */
  ST.pedidoIncompleto = (p) => !p.empresaId || !String(p.numero || '').trim();

  /**
   * Enderecos do pedido (10/12/2026): o 1o e o endereco do cliente (obrigatorio em pedido novo); os demais sao
   * enderecos de coleta adicionais do mesmo cliente (opcionais). Cada um e um texto livre (rua, nº, bairro,
   * cidade/UF, CEP), como na coluna "Endereço" da planilha.
   */
  const MAX_ENDERECOS = 5;
  const limparEnderecos = (lista) =>
    (Array.isArray(lista) ? lista : [])
      .map((x) => String(typeof x === 'string' ? x : (x && x.texto) || '').replace(/\s+/g, ' ').trim())
      .filter((t, i) => t || i === 0)
      .slice(0, MAX_ENDERECOS + 1);
  const validarEnderecos = (lista) => {
    if (!lista.length || !lista[0]) throw new Error('Informe o endereço do cliente (pelo menos um endereço é obrigatório).');
    if (lista.length > MAX_ENDERECOS) throw new Error(`No máximo ${MAX_ENDERECOS} endereços por pedido.`);
    lista.forEach((t) => {
      if (t.length < 8) throw new Error(`Endereço muito curto: “${t}”. Informe rua, número, bairro e cidade.`);
      if (t.length > 300) throw new Error('Endereço muito longo (máximo 300 caracteres).');
    });
    if (new Set(lista.map((t) => U.normaliza(t))).size !== lista.length) throw new Error('Há endereços repetidos no pedido.');
  };
  const montarEnderecos = (lista) => lista.map((texto, i) => ({ id: novoId('endereco'), tipo: i === 0 ? 'CLIENTE' : 'COLETA', texto }));
  /** Guarda no cadastro do cliente os enderecos usados (sugestoes no proximo pedido). */
  const lembrarEnderecosCliente = (cliente, lista) => {
    if (!cliente) return;
    cliente.enderecos = cliente.enderecos || [];
    lista.forEach((t) => {
      if (t && !cliente.enderecos.some((x) => U.normaliza(x) === U.normaliza(t))) cliente.enderecos.push(t);
    });
    if (lista[0]) cliente.endereco = lista[0];
  };
  ST.rotuloEndereco = (e, i) => (i === 0 ? 'Endereço do cliente' : `Endereço de coleta ${i + 1}`);
  ST.enderecosPedido = (p) => (p.enderecos || []).filter((e) => e.texto);
  ST.pedidoSemEndereco = (p) => !ST.enderecosPedido(p).length;

  /** Cria pedido. Nao movimenta estoque; se ja houver pagamento confirmado, reserva o pedido inteiro. */
  const criarPedidoInterno = (d, data) => {
    validarPedido(d);
    const cliente = d.clienteId ? ST.cliente(d.clienteId) : ST.obterOuCriarCliente({ nome: d.clienteNome, documento: d.documento, uf: d.uf, cidade: d.cidade, telefone: d.telefone, segmento: d.segmento });
    const p = {
      id: novoId('pedido'),
      empresaId: d.empresaId ? Number(d.empresaId) : null,
      numero: String(d.numero || '').trim(),
      processo: d.processo || '',
      dataPedido: d.dataPedido,
      clienteId: cliente.id,
      origem: d.origem,
      vendedorInternoId: d.vendedorInternoId ? Number(d.vendedorInternoId) : null,
      vendedorExternoId: d.vendedorExternoId ? Number(d.vendedorExternoId) : null,
      tipoNegocio: d.tipoNegocio || 'VENDA',
      // transporte (planilha: colunas "Transportadora"; decisao de 19/11/2026: fica no pedido)
      transportadora: String(d.transportadora || '').trim(),
      rastreio: String(d.rastreio || '').trim(),
      status: 'EM_ABERTO',
      situacaoFat: 'NAO_FATURADO',
      observacoes: d.observacoes || '',
      itens: d.itens.map((i) => {
        const q = Number(i.quantidade);
        const vt = U.round2(Number(i.valorTotal));
        return { id: novoId('pedidoItem'), modeloId: Number(i.modeloId), quantidade: q, valorUnitario: U.round2(vt / q), valorTotal: vt, qtdFaturada: 0, qtdCancelada: 0 };
      }),
      // data = dia em que foi pago (PAGO); previsao = quando o cliente deve pagar o saldo (PENDENTE)
      pagamentos: (d.pagamentos || [])
        .filter((g) => Number(g.valor) > 0)
        .map((g) => ({ id: novoId('pagamento'), forma: g.forma, valor: U.round2(Number(g.valor)), parcelas: Number(g.parcelas) || 1, status: g.status || 'PENDENTE', data: (g.status || 'PENDENTE') === 'PAGO' ? g.data || '' : '', previsao: (g.status || 'PENDENTE') === 'PAGO' ? '' : g.previsao || '' })),
      anexos: [],
      enderecos: montarEnderecos(limparEnderecos(d.enderecos).filter(Boolean)),
      negociacaoId: null,
      origemImportacao: d.origemImportacao || null,
      criadoEm: agora(),
      criadoPor: uid(),
    };
    p.valorTotal = U.round2(p.itens.reduce((s, i) => s + i.valorTotal, 0));
    N.S.pedidos.push(p);
    lembrarEnderecosCliente(cliente, p.enderecos.map((e) => e.texto));
    auditar('Pedidos', 'pedido', p.id, 'CRIAR', { depois: `${ST.numeroPedido(p)} – ${cliente.nome} – ${U.brl(p.valorTotal)}` });
    if (d.reservar !== false) N.reservarSePago(p, data);
    return p;
  };
  ST.criarPedidoInterno = criarPedidoInterno;
  /**
   * Pagamentos informados no cadastro de um pedido novo (tela/API): forma e status validos, sem valores
   * negativos e sem passar do total. Linhas com valor zero/vazio sao ignoradas (a carga historica nao passa aqui).
   */
  const validarPagamentosNovoPedido = (d) => {
    const lancados = (d.pagamentos || []).filter((g) => g.valor !== '' && g.valor != null && Number(g.valor) !== 0);
    let soma = 0;
    lancados.forEach((g) => {
      const v = Number(g.valor);
      if (!Number.isFinite(v) || v < 0) throw new Error('Valor de pagamento inválido.');
      if (!ST.FORMAS_PAGAMENTO.includes(g.forma)) throw new Error('Forma de pagamento inválida.');
      if (!['PAGO', 'PENDENTE'].includes(g.status || 'PENDENTE')) throw new Error('Status do pagamento inválido.');
      if (g.data && !U.dataIsoValida(g.data)) throw new Error('Data do pagamento inválida.');
      if (g.previsao && !U.dataIsoValida(g.previsao)) throw new Error('Previsão de pagamento inválida.');
      soma += v;
    });
    const total = (d.itens || []).reduce((s, i) => s + Number(i.valorTotal), 0);
    if (soma > total + 0.01) throw new Error(`A soma dos pagamentos (${U.brl(soma)}) passaria do total do pedido (${U.brl(total)}).`);
  };
  ST.criarPedido = (d) =>
    tx(() => {
      exigir('pedido.criar');
      const u = ST.usuarioAtual();
      d = Object.assign({}, d, { historico: false }); // pedido novo sempre com empresa e numero
      aplicarRegraSocio(d);
      if (!ST.pode('pedido.editar_todos') && u.vendedorId && Number(d.vendedorInternoId) !== u.vendedorId)
        throw new Error(ST.exigeInternoNexa(d.vendedorExternoId) ? `Vendas de ${ST.nomeVendedor(d.vendedorExternoId)} são registradas com a Nexa como vendedora interna: peça ao administrador para cadastrar.` : 'Vendedores só podem cadastrar pedidos sob a própria responsabilidade.');
      validarPedido(d);
      validarEnderecos(limparEnderecos(d.enderecos));
      validarPagamentosNovoPedido(d);
      return criarPedidoInterno(d);
    });

  /**
   * Enderecos do pedido (10/12/2026): disponivel para TODOS os perfis (Administrador, vendedor interno e externo),
   * em qualquer pedido que o usuario enxerga. Substitui a lista inteira: o 1o (endereco do cliente) e obrigatorio;
   * os demais sao enderecos de coleta. Pedido cancelado nao muda. Cada inclusao, alteracao ou retirada vai para a auditoria.
   */
  ST.salvarEnderecos = (pedidoId, lista) =>
    tx(() => {
      const p = N.pedidoOuErro(pedidoId);
      if (!ST.pedidosVisiveis().includes(p)) throw new Error('Sem permissão para este pedido.');
      if (p.status === 'CANCELADO') throw new Error('Pedido cancelado: os endereços não podem ser alterados.');
      const nova = limparEnderecos(lista);
      validarEnderecos(nova);
      const antes = ST.enderecosPedido(p);
      const n = Math.max(antes.length, nova.length);
      let mudou = false;
      for (let i = 0; i < n; i++) {
        const a = antes[i] ? antes[i].texto : '';
        const b = nova[i] || '';
        if (a !== b) {
          mudou = true;
          auditar('Pedidos', 'pedido', p.id, 'EDITAR', { campo: ST.rotuloEndereco(null, i).toLowerCase(), antes: a || '(sem endereço)', depois: b || '(retirado)' });
        }
      }
      if (!mudou) return p;
      p.enderecos = nova.map((texto, i) => (antes[i] && antes[i].texto === texto ? antes[i] : { id: novoId('endereco'), tipo: i === 0 ? 'CLIENTE' : 'COLETA', texto }));
      lembrarEnderecosCliente(ST.cliente(p.clienteId), nova);
      return p;
    });

  /**
   * Completar dados em branco da carga historica (10/12/2026): preenche empresa vendedora e/ou numero do pedido
   * SOMENTE quando o campo esta vazio (o que ja foi informado nao muda por aqui). Vale tambem para pedido
   * faturado ou cancelado, pois so completa a identificacao. Respeita a unicidade (empresa, numero) e fica na auditoria.
   */
  ST.completarPedido = (id, campos) =>
    tx(() => {
      const p = N.pedidoOuErro(id);
      if (!N.podeEditarPedido(p)) throw new Error('Sem permissão para editar este pedido.');
      const empresaId = campos && campos.empresaId ? Number(campos.empresaId) : null;
      const numero = String((campos && campos.numero) || '').trim();
      if (!empresaId && !numero) throw new Error('Informe a empresa vendedora ou o número do pedido.');
      if (empresaId) {
        if (p.empresaId) throw new Error('A empresa vendedora deste pedido já está preenchida.');
        if (!ST.empresa(empresaId)) throw new Error('Empresa vendedora inválida.');
      }
      if (numero && String(p.numero || '').trim()) throw new Error('O número deste pedido já está preenchido.');
      const empFinal = empresaId || p.empresaId;
      const numFinal = numero || p.numero;
      if (empFinal && numFinal && N.S.pedidos.some((x) => x.id !== p.id && x.empresaId === empFinal && U.normaliza(x.numero) === U.normaliza(numFinal)))
        throw new Error(`Já existe o pedido ${numFinal} para a empresa ${ST.nomeEmpresa(empFinal)}.`);
      if (empresaId) {
        p.empresaId = empresaId;
        auditar('Pedidos', 'pedido', p.id, 'COMPLETAR_DADOS', { campo: 'empresa vendedora', antes: '(em branco)', depois: ST.nomeEmpresa(empresaId), justificativa: 'Campo em branco na carga histórica' });
      }
      if (numero) {
        p.numero = numero;
        auditar('Pedidos', 'pedido', p.id, 'COMPLETAR_DADOS', { campo: 'nº do pedido', antes: '(em branco)', depois: numero, justificativa: 'Campo em branco na carga histórica' });
      }
      return p;
    });

  /** Unicos campos que a edicao altera (o resto do pedido muda por operacoes proprias, com suas regras). */
  const CAMPOS_EDITAVEIS = ['processo', 'tipoNegocio', 'origem', 'vendedorInternoId', 'vendedorExternoId', 'transportadora', 'rastreio', 'observacoes'];

  ST.editarPedido = (id, campos) =>
    tx(() => {
      const p = N.pedidoOuErro(id);
      if (!N.podeEditarPedido(p)) throw new Error('Sem permissão para editar este pedido.');
      if (p.status === 'CANCELADO') throw new Error('Pedido cancelado não pode ser editado.');
      const faturado = p.itens.some((i) => i.qtdFaturada > 0);
      const bloqueados = ['origem', 'vendedorInternoId', 'vendedorExternoId'];
      const { modelos, valores, ...simples } = campos;
      const proibido = Object.keys(simples).find((k) => !CAMPOS_EDITAVEIS.includes(k));
      if (proibido) throw new Error(`O campo “${proibido}” não pode ser alterado pela edição do pedido.`);
      // venda do socio: o interno passa a ser a Nexa
      const extFinal = 'vendedorExternoId' in simples ? simples.vendedorExternoId : p.vendedorExternoId;
      if (ST.exigeInternoNexa(extFinal)) {
        const alvo = { vendedorExternoId: extFinal };
        aplicarRegraSocio(alvo);
        if (Number(p.vendedorInternoId) !== alvo.vendedorInternoId) simples.vendedorInternoId = alvo.vendedorInternoId;
      }
      if ('vendedorInternoId' in simples && Number(simples.vendedorInternoId) !== Number(p.vendedorInternoId) && !ST.pode('pedido.editar_todos'))
        throw new Error(ST.exigeInternoNexa(extFinal) ? `Vendas de ${ST.nomeVendedor(extFinal)} ficam com a Nexa como vendedora interna: só o administrador pode fazer essa alteração.` : 'Só o administrador pode trocar o vendedor interno.');
      Object.entries(simples).forEach(([k, v]) => {
        if (faturado && bloqueados.includes(k) && String(p[k] || '') !== String(v || '')) throw new Error('Após o faturamento, origem e vendedores só podem ser alterados pelo ADM via procedimento de exceção.');
      });
      if ('vendedorInternoId' in simples && Number(simples.vendedorInternoId) !== Number(p.vendedorInternoId) && (ST.vendedor(simples.vendedorInternoId) || {}).categoria !== 'INTERNO')
        throw new Error('O vendedor interno informado não está cadastrado como interno.');
      if (simples.origem && !ST.ORIGENS.some((o) => o.value === simples.origem)) throw new Error('Origem da venda inválida.');
      if (simples.tipoNegocio && !ST.TIPOS_NEGOCIO.some((t) => t.value === simples.tipoNegocio)) throw new Error('Tipo de negócio inválido.');
      validarExterno('origem' in simples ? simples.origem : p.origem, 'vendedorExternoId' in simples ? simples.vendedorExternoId : p.vendedorExternoId);
      // Troca do modelo da VDM em um item: so antes de faturar o item (o faturado ja saiu do CD e gerou comissao).
      Object.entries(modelos || {}).forEach(([itemId, modeloId]) => {
        const it = p.itens.find((i) => i.id === Number(itemId));
        const novo = ST.modelo(modeloId);
        if (!it || !novo) throw new Error('Item ou modelo inválido.');
        if (novo.id === it.modeloId) return;
        if (!novo.ativo) throw new Error(`O modelo ${novo.codigo} está inativo.`);
        if (it.qtdFaturada > 0) throw new Error(`O item ${ST.codigoModelo(it.modeloId)} já foi faturado: o modelo não pode mais ser trocado.`);
        const antes = ST.codigoModelo(it.modeloId);
        N.liberarReservas(p, it, null, 'FUTURO', `troca de modelo ${antes} → ${novo.codigo}`);
        it.modeloId = novo.id;
        auditar('Pedidos', 'pedido', p.id, 'EDITAR', { campo: 'modelo da VDM', antes, depois: novo.codigo });
        if (N.pedidoPago(p)) N.reservarItem(p, it);
      });
      /**
       * Alterar o valor de um item (21/12/2026): so antes de faturar (o faturado ja gerou comissao sobre
       * o valor daquele momento). O novo total do pedido nao pode ficar abaixo do que ja foi lancado em
       * pagamentos (pagos ou pendentes), para nao violar "soma dos pagamentos nao passa do total".
       */
      if (valores && Object.keys(valores).length) {
        const jaLancado = p.pagamentos.reduce((s, g) => s + g.valor, 0);
        let novoTotal = p.valorTotal;
        Object.entries(valores).forEach(([itemId, valorTotal]) => {
          const it = p.itens.find((i) => i.id === Number(itemId));
          if (!it) throw new Error('Item inválido.');
          const vt = U.round2(Number(valorTotal));
          if (!Number.isFinite(vt) || vt < 0) throw new Error('Valor do item inválido.');
          if (U.round2(vt) === U.round2(it.valorTotal)) return;
          if (it.qtdFaturada > 0) throw new Error(`O item ${ST.codigoModelo(it.modeloId)} já foi faturado: o valor não pode mais ser alterado.`);
          novoTotal = U.round2(novoTotal - it.valorTotal + vt);
        });
        if (novoTotal < jaLancado - 0.01) throw new Error(`O novo total (${U.brl(novoTotal)}) ficaria abaixo do que já foi lançado em pagamentos (${U.brl(jaLancado)}).`);
        Object.entries(valores).forEach(([itemId, valorTotal]) => {
          const it = p.itens.find((i) => i.id === Number(itemId));
          const vt = U.round2(Number(valorTotal));
          if (U.round2(vt) === U.round2(it.valorTotal)) return;
          const antes = U.brl(it.valorTotal);
          it.valorTotal = vt;
          it.valorUnitario = U.round2(vt / it.quantidade);
          auditar('Pedidos', 'pedido', p.id, 'EDITAR', { campo: `valor de ${ST.codigoModelo(it.modeloId)}`, antes, depois: U.brl(vt) });
        });
        p.valorTotal = U.round2(p.itens.reduce((s, i) => s + i.valorTotal, 0));
      }
      Object.entries(simples).forEach(([k, v]) => {
        const antes = p[k];
        const novo = ['vendedorInternoId', 'vendedorExternoId'].includes(k) ? (v ? Number(v) : null) : v;
        if (String(antes == null ? '' : antes) !== String(novo == null ? '' : novo)) {
          p[k] = novo;
          auditar('Pedidos', 'pedido', p.id, 'EDITAR', { campo: k, antes: String(antes == null ? '' : antes), depois: String(novo == null ? '' : novo) });
        }
      });
    });

  ST.registrarPagamento = (pedidoId, g) =>
    tx(() => {
      const p = N.pedidoOuErro(pedidoId);
      if (!N.podeEditarPedido(p)) throw new Error('Sem permissão.');
      if (!(Number(g.valor) > 0)) throw new Error('Informe o valor.');
      if (p.status === 'CANCELADO') throw new Error('Pedido cancelado.');
      if (!ST.FORMAS_PAGAMENTO.includes(g.forma)) throw new Error('Forma de pagamento inválida.');
      if (!['PAGO', 'PENDENTE'].includes(g.status)) throw new Error('Status do pagamento inválido.');
      if (g.data && !U.dataIsoValida(g.data)) throw new Error(g.status === 'PAGO' ? 'Data do pagamento inválida.' : 'Previsão de pagamento inválida.');
      const jaLancado = p.pagamentos.reduce((s, x) => s + x.valor, 0);
      if (jaLancado + Number(g.valor) > p.valorTotal + 0.01) throw new Error(`A soma dos pagamentos (${U.brl(jaLancado + Number(g.valor))}) passaria do total do pedido (${U.brl(p.valorTotal)}).`);
      // PAGO: `data` = dia do pagamento (padrao hoje). PENDENTE: `data` informada vira a previsao de pagamento.
      const pg = { id: novoId('pagamento'), pedidoId: p.id, forma: g.forma, valor: U.round2(Number(g.valor)), parcelas: Number(g.parcelas) || 1, status: g.status, data: g.status === 'PAGO' ? g.data || hoje() : '', previsao: g.status === 'PAGO' ? '' : g.data || g.previsao || '' };
      p.pagamentos.push(pg);
      auditar('Pedidos', 'pagamento', pg.id, 'CRIAR', { depois: `Pedido ${p.numero}: ${pg.forma} ${U.brl(pg.valor)} (${pg.status}${pg.data ? ' em ' + U.fmtDate(pg.data) : ''}${pg.previsao ? ', previsão ' + U.fmtDate(pg.previsao) : ''})` });
      return resumoReserva(N.reservarSePago(p));
    });
  /** Valor recebido (pagamentos PAGO) e saldo que o cliente ainda deve. */
  ST.recebidoPedido = (p) => U.round2(p.pagamentos.filter((g) => g.status === 'PAGO').reduce((s, g) => s + g.valor, 0));
  ST.saldoAReceber = (p) => (p.status === 'CANCELADO' ? 0 : Math.max(0, U.round2(p.valorTotal - ST.recebidoPedido(p))));
  /** Proxima previsao de pagamento entre os pagamentos pendentes ('' se nao houver). */
  ST.previsaoSaldo = (p) => p.pagamentos.filter((g) => g.status === 'PENDENTE' && g.previsao).map((g) => g.previsao).sort()[0] || '';
  ST.marcarPagamentoPago = (pedidoId, pgId, dataPagamento) =>
    tx(() => {
      const p = N.pedidoOuErro(pedidoId);
      if (!N.podeEditarPedido(p)) throw new Error('Sem permissão.');
      if (p.status === 'CANCELADO') throw new Error('Pedido cancelado.');
      const pg = p.pagamentos.find((x) => x.id === pgId);
      if (!pg) throw new Error('Pagamento não encontrado neste pedido.');
      if (pg.status === 'PAGO') throw new Error('Este pagamento já está marcado como pago.');
      if (dataPagamento && !U.dataIsoValida(dataPagamento)) throw new Error('Data do pagamento inválida.');
      pg.status = 'PAGO';
      pg.data = dataPagamento || hoje();
      auditar('Pedidos', 'pagamento', pg.id, 'EDITAR', { campo: 'status', antes: 'PENDENTE', depois: `PAGO em ${U.fmtDate(pg.data)}` });
      return resumoReserva(N.reservarSePago(p));
    });
  /** Soma o resultado das reservas feitas ({d, f, falta}) para a mensagem ao usuario. */
  const resumoReserva = (rs) => rs.reduce((a, r) => ({ d: a.d + r.d, f: a.f + r.f, falta: a.falta + r.falta }), { d: 0, f: 0, falta: 0 });

  /**
   * Situacao das maquinas do pedido (cod para filtros + rotulo/tom para exibir):
   * aguardando pagamento · reservado no CD · vendido no estoque futuro · sem maquina · faturado (saiu do CD)
   */
  ST.situacaoEstoquePedido = (p) => {
    if (p.status === 'CANCELADO') return { cod: '' };
    let need = 0, resD = 0, resF = 0, saiu = 0;
    p.itens.forEach((i) => {
      if (!(ST.modelo(i.modeloId) || {}).controlaEstoque) return;
      need += Math.max(0, N.pendenteItem(i));
      saiu += i.qtdFaturada - i.qtdCancelada;
      resD += N.reservadoItem(i.id, 'DISPONIVEL');
      resF += N.reservadoItem(i.id, 'FUTURO');
    });
    if (!need) return saiu > 0 ? { cod: 'saiu', rotulo: 'Faturado (saiu do CD)', tom: 'neutro' } : { cod: '' };
    if (!N.pedidoPago(p) && !resD && !resF) return { cod: 'pagamento', rotulo: 'Aguardando pagamento', tom: 'neutro' };
    if (resD >= need) return { cod: 'cd', rotulo: 'Reservado no CD', tom: 'ok' };
    if (resD + resF >= need) return { cod: 'futuro', rotulo: resD ? 'Parte no estoque futuro' : 'Vendido no estoque futuro', tom: 'info' };
    return { cod: 'sem', rotulo: `Sem máquina (${need - resD - resF})`, tom: 'erro' };
  };

  const atualizarStatusPedido = (p) => {
    if (p.status === 'CANCELADO') return;
    const efetivo = p.itens.reduce((s, i) => s + i.quantidade - i.qtdCancelada, 0);
    const liquido = p.itens.reduce((s, i) => s + i.qtdFaturada - i.qtdCancelada, 0);
    const pendente = p.itens.reduce((s, i) => s + N.pendenteItem(i), 0);
    const antes = p.status;
    if (efetivo === 0) p.status = 'CANCELADO';
    else if (pendente === 0 && liquido > 0) p.status = 'FATURADO';
    else p.status = 'EM_ABERTO';
    p.situacaoFat = liquido === 0 ? 'NAO_FATURADO' : pendente > 0 ? 'PARCIAL' : 'TOTAL';
    if (antes !== p.status) auditar('Pedidos', 'pedido', p.id, 'EDITAR', { campo: 'status', antes, depois: p.status });
  };

  ST.cancelarPedido = (pedidoId, motivo) =>
    tx(() => {
      exigir('pedido.cancelar');
      const p = N.pedidoOuErro(pedidoId);
      if (p.status === 'CANCELADO') throw new Error('Este pedido já está cancelado.');
      motivo = N.exigirTexto(motivo, 'Motivo obrigatório (mínimo 10 caracteres).');
      const liquido = p.itens.reduce((s, i) => s + i.qtdFaturada - i.qtdCancelada, 0);
      if (liquido > 0) throw new Error('Há quantidade faturada: cancele/estorne o faturamento antes de cancelar o pedido.');
      p.itens.forEach((it) => N.liberarReservas(p, it, null, 'FUTURO', 'pedido cancelado'));
      const antes = p.status;
      p.status = 'CANCELADO';
      p.motivoCancelamento = motivo;
      N.S.cancelamentos.push({ id: novoId('cancelamento'), pedidoId: p.id, faturamentoId: null, tipo: 'TOTAL', motivo, data: hoje(), itens: [], usuarioId: uid() });
      auditar('Pedidos', 'pedido', p.id, 'CANCELAR', { campo: 'status', antes, depois: 'CANCELADO', justificativa: motivo });
    });

  Object.assign(N, { atualizarStatusPedido });
})(window.VDM);
