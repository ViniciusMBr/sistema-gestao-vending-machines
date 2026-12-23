/* Estoque: saldos por modelo, detalhe por Invoice/lote, historico e entradas/ajustes. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaEstoque = (V.telaEstoque = V.telaEstoque || {});

  const fMov = { modelo: '', tipo: '', limite: 100, mes: '', de: '', ate: '' };
  let modeloAberto = null;
  const TOM_INV = { PREVISTA: 'info', EM_TRANSITO: 'aviso', RECEBIDA_PARCIAL: 'aviso', RECEBIDA: 'ok', RECEBIDA_COM_DIVERGENCIA: 'erro', CANCELADA: 'neutro' };
  const delta = (n) => (n > 0 ? `<span class="pos">+${n}</span>` : n < 0 ? `<span class="neg">${n}</span>` : '<span class="mudo">·</span>');

  /** Quanto falta para a previsao de chegada: texto curto e classe (atrasada / hoje / futura). */
  const quando = (iso) => {
    if (!iso) return { txt: 'sem previsão', cls: 'sem' };
    const d = Math.round((U.parseISO(iso) - U.parseISO(U.today())) / 86400000);
    if (d < 0) return { txt: `atrasada ${-d} dia${d === -1 ? '' : 's'}`, cls: 'atrasada' };
    if (d === 0) return { txt: 'chega hoje', cls: 'hoje' };
    return { txt: `em ${d} dia${d === 1 ? '' : 's'}`, cls: 'futura' };
  };
  /** Cartoes compactos das Invoices a chegar de um modelo (coluna da tabela de saldos). */
  const invoicesAChegar = (mid) =>
    ST.invoicesDoModelo(mid)
      .filter((x) => x.aChegar > 0)
      .map((x) => {
        const q = quando(x.inv.previsao);
        return `<a class="chegada ${q.cls}" href="#/invoices" title="${U.esc(`${x.inv.processo || 'Sem processo'} · Invoice ${x.inv.identificacao} · ${ST.STATUS_INVOICE[x.inv.status]}`)}">
          <span class="chegada-qtd">${U.num(x.aChegar)}</span>
          <span class="chegada-info"><span class="chegada-id">${U.esc(x.inv.identificacao)}</span><span class="chegada-data">${x.inv.previsao ? U.fmtDate(x.inv.previsao).slice(0, 5) + ' · ' : ''}${q.txt}</span></span>
        </a>`;
      })
      .join('');

  // ================================================================== ESTOQUE
  V.views.estoque = (el) => {
    const st = S();
    const saldos = Object.values(ST.saldos()).sort((a, b) => a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true }));
    const fx = ST.fluxosEstoque(fMov);
    const soma = (fn) => saldos.reduce((s, x) => s + fn(x, fx[x.modeloId]), 0);
    // alterar quantidade: somente o perfil Administrador (decisao de 26/11/2026)
    const ajusta = ST.pode('estoque.ajustar') && (ST.usuarioAtual() || {}).perfil === 'ADM';
    const periodo = U.textoPeriodo(fMov);

    let movs = st.movimentos.slice();
    if (fMov.modelo) movs = movs.filter((m) => m.modeloId === Number(fMov.modelo));
    if (fMov.tipo) movs = movs.filter((m) => m.tipo === fMov.tipo);
    movs = movs.filter((m) => U.noPeriodo(m.data, fMov)).sort((a, b) => b.id - a.id);

    el.innerHTML = `
      ${ST.pode('estoque.inserir') ? '<div class="barra-acoes com-nota"><p class="nota">Para máquinas que já estão no CD e ainda não têm Invoice, use <b>Inserir estoque</b>: elas entram no <b>Estoque disponível</b>. Máquinas que ainda vão chegar entram pela <a href="#/invoices">Invoice</a>. Para corrigir a quantidade de um modelo, use <b>Alterar</b> na linha do modelo.</p><button class="btn primario" id="inserir-estoque">+ Inserir estoque</button></div>' : ''}
      <div class="explica">
        <div><b class="cor-disp">Estoque disponível</b><span>Máquinas <b>no CD aguardando venda</b>. Entram com a chegada da Invoice e saem quando o cliente paga o pedido (vão para o reservado).</span></div>
        <div><b class="cor-res">Estoque reservado</b><span>Máquinas <b>pagas (total ou parcialmente), aguardando faturamento</b> no CD. Saem do CD no <b>faturamento</b>.</span></div>
        <div><b class="cor-fut">Estoque futuro</b><span>Máquinas <b>que estão para chegar</b> (Invoices). Podem ser vendidas e pagas antes de chegar e, quando chegam, vão direto para o reservado.</span></div>
      </div>
      <form class="filtros" id="f-est" aria-label="Período das entradas e saídas">
        ${U.camposPeriodo(fMov, st.movimentos.map((m) => m.data).concat(st.faturamentos.map((f) => f.data)), 'entradas e vendas')}
        <button type="button" class="btn fantasma pequeno" id="f-est-limpar">Todo o período</button>
      </form>
      <div class="cartao sem-padding"><div class="rolagem"><table class="tabela" id="t-saldo">
        <thead>
          <tr><th rowspan="2">Modelo</th><th class="centro" colspan="3">Hoje no CD</th><th class="centro destaque-fut" colspan="4">Estoque futuro (Invoices)</th><th class="centro" colspan="4">${periodo ? `Entradas e vendas em ${U.esc(periodo)}` : 'Entradas e vendas (todo o período)'}</th>${ajusta ? '<th rowspan="2" class="col-acao"></th>' : ''}</tr>
          <tr><th class="num destaque-disp">Estoque<br>disponível</th><th class="num destaque-res">Estoque<br>reservado</th><th class="num">Total<br>no CD</th>
            <th class="num">Total</th><th class="num">Já<br>vendido</th><th class="num">Livre</th><th>Invoices a chegar</th>
            <th class="num">Recebidas<br><small>(Invoices)</small></th><th class="num">Inseridas<br><small>(manual)</small></th><th class="num">Total<br>recebido</th><th class="num">Vendidas<br><small>(faturadas)</small></th></tr>
        </thead>
        <tbody>
        ${saldos
          .map((s) => {
            const f = fx[s.modeloId];
            const chegadas = invoicesAChegar(s.modeloId);
            return `<tr class="clicavel${modeloAberto === s.modeloId ? ' selecionada' : ''}" data-mod="${s.modeloId}" tabindex="0">
              <td><b>${U.esc(s.codigo)}</b></td>
              <td class="num ${s.livreDisp < 0 ? 'negativo' : ''}"><b>${U.num(s.livreDisp)}</b></td>
              <td class="num"><b>${U.num(s.resD)}</b></td>
              <td class="num mudo">${U.num(s.disp)}</td>
              <td class="num"><b>${U.num(s.fut)}</b></td><td class="num">${U.num(s.resF)}</td><td class="num ${s.livreFut < 0 ? 'negativo' : ''}">${U.num(s.livreFut)}</td>
              <td class="col-chegadas">${chegadas ? `<div class="chegadas">${chegadas}</div>` : '<span class="mudo">—</span>'}</td>
              <td class="num">${U.num(f.recebidas)}</td><td class="num">${U.num(f.inseridas)}</td><td class="num"><b>${U.num(f.totalRecebido)}</b></td>
              <td class="num"><b>${U.num(f.vendidas)}</b>${f.vendidasHistorico ? `<br><small class="mudo" title="Faturadas antes do sistema (carga da planilha)">${U.num(f.vendidasHistorico)} hist.</small>` : ''}</td>
              ${ajusta ? `<td class="col-acao"><button class="btn fantasma pequeno" data-ajuste="${s.modeloId}" title="Alterar a quantidade do Estoque disponível (somente Administrador)">Alterar</button></td>` : ''}
            </tr>`;
          })
          .join('')}
        </tbody>
        <tfoot><tr><td>Total</td><td class="num"><b>${U.num(soma((s) => s.livreDisp))}</b></td><td class="num"><b>${U.num(soma((s) => s.resD))}</b></td><td class="num">${U.num(soma((s) => s.disp))}</td><td class="num"><b>${U.num(soma((s) => s.fut))}</b></td><td class="num">${U.num(soma((s) => s.resF))}</td><td class="num">${U.num(soma((s) => s.livreFut))}</td><td></td><td class="num">${U.num(soma((s, f) => f.recebidas))}</td><td class="num">${U.num(soma((s, f) => f.inseridas))}</td><td class="num"><b>${U.num(soma((s, f) => f.totalRecebido))}</b></td><td class="num"><b>${U.num(soma((s, f) => f.vendidas))}</b>${soma((s, f) => f.vendidasHistorico) ? `<br><small class="mudo">${U.num(soma((s, f) => f.vendidasHistorico))} hist.</small>` : ''}</td>${ajusta ? '<td></td>' : ''}</tr></tfoot>
      </table></div></div>
      <p class="nota">Total no CD = disponível + reservado (sempre a posição de hoje). <b>Invoices a chegar</b>: quantidade, Invoice e previsão de chegada (em vermelho quando a previsão já passou). <b>Total recebido</b> = recebidas pelas Invoices + inseridas manualmente. <b>Vendidas</b> = máquinas faturadas, já descontados os cancelamentos, <b>inclusive as da planilha importada</b> (“hist.”: saíram do CD antes do sistema). Clique em um modelo para ver de qual Invoice são as máquinas no CD, as reservas e as Invoices dele.</p>
      <div id="reservas-modelo"></div>

      <div class="cartao">
        <h3>Histórico de movimentações${periodo ? ` <small>${U.esc(periodo)}</small>` : ''}</h3>
        <form class="filtros" id="f-mov">
          <label>Modelo<select name="modelo">${U.options(st.modelos.filter((m) => m.controlaEstoque).map((m) => ({ value: m.id, label: m.codigo })), fMov.modelo, 'Todos')}</select></label>
          <label>Tipo<select name="tipo">${U.options(Object.entries(ST.TIPOS_MOV).map(([value, label]) => ({ value, label })), fMov.tipo, 'Todos')}</select></label>
        </form>
        <div class="rolagem"><table class="tabela compacta">
          <thead><tr><th>#</th><th>Data</th><th>Modelo</th><th>Tipo</th><th>Origem</th><th class="num">Futuro</th><th class="num">Disponível</th><th class="num">Reservado</th><th>Usuário</th><th>Chave (anti-duplicidade)</th></tr></thead>
          <tbody>${movs
            .slice(0, fMov.limite)
            .map(
              (m) => `<tr><td>${m.id}</td><td>${U.fmtDate(m.data)}</td><td>${U.esc(ST.codigoModelo(m.modeloId))}</td><td>${U.esc(ST.TIPOS_MOV[m.tipo] || m.tipo)}</td><td>${U.esc(m.origem)}${m.lotes && m.tipo === 'SAIDA_FATURAMENTO' ? `<br><small class="mudo">de ${U.esc(m.lotes.map((x) => `${x.qtd}× ${ST.rotuloLote(x.lote)}`).join(', '))}</small>` : ''}${m.justificativa ? `<br><small class="mudo">${U.esc(m.justificativa)}</small>` : ''}</td>
              <td class="num">${delta(m.fut)}</td><td class="num">${delta(m.disp)}</td><td class="num">${delta(m.resD + m.resF)}</td><td>${U.esc(ST.nomeUsuario(m.usuarioId))}</td><td><code>${U.esc(m.chave)}</code></td></tr>`
            )
            .join('') || '<tr><td colspan="10" class="vazio">Nenhuma movimentação.</td></tr>'}</tbody></table></div>
        ${movs.length > fMov.limite ? '<p class="centro"><button class="btn secundario pequeno" id="mais-mov">Mostrar mais</button></p>' : ''}
      </div>`;

    mostrarModelo(modeloAberto);
    U.$$('#t-saldo tr[data-mod]').forEach((tr) => {
      const abrir = (e) => {
        if (e.target.closest('button, a')) return;
        const mid = Number(tr.dataset.mod);
        modeloAberto = modeloAberto === mid ? null : mid;
        U.$$('#t-saldo tr[data-mod]').forEach((x) => x.classList.toggle('selecionada', Number(x.dataset.mod) === modeloAberto));
        mostrarModelo(modeloAberto);
      };
      tr.addEventListener('click', abrir);
      tr.addEventListener('keydown', (e) => e.key === 'Enter' && abrir(e));
    });
    U.$$('[data-ajuste]').forEach((b) => b.addEventListener('click', () => modalAlterarQuantidade(Number(b.dataset.ajuste))));
    const ins = U.$('#inserir-estoque');
    if (ins) ins.addEventListener('click', modalInserirEstoque);
    const fe = U.$('#f-est');
    fe.addEventListener('change', () => {
      U.lerPeriodo(fe, fMov);
      fMov.limite = 100;
      V.atualizar();
    });
    U.$('#f-est-limpar').addEventListener('click', () => {
      Object.assign(fMov, { mes: '', de: '', ate: '', limite: 100 });
      V.atualizar();
    });
    const f = U.$('#f-mov');
    f.addEventListener('change', () => {
      fMov.modelo = f.modelo.value;
      fMov.tipo = f.tipo.value;
      fMov.limite = 100;
      V.atualizar();
    });
    const mais = U.$('#mais-mov');
    if (mais)
      mais.addEventListener('click', () => {
        fMov.limite += 200;
        V.atualizar();
      });
  };

  /** Detalhe do modelo clicado: maquinas no CD por Invoice/lote, Invoices e reservas. */
  function mostrarModelo(mid) {
    const box = U.$('#reservas-modelo');
    if (!mid) {
      box.innerHTML = '';
      return;
    }
    const cod = U.esc(ST.codigoModelo(mid));
    const lotes = ST.lotesNoCD(mid);
    const rs = S().reservas.filter((r) => r.ativa && r.qtd > 0 && r.modeloId === mid);
    const invs = ST.invoicesDoModelo(mid);
    box.innerHTML = `
      <div class="cartao"><h3>Máquinas ${cod} no CD, por Invoice / lote <small>de onde vieram</small></h3>
        ${lotes.length ? `<table class="tabela compacta"><thead><tr><th>Origem</th><th>Chegada</th><th class="num">Entraram</th><th class="num">Saíram</th><th class="num">Devolvidas</th><th class="num">No CD hoje</th></tr></thead><tbody>
          ${lotes.map((l) => `<tr><td>${l.invoiceId ? `<a href="#/invoices">${U.esc(l.rotulo)}</a>` : U.esc(l.rotulo)}</td><td>${U.fmtDate(l.data)}</td><td class="num">${U.num(l.entrada)}</td><td class="num">${U.num(l.saida)}</td><td class="num">${l.devolvido ? U.num(l.devolvido) : '—'}</td><td class="num"><b>${U.num(l.saldo)}</b></td></tr>`).join('')}
        </tbody></table><p class="nota">No faturamento sai a máquina da Invoice escolhida; sem escolha, da mais antiga.</p>` : '<p class="mudo">Nenhuma máquina deste modelo no CD.</p>'}
      </div>
      <div class="cartao"><h3>Invoices com o modelo ${cod}</h3>
        ${invs.length ? `<table class="tabela compacta"><thead><tr><th>Processo</th><th>Invoice</th><th>Emissão</th><th>Previsão de chegada</th><th>Status</th><th class="num">Prevista</th><th class="num">Recebida</th><th class="num">A chegar</th></tr></thead><tbody>${invs
          .map((x) => `<tr><td>${U.esc(x.inv.processo || '—')}</td><td><a href="#/invoices">${U.esc(x.inv.identificacao)}</a></td><td>${U.fmtDate(x.inv.dataEmissao) || '—'}</td><td>${U.fmtDate(x.inv.previsao) || '—'}</td><td>${U.badge(ST.STATUS_INVOICE[x.inv.status], TOM_INV[x.inv.status])}</td><td class="num">${U.num(x.prevista)}</td><td class="num">${U.num(x.recebida)}</td><td class="num"><b>${x.aChegar ? U.num(x.aChegar) : '—'}</b></td></tr>`)
          .join('')}</tbody></table>` : '<p class="mudo">Nenhuma Invoice com este modelo.</p>'}
      </div>
      <div class="cartao"><h3>Máquinas ${cod} pagas e ainda não faturadas</h3>
        ${rs.length ? `<table class="tabela compacta"><thead><tr><th>Pedido</th><th>Cliente</th><th>Vendedor</th><th>Onde está</th><th class="num">Qtd</th><th>Situação</th><th>Desde</th></tr></thead><tbody>${rs
          .map((r) => {
            const p = ST.pedido(r.pedidoId);
            const visivel = ST.pedidosVisiveis().includes(p);
            return `<tr><td>${visivel ? `<a href="#/pedidos/${p.id}">${U.esc(ST.numeroPedido(p))}</a>` : U.esc(ST.numeroPedido(p))}</td><td>${U.esc(ST.cliente(p.clienteId).nome)}</td><td>${U.esc(ST.nomeVendedor(p.vendedorInternoId))}</td><td>${r.fonte === 'DISPONIVEL' ? U.badge('No CD (reservado)', 'aviso') : U.badge('Estoque futuro', 'info')}</td><td class="num">${r.qtd}</td><td>${r.fonte === 'DISPONIVEL' ? 'Pago, a faturar' : 'Pago, aguardando chegada'}</td><td>${U.fmtDate(r.criadoEm)}</td></tr>`;
          })
          .join('')}</tbody></table>` : '<p class="mudo">Nenhuma reserva ativa.</p>'}
      </div>`;
  }

  /**
   * Tabela "Modelo x Quantidade" com linhas que podem ser adicionadas e removidas (Nova Invoice,
   * Alterar Invoice e Inserir estoque). `iniciais` = [{itemId, modeloId, qtd, recebida}] (sem: duas linhas vazias).
   * Item ja recebido nao troca de modelo, nao sai da lista e nao fica abaixo do recebido.
   */
  function tabelaModelos(idTabela, idBotao, iniciais) {
    const modelos = S().modelos.filter((m) => m.controlaEstoque && m.ativo);
    const linha = (l) => {
      const x = l || {};
      const opts = modelos.some((m) => m.id === x.modeloId) || !x.modeloId ? modelos : modelos.concat([ST.modelo(x.modeloId)]);
      const travado = x.recebida > 0;
      return `<tr data-item="${x.itemId || ''}"><td><select name="modelo" ${travado ? 'disabled title="Já recebido: o modelo não pode ser trocado"' : ''}>${U.options(opts.map((m) => ({ value: m.id, label: m.codigo })), x.modeloId || '', 'Selecione…')}</select></td>
        <td class="num"><input type="number" min="${travado ? x.recebida : 1}" step="1" class="curto" name="qtd" value="${x.qtd || ''}"></td>
        <td>${travado ? `<small class="mudo">${x.recebida} já recebida(s)</small>` : '<button type="button" class="btn-icone" aria-label="Remover">✕</button>'}</td></tr>`;
    };
    return {
      html: `<table class="tabela compacta" id="${idTabela}"><thead><tr><th>Modelo</th><th class="num">Quantidade</th><th></th></tr></thead><tbody>${(iniciais && iniciais.length ? iniciais : [null, null]).map(linha).join('')}</tbody></table>
      <button type="button" class="btn secundario pequeno" id="${idBotao}">+ Modelo</button>`,
      ligar(dlg) {
        const tb = U.$(`#${idTabela} tbody`, dlg);
        const ligarRemover = () => U.$$('.btn-icone', tb).forEach((b) => (b.onclick = () => b.closest('tr').remove()));
        ligarRemover();
        U.$(`#${idBotao}`, dlg).addEventListener('click', () => {
          tb.insertAdjacentHTML('beforeend', linha());
          ligarRemover();
        });
      },
      linhas(dlg) {
        return U.$$(`#${idTabela} tbody tr`, dlg).map((tr) => ({ itemId: Number(tr.dataset.item) || null, modeloId: Number(tr.querySelector('[name=modelo]').value), qtd: Number(tr.querySelector('[name=qtd]').value) }));
      },
    };
  }

  /** Alterar a quantidade do Estoque disponivel de um modelo (somente Administrador). */
  function modalAlterarQuantidade(mid) {
    const s = ST.saldoModelo(mid);
    U.pedirJustificativa(
      'Alterar quantidade – ' + ST.codigoModelo(mid),
      `Hoje: <b>${U.num(s.livreDisp)}</b> no Estoque disponível e <b>${U.num(s.resD)}</b> reservada(s) (pagas, aguardando faturamento) · total no CD <b>${U.num(s.disp)}</b>.<br>
       Informe a quantidade correta do <b>Estoque disponível</b>. A diferença é lançada como <b>ajuste de inventário</b> (movimentação própria, com justificativa e auditoria). As reservas não mudam; o estoque futuro só muda pela Invoice.`,
      (j, dlg) => {
        const d = ST.definirEstoqueDisponivel(mid, U.$('[name=nova]', dlg).value, j);
        U.toast(`Quantidade alterada (${d > 0 ? '+' : ''}${d}).`);
        V.atualizar();
      },
      `<label class="campo"><span>Nova quantidade no Estoque disponível</span><input type="number" name="nova" min="0" step="1" value="${Math.max(0, s.livreDisp)}"></label>`
    );
  }

  function modalInserirEstoque() {
    const tabela = tabelaModelos('t-ins', 'mais-linha-ins');
    U.modal(
      'Inserir estoque',
      `<p>As máquinas entram no <b>Estoque disponível</b> (no CD, aguardando venda). Se houver pedidos já pagos sem máquina, eles serão reservados automaticamente, por ordem de pagamento.</p>
      ${tabela.html}
      <div class="grade-campos">
        <label class="campo"><span>Data da entrada</span><input type="date" name="data" value="${U.today()}"></label>
        <label class="campo largo2"><span>Origem / justificativa * (mín. 10 caracteres)</span><input name="just" placeholder="Ex.: contagem física do CD em 23/11"></label>
      </div>
      <p class="nota">Cada entrada gera uma movimentação própria no histórico, um lote próprio (para saber de onde a máquina veio) e um registro na auditoria.</p>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Inserir no estoque',
          onClick: (dlg) => {
            ST.inserirEstoque(tabela.linhas(dlg), U.$('[name=data]', dlg).value, U.$('[name=just]', dlg).value);
            U.toast('Estoque inserido no disponível.');
            V.atualizar();
          },
        },
      ],
      { aoAbrir: tabela.ligar }
    );
  }

  Object.assign(telaEstoque, { TOM_INV, quando, tabelaModelos });
})(window.VDM);
