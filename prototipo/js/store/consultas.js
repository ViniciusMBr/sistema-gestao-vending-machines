/*
 * Consultas basicas, visibilidade por perfil e cadastro de clientes.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { agora, novoId, auditar, porId } = N;

  // --------------------------------------------------------------------------
  // Consultas basicas
  // --------------------------------------------------------------------------

  ST.modelo = (id) => porId('modelos', id);
  ST.vendedor = (id) => porId('vendedores', id);
  ST.cliente = (id) => porId('clientes', id);
  ST.empresa = (id) => porId('empresas', id);
  ST.usuario = (id) => porId('usuarios', id);
  ST.pedido = (id) => porId('pedidos', id);
  /** Nome de um cadastro excluido, guardado no registro de auditoria da exclusao. */
  const nomeExcluido = (entidade, id) => {
    const a = N.S.auditoria.find((x) => x.entidade === entidade && x.entidadeId === Number(id) && x.operacao === 'EXCLUIR');
    return a ? `${a.antes} (excluído)` : '—';
  };
  ST.nomeVendedor = (id) => (id ? (ST.vendedor(id) || {}).nome || nomeExcluido('vendedor', id) : '—');
  ST.nomeUsuario = (id) => (id ? (ST.usuario(id) || {}).nome || nomeExcluido('usuario', id) : 'Sistema');
  ST.codigoModelo = (id) => (ST.modelo(id) || {}).codigo || '?';
  ST.rotuloOrigem = (v) => (ST.ORIGENS.find((o) => o.value === v) || {}).label || v;

  ST.modeloPorTexto = (txt) => {
    const n = U.normaliza(txt).replace(/\s*\/\s*/g, '/ ');
    const n2 = U.normaliza(txt);
    return N.S.modelos.find((m) => U.normaliza(m.codigo) === n2 || (m.alias || []).some((a) => U.normaliza(a) === n2 || U.normaliza(a) === n));
  };
  ST.vendedorPorNome = (nome, categoria) =>
    N.S.vendedores.find((v) => U.normaliza(v.nome) === U.normaliza(nome) && (!categoria || v.categoria === categoria));
  /**
   * Vendedores para os filtros das telas: os ativos e os inativos que ainda tem pedidos ou comissoes
   * (para consultar o historico), estes marcados como "inativo".
   */
  ST.vendedoresParaFiltro = (categoria) =>
    N.S.vendedores
      .filter((v) => !categoria || v.categoria === categoria)
      .filter((v) => v.ativo || N.S.pedidos.some((p) => p.vendedorInternoId === v.id || p.vendedorExternoId === v.id) || N.S.comissoes.some((c) => c.vendedorId === v.id))
      .map((v) => ({ value: v.id, label: `${v.nome}${categoria ? '' : v.categoria === 'INTERNO' ? ' (interno)' : ' (externo)'}${v.ativo ? '' : ' – inativo'}` }));

  ST.pedidosVisiveis = () => {
    if (ST.pode('pedido.ler_todos')) return N.S.pedidos;
    const u = ST.usuarioAtual();
    // vendedor interno: pedidos em que e o responsavel; externo: pedidos que indicou
    if (ST.pode('pedido.ler_proprios') && u.vendedorId) return N.S.pedidos.filter((p) => p.vendedorInternoId === u.vendedorId || p.vendedorExternoId === u.vendedorId);
    return [];
  };
  ST.ehVendedorExterno = () => (ST.usuarioAtual() || {}).perfil === 'VENDEDOR_EXTERNO';
  ST.comissoesVisiveis = () => {
    if (ST.pode('comissao.ler_todas')) return N.S.comissoes;
    const u = ST.usuarioAtual();
    if (ST.pode('comissao.ler_proprias') && u.vendedorId) return N.S.comissoes.filter((c) => c.vendedorId === u.vendedorId);
    return [];
  };
  const podeEditarPedido = (p) => {
    if (ST.pode('pedido.editar_todos')) return true;
    const u = ST.usuarioAtual();
    return ST.pode('pedido.editar_proprios') && u.vendedorId === p.vendedorInternoId;
  };
  ST.podeEditarPedido = podeEditarPedido;

  // --------------------------------------------------------------------------
  // Cadastro de clientes
  // --------------------------------------------------------------------------
  ST.obterOuCriarCliente = (dados) => {
    const doc = U.digitos(dados.documento);
    let c = null;
    if (doc) c = N.S.clientes.find((x) => x.documento === doc);
    if (!c) c = N.S.clientes.find((x) => U.normaliza(x.nome) === U.normaliza(dados.nome));
    if (c) return c;
    c = {
      id: novoId('cliente'),
      nome: String(dados.nome).trim(),
      documento: doc || '',
      uf: dados.uf || '',
      cidade: dados.cidade || '',
      telefone: U.digitos(dados.telefone),
      segmento: dados.segmento || '',
      criadoEm: agora(),
    };
    N.S.clientes.push(c);
    auditar('Clientes', 'cliente', c.id, 'CRIAR', { depois: c.nome });
    return c;
  };

  const pedidoOuErro = (id) => {
    const p = ST.pedido(id);
    if (!p) throw new Error('Pedido não encontrado.');
    return p;
  };
  /** Quem nao ve todos os pedidos so enxerga/altera as negociacoes em que e o vendedor (interno ou externo). */
  const negociacaoAcessivel = (n) => {
    if (ST.pode('pedido.ler_todos')) return true;
    const u = ST.usuarioAtual();
    return !!u.vendedorId && (n.vendedorInternoId === u.vendedorId || n.vendedorExternoId === u.vendedorId);
  };
  ST.negociacoesVisiveis = () => N.S.negociacoes.filter(negociacaoAcessivel);

  // --------------------------------------------------------------------------
  // Relatorios (10/12/2026: vendedores tambem geram, so com os proprios dados)
  // --------------------------------------------------------------------------
  /** O relatorio pode ser gerado pelo usuario atual? (alguns exigem permissao alem de relatorio.gerar) */
  ST.relatorioPermitido = (id) => ST.pode('relatorio.gerar') && (!ST.PERM_RELATORIO[id] || ST.pode(ST.PERM_RELATORIO[id]));
  /**
   * Dados que os relatorios do usuario atual podem usar. Quem ve todos os pedidos recebe a base inteira.
   * Vendedor recebe so os proprios pedidos (e os faturamentos, reservas e clientes deles), as proprias
   * negociacoes e SOMENTE as proprias comissoes (sigilo: nunca a parte do outro vendedor do pedido);
   * auditoria, acessos e movimentacoes de estoque ficam vazios. vendedorId: filtro fixo de vendedor.
   */
  ST.escopoRelatorio = () => {
    N.exigir('relatorio.gerar');
    const S = N.S;
    if (ST.pode('pedido.ler_todos')) return { S, vendedorId: null, restrito: false };
    const u = ST.usuarioAtual();
    const vid = u.vendedorId || -1;
    const pedidos = ST.pedidosVisiveis();
    const idsPed = new Set(pedidos.map((p) => p.id));
    const idsCli = new Set(pedidos.map((p) => p.clienteId));
    const comissoes = S.comissoes.filter((c) => c.vendedorId === vid);
    const idsCom = new Set(comissoes.map((c) => c.id));
    const vista = Object.assign({}, S, {
      pedidos,
      clientes: S.clientes.filter((c) => idsCli.has(c.id)),
      faturamentos: S.faturamentos.filter((x) => idsPed.has(x.pedidoId)),
      reservas: S.reservas.filter((r) => idsPed.has(r.pedidoId)),
      comissoes,
      ajustes: S.ajustes.filter((a) => idsCom.has(a.comissaoId)),
      estornos: S.estornos.filter((x) => x.vendedorId === vid),
      ciclos: S.ciclos.map((ci) => Object.assign({}, ci, { extratos: (ci.extratos || []).filter((x) => x.vendedorId === vid) })),
      negociacoes: ST.negociacoesVisiveis(),
      movimentos: [],
      auditoria: [],
      usuarios: [],
    });
    return { S: vista, vendedorId: vid, restrito: true };
  };

  Object.assign(N, { podeEditarPedido, pedidoOuErro, negociacaoAcessivel });
})(window.VDM);
