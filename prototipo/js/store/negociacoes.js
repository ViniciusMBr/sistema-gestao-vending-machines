/*
 * Negociacoes comerciais e leads.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, porId, exigir, uid } = N;

  // --------------------------------------------------------------------------
  // NEGOCIACOES / LEADS
  // --------------------------------------------------------------------------
  ST.possiveisDuplicidades = (telefone, nome, ignorarId) => {
    const tel = U.digitos(telefone);
    const n = U.normaliza(nome);
    const r = [];
    N.S.negociacoes.forEach((x) => {
      if (x.id === ignorarId) return;
      if ((tel && tel.length >= 8 && U.digitos(x.telefone) === tel) || (n && U.normaliza(x.clienteNome) === n)) r.push(`Negociação #${x.id} (${x.clienteNome} – ${ST.STATUS_NEGOCIACAO[x.status]})`);
    });
    N.S.clientes.forEach((c) => {
      if ((tel && tel.length >= 8 && c.telefone === tel) || (n && U.normaliza(c.nome) === n)) r.push(`Cliente cadastrado: ${c.nome}`);
    });
    return r;
  };
  const criarNegociacaoInterno = (d, data) => {
    if (!d.clienteNome) throw new Error('Informe o cliente.');
    if (d.origem === 'VENDEDOR_EXTERNO' && !d.vendedorExternoId) throw new Error('Informe o vendedor externo.');
    const n = {
      id: novoId('negociacao'),
      origem: d.origem,
      vendedorExternoId: d.vendedorExternoId ? Number(d.vendedorExternoId) : null,
      vendedorInternoId: d.vendedorInternoId ? Number(d.vendedorInternoId) : null,
      clienteNome: d.clienteNome,
      telefone: U.digitos(d.telefone),
      // UF do cliente: informada ou deduzida do DDD do telefone (usada no mapa do dashboard)
      uf: String(d.uf || '').trim().toUpperCase() || U.ufDoDDD(d.telefone),
      modeloId: d.modeloId ? Number(d.modeloId) : null,
      quantidade: Number(d.quantidade) || null,
      valor: Number(d.valor) || null,
      dataEnvio: d.dataEnvio || data || hoje(),
      dataInicio: d.dataInicio || '',
      status: d.status || 'NOVO_LEAD',
      pedidoId: d.pedidoId || null,
      obs: d.obs || '',
      historico: [{ de: null, para: d.status || 'NOVO_LEAD', obs: 'Criação', usuarioId: uid(), em: agora() }],
    };
    N.S.negociacoes.push(n);
    auditar('Negociações', 'negociacao', n.id, 'CRIAR', { depois: n.clienteNome });
    return n;
  };
  ST.criarNegociacaoInterno = criarNegociacaoInterno;

  const validarNegociacaoNova = (d) => {
    if (!Object.keys(ST.ORIGENS_NEGOCIACAO).includes(d.origem)) throw new Error('Origem da negociação inválida.');
    if (d.vendedorExternoId && (ST.vendedor(d.vendedorExternoId) || {}).categoria !== 'EXTERNO') throw new Error('O vendedor externo informado não está cadastrado como externo.');
    if (d.vendedorInternoId && (ST.vendedor(d.vendedorInternoId) || {}).categoria !== 'INTERNO') throw new Error('O vendedor interno informado não está cadastrado como interno.');
    if (d.modeloId && !ST.modelo(d.modeloId)) throw new Error('Modelo de interesse não cadastrado.');
    if (d.quantidade !== '' && d.quantidade != null && (!Number.isInteger(Number(d.quantidade)) || Number(d.quantidade) < 1)) throw new Error('A quantidade deve ser um número inteiro maior que zero.');
    if (d.valor !== '' && d.valor != null && (!Number.isFinite(Number(d.valor)) || Number(d.valor) < 0)) throw new Error('Valor estimado inválido.');
    if (d.dataEnvio && !U.dataIsoValida(d.dataEnvio)) throw new Error('Data de envio inválida.');
  };
  ST.criarNegociacao = (d) =>
    tx(() => {
      exigir('negociacao.editar');
      const u = ST.usuarioAtual();
      // vendedor externo so registra indicacoes em seu proprio nome
      if (u.perfil === 'VENDEDOR_EXTERNO') d = Object.assign({}, d, { origem: 'VENDEDOR_EXTERNO', vendedorExternoId: u.vendedorId });
      validarNegociacaoNova(d);
      // cadastro manual sempre comeca como novo lead (a conversao vincula o pedido)
      return criarNegociacaoInterno(Object.assign({}, d, { status: 'NOVO_LEAD', pedidoId: null }));
    });
  /**
   * Importacao de leads da planilha (09/12/2026): cria SOMENTE negociacoes (nao cria pedido, cliente, reserva
   * nem comissao). `regs` vem da analise (V.importacaoInterno.analisarLeads); so as linhas OK entram e cada uma
   * e revalidada aqui.
   */
  ST.importarNegociacoes = (regs, arquivo) =>
    tx(() => {
      exigir('importacao.executar');
      exigir('negociacao.editar');
      if (ST.ehVendedorExterno()) throw new Error('Vendedor externo não importa planilhas.');
      const nome = String(arquivo || '').trim() || 'planilha';
      const prontas = (regs || []).filter((r) => r.status === 'OK');
      if (!prontas.length) throw new Error('Nenhuma linha pronta para importar.');
      prontas.forEach((r) => {
        validarNegociacaoNova(r.dados);
        const n = criarNegociacaoInterno(r.dados);
        n.historico[0].obs = `Importação da planilha ${nome} (linha ${r.linha})`;
        n.origemImportacao = nome;
      });
      const conta = (s) => regs.filter((r) => r.status === s).length;
      const msg = `${prontas.length} lead(s) importado(s) para Leads externos; nenhum pedido foi criado.`;
      ST.registrarImportacao({ tipo: 'LEADS', arquivo: nome, resumo: { OK: prontas.length, PENDENTE: conta('PENDENTE'), BLOQUEADA: 0, IGNORADA: conta('IGNORADA') }, mensagem: msg });
      return msg;
    });
  ST.mudarStatusNegociacao = (id, novo, obs, extra) =>
    tx(() => {
      exigir('negociacao.editar');
      const n = porId('negociacoes', id);
      if (!n) throw new Error('Negociação não encontrada.');
      const u = ST.usuarioAtual();
      if (u.perfil === 'VENDEDOR_EXTERNO' && n.vendedorExternoId !== u.vendedorId) throw new Error('Sem permissão para alterar esta negociação.');
      if (!N.negociacaoAcessivel(n)) throw new Error('Sem permissão para alterar esta negociação.');
      if (!ST.STATUS_NEGOCIACAO[novo]) throw new Error('Status da negociação inválido.');
      if (n.status === 'CONVERTIDO') throw new Error('Negociação já convertida em venda.');
      if (novo === 'CONVERTIDO') throw new Error('Use “Converter em venda” para vincular o pedido.');
      const de = n.status;
      n.status = novo;
      if (extra && extra.dataInicio) n.dataInicio = extra.dataInicio;
      if (!n.dataInicio && ['EM_CONTATO', 'EM_NEGOCIACAO'].includes(novo)) n.dataInicio = hoje();
      n.historico.push({ de, para: novo, obs: obs || '', usuarioId: uid(), em: agora() });
      auditar('Negociações', 'negociacao', n.id, 'ALTERAR_STATUS', { campo: 'status', antes: de, depois: novo, justificativa: obs || '' });
    });
  const converterInterno = (id, pedidoId) => {
    const n = porId('negociacoes', id);
    const p = ST.pedido(pedidoId);
    if (!n) throw new Error('Negociação não encontrada.');
    if (!p) throw new Error('Pedido não encontrado.');
    // convertida sem pedido (venda realizada vinda da planilha de leads) ainda pode ser vinculada uma vez
    if (n.status === 'CONVERTIDO' && n.pedidoId) throw new Error('Negociação já convertida em venda.');
    if (p.status === 'CANCELADO') throw new Error('Não é possível vincular a um pedido cancelado.');
    if (N.S.negociacoes.some((x) => x.pedidoId === p.id && x.id !== n.id)) throw new Error('Este pedido já está vinculado a outra negociação.');
    const de = n.status;
    n.status = 'CONVERTIDO';
    n.pedidoId = p.id;
    p.negociacaoId = n.id;
    n.historico.push({ de, para: 'CONVERTIDO', obs: `Vinculada ao pedido ${p.numero}`, usuarioId: uid(), em: agora() });
    auditar('Negociações', 'negociacao', n.id, 'CONVERTER', { campo: 'status', antes: de === 'CONVERTIDO' ? 'CONVERTIDO (sem pedido)' : de, depois: `CONVERTIDO (pedido ${p.numero})` });
  };
  ST.converterInterno = converterInterno;
  ST.converterNegociacao = (id, pedidoId) =>
    tx(() => {
      exigir('negociacao.editar');
      if (ST.ehVendedorExterno()) throw new Error('A conversão em venda é feita pelo vendedor interno responsável.');
      const n = porId('negociacoes', id);
      if (!n) throw new Error('Negociação não encontrada.');
      if (!N.negociacaoAcessivel(n)) throw new Error('Sem permissão para converter esta negociação.');
      const p = ST.pedido(pedidoId);
      if (p && !ST.pedidosVisiveis().includes(p)) throw new Error('Sem permissão para este pedido.');
      converterInterno(id, pedidoId);
    });
})(window.VDM);
