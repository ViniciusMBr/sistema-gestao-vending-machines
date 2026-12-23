/*
 * Gera um conjunto de DADOS FICTICIOS coerente, usando as proprias regras de negocio.
 * Clientes, documentos e telefones sao inventados. Datas relativas ao dia de hoje.
 */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;

  const PRECOS = { '6N': [7390, 9090], '6N V10': [9090, 10190], '8G': [9790, 11890], '8G V10': [12590, 13990], '10N': [11190, 12990], '10N V10': [13290, 15390], '10C V22': [12990, 13990], '12N': [14690, 16090], '6G V10': [9490, 10890], '9C V22': [12290, 13390] };
  const PESO_MODELO = [['6N', 34], ['8G', 26], ['10N', 16], ['8G V10', 5], ['6N V10', 4], ['10C V22', 5], ['12N', 4], ['10N V10', 3], ['6G V10', 2], ['9C V22', 1]];
  const UFS = [['SP', 20], ['RJ', 11], ['MG', 9], ['GO', 8], ['PR', 7], ['RS', 6], ['PA', 6], ['SC', 4], ['PE', 3], ['CE', 3], ['BA', 3], ['DF', 3], ['AM', 3], ['MT', 2], ['ES', 1]];
  const CIDADES = { SP: 'Campinas', RJ: 'Niterói', MG: 'Uberlândia', GO: 'Goiânia', PR: 'Londrina', RS: 'Caxias do Sul', PA: 'Belém', SC: 'Joinville', PE: 'Recife', CE: 'Fortaleza', BA: 'Salvador', DF: 'Brasília', AM: 'Manaus', MT: 'Cuiabá', ES: 'Vitória' };
  const TIPOS_NEG = ['Lavanderia', 'Academia', 'Café', 'Mercado', 'Clínica', 'Hotel', 'Padaria', 'Escola', 'Pet Shop', 'Posto', 'Coworking', 'Condomínio'];
  const NOMES_NEG = ['Sol Nascente', 'Boa Vista', 'Central', 'Primavera', 'Horizonte', 'Aurora', 'Bela Vista', 'Nova Era', 'Três Rios', 'Vale Verde', 'Serra Azul', 'Ponto Certo', 'Bom Sabor', 'Estrela Guia', 'Recanto', 'Viva Mais', 'Jardim', 'Litoral'];
  const PRENOMES = ['Ana', 'Caio', 'Carla', 'Diego', 'Elisa', 'Fernando', 'Gabriela', 'Henrique', 'Isabela', 'João', 'Larissa', 'Marcos', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sabrina', 'Tiago', 'Vanessa', 'William'];
  const SOBRENOMES = ['Almeida', 'Barros', 'Cardoso', 'Duarte', 'Esteves', 'Figueira', 'Gomes', 'Holanda', 'Leme', 'Moraes', 'Nogueira', 'Pacheco', 'Queiroz', 'Rezende', 'Siqueira', 'Teixeira', 'Valença'];
  const SEGMENTO_DE = { Lavanderia: 'Lavanderia', Academia: 'Academia', Café: 'Cafeteria', Mercado: 'Mercado', Clínica: 'Saúde', Hotel: 'Hotelaria', Padaria: 'Alimentação', Escola: 'Educação', 'Pet Shop': 'Pet', Posto: 'Conveniência', Coworking: 'Escritório', Condomínio: 'Condomínio' };

  /**
   * Acessos iniciais (decisao de 08/12/2026): somente estes tres. Sao contas de DEMONSTRACAO:
   * a senha (demo1234) e publica e esta no README.
   * `vendedor` = nome do vendedor interno vinculado (null = sem vinculo).
   * `adicionais` = permissoes adicionais (ver ST.PERMISSOES_ADICIONAIS).
   */
  const ACESSOS_INICIAIS = [
    {
      nome: 'Administrador Demo',
      email: 'admin@exemplo.com',
      perfil: 'ADM',
      vendedor: null,
      adicionais: [],
      salt: 'ce91b0b804fb81a3dc83962091f9dd1f',
      hash: 'ca9cfaef8189c12345c7b1a8f7e5d10ddfc61142d399dd91a1ff2c51b10c138f',
    },
    {
      nome: 'Gestão Demo',
      email: 'gestao@exemplo.com',
      perfil: 'ADM',
      vendedor: null,
      adicionais: [],
      salt: '1f3af19e1d088249152540c2e2e855a8',
      hash: 'ae8eaff53a2c7eb07b58f26b202542db0ad27ad3c00debfdf313b32033f52e67',
    },
    {
      nome: 'Rodrigo',
      email: 'vendedor@exemplo.com',
      perfil: 'VENDEDOR_INTERNO',
      vendedor: 'Rodrigo',
      adicionais: [],
      salt: 'c3d624dcbfbd04fd2c4cd2e9a117731b',
      hash: '902609fe5cf3791e809a418162d951fd1d37bb9d1da61780405bcc59150fd62c',
    },
  ];
  /**
   * Vendedores iniciais (26/11/2026: entram Nexa, interna e externa, e Gustavo, externo; sai "Vendedor Teste").
   * Nexa nunca recebe comissao (`semComissao`). Gustavo e socio (`socio`): a venda dele como externo leva a Nexa
   * como vendedora interna. 10/12/2026: ele recebe 1% de toda venda faturada (Regra S), menos dessa.
   */
  const VENDEDORES_INICIAIS = [
    ['Rodrigo', 'INTERNO'],
    ['Helena', 'INTERNO'],
    ['Luana', 'INTERNO'],
    ['Nexa', 'INTERNO', { semComissao: true }],
    ['Marcelo', 'EXTERNO'],
    ['Renato', 'EXTERNO'],
    ['Jordana', 'EXTERNO', { internoNexa: true }],
    ['Bianca', 'EXTERNO'],
    ['Otto', 'EXTERNO'],
    ['Valmir', 'EXTERNO'],
    ['Gustavo', 'EXTERNO', { socio: true }], // 10/12/2026: 1% de toda venda, menos a dele como externo
    ['Nexa', 'EXTERNO', { semComissao: true }],
    // 09/12/2026: a venda destes externos leva sempre a Nexa como vendedora interna (`internoNexa`);
    // Regina e Caio nao recebem comissao; a Jordana recebe 5% (Regra B).
    ['Regina', 'EXTERNO', { semComissao: true, internoNexa: true }],
    ['Caio', 'EXTERNO', { semComissao: true, internoNexa: true }],
  ];
  const PARAMS_INICIAIS = [
    { regra: 'A', papel: 'INTERNO', tipo: 'PERCENTUAL', valor: 0.01 },
    { regra: 'B', papel: 'EXTERNO', tipo: 'PERCENTUAL', valor: 0.05 },
    { regra: 'B', papel: 'INTERNO', tipo: 'POR_MAQUINA', valor: 50 },
    // 10/12/2026 (substitui 26/11): socio (Gustavo) recebe 1% do faturado de TODA venda, somado as demais comissoes;
    // na venda dele como externo (interna sempre Nexa) ninguem recebe.
    { regra: 'S', papel: 'SOCIO', tipo: 'PERCENTUAL', valor: 0.01 },
  ];
  const MIGRACAO_2611 = '2026-11-26b';
  const EMAIL_VENDEDOR_TESTE = 'vendedor.teste@exemplo.com';
  const MIGRACAO_ACESSOS = '2026-12-08-somente-tres-acessos';
  const MIGRACAO_NEXA_0912 = '2026-12-09-externos-com-nexa';
  const MIGRACAO_SOCIO_1012 = '2026-12-10-socio-1-por-cento-de-tudo';

  /** Executa `fn` registrando a auditoria em nome do "Sistema" (migracoes de bases ja salvas). */
  const comoSistema = (S, fn) => {
    const sessao = S.sessao.usuarioId;
    S.sessao.usuarioId = null;
    try {
      return fn();
    } finally {
      if (S.usuarios.some((u) => u.id === sessao)) S.sessao.usuarioId = sessao;
    }
  };

  /**
   * Decisoes de 26/11/2026 numa base ja salva (uma unica vez, sem apagar dados): Nexa (interna e externa,
   * sem comissao), Gustavo (externo, socio) e a Regra S (1% para o socio).
   */
  const migrar2611 = (S) => {
    S.migracoes = S.migracoes || {};
    if (S.migracoes[MIGRACAO_2611]) return false;
    comoSistema(S, () => {
      const motivo = 'Decisão de 26/11/2026 (responsável pelo projeto)';
      VENDEDORES_INICIAIS.filter(([nome, , extra]) => extra && ['Nexa', 'Gustavo'].includes(nome)).forEach(([nome, categoria, extra]) => {
        let v = ST.vendedorPorNome(nome, categoria);
        if (!v) {
          v = { id: ST.novoId('vendedor'), nome, categoria, ativo: true };
          S.vendedores.push(v);
          ST.auditar('Cadastros', 'vendedor', v.id, 'CRIAR', { depois: `${nome} (${categoria})`, justificativa: motivo });
        }
        Object.assign(v, extra);
        ST.auditar('Cadastros', 'vendedor', v.id, 'EDITAR', { campo: 'regra de comissão', depois: extra.socio ? 'sócio: 1% como vendedor externo; interno sempre Nexa' : 'não recebe comissão', justificativa: motivo });
      });
      if (!S.params.some((p) => p.regra === 'S')) S.params.push(Object.assign({}, PARAMS_INICIAIS[3]));
    });
    S.migracoes[MIGRACAO_2611] = true;
    return true;
  };

  /**
   * Decisao de 09/12/2026 numa base ja salva (uma unica vez): Jordana passa a ter a Nexa como vendedora interna;
   * entram Regina e Caio (externos, sem comissao, com a Nexa como interna).
   */
  const migrarExternosComNexa = (S) => {
    S.migracoes = S.migracoes || {};
    if (S.migracoes[MIGRACAO_NEXA_0912]) return false;
    comoSistema(S, () => {
      const motivo = 'Decisão de 09/12/2026 (responsável pelo projeto)';
      VENDEDORES_INICIAIS.filter(([nome]) => ['Jordana', 'Regina', 'Caio'].includes(nome)).forEach(([nome, categoria, extra]) => {
        let v = ST.vendedorPorNome(nome, categoria);
        if (!v) {
          v = { id: ST.novoId('vendedor'), nome, categoria, ativo: true };
          S.vendedores.push(v);
          ST.auditar('Cadastros', 'vendedor', v.id, 'CRIAR', { depois: `${nome} (${categoria})`, justificativa: motivo });
        }
        Object.assign(v, extra);
        ST.auditar('Cadastros', 'vendedor', v.id, 'EDITAR', { campo: 'regra de comissão', depois: extra.semComissao ? 'não recebe comissão; vendedora interna sempre Nexa' : '5% como externo; vendedora interna sempre Nexa', justificativa: motivo });
      });
    });
    S.migracoes[MIGRACAO_NEXA_0912] = true;
    return true;
  };

  /**
   * Decisao de 10/12/2026 numa base ja salva (uma unica vez): a Regra S deixa de ser "1% para o Gustavo como externo"
   * e passa a ser "1% para o socio em toda venda" (papel SOCIO). Comissoes ja calculadas nao mudam.
   */
  const migrarSocio1012 = (S) => {
    S.migracoes = S.migracoes || {};
    if (S.migracoes[MIGRACAO_SOCIO_1012]) return false;
    comoSistema(S, () => {
      S.params = S.params.filter((p) => p.regra !== 'S');
      S.params.push(Object.assign({}, PARAMS_INICIAIS[3]));
      const gustavo = S.vendedores.find((v) => v.socio);
      ST.auditar('Configurações', 'regra', 'S', 'EDITAR', { campo: 'regra S (sócio)', antes: '1% para o Gustavo como vendedor externo', depois: '1% para o Gustavo em toda venda faturada, menos na venda dele como externo', justificativa: 'Decisão de 10/12/2026 (responsável pelo projeto)' });
      if (gustavo) ST.auditar('Cadastros', 'vendedor', gustavo.id, 'EDITAR', { campo: 'regra de comissão', depois: 'sócio: 1% de toda venda faturada; na venda dele como externo (interna Nexa) não recebe', justificativa: 'Decisão de 10/12/2026 (responsável pelo projeto)' });
    });
    S.migracoes[MIGRACAO_SOCIO_1012] = true;
    return true;
  };

  /**
   * Decisao de 30/11/2026: o "Vendedor Teste" e o acesso vendedor.teste@ sao EXCLUIDOS (nao so inativados).
   * O acesso sai sempre; o cadastro de vendedor sai se nao tiver pedido, comissao ou negociacao
   * (se tiver, fica inativo para nao perder o historico). Os nomes ficam na auditoria da exclusao.
   */
  const excluirVendedorTeste = (S) => {
    const vts = S.vendedores.filter((v) => U.normaliza(v.nome) === 'VENDEDOR TESTE');
    const uts = S.usuarios.filter((u) => u.email === EMAIL_VENDEDOR_TESTE || vts.some((v) => v.id === u.vendedorId));
    if (!vts.length && !uts.length) return false;
    comoSistema(S, () => {
      const motivo = 'Decisão de 30/11/2026: vendedor de teste excluído do sistema';
      uts.forEach((u) => {
        S.usuarios = S.usuarios.filter((x) => x.id !== u.id);
        ST.auditar('Usuários', 'usuario', u.id, 'EXCLUIR', { campo: 'acesso', antes: u.nome, depois: 'excluído', justificativa: motivo });
      });
      vts.forEach((v) => {
        if (ST.vendedorEmUso(v.id)) {
          v.ativo = false;
          return;
        }
        ST.excluirVendedorInterno(v, motivo);
      });
    });
    return true;
  };

  /** Cria os acessos iniciais que ainda nao existem (pelo e-mail). Retorna true se criou algum. */
  const garantirAcessosIniciais = (S) => {
    let criou = false;
    ACESSOS_INICIAIS.forEach((a) => {
      if (S.usuarios.some((u) => u.email === a.email)) return;
      const vendedor = a.vendedor && S.vendedores.find((v) => v.nome === a.vendedor && v.categoria === 'INTERNO');
      if (a.vendedor && !vendedor) return;
      const usuario = {
        id: ST.novoId('usuario'),
        nome: a.nome,
        email: a.email,
        perfil: a.perfil,
        ativo: true,
        vendedorId: vendedor ? vendedor.id : null,
        extras: {},
        tentativas: 0,
        senha: { alg: 'PBKDF2-SHA256', iter: 100000, salt: a.salt, hash: a.hash },
        criadoEm: U.nowISO(),
      };
      a.adicionais.forEach((chave) => ST.PERMISSOES_ADICIONAIS[chave].perms.forEach((p) => (usuario.extras[p] = true)));
      S.usuarios.push(usuario);
      criou = true;
    });
    return criou;
  };
  /**
   * 08/12/2026: numa base ja salva ficam SOMENTE os acessos iniciais. Os demais sao excluidos (o nome fica na
   * auditoria) e os tres voltam ao perfil e a senha definidos. Roda uma unica vez, para nao apagar acessos
   * criados depois nem desfazer uma troca de senha.
   */
  const restringirAcessos = (S) => {
    S.migracoes = S.migracoes || {};
    if (S.migracoes[MIGRACAO_ACESSOS]) return false;
    const motivo = 'Decisão de 08/12/2026 (responsável pelo projeto): manter somente três acessos';
    const inicialDe = (u) => ACESSOS_INICIAIS.find((a) => a.email === String(u.email || '').trim().toLowerCase());
    comoSistema(S, () => {
      S.usuarios.filter((u) => !u.sistema && !inicialDe(u)).forEach((u) => {
        S.usuarios = S.usuarios.filter((x) => x.id !== u.id);
        ST.auditar('Usuários', 'usuario', u.id, 'EXCLUIR', { campo: 'acesso', antes: u.nome, depois: 'excluído', justificativa: motivo });
      });
      S.usuarios.filter((u) => !u.sistema).forEach((u) => {
        const a = inicialDe(u);
        const vendedor = a.vendedor && S.vendedores.find((v) => v.nome === a.vendedor && v.categoria === 'INTERNO');
        const vendedorId = vendedor ? vendedor.id : null;
        const igual = u.ativo && u.perfil === a.perfil && u.vendedorId === vendedorId && u.senha && u.senha.hash === a.hash;
        if (igual) return;
        Object.assign(u, { email: a.email, perfil: a.perfil, vendedorId, ativo: true, tentativas: 0, bloqueadoAte: null });
        u.senha = { alg: 'PBKDF2-SHA256', iter: 100000, salt: a.salt, hash: a.hash };
        ST.auditar('Usuários', 'usuario', u.id, 'EDITAR', { campo: 'acesso', depois: 'perfil e senha redefinidos', justificativa: motivo });
      });
    });
    if (!S.usuarios.some((u) => u.id === S.sessao.usuarioId)) S.sessao.usuarioId = null;
    S.migracoes[MIGRACAO_ACESSOS] = true;
    return true;
  };
  /** Para quem ja tem a base salva no navegador: acrescenta acessos e aplica as decisoes novas, sem apagar dados. */
  V.completarAcessosBase = () => {
    const S = ST.estado();
    const a = garantirAcessosIniciais(S);
    const b = migrar2611(S);
    const c = excluirVendedorTeste(ST.estado());
    const d = restringirAcessos(ST.estado());
    const e = migrarExternosComNexa(ST.estado());
    const f = migrarSocio1012(ST.estado());
    if (a || b || c || d || e || f) ST.salvar();
  };
  /**
   * Cadastros que permanecem na base zerada (decisao de 23/11/2026): regra de comissao,
   * empresas vendedoras, vendedores, modelos de VDM e os acessos iniciais de Administrador.
   */
  const cadastrosBase = (S) => {
    S.params = PARAMS_INICIAIS.map((p) => Object.assign({}, p));
    ['VTR SP', 'Nexa', 'ORB'].forEach((nome) => S.empresas.push({ id: ST.novoId('empresa'), nome, ativo: true }));
    const vend = {};
    VENDEDORES_INICIAIS.forEach(([nome, categoria, extra]) => {
      const v = Object.assign({ id: ST.novoId('vendedor'), nome, categoria, ativo: true }, extra || {});
      S.vendedores.push(v);
      if (!vend[nome]) vend[nome] = v.id; // "Nexa" no mapa = a interna
    });
    garantirAcessosIniciais(S);
    S.migracoes = { [MIGRACAO_2611]: true, [MIGRACAO_ACESSOS]: true, [MIGRACAO_NEXA_0912]: true, [MIGRACAO_SOCIO_1012]: true }; // base nova ja nasce atualizada
    const modelos = {};
    const defModelo = (codigo, descricao, tipo, alias) => {
      const m = { id: ST.novoId('modelo'), codigo, descricao, tipo, controlaEstoque: tipo === 'MAQUINA', geraComissao: tipo === 'MAQUINA', ativo: true, alias: alias || [] };
      S.modelos.push(m);
      modelos[codigo] = m.id;
    };
    defModelo('6N', 'Vending 6 seleções – linha N', 'MAQUINA', ['6N H5']);
    defModelo('6N V10', 'Vending 6 seleções – V10', 'MAQUINA');
    defModelo('6G V10', 'Vending 6 seleções – linha G – V10', 'MAQUINA', ['6GV10']);
    defModelo('8G', 'Vending 8 seleções – linha G', 'MAQUINA', ['8G H5']);
    defModelo('8G V10', 'Vending 8 seleções – V10', 'MAQUINA');
    defModelo('9C V22', 'Vending 9 seleções – linha C – V22', 'MAQUINA');
    defModelo('10N', 'Vending 10 seleções – linha N', 'MAQUINA', ['10N H5']);
    defModelo('10N V10', 'Vending 10 seleções – V10', 'MAQUINA', ['10N V10 C/ELEVADOR', '10N V10 C/ ELEVADOR']);
    defModelo('10C V22', 'Vending 10 seleções – linha C – V22', 'MAQUINA', ['10C V22 NACIONAL']);
    defModelo('12N', 'Vending 12 seleções – linha N', 'MAQUINA', ['12N H5']);
    defModelo('PEÇA', 'Peças e acessórios', 'PECA', ['PECA', 'peça']);
    return { vend, modelos };
  };

  /** Base zerada para os testes reais e a carga definitiva: so os cadastros, sem movimentacao. */
  V.seed = function gerarBaseZerada() {
    const S = ST.vazio();
    ST.definirEstado(S);
    cadastrosBase(S);
    S.geradoEm = U.nowISO();
    S.baseZerada = true;
    ST.salvar();
    return S;
  };

  /** Dados FICTICIOS completos (usados apenas pela pagina de testes das regras). */
  V.seedExemplo = function gerarDadosFicticios() {
    const r = U.rng(20261118);
    const S = ST.vazio();
    ST.definirEstado(S);
    ST.modoGeracao(true);
    const hoje = U.today();
    const inicio = U.addMonths(U.competencia(hoje), -11); // ~10 meses de historico
    ST.definirRelogio(inicio);

    // ------------------------------------------------------------------ cadastros
    const { vend, modelos } = cadastrosBase(S);
    // Usuario tecnico (sem e-mail/senha, nao consegue entrar) que assina as operacoes ficticias desta base.
    const sis = { id: ST.novoId('usuario'), nome: 'Dados de exemplo (sistema)', email: '', perfil: 'ADM', ativo: true, sistema: true, vendedorId: null, extras: {} };
    S.usuarios.push(sis);
    const autorId = sis.id; // todas as operacoes de exemplo saem em nome do usuario tecnico

    // ------------------------------------------------------------------ clientes
    const usados = new Set();
    const novoCliente = () => {
      let nome;
      let pj = r() < 0.7;
      do {
        nome = pj ? `${r.pick(TIPOS_NEG)} ${r.pick(NOMES_NEG)} Ltda` : `${r.pick(PRENOMES)} ${r.pick(SOBRENOMES)} ${r.pick(SOBRENOMES)}`;
      } while (usados.has(nome));
      usados.add(nome);
      const uf = r.weighted(UFS);
      const tipo = pj ? nome.split(' ')[0] : null;
      let doc = '';
      for (let i = 0; i < (pj ? 14 : 11); i++) doc += r.int(0, 9);
      const c = { id: ST.novoId('cliente'), nome, documento: r() < 0.85 ? doc : '', uf, cidade: CIDADES[uf], telefone: `${r.pick(U.DDD_UF[uf])}9${r.int(10000000, 99999999)}`, segmento: pj ? SEGMENTO_DE[tipo] || '' : '', criadoEm: inicio };
      S.clientes.push(c);
      return c;
    };
    const clientes = [];
    for (let i = 0; i < 115; i++) clientes.push(novoCliente());

    // ------------------------------------------------------------------ planejamento dos pedidos
    const seqNum = { 'VTR SP': 18100, Nexa: 17200, ORB: 0 };
    const empresaId = (nome) => S.empresas.find((e) => e.nome === nome).id;
    const diasTotal = Math.round((U.parseISO(hoje) - U.parseISO(inicio)) / 86400000);
    const planos = [];
    for (let i = 0; i < 150; i++) {
      // mais vendas nos meses recentes
      const t = Math.pow(r(), 0.75);
      const data = U.addDays(inicio, Math.min(diasTotal, Math.floor(t * diasTotal)));
      const origem = r.weighted([['INDICACAO_EXTERNA', 55], ['LEAD_META', 25], ['PROPRIA', 20]]);
      const interno = origem === 'INDICACAO_EXTERNA' ? r.weighted([['Rodrigo', 75], ['Helena', 15], ['Luana', 10]]) : r.weighted([['Rodrigo', 30], ['Helena', 40], ['Luana', 30]]);
      const externo = origem === 'INDICACAO_EXTERNA' ? r.weighted([['Marcelo', 40], ['Renato', 20], ['Jordana', 20], ['Bianca', 8], ['Otto', 7], ['Valmir', 5]]) : null;
      const tipoNegocio = r.weighted([['VENDA', 93], ['COMODATO', 4], ['TRANSFERENCIA', 3]]);
      const empresa = r.weighted([['VTR SP', 45], ['Nexa', 40], ['ORB', 15]]);
      seqNum[empresa] += empresa === 'ORB' ? 1 : r.int(1, 9);
      const nItens = r() < 0.86 ? 1 : 2;
      const itens = [];
      const usadosM = new Set();
      for (let k = 0; k < nItens; k++) {
        let cod;
        do cod = r.weighted(PESO_MODELO);
        while (usadosM.has(cod));
        usadosM.add(cod);
        const q = r.weighted([[1, 74], [2, 17], [3, 5], [4, 2], [5, 2]]);
        const [a, b] = PRECOS[cod];
        const unit = Math.round((a + r() * (b - a)) / 10) * 10 - 1;
        itens.push({ modeloId: modelos[cod], cod, quantidade: q, valorTotal: unit * q });
      }
      const idade = Math.round((U.parseISO(hoje) - U.parseISO(data)) / 86400000);
      const fatura = idade > 25 ? r() < 0.94 : idade > 6 ? r() < 0.55 : false;
      const parcial = fatura && itens.length === 1 && itens[0].quantidade >= 2 && r() < 0.35;
      planos.push({
        data,
        origem,
        interno,
        externo,
        tipoNegocio,
        semPagamento: !fatura && r() < 0.35, // pedidos ainda sem pagamento: nao reservam maquina
        empresa,
        numero: String(seqNum[empresa]),
        cliente: r() < 0.82 || !clientes.length ? r.pick(clientes) : novoCliente(),
        itens,
        fatura,
        parcial,
        dataFat: U.addDays(data, r.int(2, 16)),
        cancelaAntes: !fatura && idade > 30 && r() < 0.4,
      });
    }
    // Pedidos grandes recentes, ainda nao faturados: consomem o disponivel e passam a reservar
    // o ESTOQUE FUTURO (Invoices a chegar); um deles fica sem maquina (modelo sem previsao).
    [
      [4, '6N', 6, 'Rodrigo', 'Marcelo', 'Nexa'],
      [3, '8G V10', 5, 'Helena', null, 'VTR SP'],
      [2, '10C V22', 6, 'Rodrigo', 'Jordana', 'VTR SP'],
      [1, '6G V10', 7, 'Luana', null, 'ORB'],
      [1, '12N', 3, 'Rodrigo', 'Renato', 'Nexa'],
    ].forEach(([dias, cod, q, interno, externo, empresa]) => {
      seqNum[empresa] += empresa === 'ORB' ? 1 : r.int(1, 9);
      const [a, b] = PRECOS[cod];
      const unit = Math.round((a + b) / 20) * 10 - 1;
      planos.push({
        data: U.addDays(hoje, -dias),
        origem: externo ? 'INDICACAO_EXTERNA' : 'LEAD_META',
        interno,
        externo,
        empresa,
        numero: String(seqNum[empresa]),
        cliente: novoCliente(),
        itens: [{ modeloId: modelos[cod], cod, quantidade: q, valorTotal: unit * q }],
        fatura: false,
        parcial: false,
        dataFat: hoje,
        cancelaAntes: false,
      });
    });
    planos.sort((a, b) => a.data.localeCompare(b.data));

    // ------------------------------------------------------------------ estoque: saldo inicial e Invoices
    const demanda = {};
    planos.forEach((p) => p.fatura && p.itens.forEach((i) => (demanda[i.cod] = (demanda[i.cod] || 0) + i.quantidade)));
    const eventos = [];
    const ev = (data, ordem, fn) => eventos.push({ data, ordem, fn });

    ev(inicio, 0, () => {
      S.sessao.usuarioId = autorId;
      Object.keys(PRECOS).forEach((cod) => ST.saldoInicial(modelos[cod], Math.round((demanda[cod] || 0) * 0.4) + r.int(1, 3), inicio));
    });
    // Processos de importacao ja recebidos ao longo do ano
    const nProc = 6;
    for (let k = 0; k < nProc; k++) {
      const dChegada = U.addDays(inicio, Math.round(((k + 0.6) / nProc) * diasTotal * 0.92));
      const processo = `VDM ${String(k + 1).padStart(4, '0')}/${dChegada.slice(2, 4)}`;
      const itens = [];
      Object.keys(PRECOS).forEach((cod) => {
        const q = Math.round(((demanda[cod] || 0) * 0.6) / nProc + (cod === '6N' || cod === '8G' || cod === '10N' ? r.int(0, 2) : r() < 0.3 ? 1 : 0));
        if (q > 0) itens.push({ modeloId: modelos[cod], prevista: q });
      });
      const dEmissao = U.addDays(dChegada, -r.int(35, 50));
      ev(dEmissao, 1, () => {
        S.sessao.usuarioId = autorId;
        ST.criarInvoice({ processo, identificacao: `INV-${dEmissao.slice(2, 4)}${String(k + 11).padStart(3, '0')}`, dataEmissao: dEmissao, previsao: dChegada, itens, obs: '' }, dEmissao);
      });
      ev(dChegada, 2, () => {
        S.sessao.usuarioId = autorId;
        const inv = S.invoices.find((i) => i.processo === processo);
        // um processo chega com 1 unidade a menos de um modelo (divergencia)
        const linhas = inv.itens.map((it, idx) => ({ itemId: it.id, qtd: k === 3 && idx === 0 ? it.prevista - 1 : it.prevista }));
        ST.confirmarRecebimento(inv.id, linhas, dChegada, k === 3 ? '1 unidade avariada devolvida ao fornecedor' : '');
        if (k === 3) ST.encerrarInvoice(inv.id, 'Unidade avariada no transporte; fornecedor emitirá crédito.');
      });
    }

    // ------------------------------------------------------------------ pedidos e faturamentos
    const formas = () => r.weighted([[['PIX'], 35], [['CARTAO'], 40], [['BOLETO'], 8], [['PIX', 'CARTAO'], 17]]);
    planos.forEach((pl, idx) => {
      ev(pl.data, 3, () => {
        S.sessao.usuarioId = autorId;
        const total = pl.itens.reduce((s, i) => s + i.valorTotal, 0);
        const fs = formas();
        let pagamentos;
        if (pl.fatura) pagamentos = fs.length === 1 ? [{ forma: fs[0], valor: total, parcelas: fs[0] === 'CARTAO' ? 10 : 1, status: 'PAGO', data: pl.data }] : [{ forma: 'PIX', valor: Math.round(total * 0.3), status: 'PAGO', data: pl.data }, { forma: 'CARTAO', valor: total - Math.round(total * 0.3), parcelas: 10, status: 'PAGO', data: pl.data }];
        else if (pl.semPagamento) pagamentos = [{ forma: fs[0], valor: total, parcelas: fs[0] === 'CARTAO' ? 10 : 1, status: 'PENDENTE' }];
        else pagamentos = [{ forma: 'PIX', valor: Math.round(total * 0.3), status: 'PAGO', data: pl.data }, { forma: fs[fs.length - 1] === 'PIX' ? 'BOLETO' : fs[fs.length - 1], valor: total - Math.round(total * 0.3), parcelas: 6, status: 'PENDENTE' }];
        const p = ST.criarPedidoInterno(
          {
            empresaId: empresaId(pl.empresa),
            numero: pl.numero,
            dataPedido: pl.data,
            clienteId: pl.cliente.id,
            origem: pl.origem,
            vendedorInternoId: vend[pl.interno],
            vendedorExternoId: pl.externo ? vend[pl.externo] : null,
            tipoNegocio: pl.tipoNegocio || 'VENDA',
            itens: pl.itens,
            pagamentos,
          },
          pl.data
        );
        pl.pedidoId = p.id;
        if (pl.origem === 'LEAD_META' || (pl.origem === 'INDICACAO_EXTERNA' && r() < 0.5)) {
          const n = ST.criarNegociacaoInterno(
            {
              origem: pl.origem === 'LEAD_META' ? 'LEAD_META' : 'VENDEDOR_EXTERNO',
              vendedorExternoId: pl.externo ? vend[pl.externo] : null,
              vendedorInternoId: vend[pl.interno],
              clienteNome: pl.cliente.nome,
              telefone: pl.cliente.telefone,
              uf: pl.cliente.uf,
              modeloId: pl.itens[0].modeloId,
              quantidade: pl.itens[0].quantidade,
              valor: total,
              dataEnvio: U.addDays(pl.data, -r.int(3, 20)),
              dataInicio: U.addDays(pl.data, -r.int(1, 3)),
              status: 'EM_NEGOCIACAO',
            },
            pl.data
          );
          ST.converterInterno(n.id, p.id);
        }
      });
      if (pl.cancelaAntes) {
        ev(U.addDays(pl.data, 12), 4, () => {
          S.sessao.usuarioId = autorId;
          ST.cancelarPedido(pl.pedidoId, 'Cliente desistiu da compra antes do faturamento.');
        });
      }
      if (pl.fatura) {
        const dFat = pl.dataFat > hoje ? hoje : pl.dataFat;
        ev(dFat, 5, () => {
          S.sessao.usuarioId = autorId;
          const p = ST.pedido(pl.pedidoId);
          const linhas = p.itens.map((it) => ({ itemId: it.id, qtd: pl.parcial ? Math.floor(it.quantidade / 2) : it.quantidade }));
          try {
            ST.faturarInterno(p.id, linhas, { data: dFat, nf: String(41000 + idx * 3) });
          } catch (e) {
            /* maquina ainda nao chegou ao CD: pedido segue em aberto */
          }
        });
      }
    });

    // ------------------------------------------------------------------ ciclos de comissao
    const compAtual = U.competencia(hoje);
    for (let comp = U.competencia(inicio); comp < compAtual; comp = U.addMonths(comp, 1)) {
      const fim = U.cicloFim(comp);
      const ultimo = U.addMonths(comp, 1) === compAtual;
      ev(fim, 8, () => {
        S.sessao.usuarioId = autorId;
        const c = ST.ciclo(comp);
        const ids = S.comissoes.filter((x) => x.cicloId === c.id).map((x) => x.id);
        // ajuste pontual da gestora em um ciclo
        if (comp === U.addMonths(compAtual, -3) && ids.length) ST.ajustarComissao(ids[0], ST.valorFinal(ST.porId('comissoes', ids[0])) + 100, 'Bonificação acordada por instalação realizada pelo vendedor.');
      });
      ev(U.addDays(fim, 1), 9, () => {
        S.sessao.usuarioId = autorId;
        const c = ST.ciclo(comp);
        if (c.status === 'ABERTO') ST.fecharCicloInterno(c.id);
      });
      if (!ultimo) {
        ev(U.addDays(fim, 6), 9, () => {
          S.sessao.usuarioId = autorId;
          const c = ST.ciclo(comp);
          const ids = S.comissoes.filter((x) => x.cicloId === c.id && ST.comissaoPagavel(x)).map((x) => x.id);
          if (ids.length) ST.registrarPagamentoComissoes(ids, U.addDays(fim, 6));
        });
      }
    }

    // Cancelamentos apos faturamento (geram estorno de comissao ja paga)
    const candidatos = planos.filter((p) => p.fatura && !p.parcial && p.origem === 'INDICACAO_EXTERNA' && p.data < U.addMonths(compAtual, -4));
    const cancOtto = candidatos.find((p) => p.externo === 'Otto') || candidatos[0];
    const cancOutro = candidatos.find((p) => p !== cancOtto && p.itens[0].quantidade >= 2) || candidatos[1];
    [[cancOtto, 'Cliente devolveu as máquinas por problema no ponto comercial.', false], [cancOutro, 'Devolução parcial: uma máquina retornou por defeito de fabricação.', true]].forEach(([pl, motivo, parcial], k) => {
      if (!pl) return;
      ev(U.addMonths(U.competencia(pl.dataFat), 1 + k), 7, () => {
        S.sessao.usuarioId = autorId;
        const fat = S.faturamentos.find((f) => f.pedidoId === pl.pedidoId);
        if (!fat) return;
        const linhas = fat.itens.map((fi) => ({ fatItemId: fi.id, qtd: parcial ? 1 : fi.quantidade }));
        ST.cancelarFaturamentoInterno(fat.id, linhas, motivo, U.addMonths(U.competencia(pl.dataFat), 1 + k));
      });
    });

    // Invoices futuras (alimentam o ESTOQUE FUTURO)
    const dEm = U.addDays(hoje, -20);
    ev(dEm, 1, () => {
      S.sessao.usuarioId = autorId;
      const a = ST.criarInvoice({ processo: `VDM 0007/${hoje.slice(2, 4)}`, identificacao: `INV-${hoje.slice(2, 4)}091`, dataEmissao: dEm, previsao: U.addDays(hoje, 12), itens: [{ modeloId: modelos['6N'], prevista: 30 }, { modeloId: modelos['8G'], prevista: 20 }, { modeloId: modelos['10N'], prevista: 16 }, { modeloId: modelos['10N V10'], prevista: 4 }], obs: 'Embarque confirmado pelo fornecedor' }, dEm);
      ST.marcarEmTransito(a.id);
    });
    const dEm2 = U.addDays(hoje, -5);
    ev(dEm2, 1, () => {
      S.sessao.usuarioId = autorId;
      ST.criarInvoice({ processo: `VDM 0008/${hoje.slice(2, 4)}`, identificacao: `INV-${hoje.slice(2, 4)}104`, dataEmissao: '', previsao: U.addDays(hoje, 45), itens: [{ modeloId: modelos['6N'], prevista: 40 }, { modeloId: modelos['10C V22'], prevista: 12 }, { modeloId: modelos['12N'], prevista: 6 }, { modeloId: modelos['8G V10'], prevista: 8 }], obs: 'Pedido ao fornecedor – aguardando emissão' }, dEm2);
    });

    // Leads em aberto
    for (let i = 0; i < 40; i++) {
      const d = U.addDays(hoje, -r.int(0, 50));
      const ext = r() < 0.6;
      ev(d, 6, () => {
        S.sessao.usuarioId = autorId;
        const pj = r() < 0.5;
        const nome = pj ? `${r.pick(TIPOS_NEG)} ${r.pick(NOMES_NEG)}` : `${r.pick(PRENOMES)} ${r.pick(SOBRENOMES)}`;
        const uf = r.weighted(UFS);
        const n = ST.criarNegociacaoInterno(
          {
            origem: ext ? 'VENDEDOR_EXTERNO' : 'LEAD_META',
            vendedorExternoId: ext ? vend[r.weighted([['Marcelo', 60], ['Renato', 20], ['Jordana', 20]])] : null,
            vendedorInternoId: vend[r.weighted([['Rodrigo', 50], ['Helena', 25], ['Luana', 25]])],
            clienteNome: nome,
            telefone: `${r.pick(U.DDD_UF[uf])}9${r.int(10000000, 99999999)}`, // UF deduzida do DDD
            modeloId: modelos[r.weighted(PESO_MODELO.slice(0, 4))],
            quantidade: 1,
            valor: r.int(11, 18) * 1000,
            dataEnvio: d,
          },
          d
        );
        const st = r.weighted([['NOVO_LEAD', 30], ['EM_CONTATO', 25], ['EM_NEGOCIACAO', 20], ['AGUARDANDO_RETORNO', 15], ['PERDIDO', 10]]);
        if (st !== 'NOVO_LEAD') {
          n.status = st;
          n.dataInicio = U.addDays(d, r.int(0, 3));
          n.historico.push({ de: 'NOVO_LEAD', para: st, obs: st === 'PERDIDO' ? 'Cliente optou por concorrente' : '', usuarioId: autorId, em: U.addDays(d, 2) + 'T10:00:00' });
          if (st === 'PERDIDO') n.motivoPerda = 'Optou por concorrente';
        }
      });
    }

    // ------------------------------------------------------------------ executa em ordem cronologica
    eventos.sort((a, b) => a.data.localeCompare(b.data) || a.ordem - b.ordem);
    eventos.forEach((e) => {
      if (e.data > hoje) return;
      ST.definirRelogio(e.data);
      try {
        e.fn();
      } catch (err) {
        console.warn('Evento de exemplo ignorado:', e.data, err.message);
      }
    });

    ST.definirRelogio(null);
    ST.modoGeracao(false);
    S.sessao.usuarioId = null;
    S.geradoEm = U.nowISO();
    ST.salvar();
    return S;
  };
})(window.VDM);
