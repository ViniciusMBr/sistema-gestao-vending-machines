/* Auditoria e Configuracoes (usuarios/permissoes, vendedores, modelos, regras). */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();

  // ================================================================== AUDITORIA
  const fa = { modulo: '', usuario: '', operacao: '', busca: '', limite: 200, mes: '', de: '', ate: '' };
  // data local (aaaa-mm-dd) do registro, para o filtro de periodo
  const diaLocal = (iso) => (iso ? U.isoDate(new Date(iso)) : '');
  V.views.auditoria = (el) => {
    const st = S();
    const busca = U.normaliza(fa.busca);
    const lista = st.auditoria
      .filter((a) => (!fa.modulo || a.modulo === fa.modulo) && (!fa.usuario || String(a.usuarioId) === fa.usuario) && (!fa.operacao || a.operacao === fa.operacao) && U.noPeriodo(diaLocal(a.em), fa) && (!busca || U.normaliza(`${a.entidade} ${a.entidadeId} ${a.campo || ''} ${a.antes || ''} ${a.depois || ''} ${a.justificativa || ''}`).includes(busca)))
      .slice()
      .reverse();
    const uniq = (k) => [...new Set(st.auditoria.map((a) => a[k]))].filter(Boolean).sort();
    el.innerHTML = `
      <p class="nota">🛡 Registro somente-leitura de todas as operações relevantes. Nenhum usuário, nem o ADM, pode alterar ou apagar estes registros (no banco real: tabela append-only protegida por trigger).</p>
      <form class="filtros" id="f-aud">
        <label>Módulo<select name="modulo">${U.options(uniq('modulo').map((x) => ({ value: x, label: x })), fa.modulo, 'Todos')}</select></label>
        <label>Usuário<select name="usuario">${U.options(st.usuarios.map((u) => ({ value: u.id, label: u.nome })), fa.usuario, 'Todos')}</select></label>
        <label>Operação<select name="operacao">${U.options(uniq('operacao').map((x) => ({ value: x, label: x })), fa.operacao, 'Todas')}</select></label>
        ${U.camposPeriodo(fa, st.auditoria.map((a) => diaLocal(a.em)))}
        <label class="cresce">Buscar<input type="search" name="busca" value="${U.esc(fa.busca)}"></label>
      </form>
      <p class="resumo-lista">${U.num(lista.length)} registro(s)</p>
      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela compacta">
        <thead><tr><th>Data e hora</th><th>Usuário</th><th>Módulo</th><th>Registro</th><th>Operação</th><th>Campo</th><th>Valor anterior</th><th>Novo valor</th><th>Justificativa</th></tr></thead>
        <tbody>${lista
          .slice(0, fa.limite)
          .map((a) => `<tr><td>${U.fmtDateTime(a.em)}</td><td>${U.esc(ST.nomeUsuario(a.usuarioId))}</td><td>${U.esc(a.modulo)}</td><td>${U.esc(a.entidade)} #${a.entidadeId}</td><td><code>${U.esc(a.operacao)}</code></td><td>${U.esc(a.campo || '')}</td><td>${U.esc(a.antes || '')}</td><td>${U.esc(a.depois || '')}</td><td>${U.esc(a.justificativa || '')}</td></tr>`)
          .join('')}</tbody></table></div></div>
      ${lista.length > fa.limite ? '<p class="centro"><button class="btn secundario" id="mais">Mostrar mais</button></p>' : ''}`;
    const f = U.$('#f-aud');
    const aplicar = () => {
      const d = new FormData(f);
      ['modulo', 'usuario', 'operacao', 'busca'].forEach((k) => d.has(k) && (fa[k] = d.get(k)));
      U.lerPeriodo(f, fa);
      fa.limite = 200;
      V.atualizar();
    };
    U.ligarFiltros(f, aplicar);
    const mais = U.$('#mais');
    if (mais) mais.addEventListener('click', () => {
      fa.limite += 500;
      V.atualizar();
    });
  };

  // ================================================================== CONFIGURACOES
  let aba = 'acessos';
  let verRemovidos = false;

  V.views.config = (el) => {
    const abas = [
      ['acessos', 'Acessos', 'usuario.gerenciar'],
      ['vendedores', 'Vendedores', 'cadastro.geral'],
      ['modelos', 'Modelos de máquina', 'cadastro.geral'],
      ['regras', 'Regras de comissão', 'cadastro.geral'],
      ['dados', 'Dados do protótipo', 'cadastro.geral'],
    ].filter((a) => ST.pode(a[2]));
    if (!abas.some((a) => a[0] === aba)) aba = abas[0][0];
    el.innerHTML = `<div class="abas" role="tablist">${abas.map(([k, r]) => `<button role="tab" class="aba ${aba === k ? 'sel' : ''}" data-aba="${k}" aria-selected="${aba === k}">${r}</button>`).join('')}</div><div id="conteudo-aba"></div>`;
    U.$$('[data-aba]').forEach((b) => b.addEventListener('click', () => {
      aba = b.dataset.aba;
      V.atualizar();
    }));
    ({ acessos, vendedores, modelos, regras, dados })[aba](U.$('#conteudo-aba'));
  };

  const TOM_PERFIL = { ADM: 'aviso', VENDEDOR_INTERNO: 'info', VENDEDOR_EXTERNO: 'ok' };

  function acessos(el) {
    const eu = ST.usuarioAtual();
    const todos = ST.acessos();
    const ativos = todos.filter((u) => u.ativo);
    const removidos = todos.filter((u) => !u.ativo);
    const lista = verRemovidos ? removidos : ativos;
    const cont = (p) => ativos.filter((u) => u.perfil === p).length;

    el.innerHTML = `
      <div class="barra-acoes">
        <div class="tiles compactos tiles-acesso">
          ${Object.entries(ST.PERFIS).map(([k, r]) => `<div class="tile"><span class="tile-rotulo">${U.esc(r)}</span><span class="tile-valor">${cont(k)}</span><span class="tile-sub">${U.esc(ST.DESCRICAO_PERFIL[k])}</span></div>`).join('')}
        </div>
        <button class="btn primario grande" id="novo-acesso">+ Adicionar acesso</button>
      </div>
      <div class="linha-form">
        <button class="btn ${verRemovidos ? 'fantasma' : 'secundario'} pequeno" data-ver="0">Acessos ativos (${ativos.length})</button>
        <button class="btn ${verRemovidos ? 'secundario' : 'fantasma'} pequeno" data-ver="1">Acessos removidos (${removidos.length})</button>
      </div>
      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela">
        <thead><tr><th>Nome</th><th>E-mail (login)</th><th>Tipo de acesso</th><th>Vendedor vinculado</th><th>Permissões adicionais</th><th>Último acesso</th><th>Situação</th><th></th></tr></thead>
        <tbody>${lista
          .map((u) => {
            const ad = ST.adicionaisDe(u);
            const bloqueado = u.bloqueadoAte && new Date(u.bloqueadoAte) > new Date();
            return `<tr>
              <td><b>${U.esc(u.nome)}</b>${u.id === eu.id ? ' <small class="mudo">(você)</small>' : ''}</td>
              <td>${U.esc(u.email)}</td>
              <td>${U.badge(ST.PERFIS[u.perfil] || u.perfil, TOM_PERFIL[u.perfil])}</td>
              <td>${U.esc(u.vendedorId ? ST.nomeVendedor(u.vendedorId) : '—')}</td>
              <td>${ad.length ? ad.map((k) => `<span class="chip">${U.esc(ST.PERMISSOES_ADICIONAIS[k].rotulo)}</span>`).join(' ') : '<span class="mudo">—</span>'}</td>
              <td>${u.ultimoLogin ? U.fmtDateTime(u.ultimoLogin) : '<span class="mudo">nunca</span>'}</td>
              <td>${!u.ativo ? U.badge('Removido', 'neutro') + `<br><small class="mudo">${U.fmtDateTime(u.removidoEm)}</small>` : bloqueado ? U.badge('Bloqueado', 'erro') : U.badge('Ativo', 'ok')}</td>
              <td class="acoes-linha">${
                u.ativo
                  ? `<button class="btn fantasma pequeno" data-editar="${u.id}">Editar</button><button class="btn fantasma pequeno" data-senha="${u.id}">Redefinir senha</button>${u.id !== eu.id ? `<button class="btn perigo pequeno" data-remover="${u.id}">Remover acesso</button>` : ''}`
                  : `<button class="btn secundario pequeno" data-reativar="${u.id}">Reativar</button>`
              }</td>
            </tr>`;
          })
          .join('') || `<tr><td colspan="8" class="vazio">${verRemovidos ? 'Nenhum acesso removido.' : 'Nenhum acesso.'}</td></tr>`}</tbody></table></div></div>
      <p class="nota">Remover um acesso impede o login imediatamente, mas o cadastro é mantido (histórico e auditoria não podem perder a referência de quem fez cada operação). Ele pode ser reativado depois. Toda alteração fica registrada na Auditoria.</p>`;

    U.$('#novo-acesso').addEventListener('click', () => modalAcesso(null));
    U.$$('[data-ver]').forEach((b) => b.addEventListener('click', () => {
      verRemovidos = b.dataset.ver === '1';
      V.atualizar();
    }));
    U.$$('[data-editar]').forEach((b) => b.addEventListener('click', () => modalAcesso(ST.usuario(b.dataset.editar))));
    U.$$('[data-remover]').forEach((b) =>
      b.addEventListener('click', () => {
        const u = ST.usuario(b.dataset.remover);
        U.pedirJustificativa('Remover acesso', `<b>${U.esc(u.nome)}</b> (${U.esc(u.email)}) não conseguirá mais entrar no sistema. O histórico das operações dessa pessoa é preservado.`, (j) => {
          ST.removerAcesso(u.id, j);
          U.toast('Acesso removido.');
          V.atualizar();
        });
      })
    );
    U.$$('[data-reativar]').forEach((b) =>
      b.addEventListener('click', () => {
        try {
          ST.reativarAcesso(Number(b.dataset.reativar));
          U.toast('Acesso reativado.');
          V.atualizar();
        } catch (e) {
          U.toast(e.message, 'erro');
        }
      })
    );
    U.$$('[data-senha]').forEach((b) =>
      b.addEventListener('click', () => {
        const u = ST.usuario(b.dataset.senha);
        U.modal(
          'Redefinir senha',
          `<p>Nova senha para <b>${U.esc(u.nome)}</b>. Informe-a à pessoa por um canal seguro.</p><label class="campo"><span>Nova senha</span><input type="password" name="s" autocomplete="new-password"></label>`,
          [
            { rotulo: 'Cancelar', classe: 'secundario' },
            {
              rotulo: 'Redefinir',
              onClick: (dlg) => {
                return ST.redefinirSenha(u.id, U.$('[name=s]', dlg).value).then(() => {
                  U.toast('Senha redefinida.');
                  V.atualizar();
                });
              },
            },
          ]
        );
      })
    );
  }

  /** Modal de criacao (u = null) ou edicao de acesso. */
  function modalAcesso(u) {
    const st = S();
    const novo = !u;
    const perfil = novo ? 'VENDEDOR_INTERNO' : u.perfil;
    const ad = novo ? [] : ST.adicionaisDe(u);
    const opcoesVend = (cat, sel) =>
      `<option value="">Criar novo vendedor com o nome do acesso</option>` +
      st.vendedores
        .filter((v) => v.categoria === cat && v.ativo)
        .map((v) => {
          const dono = st.usuarios.find((x) => x.ativo && x.vendedorId === v.id && (!u || x.id !== u.id));
          return `<option value="${v.id}" ${String(sel) === String(v.id) ? 'selected' : ''} ${dono ? 'disabled' : ''}>${U.esc(v.nome)}${dono ? ` (já vinculado a ${U.esc(dono.nome)})` : ''}</option>`;
        })
        .join('');
    U.modal(
      novo ? 'Adicionar acesso' : `Editar acesso – ${u.nome}`,
      `<div class="grade-campos">
        <label class="campo"><span>Nome *</span><input name="nome" value="${U.esc(novo ? '' : u.nome)}"></label>
        <label class="campo"><span>E-mail (login) *</span><input type="email" name="email" value="${U.esc(novo ? '' : u.email)}" ${novo ? '' : 'disabled'}></label>
        ${novo ? '<label class="campo"><span>Senha inicial *</span><input type="password" name="senha" autocomplete="new-password"></label>' : ''}
      </div>
      <fieldset class="tipo-acesso"><legend>Tipo de acesso *</legend>
        ${Object.entries(ST.PERFIS).map(([k, r]) => `<label class="opcao ${perfil === k ? 'sel' : ''}"><input type="radio" name="perfil" value="${k}" ${perfil === k ? 'checked' : ''}><b>${U.esc(r)}</b><small>${U.esc(ST.DESCRICAO_PERFIL[k])}</small></label>`).join('')}
      </fieldset>
      <div id="bloco-vend">
        <label class="campo"><span>Vendedor vinculado</span><select name="vend"></select></label>
        <p class="nota">As vendas e comissões que a pessoa enxerga vêm deste cadastro de vendedor.</p>
      </div>
      <fieldset><legend>Permissões adicionais (opcional)</legend>
        <div class="grade-checks">
        ${Object.entries(ST.PERMISSOES_ADICIONAIS).map(([k, b]) => `<label class="check"><input type="checkbox" name="ad" value="${k}" ${ad.includes(k) ? 'checked' : ''}><span><b>${U.esc(b.rotulo)}</b><br><small class="mudo">${U.esc(b.desc)}</small></span></label>`).join('')}
        </div>
        <p class="nota">Ex.: a gestora de comissões (Regina) recebe “Gestão de comissões”, sem acesso administrativo. Os usuários que podem confirmar faturamento recebem “Confirmar faturamento”.</p>
      </fieldset>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: novo ? 'Adicionar acesso' : 'Salvar',
          onClick: (dlg) => {
            const g = (n) => U.$(`[name=${n}]`, dlg);
            const dados = {
              nome: g('nome').value,
              email: novo ? g('email').value : u.email,
              senha: novo ? g('senha').value : undefined,
              perfil: (U.$('[name=perfil]:checked', dlg) || {}).value,
              vendedorId: g('vend').value ? Number(g('vend').value) : null,
              adicionais: U.$$('[name=ad]:checked', dlg).map((c) => c.value),
            };
            if (novo) {
              return ST.criarAcesso(dados).then((x) => {
                U.toast(`Acesso criado para ${x.nome}.`);
                V.atualizar();
              });
            }
            ST.editarAcesso(u.id, dados);
            U.toast('Acesso atualizado.');
            V.atualizar();
          },
        },
      ],
      {
        largo: true,
        aoAbrir: (dlg) => {
          const atualizar = () => {
            const p = (U.$('[name=perfil]:checked', dlg) || {}).value;
            U.$$('.tipo-acesso .opcao', dlg).forEach((o) => o.classList.toggle('sel', o.querySelector('input').checked));
            const bloco = U.$('#bloco-vend', dlg);
            bloco.classList.toggle('oculto', p === 'ADM');
            if (p !== 'ADM') {
              const cat = p === 'VENDEDOR_EXTERNO' ? 'EXTERNO' : 'INTERNO';
              const sel = u && u.vendedorId && (ST.vendedor(u.vendedorId) || {}).categoria === cat ? u.vendedorId : '';
              U.$('[name=vend]', dlg).innerHTML = opcoesVend(cat, sel);
            }
          };
          U.$$('[name=perfil]', dlg).forEach((r) => r.addEventListener('change', atualizar));
          atualizar();
        },
      }
    );
  }

  function vendedores(el) {
    const st = S();
    el.innerHTML = `
      <p class="nota">Toda venda por indicação externa precisa estar vinculada a um vendedor externo cadastrado. <b>Excluir</b> só aparece para quem não tem nenhum pedido, comissão, negociação ou acesso; com histórico, use <b>Inativar</b> (o histórico é preservado).</p>
      <div class="cartao sem-padding"><table class="tabela compacta"><thead><tr><th>Nome</th><th>Categoria</th><th>Regra própria</th><th class="num">Pedidos</th><th>Status</th><th></th></tr></thead><tbody>
        ${st.vendedores
          .map((v) => {
            const excluivel = !ST.vendedorEmUso(v.id) && !v.socio && !v.semComissao && !v.internoNexa;
            return `<tr><td><b>${U.esc(v.nome)}</b></td><td>${v.categoria === 'INTERNO' ? 'Interno' : 'Externo'}</td><td>${v.socio ? 'Sócio: 1% de toda venda faturada; na venda dele como externo (interna sempre Nexa) não recebe' : v.semComissao && v.internoNexa ? 'Não recebe comissão; interna sempre Nexa' : v.internoNexa ? '5% como externo; interna sempre Nexa' : v.semComissao ? 'Não recebe comissão' : '<span class="mudo">—</span>'}</td><td class="num">${st.pedidos.filter((p) => p.vendedorInternoId === v.id || p.vendedorExternoId === v.id).length}</td><td>${v.ativo ? U.badge('Ativo', 'ok') : U.badge('Inativo', 'neutro')}</td>
              <td class="acoes-linha"><button class="btn fantasma pequeno" data-alt="${v.id}">${v.ativo ? 'Inativar' : 'Reativar'}</button>${excluivel ? `<button class="btn perigo pequeno" data-excluir="${v.id}">Excluir</button>` : ''}</td></tr>`;
          })
          .join('')}
      </tbody></table></div>
      <form class="linha-form" id="f-vend"><input name="nome" placeholder="Nome do vendedor" required><select name="categoria"><option value="INTERNO">Interno</option><option value="EXTERNO">Externo</option></select><button class="btn secundario">+ Adicionar vendedor</button></form>`;
    U.$$('[data-alt]').forEach((b) => b.addEventListener('click', () => {
      ST.alternarAtivo('vendedores', Number(b.dataset.alt));
      V.atualizar();
    }));
    U.$$('[data-excluir]').forEach((b) =>
      b.addEventListener('click', () => {
        const v = ST.vendedor(b.dataset.excluir);
        U.pedirJustificativa('Excluir vendedor', `<b>${U.esc(v.nome)}</b> será excluído do cadastro (não tem nenhum pedido, comissão, negociação ou acesso). A exclusão fica registrada na auditoria.`, (j) => {
          ST.excluirVendedor(v.id, j);
          U.toast('Vendedor excluído.');
          V.atualizar();
        });
      })
    );
    U.$('#f-vend').addEventListener('submit', (e) => {
      e.preventDefault();
      try {
        ST.criarVendedor({ nome: e.target.nome.value, categoria: e.target.categoria.value });
        U.toast('Vendedor cadastrado.');
        V.atualizar();
      } catch (er) {
        U.toast(er.message, 'erro');
      }
    });
  }

  function modelos(el) {
    const st = S();
    el.innerHTML = `
      <p class="nota">Os <b>apelidos</b> resolvem as grafias diferentes encontradas na planilha (ex.: “6GV10” = “6G V10”). São usados automaticamente na importação.</p>
      <div class="cartao sem-padding"><table class="tabela compacta"><thead><tr><th>Código</th><th>Descrição</th><th>Tipo</th><th>Controla estoque</th><th>Gera comissão</th><th>Apelidos (de-para)</th><th></th></tr></thead><tbody>
        ${st.modelos.map((m) => `<tr><td><b>${U.esc(m.codigo)}</b></td><td>${U.esc(m.descricao)}</td><td>${U.esc(m.tipo)}</td><td>${m.controlaEstoque ? 'Sim' : 'Não'}</td><td>${m.geraComissao ? 'Sim' : 'Não'}</td><td>${m.alias.map((a) => `<span class="chip">${U.esc(a)}</span>`).join(' ') || '<span class="mudo">—</span>'}</td><td class="acoes-linha"><button class="btn fantasma pequeno" data-editar-modelo="${m.id}">Editar</button><button class="btn fantasma pequeno" data-alias="${m.id}">+ Apelido</button></td></tr>`).join('')}
      </tbody></table></div>
      <p class="nota">Editar o código não altera o histórico (pedidos, Invoices e estoque guardam o modelo, não o texto). O código antigo vira apelido, para continuar reconhecido na importação. Para trocar o modelo de um pedido ou de uma Invoice, use “Editar” no pedido ou “Alterar” na Invoice.</p>
      <form class="linha-form" id="f-mod"><input name="codigo" placeholder="Código (ex.: 12G)" required><input name="descricao" placeholder="Descrição"><select name="tipo"><option value="MAQUINA">Máquina</option><option value="PECA">Peça</option><option value="OUTRO">Outro</option></select><input name="alias" placeholder="Apelidos, separados por vírgula"><button class="btn secundario">+ Adicionar modelo</button></form>`;
    U.$$('[data-alias]').forEach((b) =>
      b.addEventListener('click', () =>
        U.modal('Novo apelido – ' + ST.codigoModelo(b.dataset.alias), '<label class="campo"><span>Grafia usada na planilha</span><input name="a"></label>', [
          { rotulo: 'Cancelar', classe: 'secundario' },
          {
            rotulo: 'Adicionar',
            onClick: (dlg) => {
              ST.adicionarAlias(Number(b.dataset.alias), U.$('[name=a]', dlg).value);
              V.atualizar();
            },
          },
        ])
      )
    );
    U.$$('[data-editar-modelo]').forEach((b) =>
      b.addEventListener('click', () => {
        const m = ST.modelo(b.dataset.editarModelo);
        U.modal(
          'Editar modelo ' + m.codigo,
          `<div class="grade-campos"><label class="campo"><span>Código *</span><input name="codigo" value="${U.esc(m.codigo)}"></label><label class="campo largo2"><span>Descrição</span><input name="descricao" value="${U.esc(m.descricao)}"></label></div>`,
          [
            { rotulo: 'Cancelar', classe: 'secundario' },
            {
              rotulo: 'Salvar',
              onClick: (dlg) => {
                ST.editarModelo(m.id, { codigo: U.$('[name=codigo]', dlg).value, descricao: U.$('[name=descricao]', dlg).value });
                U.toast('Modelo atualizado (registrado na auditoria).');
                V.atualizar();
              },
            },
          ]
        );
      })
    );
    U.$('#f-mod').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        ST.criarModelo({ codigo: f.codigo.value, descricao: f.descricao.value, tipo: f.tipo.value, alias: f.alias.value });
        U.toast('Modelo cadastrado.');
        V.atualizar();
      } catch (er) {
        U.toast(er.message, 'erro');
      }
    });
  }

  function regras(el) {
    const st = S();
    el.innerHTML = `
      <div class="cartao"><h3>Regras gerais de comissão (documento mestre; “Demais origens” retirada em 19/11/2026)</h3>
      <table class="tabela compacta"><thead><tr><th>Regra</th><th>Origem da venda</th><th>Beneficiário</th><th>Cálculo</th></tr></thead><tbody>
        ${st.params.map((p) => `<tr><td><b>${p.regra}</b></td><td>${{ A: 'Venda própria, Lead Meta ou indicação sem vendedor externo', B: 'Indicação de vendedor externo', S: 'Toda venda faturada, somada às demais regras e inclusive nas vendas sem comissão – exceto a venda do Gustavo como vendedor externo (interna Nexa), em que ninguém recebe (10/12/2026)' }[p.regra] || p.regra}</td><td>${p.regra === 'S' ? 'Gustavo (sócio)' : 'Vendedor ' + (p.papel === 'INTERNO' ? 'interno responsável' : 'externo')}</td><td>${p.tipo === 'PERCENTUAL' ? U.pct(p.valor) + ' do valor efetivamente faturado' : U.brl(p.valor) + ' por máquina efetivamente faturada'}</td></tr>`).join('')}
        <tr><td><b>—</b></td><td>Origem Nexa, ou Nexa como vendedora externa (26/11/2026)</td><td>Ninguém</td><td>Não gera comissão</td></tr>
        <tr><td><b>—</b></td><td>Nexa como vendedora interna (26/11/2026)</td><td>Nexa</td><td>Não recebe; o vendedor externo, se houver, recebe normalmente (B: 5%)</td></tr>
      </tbody></table>
      <h4>Exemplo validado</h4>
      <p>10 máquinas faturadas · R$ 20.000,00 → externo ${U.brl(20000 * 0.05)} + interno ${U.brl(10 * 50)} = <b>${U.brl(1500)}</b>.</p>
      <h4>Ciclo</h4><p>Fechamento todo dia 19. Período de apuração: dia 20 do mês anterior ao dia 19 do mês atual.</p>
      <p class="nota">Alterar uma regra exige aprovação formal. No sistema real, a mudança cria uma nova vigência sem alterar comissões já calculadas.</p></div>`;
  }

  function dados(el) {
    const st = S();
    const tam = new Blob([JSON.stringify(st)]).size;
    el.innerHTML = `
      <div class="cartao"><h3>Sobre os dados deste protótipo</h3>
        <ul>
          <li>${st.baseZerada ? `Base <b>zerada</b> em ${U.fmtDateTime(st.geradoEm)}: começou só com os vendedores, a regra de comissão, os modelos, as empresas vendedoras e os acessos de administrador. Tudo o mais foi lançado neste navegador.` : `Dados <b>fictícios</b>, gerados automaticamente em ${U.fmtDateTime(st.geradoEm)}.`}</li>
          <li>Ficam salvos apenas no armazenamento local deste navegador (${(tam / 1024).toFixed(0)} KB). Nada é enviado a servidores.</li>
          <li>${U.num(st.pedidos.length)} pedidos · ${U.num(st.clientes.length)} clientes · ${U.num(st.faturamentos.length)} faturamentos · ${U.num(st.invoices.length)} Invoices · ${U.num(st.comissoes.length)} comissões · ${U.num(st.movimentos.length)} movimentações de estoque · ${U.num(st.auditoria.length)} registros de auditoria.</li>
        </ul>
        <div class="linha-form"><button class="btn secundario" id="exportar">Exportar dados (JSON)</button></div>
        <p class="nota">A exportação ajuda a TI a entender a estrutura de dados esperada (ver também <code>database/schema_rascunho.sql</code>).</p>
      </div>`;
    U.$('#exportar').addEventListener('click', () => U.baixarArquivo('vdm-prototipo-dados.json', JSON.stringify(st, (k, v) => (k === 'senha' || k === 'sessao' ? undefined : v), 2), 'application/json'));
  }
})(window.VDM);
