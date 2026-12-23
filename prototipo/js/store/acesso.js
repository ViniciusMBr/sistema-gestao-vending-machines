/*
 * Sessao, senhas (PBKDF2), gestao de acessos e verificacao de permissoes.
 * No sistema real tudo isto e validado no backend.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, novoId, auditar, exigirTexto } = N;

  // --------------------------------------------------------------------------
  // Sessao e permissoes (no sistema real: validadas no backend)
  // --------------------------------------------------------------------------
  ST.usuarioAtual = () => N.S && N.S.usuarios.find((u) => u.id === N.S.sessao.usuarioId && u.ativo);

  // ---- Senhas: PBKDF2-SHA256 com salt aleatorio (nunca em texto puro) ----
  const ITERACOES = 100000;
  const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  const deHex = (h) => new Uint8Array(h.match(/../g).map((x) => parseInt(x, 16)));
  const derivar = async (senha, saltHex, iter) => {
    if (!window.crypto || !crypto.subtle) throw new Error('Este navegador não oferece criptografia segura (use Chrome ou Edge atualizados).');
    const chave = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: deHex(saltHex), iterations: iter }, chave, 256));
  };
  ST.gerarHashSenha = async (senha) => {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    return { alg: 'PBKDF2-SHA256', iter: ITERACOES, salt, hash: await derivar(senha, salt, ITERACOES) };
  };
  const validarSenhaNova = (s) => {
    if (!s || s.length < 4) throw new Error('A senha deve ter pelo menos 4 caracteres.');
  };
  const normEmail = (e) => String(e || '').trim().toLowerCase();
  const MAX_TENTATIVAS = 5;
  const BLOQUEIO_MIN = 15;

  /** Login por e-mail e senha. Mensagem generica para nao revelar se o e-mail existe. */
  ST.autenticar = async (email, senha) => {
    const u = N.S.usuarios.find((x) => !x.sistema && normEmail(x.email) === normEmail(email));
    const falhaGenerica = 'E-mail ou senha inválidos.';
    if (!u || !u.senha) {
      await derivar(String(senha || ''), '00000000000000000000000000000000', ITERACOES); // tempo constante
      throw new Error(falhaGenerica);
    }
    if (u.bloqueadoAte && new Date(u.bloqueadoAte) > new Date()) {
      const min = Math.ceil((new Date(u.bloqueadoAte) - new Date()) / 60000);
      throw new Error(`Acesso bloqueado por excesso de tentativas. Tente novamente em ${min} minuto(s).`);
    }
    const h = await derivar(String(senha || ''), u.senha.salt, u.senha.iter);
    if (h !== u.senha.hash) {
      u.tentativas = (u.tentativas || 0) + 1;
      const antes = N.S.sessao.usuarioId;
      N.S.sessao.usuarioId = null;
      auditar('Segurança', 'usuario', u.id, 'LOGIN_FALHA', { depois: `tentativa ${u.tentativas} de ${MAX_TENTATIVAS}` });
      N.S.sessao.usuarioId = antes;
      if (u.tentativas >= MAX_TENTATIVAS) {
        u.bloqueadoAte = new Date(Date.now() + BLOQUEIO_MIN * 60000).toISOString();
        u.tentativas = 0;
        ST.salvar();
        throw new Error(`Acesso bloqueado por ${BLOQUEIO_MIN} minutos após ${MAX_TENTATIVAS} tentativas inválidas.`);
      }
      ST.salvar();
      throw new Error(falhaGenerica);
    }
    // so quem sabe a senha e informado de que o acesso foi removido
    if (!u.ativo) throw new Error('Acesso removido. Procure o administrador do sistema.');
    u.tentativas = 0;
    u.bloqueadoAte = null;
    u.ultimoLogin = U.nowISO();
    N.S.sessao.usuarioId = u.id;
    auditar('Segurança', 'usuario', u.id, 'LOGIN');
    ST.salvar();
    return u;
  };
  ST.sair = () => {
    if (N.S.sessao.usuarioId) auditar('Segurança', 'usuario', N.S.sessao.usuarioId, 'LOGOUT');
    N.S.sessao.usuarioId = null;
    ST.salvar();
  };

  // ---- Gestao de acessos (somente ADM) ----
  /** Acesso de uma pessoa (o usuario interno "sistema" nao pode ser administrado). */
  const acessoOuErro = (id) => {
    const u = ST.usuario(id);
    if (!u || u.sistema) throw new Error('Acesso não encontrado.');
    return u;
  };  ST.acessos = () => N.S.usuarios.filter((u) => !u.sistema);
  const admsAtivos = () => N.S.usuarios.filter((u) => !u.sistema && u.ativo && u.perfil === 'ADM');
  const aplicarAdicionais = (u, chaves) => {
    u.extras = {};
    (chaves || []).forEach((k) => (ST.PERMISSOES_ADICIONAIS[k] || { perms: [] }).perms.forEach((p) => (u.extras[p] = true)));
  };
  ST.adicionaisDe = (u) =>
    Object.entries(ST.PERMISSOES_ADICIONAIS)
      .filter(([, b]) => b.perms.every((p) => u.extras && u.extras[p]))
      .map(([k]) => k);
  /** Vincula/cria o cadastro de vendedor correspondente ao perfil. */
  const vincularVendedor = (d) => {
    if (d.perfil === 'ADM') return null;
    const categoria = d.perfil === 'VENDEDOR_EXTERNO' ? 'EXTERNO' : 'INTERNO';
    if (d.vendedorId) {
      const v = ST.vendedor(d.vendedorId);
      if (!v || v.categoria !== categoria) throw new Error(`O vendedor vinculado precisa ser ${categoria === 'INTERNO' ? 'interno' : 'externo'}.`);
      const outro = N.S.usuarios.find((x) => x.ativo && x.vendedorId === v.id && x.id !== d.id);
      if (outro) throw new Error(`O vendedor ${v.nome} já está vinculado ao acesso de ${outro.nome}.`);
      return v.id;
    }
    let v = ST.vendedorPorNome(d.nome, categoria);
    if (!v) {
      v = { id: novoId('vendedor'), nome: d.nome.trim(), categoria, ativo: true };
      N.S.vendedores.push(v);
      auditar('Cadastros', 'vendedor', v.id, 'CRIAR', { depois: `${v.nome} (${categoria}) – criado junto com o acesso` });
    }
    return v.id;
  };

  ST.criarAcesso = async (d) => {
    exigir('usuario.gerenciar');
    if (!d.nome || !d.nome.trim()) throw new Error('Informe o nome.');
    const email = normEmail(d.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Informe um e-mail válido.');
    if (N.S.usuarios.some((u) => normEmail(u.email) === email)) throw new Error('Já existe um acesso com este e-mail.');
    if (!ST.PERFIS[d.perfil]) throw new Error('Selecione o tipo de acesso.');
    validarSenhaNova(d.senha);
    const senha = await ST.gerarHashSenha(d.senha);
    return tx(() => {
      const u = { id: novoId('usuario'), nome: d.nome.trim(), email, perfil: d.perfil, ativo: true, extras: {}, senha, tentativas: 0, criadoEm: U.nowISO(), criadoPor: uid() };
      u.vendedorId = vincularVendedor({ ...d, id: u.id });
      aplicarAdicionais(u, d.adicionais);
      N.S.usuarios.push(u);
      auditar('Usuários', 'usuario', u.id, 'CRIAR', { depois: `${u.nome} <${u.email}> – ${ST.PERFIS[u.perfil]}${u.vendedorId ? ' – vendedor ' + ST.nomeVendedor(u.vendedorId) : ''}` });
      const ad = ST.adicionaisDe(u);
      if (ad.length) auditar('Usuários', 'usuario', u.id, 'ALTERAR_PERMISSAO', { campo: 'permissões adicionais', depois: ad.map((k) => ST.PERMISSOES_ADICIONAIS[k].rotulo).join(', ') });
      return u;
    });
  };

  ST.editarAcesso = (id, d) =>
    tx(() => {
      exigir('usuario.gerenciar');
      const u = acessoOuErro(id);
      if (!ST.PERFIS[d.perfil]) throw new Error('Selecione o tipo de acesso.');
      if (u.perfil === 'ADM' && d.perfil !== 'ADM' && admsAtivos().length <= 1) throw new Error('É preciso manter pelo menos um Administrador ativo.');
      if (u.id === uid() && d.perfil !== 'ADM') throw new Error('Você não pode retirar o seu próprio perfil de Administrador.');
      const antes = { perfil: ST.PERFIS[u.perfil], vendedor: u.vendedorId ? ST.nomeVendedor(u.vendedorId) : '—', adicionais: ST.adicionaisDe(u).map((k) => ST.PERMISSOES_ADICIONAIS[k].rotulo).join(', ') || '—', nome: u.nome };
      if (d.nome && d.nome.trim()) u.nome = d.nome.trim();
      u.perfil = d.perfil;
      u.vendedorId = vincularVendedor({ ...d, nome: u.nome, id: u.id });
      aplicarAdicionais(u, d.adicionais);
      const depois = { perfil: ST.PERFIS[u.perfil], vendedor: u.vendedorId ? ST.nomeVendedor(u.vendedorId) : '—', adicionais: ST.adicionaisDe(u).map((k) => ST.PERMISSOES_ADICIONAIS[k].rotulo).join(', ') || '—', nome: u.nome };
      Object.keys(antes).forEach((k) => {
        if (antes[k] !== depois[k]) auditar('Usuários', 'usuario', u.id, k === 'nome' ? 'EDITAR' : 'ALTERAR_PERMISSAO', { campo: k, antes: antes[k], depois: depois[k] });
      });
    });

  /** Remove o acesso (o usuario nao consegue mais entrar). O registro e mantido para auditoria. */
  ST.removerAcesso = (id, motivo) =>
    tx(() => {
      exigir('usuario.gerenciar');
      const u = acessoOuErro(id);
      if (u.id === uid()) throw new Error('Você não pode remover o seu próprio acesso.');
      if (u.perfil === 'ADM' && u.ativo && admsAtivos().length <= 1) throw new Error('É preciso manter pelo menos um Administrador ativo.');
      motivo = exigirTexto(motivo, 'Informe o motivo (mín. 10 caracteres).');
      u.ativo = false;
      u.removidoEm = U.nowISO();
      u.removidoPor = uid();
      auditar('Usuários', 'usuario', u.id, 'REMOVER_ACESSO', { campo: 'ativo', antes: 'sim', depois: 'não', justificativa: motivo });
    });
  ST.reativarAcesso = (id) =>
    tx(() => {
      exigir('usuario.gerenciar');
      const u = acessoOuErro(id);
      if (u.vendedorId && N.S.usuarios.some((x) => x.ativo && x.id !== u.id && x.vendedorId === u.vendedorId)) throw new Error('O vendedor deste acesso já está vinculado a outro acesso ativo.');
      u.ativo = true;
      u.tentativas = 0;
      u.bloqueadoAte = null;
      auditar('Usuários', 'usuario', u.id, 'REATIVAR_ACESSO', { campo: 'ativo', antes: 'não', depois: 'sim' });
    });
  ST.redefinirSenha = async (id, nova) => {
    exigir('usuario.gerenciar');
    validarSenhaNova(nova);
    const senha = await ST.gerarHashSenha(nova);
    tx(() => {
      const u = acessoOuErro(id);
      u.senha = senha;
      u.tentativas = 0;
      u.bloqueadoAte = null;
      auditar('Usuários', 'usuario', u.id, 'REDEFINIR_SENHA', { depois: 'senha redefinida pelo administrador' });
    });
  };
  ST.alterarMinhaSenha = async (atual, nova, confirmacao) => {
    const u = ST.usuarioAtual();
    if (!u) throw new Error('Sessão expirada.');
    if ((await derivar(String(atual || ''), u.senha.salt, u.senha.iter)) !== u.senha.hash) throw new Error('Senha atual incorreta.');
    validarSenhaNova(nova);
    if (nova !== confirmacao) throw new Error('A confirmação não confere com a nova senha.');
    if (nova === atual) throw new Error('A nova senha deve ser diferente da atual.');
    const senha = await ST.gerarHashSenha(nova);
    tx(() => {
      u.senha = senha;
      auditar('Segurança', 'usuario', u.id, 'ALTERAR_SENHA', { depois: 'senha alterada pelo próprio usuário' });
    });
  };
  ST.permissoesDe = (u) => {
    const base = new Set(ST.PERFIL_PERMISSOES[u.perfil] || []);
    Object.entries(u.extras || {}).forEach(([p, v]) => (v ? base.add(p) : base.delete(p)));
    return base;
  };
  ST.pode = (perm) => {
    const u = ST.usuarioAtual();
    return !!u && ST.permissoesDe(u).has(perm);
  };
  const exigir = (perm) => {
    if (!ST.pode(perm)) throw new Error('Sem permissão: ' + (ST.PERMISSOES[perm] || perm) + '.');
  };
  ST.exigir = exigir;
  /** Operacoes reservadas ao perfil Administrador (nao podem ser concedidas como permissao adicional). */
  const exigirAdm = (perm) => {
    exigir(perm);
    if ((ST.usuarioAtual() || {}).perfil !== 'ADM') throw new Error('Sem permissão: somente o Administrador pode ' + (ST.PERMISSOES[perm] || perm).toLowerCase() + '.');
  };
  const uid = () => (ST.usuarioAtual() || {}).id || null;

  Object.assign(N, { exigir, exigirAdm, uid });
})(window.VDM);
