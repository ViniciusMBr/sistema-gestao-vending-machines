/* Shell da aplicacao: login simulado, menu por permissao e roteamento por hash. */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  V.views = V.views || {};

  const MENU = [
    { rota: 'dashboard', rotulo: 'Dashboard', icone: '▦', perm: ['dashboard.ler'] },
    { rota: 'pedidos', rotulo: 'Pedidos e faturamento', icone: '🧾', perm: ['pedido.ler_todos', 'pedido.ler_proprios'] },
    { rota: 'estoque', rotulo: 'Estoque', icone: '📦', perm: ['estoque.ler'] },
    { rota: 'invoices', rotulo: 'Invoices', icone: '🚢', perm: ['estoque.ler'] },
    { rota: 'importacao', rotulo: 'Importação', icone: '⇪', perm: ['importacao.executar'] },
    { rota: 'comissoes', rotulo: 'Comissões', icone: '％', perm: ['comissao.ler_todas', 'comissao.ler_proprias'] },
    { rota: 'negociacoes', rotulo: 'Leads externos', icone: '🤝', perm: ['negociacao.editar', 'pedido.ler_todos'] },
    { rota: 'relatorios', rotulo: 'Relatórios', icone: '📄', perm: ['relatorio.gerar'] },
    { rota: 'auditoria', rotulo: 'Auditoria', icone: '🛡', perm: ['auditoria.ler'] },
    { rota: 'config', rotulo: 'Configurações', icone: '⚙', perm: ['usuario.gerenciar', 'cadastro.geral'] },
  ];
  const permitido = (item) => item.perm.some((p) => ST.pode(p));

  // ---- Tema claro / escuro (preferencia guardada neste navegador) ----
  const CHAVE_TEMA = 'vdm-tema';
  const temaAtual = () => (document.documentElement.getAttribute('data-tema') === 'escuro' ? 'escuro' : 'claro');
  const rotuloTema = () => (temaAtual() === 'escuro' ? '☀ Modo claro' : '🌙 Modo escuro');
  const botaoTema = (classe) => `<button type="button" class="btn ${classe} pequeno" id="btn-tema" aria-pressed="${temaAtual() === 'escuro'}" title="Alternar entre modo claro e escuro">${rotuloTema()}</button>`;
  const ligarBotaoTema = () => {
    const b = U.$('#btn-tema');
    if (!b) return;
    b.addEventListener('click', () => {
      const novo = temaAtual() === 'escuro' ? 'claro' : 'escuro';
      document.documentElement.setAttribute('data-tema', novo);
      try {
        localStorage.setItem(CHAVE_TEMA, novo);
      } catch (e) {
        /* sem armazenamento: o tema vale so ate fechar a pagina */
      }
      b.textContent = rotuloTema();
      b.setAttribute('aria-pressed', String(novo === 'escuro'));
    });
  };

  const telaLogin = () => {
    document.getElementById('app').innerHTML = `
      <div class="login">
        <form class="login-caixa" id="f-login" novalidate>
          <img src="assets/logo.png" alt="Gestão VDM" class="login-logo">
          <h1>Sistema de Gestão VDM</h1>
          <p class="aviso-prototipo">Demonstração — dados fictícios, salvos neste navegador</p>
          <label class="campo"><span>E-mail</span><input type="email" name="email" autocomplete="username" required autofocus></label>
          <label class="campo"><span>Senha</span>
            <span class="senha-wrap"><input type="password" name="senha" autocomplete="current-password" required><button type="button" class="btn-icone" id="ver-senha" aria-label="Mostrar senha" title="Mostrar senha">👁</button></span>
          </label>
          <p class="erro-login" id="erro-login" role="alert"></p>
          <button class="btn primario grande largura-total" type="submit" id="btn-entrar">Entrar</button>
          <p class="nota">Administrador: <b>admin@exemplo.com</b> · Vendedor: <b>vendedor@exemplo.com</b><br>Senha dos dois: <b>demo1234</b><br>Após 5 tentativas inválidas o acesso fica bloqueado por 15 minutos.</p>
          <p>${botaoTema('fantasma')}</p>
        </form>
      </div>`;
    ligarBotaoTema();
    const f = U.$('#f-login');
    const erro = U.$('#erro-login');
    U.$('#ver-senha').addEventListener('click', () => (f.senha.type = f.senha.type === 'password' ? 'text' : 'password'));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      erro.textContent = '';
      if (!f.email.value.trim() || !f.senha.value) {
        erro.textContent = 'Informe e-mail e senha.';
        return;
      }
      const b = U.$('#btn-entrar');
      b.disabled = true;
      b.textContent = 'Verificando…';
      try {
        await ST.autenticar(f.email.value, f.senha.value);
        shellMontado = false;
        if (!location.hash || location.hash === '#/') location.hash = '#/dashboard';
        renderizar();
      } catch (err) {
        erro.textContent = err.message;
        f.senha.value = '';
        f.senha.focus();
        b.disabled = false;
        b.textContent = 'Entrar';
      }
    });
  };

  const modalAlterarSenha = () =>
    U.modal(
      'Alterar minha senha',
      `<label class="campo"><span>Senha atual</span><input type="password" name="atual" autocomplete="current-password"></label>
       <label class="campo"><span>Nova senha</span><input type="password" name="nova" autocomplete="new-password"></label>
       <label class="campo"><span>Confirme a nova senha</span><input type="password" name="conf" autocomplete="new-password"></label>
       <p class="nota">Mínimo de 4 caracteres neste protótipo. No sistema definitivo a TI definirá a política de senhas (tamanho, complexidade, expiração).</p>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Salvar',
          onClick: (dlg) => {
            const g = (n) => U.$(`[name=${n}]`, dlg).value;
            return ST.alterarMinhaSenha(g('atual'), g('nova'), g('conf')).then(() => U.toast('Senha alterada.'));
          },
        },
      ]
    );

  const shell = () => {
    const u = ST.usuarioAtual();
    document.getElementById('app').innerHTML = `
      <aside class="lateral">
        <div class="marca"><img src="assets/logo.png" alt="Gestão VDM"><span>Gestão VDM</span></div>
        <nav aria-label="Menu principal">
          ${MENU.filter(permitido)
            .map((m) => `<a href="#/${m.rota}" data-rota="${m.rota}"><span class="ico" aria-hidden="true">${m.icone}</span>${m.rotulo}</a>`)
            .join('')}
        </nav>
        <div class="lateral-rodape">Protótipo v0.1<br>base de testes</div>
      </aside>
      <div class="principal">
        <header class="topo">
          <h1 id="titulo-pagina"></h1>
          <div class="topo-direita">
            <span class="usuario-chip" title="${U.esc(u.email)}"><b>${U.esc(u.nome)}</b> · ${U.esc(ST.PERFIS[u.perfil])}</span>
            ${botaoTema('fantasma')}
            <button class="btn fantasma pequeno" id="btn-senha">Alterar senha</button>
            ${u.perfil === 'ADM' ? '<button class="btn fantasma pequeno" id="btn-reset" title="Apaga todos os lançamentos e volta à base zerada (mantém vendedores, regra de comissão, modelos, empresas e administradores)">Zerar dados</button>' : ''}
            <button class="btn secundario pequeno" id="btn-sair">Sair</button>
          </div>
        </header>
        <div class="faixa-prototipo" role="note">Protótipo de validação · dados salvos só neste navegador · nada é enviado a servidores · as regras de negócio seguem o documento mestre v0.4</div>
        <main id="conteudo" tabindex="-1"></main>
      </div>`;
    U.$('#btn-sair').addEventListener('click', () => {
      ST.sair();
      shellMontado = false;
      telaLogin();
    });
    U.$('#btn-senha').addEventListener('click', modalAlterarSenha);
    ligarBotaoTema();
    const reset = U.$('#btn-reset');
    if (reset)
      reset.addEventListener('click', () =>
        U.confirmar('Zerar dados', 'Todos os dados lançados neste navegador serão apagados (pedidos, clientes, Invoices, estoque, comissões, negociações, <b>arquivos anexados</b> e auditoria). Ficam apenas os vendedores, a regra de comissão, os modelos, as empresas vendedoras e os acessos de administrador iniciais. <b>Os acessos criados e as senhas alteradas também voltam ao início.</b> Use <b>Configurações → Dados do protótipo → Exportar dados (JSON)</b> antes, se quiser guardar uma cópia (a exportação não leva os arquivos anexados). Continuar?', () => {
          ST.limpar();
          if (V.arquivos) V.arquivos.limpar().catch((e) => console.warn('Anexos não apagados', e));
          V.seed();
          shellMontado = false;
          telaLogin();
          U.toast('Dados zerados.');
        }, 'Zerar')
      );
  };

  let shellMontado = false;
  const renderizar = () => {
    if (!ST.usuarioAtual()) {
      shellMontado = false;
      telaLogin();
      return;
    }
    if (!shellMontado || !U.$('#conteudo')) {
      shell();
      shellMontado = true;
    }
    const partes = (location.hash || '#/dashboard').replace(/^#\/?/, '').split('/');
    let rota = partes[0] || 'dashboard';
    let item = MENU.find((m) => m.rota === rota);
    if (!item || !permitido(item)) {
      item = MENU.find(permitido);
      rota = item.rota;
    }
    U.$$('.lateral nav a').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === rota));
    U.$('#titulo-pagina').textContent = item.rotulo;
    const el = U.$('#conteudo');
    const view = V.views[rota];
    try {
      view(el, partes.slice(1));
    } catch (e) {
      console.error(e);
      el.innerHTML = `<div class="cartao"><p class="erro">Erro ao montar a tela: ${U.esc(e.message)}</p></div>`;
    }
    el.focus({ preventScroll: true });
  };
  V.renderizar = renderizar;
  /** Re-renderiza a tela atual mantendo a rolagem. */
  V.atualizar = () => {
    const y = window.scrollY;
    renderizar();
    window.scrollTo(0, y);
  };

  window.addEventListener('hashchange', renderizar);
  document.addEventListener('DOMContentLoaded', () => {
    if (!window.DecompressionStream) console.warn('Navegador sem DecompressionStream: importação de .xlsx indisponível (use .csv).');
    if (!ST.carregar()) V.seedExemplo(); // versao de demonstracao: ja abre com dados ficticios
    else V.completarAcessosBase();
    renderizar();
  });
})(window.VDM);
