/* Apoio aos testes: asercoes e um ambiente limpo e deterministico. */
(function (V) {
  'use strict';
  const ST = V.store;
  const resultados = [];
  const teste = (nome, fn) => {
    try {
      fn();
      resultados.push({ nome, ok: true });
    } catch (e) {
      resultados.push({ nome, ok: false, msg: e.message });
      console.error(nome, e);
    }
  };
  const igual = (a, b, msg) => {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || ''} esperado ${JSON.stringify(b)}, obtido ${JSON.stringify(a)}`);
  };
  const falha = (fn, trecho) => {
    try {
      fn();
    } catch (e) {
      if (trecho && !e.message.includes(trecho)) throw new Error(`erro inesperado: ${e.message}`);
      return;
    }
    throw new Error('deveria ter sido bloqueado');
  };

  // ---------------------------------------------------------------- ambiente limpo e deterministico
  const montar = () => {
    const S = ST.vazio();
    ST.definirEstado(S);
    S.params = [
      { regra: 'A', papel: 'INTERNO', tipo: 'PERCENTUAL', valor: 0.01 },
      { regra: 'B', papel: 'EXTERNO', tipo: 'PERCENTUAL', valor: 0.05 },
      { regra: 'B', papel: 'INTERNO', tipo: 'POR_MAQUINA', valor: 50 },
    ];
    S.empresas.push({ id: ST.novoId('empresa'), nome: 'VTR SP', ativo: true }, { id: ST.novoId('empresa'), nome: 'Nexa', ativo: true }, { id: ST.novoId('empresa'), nome: 'ORB', ativo: true });
    ['Rodrigo', 'Helena', 'Luana'].forEach((n) => S.vendedores.push({ id: ST.novoId('vendedor'), nome: n, categoria: 'INTERNO', ativo: true }));
    ['Marcelo', 'Renato', 'Jordana', 'Bianca', 'Otto'].forEach((n) => S.vendedores.push({ id: ST.novoId('vendedor'), nome: n, categoria: 'EXTERNO', ativo: true }));
    // 26/11/2026: Nexa (interno, origem sem comissao) e Gustavo (externo)
    S.vendedores.push({ id: ST.novoId('vendedor'), nome: 'Nexa', categoria: 'INTERNO', ativo: true, semComissao: true }, { id: ST.novoId('vendedor'), nome: 'Gustavo', categoria: 'EXTERNO', ativo: true, socio: true }, { id: ST.novoId('vendedor'), nome: 'Nexa', categoria: 'EXTERNO', ativo: true, semComissao: true });
    S.params.push({ regra: 'S', papel: 'SOCIO', tipo: 'PERCENTUAL', valor: 0.01 }); // 10/12/2026: 1% de toda venda
    S.usuarios.push({ id: ST.novoId('usuario'), nome: 'Admin', perfil: 'ADM', ativo: true, extras: {} });
    const extrasGestao = {};
    ST.PERMISSOES_ADICIONAIS.comissoes.perms.forEach((p) => (extrasGestao[p] = true));
    S.usuarios.push({ id: ST.novoId('usuario'), nome: 'Regina', perfil: 'VENDEDOR_INTERNO', ativo: true, extras: extrasGestao });
    S.usuarios.push({ id: ST.novoId('usuario'), nome: 'Rodrigo', perfil: 'VENDEDOR_INTERNO', vendedorId: 1, ativo: true, extras: {} });
    ['6N', '8G', '10N', '8G V10', '10C V22', '12N', '6G V10', '10N V10'].forEach((c) =>
      S.modelos.push({ id: ST.novoId('modelo'), codigo: c, descricao: '', tipo: 'MAQUINA', controlaEstoque: true, geraComissao: true, ativo: true, alias: c === '6G V10' ? ['6GV10'] : c === '10N V10' ? ['10N V10 C/ ELEVADOR'] : [] })
    );
    S.modelos.push({ id: ST.novoId('modelo'), codigo: 'PEÇA', descricao: '', tipo: 'PECA', controlaEstoque: false, geraComissao: false, ativo: true, alias: [] });
    S.sessao.usuarioId = 1;
    return S;
  };
  const M = (c) => ST.estado().modelos.find((m) => m.codigo === c).id;
  const comoUsuario = (id) => (ST.estado().sessao.usuarioId = id);
  const pedidoBase = (o) => {
    const d = Object.assign({ empresaId: 1, numero: String(Math.random()).slice(2, 8), dataPedido: ST.hoje(), clienteNome: 'Cliente Teste ' + Math.random(), origem: 'INDICACAO_EXTERNA', vendedorInternoId: 1, vendedorExternoId: 4, itens: [], enderecos: ['Rua Teste, 100 – Centro – Vitória/ES'] }, o);
    // por padrao o pedido ja nasce com um pagamento confirmado (logo, reserva as maquinas),
    // limitado ao total do pedido: a soma dos pagamentos nunca pode passar do total
    if (!o.pagamentos) {
      const total = d.itens.reduce((s, i) => s + i.valorTotal, 0);
      d.pagamentos = [{ forma: 'PIX', valor: Math.min(1000, total), status: 'PAGO' }];
    }
    return d;
  };

  V.testes = { resultados, teste, igual, falha, montar, M, comoUsuario, pedidoBase, pronto: Promise.resolve() };
})(window.VDM);
