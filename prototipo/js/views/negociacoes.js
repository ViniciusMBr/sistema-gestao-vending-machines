/*
 * Aba "Leads externos" (30/11/2026: so o nome da aba mudou; continua aceitando leads de outros vendedores
 * externos e da Meta). Acompanha as negociacoes ate a conversao em venda.
 */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();

  // ================================================================== NEGOCIACOES
  const fn = { status: 'ABERTAS', origem: '', externo: '', interno: '', busca: '', mes: '', de: '', ate: '' };
  // importacao de leads por planilha (painel dentro da propria aba; nao cria pedidos)
  const imp = { aberto: false, arquivo: '', linhas: null, extPadrao: null, analise: null, resultado: '' };
  const ROT_IMP = { OK: ['Pronta', 'ok'], PENDENTE: ['Pendente', 'erro'], IGNORADA: ['Ignorada', 'neutro'] };
  const TOM = { NOVO_LEAD: 'info', EM_CONTATO: 'info', EM_NEGOCIACAO: 'aviso', AGUARDANDO_RETORNO: 'aviso', CONVERTIDO: 'ok', PERDIDO: 'neutro' };

  V.views.negociacoes = (el) => {
    const st = S();
    const edita = ST.pode('negociacao.editar');
    const base = ST.negociacoesVisiveis();
    const externo = ST.ehVendedorExterno();
    const busca = U.normaliza(fn.busca);
    // os cartoes de status contam as negociacoes dos filtros escolhidos (todos menos o de status)
    const filtradas = base.filter((n) => {
      if (fn.origem && n.origem !== fn.origem) return false;
      if (fn.externo && n.vendedorExternoId !== Number(fn.externo)) return false;
      if (fn.interno && (fn.interno === 'SEM' ? n.vendedorInternoId : n.vendedorInternoId !== Number(fn.interno))) return false;
      if (!U.noPeriodo(n.dataEnvio, fn)) return false;
      if (busca && !U.normaliza(`${n.clienteNome} ${n.telefone}`).includes(busca)) return false;
      return true;
    });
    const lista = filtradas
      .filter((n) => {
        if (fn.status === 'ABERTAS' && !ST.negociacaoAberta(n)) return false;
        if (fn.status && fn.status !== 'ABERTAS' && n.status !== fn.status) return false;
        return true;
      })
      .sort((a, b) => b.dataEnvio.localeCompare(a.dataEnvio) || b.id - a.id);
    const cont = (s) => filtradas.filter((n) => n.status === s).length;
    const convertidas = cont('CONVERTIDO');
    const encerradas = convertidas + cont('PERDIDO');
    const internos = ST.vendedoresParaFiltro('INTERNO').concat([{ value: 'SEM', label: 'Sem vendedor interno' }]);

    el.innerHTML = `
      <p class="nota">${U.num(filtradas.length)} negociação(ões) nos filtros escolhidos${filtradas.length !== base.length ? ` (de ${U.num(base.length)} no total)` : ''}. Clique em um status para ver só ele.</p>
      <div class="funil">
        ${Object.entries(ST.STATUS_NEGOCIACAO).map(([k, v]) => `<button class="etapa ${fn.status === k ? 'sel' : ''}" data-st="${k}"><span>${U.esc(v)}</span><b>${cont(k)}</b></button>`).join('')}
        <div class="etapa taxa"><span>Taxa de conversão</span><b>${encerradas ? U.pct(convertidas / encerradas) : '—'}</b></div>
      </div>
      <div class="barra-acoes">
        <form class="filtros" id="f-neg">
          <label>Status<select name="status"><option value="ABERTAS" ${fn.status === 'ABERTAS' ? 'selected' : ''}>Em andamento</option><option value="" ${fn.status === '' ? 'selected' : ''}>Todas</option>${U.options(Object.entries(ST.STATUS_NEGOCIACAO).map(([value, label]) => ({ value, label })), fn.status)}</select></label>
          <label>Origem<select name="origem">${U.options(Object.entries(ST.ORIGENS_NEGOCIACAO).map(([value, label]) => ({ value, label })), fn.origem, 'Todas')}</select></label>
          <label>Vendedor externo<select name="externo">${U.options(ST.vendedoresParaFiltro('EXTERNO'), fn.externo, 'Todos')}</select></label>
          ${externo ? '' : `<label>Vendedor interno<select name="interno">${U.options(internos, fn.interno, 'Todos')}</select></label>`}
          ${U.camposPeriodo(fn, base.map((n) => n.dataEnvio), 'do envio')}
          <label class="cresce">Buscar<input type="search" name="busca" value="${U.esc(fn.busca)}" placeholder="Cliente ou telefone"></label>
        </form>
        <div class="acoes-linha">
          ${edita && !externo && ST.pode('importacao.executar') ? '<button class="btn secundario" id="imp-leads">Importar planilha</button>' : ''}
          ${edita ? `<button class="btn primario" id="nova-neg">${externo ? '+ Enviar indicação' : '+ Novo lead'}</button>` : ''}
        </div>
      </div>
      ${imp.aberto && edita && !externo ? painelImportacao() : ''}
      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela">
        <thead><tr><th>Envio</th><th>Origem</th><th>Cliente</th><th>Telefone</th><th>UF</th><th>Interesse</th><th>Vendedor interno</th><th>Início negoc.</th><th>Status</th><th>Pedido</th><th></th></tr></thead>
        <tbody>${lista
          .map(
            (n) => `<tr>
            <td class="nowrap">${U.fmtDate(n.dataEnvio)}</td>
            <td class="nowrap">${n.origem === 'VENDEDOR_EXTERNO' ? `Externo · <b>${U.esc(ST.nomeVendedor(n.vendedorExternoId))}</b>` : U.esc(ST.ORIGENS_NEGOCIACAO[n.origem])}</td>
            <td class="trunca">${U.esc(n.clienteNome)}</td><td class="nowrap">${U.esc(fmtTel(n.telefone))}</td><td>${U.esc(n.uf || '—')}</td>
            <td>${n.modeloId ? `${n.quantidade || 1}× ${U.esc(ST.codigoModelo(n.modeloId))}` : '—'}${n.valor ? `<br><small class="mudo">${U.brl(n.valor)}</small>` : ''}</td>
            <td>${U.esc(n.vendedorInternoId ? ST.nomeVendedor(n.vendedorInternoId) : '—')}</td>
            <td>${U.fmtDate(n.dataInicio) || '—'}</td>
            <td>${U.badge(ST.STATUS_NEGOCIACAO[n.status], TOM[n.status])}</td>
            <td>${n.pedidoId ? `<a href="#/pedidos/${n.pedidoId}">${U.esc(ST.numeroPedido(ST.pedido(n.pedidoId)))}</a>` : n.status === 'CONVERTIDO' ? '<small class="mudo">sem pedido</small>' : '—'}</td>
            <td class="acoes-linha">${edita && ST.negociacaoAberta(n) ? `<button class="btn fantasma pequeno" data-mudar="${n.id}">Status</button>${externo ? '' : `<button class="btn secundario pequeno" data-converter="${n.id}">Converter</button>`}` : ''}${edita && !externo && n.status === 'CONVERTIDO' && !n.pedidoId ? `<button class="btn secundario pequeno" data-converter="${n.id}">Vincular pedido</button>` : ''}<button class="btn-icone" data-hist="${n.id}" aria-label="Histórico" title="Histórico">🕘</button></td>
          </tr>`
          )
          .join('') || '<tr><td colspan="11" class="vazio">Nenhuma negociação.</td></tr>'}</tbody></table></div></div>`;

    const f = U.$('#f-neg');
    const aplicar = () => {
      const d = new FormData(f);
      ['status', 'origem', 'externo', 'interno', 'busca'].forEach((k) => d.has(k) && (fn[k] = d.get(k)));
      U.lerPeriodo(f, fn);
      V.atualizar();
    };
    U.ligarFiltros(f, aplicar);
    U.$$('.etapa[data-st]').forEach((b) => b.addEventListener('click', () => {
      fn.status = fn.status === b.dataset.st ? 'ABERTAS' : b.dataset.st;
      V.atualizar();
    }));
    const nova = U.$('#nova-neg');
    if (nova) nova.addEventListener('click', modalNova);
    const abrirImp = U.$('#imp-leads');
    if (abrirImp)
      abrirImp.addEventListener('click', () => {
        if (imp.extPadrao == null) {
          const marcelo = ST.vendedorPorNome('Marcelo', 'EXTERNO');
          imp.extPadrao = marcelo ? String(marcelo.id) : '';
        }
        imp.aberto = !imp.aberto;
        V.atualizar();
      });
    if (U.$('#painel-imp')) ligarImportacao();
    U.$$('[data-mudar]').forEach((b) => b.addEventListener('click', () => modalStatus(Number(b.dataset.mudar))));
    U.$$('[data-converter]').forEach((b) => b.addEventListener('click', () => modalConverter(Number(b.dataset.converter))));
    U.$$('[data-hist]').forEach((b) => b.addEventListener('click', () => modalHist(Number(b.dataset.hist))));
  };
  // ------------------------------------------------------------------ importacao de leads
  const analisar = () => {
    try {
      imp.analise = V.importacaoInterno.analisarLeads(imp.linhas, { externoPadraoId: imp.extPadrao });
    } catch (e) {
      imp.analise = null;
      U.toast(e.message, 'erro');
    }
    V.atualizar();
  };
  function painelImportacao() {
    const an = imp.analise;
    const prontas = an ? an.regs.filter((r) => r.status === 'OK').length : 0;
    return `<div class="cartao" id="painel-imp">
      <h3>Importar leads da planilha</h3>
      <p>Os leads importados ficam <b>somente nesta aba</b>: não criam pedidos nem aparecem em Pedidos (são controles diferentes). Formatos: <b>.xlsx</b> ou <b>.csv</b> (separador “;”), lidos só neste computador. Colunas reconhecidas: ${U.esc(V.importacaoInterno.CAB_LEADS.join(', '))} (só <b>Cliente</b> é obrigatória; a coluna <b>Vendedor</b> é lida como o vendedor interno que atende o lead). Cliente ou telefone já cadastrados em Leads são ignorados.</p>
      <p class="nota">Status da planilha: “Tentando contato” → Em contato · “Negociando” e “Cliente interessado” → Em negociação · “Não responde” → Aguardando retorno · “Venda Realizada” → Convertido em venda (sem pedido; vincule depois) · “Venda Cancelada” e “Comprou com o concorrente” → Perdido · vazio → Novo lead. O texto original fica na observação. Linhas só com observação são juntadas ao lead de cima; linhas repetidas (mesmo telefone ou nome, inclusive “Contato duplicado”) são ignoradas e o que trazem vai para a observação da primeira.</p>
      <div class="linha-form">
        <label class="btn secundario arquivo">Selecionar arquivo…<input type="file" id="imp-arquivo" accept=".xlsx,.csv,.txt" hidden></label>
        <button class="btn secundario" id="imp-modelo">Baixar modelo (.csv)</button>
        <label>Vendedor externo das linhas sem vendedor<select id="imp-ext">${U.options(ST.vendedoresParaFiltro('EXTERNO'), imp.extPadrao, 'Nenhum (origem “Outra”)')}</select></label>
        <button class="btn fantasma" id="imp-fechar">Fechar</button>
      </div>
      ${imp.arquivo ? `<p>Arquivo: <b>${U.esc(imp.arquivo)}</b></p>` : ''}
      ${imp.resultado ? `<div class="alerta-inline"><p>✓ ${U.esc(imp.resultado)}</p></div>` : ''}
      ${
        an
          ? `<div class="tiles compactos">${an.resumo.map(([k, v]) => `<div class="tile"><span class="tile-rotulo">${U.esc(k)}</span><span class="tile-valor">${U.num(v)}</span></div>`).join('')}</div>
        <div class="rolagem alta"><table class="tabela compacta">
          <thead><tr><th>Linha</th><th>Situação</th><th>Envio</th><th>Cliente</th><th>Telefone</th><th>UF</th><th>Origem</th><th>Vendedor interno</th><th>Status no sistema</th><th>Mensagens</th></tr></thead>
          <tbody>${an.regs
            .map((r) => {
              const uf = r.uf || (r.telefone ? U.ufDoDDD(r.telefone) : '');
              const stOrig = r.statusTxt && (!r.statusNeg || U.normaliza(r.statusTxt) !== U.normaliza(ST.STATUS_NEGOCIACAO[r.statusNeg])) ? `<br><small class="mudo">planilha: ${U.esc(r.statusTxt)}</small>` : '';
              return `<tr class="linha-${r.status.toLowerCase()}"><td>${r.linha}</td><td>${U.badge(...ROT_IMP[r.status])}</td><td class="nowrap">${r.dataEnvio ? U.fmtDate(r.dataEnvio) : '—'}</td><td class="trunca">${U.esc(r.cliente || '')}</td><td class="nowrap">${U.esc(fmtTel(r.telefone))}</td><td>${U.esc(uf || '—')}</td>
                <td class="nowrap">${r.origem === 'VENDEDOR_EXTERNO' && r.externoId ? `Externo · <b>${U.esc(ST.nomeVendedor(r.externoId))}</b>` : U.esc(ST.ORIGENS_NEGOCIACAO[r.origem] || '')}</td><td>${r.internoId ? U.esc(ST.nomeVendedor(r.internoId)) : r.dados ? '<small class="mudo">sem vendedor</small>' : ''}</td>
                <td>${r.statusNeg ? U.badge(ST.STATUS_NEGOCIACAO[r.statusNeg], TOM[r.statusNeg]) : r.statusTxt ? U.badge('Não reconhecido', 'erro') : ''}${stOrig}</td><td class="msg">${r.msg.map(U.esc).join('<br>')}</td></tr>`;
            })
            .join('')}</tbody></table></div>
        <div class="acoes-form"><button class="btn secundario" id="imp-descartar">Descartar</button><button class="btn primario" id="imp-confirmar" ${prontas ? '' : 'disabled'}>Importar ${prontas} lead(s) prontos</button></div>
        <p class="nota">Linhas pendentes ou ignoradas não são importadas. Corrija a planilha e importe de novo: as linhas já importadas são reconhecidas e ignoradas.</p>`
          : ''
      }
    </div>`;
  }
  function ligarImportacao() {
    U.$('#imp-fechar').addEventListener('click', () => {
      imp.aberto = false;
      V.atualizar();
    });
    U.$('#imp-modelo').addEventListener('click', () => U.baixarArquivo('modelo-importacao-leads.csv', V.xlsx.gerarCsv(V.importacaoInterno.exemploLeads()), 'text/csv;charset=utf-8'));
    U.$('#imp-ext').addEventListener('change', (e) => {
      imp.extPadrao = e.target.value;
      if (imp.linhas) analisar();
    });
    U.$('#imp-arquivo').addEventListener('change', async (e) => {
      const arq = e.target.files[0];
      if (!arq) return;
      try {
        const abas = await V.xlsx.lerArquivo(arq);
        const aba = abas.find((a) => U.normaliza(a.nome).includes('LEAD')) || abas[0];
        Object.assign(imp, { linhas: aba.linhas, arquivo: arq.name + (abas.length > 1 ? ` (aba “${aba.nome}”)` : ''), resultado: '' });
        analisar();
      } catch (err) {
        U.toast(err.message, 'erro');
      }
    });
    const descartar = U.$('#imp-descartar');
    if (descartar)
      descartar.addEventListener('click', () => {
        Object.assign(imp, { linhas: null, analise: null, arquivo: '' });
        V.atualizar();
      });
    const confirmar = U.$('#imp-confirmar');
    if (confirmar)
      confirmar.addEventListener('click', () => {
        try {
          const msg = ST.importarNegociacoes(imp.analise.regs, imp.arquivo);
          Object.assign(imp, { linhas: null, analise: null, arquivo: '', resultado: msg });
          U.toast('Leads importados.');
        } catch (e) {
          U.toast(e.message, 'erro');
        }
        V.atualizar();
      });
  }

  const fmtTel = (t) => (t && t.length >= 10 ? `(${t.slice(0, 2)}) ${t.slice(2, t.length - 4)}-${t.slice(-4)}` : t || '');

  function modalNova() {
    const st = S();
    const u = ST.usuarioAtual();
    const externo = ST.ehVendedorExterno();
    U.modal(
      externo ? 'Enviar indicação' : 'Novo lead',
      `<div class="grade-campos">
        <label class="campo ${externo ? 'oculto' : ''}"><span>Origem *</span><select name="origem"><option value="VENDEDOR_EXTERNO">Vendedor externo</option><option value="LEAD_META">Lead Meta</option><option value="OUTRA">Outra</option></select></label>
        <label class="campo ${externo ? 'oculto' : ''}"><span>Vendedor externo</span><select name="externo">${U.options(st.vendedores.filter((v) => v.categoria === 'EXTERNO' && v.ativo).map((v) => ({ value: v.id, label: v.nome })), externo ? u.vendedorId : '', 'Selecione…')}</select></label>
        <label class="campo"><span>Data de envio *</span><input type="date" name="dataEnvio" value="${U.today()}"></label>
        <label class="campo"><span>Vendedor interno</span><select name="interno">${U.options(st.vendedores.filter((v) => v.categoria === 'INTERNO' && v.ativo).map((v) => ({ value: v.id, label: v.nome })), u.vendedorId || '', 'Selecione…')}</select></label>
        <label class="campo largo2"><span>Cliente *</span><input name="cliente"></label>
        <label class="campo"><span>Telefone</span><input name="telefone"></label>
        <label class="campo"><span>UF</span><select name="uf">${U.options(Object.keys(U.DDD_UF).sort().map((x) => ({ value: x, label: x })), '', 'Pelo DDD do telefone')}</select></label>
        <label class="campo"><span>Modelo de interesse</span><select name="modelo">${U.options(st.modelos.filter((m) => m.tipo === 'MAQUINA').map((m) => ({ value: m.id, label: m.codigo })), '', '—')}</select></label>
        <label class="campo"><span>Quantidade</span><input type="number" min="1" name="qtd"></label>
        <label class="campo"><span>Valor estimado (R$)</span><input type="number" step="0.01" name="valor"></label>
      </div>
      <div id="dup" class="alerta-inline oculto"></div>
      <label class="campo"><span>Observações</span><textarea name="obs" rows="2"></textarea></label>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Salvar',
          onClick: (dlg) => {
            const g = (n) => U.$(`[name=${n}]`, dlg).value;
            ST.criarNegociacao({ origem: g('origem'), vendedorExternoId: g('externo'), vendedorInternoId: g('interno'), dataEnvio: g('dataEnvio'), clienteNome: g('cliente'), telefone: g('telefone'), uf: g('uf'), modeloId: g('modelo'), quantidade: g('qtd'), valor: g('valor'), obs: g('obs') });
            U.toast('Lead cadastrado.');
            V.atualizar();
          },
        },
      ],
      {
        aoAbrir: (dlg) => {
          const verificar = () => {
            const d = ST.possiveisDuplicidades(U.$('[name=telefone]', dlg).value, U.$('[name=cliente]', dlg).value);
            const box = U.$('#dup', dlg);
            box.classList.toggle('oculto', !d.length);
            box.innerHTML = d.length ? `<p><b>Possível duplicidade:</b></p><ul>${d.slice(0, 5).map((x) => `<li>${U.esc(x)}</li>`).join('')}</ul><p class="nota">Verifique antes de salvar para não duplicar cliente ou negociação.</p>` : '';
          };
          U.$('[name=telefone]', dlg).addEventListener('change', verificar);
          U.$('[name=cliente]', dlg).addEventListener('change', verificar);
        },
      }
    );
  }

  function modalStatus(id) {
    const n = ST.porId('negociacoes', id);
    U.modal(
      'Alterar status',
      `<p>${U.esc(n.clienteNome)}</p>
       <label class="campo"><span>Novo status</span><select name="st">${U.options(Object.entries(ST.STATUS_NEGOCIACAO).filter(([k]) => k !== 'CONVERTIDO').map(([value, label]) => ({ value, label })), n.status)}</select></label>
       <label class="campo"><span>Data de início da negociação</span><input type="date" name="ini" value="${n.dataInicio || ''}"></label>
       <label class="campo"><span>Observação</span><textarea name="obs" rows="2"></textarea></label>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Salvar',
          onClick: (dlg) => {
            ST.mudarStatusNegociacao(id, U.$('[name=st]', dlg).value, U.$('[name=obs]', dlg).value, { dataInicio: U.$('[name=ini]', dlg).value });
            V.atualizar();
          },
        },
      ]
    );
  }

  function modalConverter(id) {
    const st = S();
    const n = ST.porId('negociacoes', id);
    const vinculados = new Set(st.negociacoes.filter((x) => x.pedidoId).map((x) => x.pedidoId));
    const cands = ST.pedidosVisiveis()
      .filter((p) => p.status !== 'CANCELADO' && !vinculados.has(p.id))
      .map((p) => ({ p, score: U.normaliza(ST.cliente(p.clienteId).nome) === U.normaliza(n.clienteNome) || (n.telefone && ST.cliente(p.clienteId).telefone === n.telefone) ? 0 : 1 }))
      .sort((a, b) => a.score - b.score || b.p.dataPedido.localeCompare(a.p.dataPedido))
      .slice(0, 60);
    U.modal(
      n.status === 'CONVERTIDO' ? 'Vincular pedido' : 'Converter em venda',
      `<p>Vincule a negociação de <b>${U.esc(n.clienteNome)}</b> ao pedido correspondente. O status muda para “Convertido em venda” e o histórico é preservado.</p>
       <label class="campo"><span>Pedido</span><select name="ped">${cands.map(({ p, score }) => `<option value="${p.id}">${score === 0 ? '★ ' : ''}${U.esc(ST.numeroPedido(p))} – ${U.esc(ST.cliente(p.clienteId).nome)} – ${U.fmtDate(p.dataPedido)} – ${U.brl(p.valorTotal)}</option>`).join('')}</select></label>
       <p class="nota">★ = mesmo cliente/telefone. Se o pedido ainda não existe, cadastre-o em <a href="#/pedidos/novo">Novo pedido</a> e volte aqui.</p>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Vincular e converter',
          onClick: (dlg) => {
            ST.converterNegociacao(id, Number(U.$('[name=ped]', dlg).value));
            U.toast('Negociação convertida em venda.');
            V.atualizar();
          },
        },
      ]
    );
  }

  function modalHist(id) {
    const n = ST.porId('negociacoes', id);
    U.modal(
      `Histórico – ${n.clienteNome}`,
      `<ul class="historico">${n.historico.map((h) => `<li><small class="mudo">${U.fmtDateTime(h.em)} · ${U.esc(ST.nomeUsuario(h.usuarioId))}</small> — ${h.de ? U.esc(ST.STATUS_NEGOCIACAO[h.de]) + ' → ' : ''}<b>${U.esc(ST.STATUS_NEGOCIACAO[h.para])}</b>${h.obs ? ` <i>(${U.esc(h.obs)})</i>` : ''}</li>`).join('')}</ul>`
    );
  }
})(window.VDM);
