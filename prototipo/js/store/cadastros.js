/*
 * Cadastros (vendedores, modelos, permissoes extras) e registro de emissao de relatorios.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, novoId, auditar, porId, exigir } = N;

  // --------------------------------------------------------------------------
  // RELATORIOS (administrador e, desde 10/12/2026, vendedores com os proprios dados): a emissao fica na auditoria
  // --------------------------------------------------------------------------
  ST.registrarRelatorio = (titulos, filtrosTexto, ids) =>
    tx(() => {
      exigir('relatorio.gerar');
      if (!titulos || !titulos.length) throw new Error('Selecione ao menos um relatório.');
      if ((ids || []).some((id) => !ST.relatorioPermitido(id))) throw new Error('Sem permissão para um dos relatórios escolhidos.');
      auditar('Relatórios', 'relatorio', novoId('relatorio'), 'GERAR_RELATORIO', { campo: 'relatórios emitidos (PDF)', depois: titulos.join('; ') + (filtrosTexto ? ` — ${filtrosTexto}` : '') });
    });

  // --------------------------------------------------------------------------
  // USUARIOS E CADASTROS
  // --------------------------------------------------------------------------
  ST.definirPermissaoExtra = (usuarioId, perm, valor) =>
    tx(() => {
      exigir('usuario.gerenciar');
      const u = ST.usuario(usuarioId);
      if (!u) throw new Error('Acesso não encontrado.');
      if (!ST.PERMISSOES[perm]) throw new Error('Permissão desconhecida.');
      const antes = ST.permissoesDe(u).has(perm);
      u.extras = u.extras || {};
      const doPerfil = (ST.PERFIL_PERMISSOES[u.perfil] || []).includes(perm);
      if (valor === doPerfil) delete u.extras[perm];
      else u.extras[perm] = valor;
      auditar('Usuários', 'usuario', u.id, 'ALTERAR_PERMISSAO', { campo: perm, antes: antes ? 'sim' : 'não', depois: valor ? 'sim' : 'não' });
    });
  ST.criarVendedor = (d) =>
    tx(() => {
      exigir('cadastro.geral');
      if (!String(d.nome || '').trim()) throw new Error('Informe o nome.');
      if (!['INTERNO', 'EXTERNO'].includes(d.categoria)) throw new Error('Informe se o vendedor é interno ou externo.');
      if (ST.vendedorPorNome(d.nome, d.categoria)) throw new Error('Vendedor já cadastrado.');
      const v = { id: novoId('vendedor'), nome: d.nome.trim(), categoria: d.categoria, ativo: true };
      N.S.vendedores.push(v);
      auditar('Cadastros', 'vendedor', v.id, 'CRIAR', { depois: `${v.nome} (${v.categoria})` });
      return v;
    });
  /** O vendedor aparece em algum registro (pedido, comissao, estorno, negociacao ou acesso)? */
  ST.vendedorEmUso = (id) =>
    N.S.pedidos.some((p) => p.vendedorInternoId === id || p.vendedorExternoId === id) ||
    N.S.comissoes.some((c) => c.vendedorId === id) ||
    N.S.estornos.some((e) => e.vendedorId === id) ||
    N.S.negociacoes.some((n) => n.vendedorInternoId === id || n.vendedorExternoId === id) ||
    N.S.usuarios.some((u) => u.vendedorId === id);
  /**
   * Exclui de vez um vendedor SEM historico (30/11/2026: ex.: "Vendedor Teste"). Com historico ele so pode
   * ser inativado, para nao perder a rastreabilidade. O nome fica no registro de auditoria da exclusao.
   */
  const excluirVendedorInterno = (v, motivo) => {
    N.S.vendedores = N.S.vendedores.filter((x) => x.id !== v.id);
    auditar('Cadastros', 'vendedor', v.id, 'EXCLUIR', { campo: 'cadastro', antes: v.nome, depois: 'excluído', justificativa: motivo });
  };
  ST.excluirVendedor = (id, motivo) =>
    tx(() => {
      exigir('cadastro.geral');
      const v = ST.vendedor(id);
      if (!v) throw new Error('Vendedor não encontrado.');
      if (ST.vendedorEmUso(v.id)) throw new Error(`${v.nome} já tem pedidos, comissões, negociações ou acesso vinculados: use “Inativar” para preservar o histórico.`);
      if (v.socio || v.semComissao || v.internoNexa) throw new Error(`${v.nome} tem regra de comissão própria e não pode ser excluído.`);
      motivo = N.exigirTexto(motivo, 'Informe o motivo (mín. 10 caracteres).');
      excluirVendedorInterno(v, motivo);
    });
  ST.excluirVendedorInterno = excluirVendedorInterno;
  /** Altera codigo/descricao de um modelo (o historico guarda o id, entao nada se perde). */
  ST.editarModelo = (id, d) =>
    tx(() => {
      exigir('cadastro.geral');
      const m = ST.modelo(id);
      if (!m) throw new Error('Modelo não encontrado.');
      const codigo = String(d.codigo || '').trim().toUpperCase();
      if (!codigo) throw new Error('Informe o código.');
      const outro = ST.modeloPorTexto(codigo);
      if (outro && outro.id !== m.id) throw new Error(`“${codigo}” já corresponde ao modelo ${outro.codigo}.`);
      [['codigo', codigo], ['descricao', String(d.descricao || '').trim()]].forEach(([k, v]) => {
        if (m[k] === v) return;
        auditar('Cadastros', 'modelo', m.id, 'EDITAR', { campo: k, antes: m[k], depois: v });
        if (k === 'codigo' && !m.alias.some((a) => U.normaliza(a) === U.normaliza(m.codigo))) m.alias.push(m.codigo); // a grafia antiga continua reconhecida na importacao
        m[k] = v;
      });
    });
  ST.alternarAtivo = (lista, id) =>
    tx(() => {
      exigir('cadastro.geral');
      if (!['vendedores', 'modelos'].includes(lista)) throw new Error('Cadastro inválido.');
      const x = porId(lista, id);
      if (!x) throw new Error('Cadastro não encontrado.');
      x.ativo = !x.ativo;
      auditar('Cadastros', lista, id, 'EDITAR', { campo: 'ativo', antes: String(!x.ativo), depois: String(x.ativo) });
    });
  ST.criarModelo = (d) =>
    tx(() => {
      exigir('cadastro.geral');
      if (!String(d.codigo || '').trim()) throw new Error('Informe o código.');
      if (ST.modeloPorTexto(d.codigo)) throw new Error('Modelo (ou apelido) já cadastrado.');
      const m = { id: novoId('modelo'), codigo: d.codigo.trim().toUpperCase(), descricao: d.descricao || '', tipo: d.tipo || 'MAQUINA', controlaEstoque: d.tipo !== 'OUTRO', geraComissao: d.tipo === 'MAQUINA', ativo: true, alias: (d.alias || '').split(',').map((s) => s.trim()).filter(Boolean) };
      N.S.modelos.push(m);
      auditar('Cadastros', 'modelo', m.id, 'CRIAR', { depois: m.codigo });
      return m;
    });
  ST.adicionarAlias = (modeloId, alias) =>
    tx(() => {
      exigir('cadastro.geral');
      alias = String(alias || '').trim();
      if (!alias) throw new Error('Informe o apelido.');
      const outro = ST.modeloPorTexto(alias);
      if (outro) throw new Error(`“${alias}” já corresponde ao modelo ${outro.codigo}.`);
      const m = ST.modelo(modeloId);
      if (!m) throw new Error('Modelo não encontrado.');
      m.alias.push(alias);
      auditar('Cadastros', 'modelo', m.id, 'EDITAR', { campo: 'apelido', depois: alias });
    });

  // --------------------------------------------------------------------------
  // IMPORTACAO DE PLANILHAS (a leitura e a conciliacao ficam em js/importacao/; a gravacao passa por aqui)
  // --------------------------------------------------------------------------
  /** Grafia usada na planilha passa a ser reconhecida como o modelo (nada faz se ja for reconhecida). */
  ST.adicionarApelidoImportado = (modeloId, grafia) =>
    tx(() => {
      exigir('importacao.executar');
      const m = ST.modelo(modeloId);
      if (!m || ST.modeloPorTexto(grafia)) return;
      m.alias.push(grafia);
      auditar('Cadastros', 'modelo', m.id, 'EDITAR', { campo: 'apelido', depois: grafia });
    });
  /**
   * Carga historica forcada (18/12/2026): modelos e vendedores externos que a planilha cita e o sistema nao
   * conhece sao cadastrados na importacao, com o nome da planilha (validar depois em Configuracoes).
   */
  ST.cadastrarModeloImportado = (codigo) =>
    tx(() => {
      exigir('importacao.executar');
      const ja = ST.modeloPorTexto(codigo);
      if (ja) return ja;
      const m = { id: novoId('modelo'), codigo: String(codigo).trim().toUpperCase(), descricao: 'Cadastrado na importação da planilha (validar)', tipo: 'MAQUINA', controlaEstoque: true, geraComissao: true, ativo: true, alias: [] };
      N.S.modelos.push(m);
      auditar('Cadastros', 'modelo', m.id, 'CRIAR', { depois: m.codigo, justificativa: 'Modelo citado na planilha importada e não cadastrado' });
      return m;
    });
  ST.cadastrarExternoImportado = (nome) =>
    tx(() => {
      exigir('importacao.executar');
      const ja = ST.vendedorPorNome(nome, 'EXTERNO');
      if (ja) return ja;
      const v = { id: novoId('vendedor'), nome: String(nome).trim(), categoria: 'EXTERNO', ativo: true };
      N.S.vendedores.push(v);
      auditar('Cadastros', 'vendedor', v.id, 'CRIAR', { depois: `${v.nome} (EXTERNO)`, justificativa: 'Vendedor citado na planilha importada e não cadastrado' });
      return v;
    });
  /** Registra no historico uma importacao concluida. */
  ST.registrarImportacao = ({ tipo, arquivo, resumo, mensagem }) =>
    tx(() => {
      exigir('importacao.executar');
      const imp = { id: novoId('importacao'), tipo, arquivo, em: U.nowISO(), usuarioId: N.uid(), resumo, mensagem };
      N.S.importacoes.push(imp);
      auditar('Importação', 'importacao', imp.id, 'IMPORTAR', { depois: `${arquivo}: ${mensagem}` });
      return imp;
    });
})(window.VDM);
