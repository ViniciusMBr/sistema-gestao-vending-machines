/* Invoices: lista, cadastro, alteracao e recebimento. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaEstoque = (V.telaEstoque = V.telaEstoque || {});
  const { quando, tabelaModelos, TOM_INV } = telaEstoque;

  // ================================================================== INVOICES
  const fInv = { status: '', modelo: '', busca: '', dataRef: 'previsao', mes: '', de: '', ate: '' };
  const dataInvoice = (inv) => (fInv.dataRef === 'emissao' ? inv.dataEmissao : fInv.dataRef === 'recebimento' ? inv.recebimentos.map((r) => r.data) : inv.previsao);

  V.views.invoices = (el) => {
    const st = S();
    const busca = U.normaliza(fInv.busca);
    const invs = st.invoices
      .filter((inv) => {
        if (fInv.status === 'ABERTAS' && !ST.invoiceAberta(inv)) return false;
        if (fInv.status && fInv.status !== 'ABERTAS' && inv.status !== fInv.status) return false;
        if (fInv.modelo && !inv.itens.some((i) => i.modeloId === Number(fInv.modelo))) return false;
        if (busca && !U.normaliza(`${inv.processo} ${inv.identificacao} ${inv.obs}`).includes(busca)) return false;
        const d = dataInvoice(inv);
        if (Array.isArray(d) ? (fInv.de || fInv.ate) && !d.some((x) => U.noPeriodo(x, fInv)) : !U.noPeriodo(d, fInv)) return false;
        return true;
      })
      .sort((a, b) => b.id - a.id);
    const datasRef = st.invoices.flatMap((inv) => [].concat(dataInvoice(inv)));
    const saidas = ST.saidasComOrigem();
    const lotes = Object.values(ST.rastreio().lotes);
    const aChegar = invs.reduce((s, inv) => s + (ST.invoiceAberta(inv) ? inv.itens.reduce((a, i) => a + Math.max(0, i.prevista - i.recebida), 0) : 0), 0);

    el.innerHTML = `
      <div class="barra-acoes com-nota">
        <p class="nota">A Invoice alimenta o <b>Estoque futuro</b>. Na confirmação do recebimento as máquinas chegam ao CD: as já vendidas e pagas vão para o <b>Estoque reservado</b> e as demais para o <b>Estoque disponível</b>. Cada Invoice mostra para quais pedidos as máquinas dela saíram. Para lançar várias de uma vez, use a <a href="#/importacao">Importação</a>.</p>
        ${ST.pode('invoice.editar') ? '<button class="btn primario" id="nova-inv">+ Nova Invoice</button>' : ''}
      </div>
      <form class="filtros" id="f-inv">
        <label class="cresce">Buscar<input type="search" name="busca" value="${U.esc(fInv.busca)}" placeholder="Processo, Invoice ou observação"></label>
        <label>Data da<select name="dataRef">${U.options([{ value: 'previsao', label: 'Previsão de chegada' }, { value: 'emissao', label: 'Emissão' }, { value: 'recebimento', label: 'Recebimento' }], fInv.dataRef)}</select></label>
        ${U.camposPeriodo(fInv, datasRef)}
        <label>Status<select name="status"><option value="">Todos</option><option value="ABERTAS" ${fInv.status === 'ABERTAS' ? 'selected' : ''}>A chegar (abertas)</option>${U.options(Object.entries(ST.STATUS_INVOICE).map(([value, label]) => ({ value, label })), fInv.status)}</select></label>
        <label>Modelo<select name="modelo">${U.options(st.modelos.filter((m) => m.controlaEstoque).map((m) => ({ value: m.id, label: m.codigo })), fInv.modelo, 'Todos')}</select></label>
        <button type="button" class="btn fantasma pequeno" id="f-inv-limpar">Limpar</button>
      </form>
      <p class="resumo-lista">${U.num(invs.length)} Invoice(s)${U.textoPeriodo(fInv) ? ` · ${U.esc(U.textoPeriodo(fInv))}` : ''} · a chegar ${U.num(aChegar)} máquina(s)</p>
      ${invs.map((inv) => cartaoInvoice(inv, saidas.filter((s) => s.invoiceId === inv.id), lotes.filter((l) => l.invoiceId === inv.id))).join('') || `<div class="cartao"><p class="vazio">${st.invoices.length ? 'Nenhuma Invoice nos filtros selecionados.' : 'Nenhuma Invoice cadastrada.'}</p></div>`}`;

    const fi = U.$('#f-inv');
    const aplicar = () => {
      ['status', 'modelo', 'busca', 'dataRef'].forEach((k) => (fInv[k] = fi[k].value));
      U.lerPeriodo(fi, fInv);
      V.atualizar();
    };
    U.ligarFiltros(fi, aplicar);
    U.$('#f-inv-limpar').addEventListener('click', () => {
      Object.assign(fInv, { status: '', modelo: '', busca: '', dataRef: 'previsao', mes: '', de: '', ate: '' });
      V.atualizar();
    });
    const nova = U.$('#nova-inv');
    if (nova) nova.addEventListener('click', () => modalInvoice(null));
    const acao = (sel, fn) => U.$$(sel).forEach((b) => b.addEventListener('click', () => fn(Number(Object.values(b.dataset)[0]))));
    acao('[data-editar-inv]', (id) => modalInvoice(ST.porId('invoices', id)));
    acao('[data-transito]', (id) => {
      try {
        ST.marcarEmTransito(id);
        V.atualizar();
      } catch (e) {
        U.toast(e.message, 'erro');
      }
    });
    acao('[data-receber]', modalReceber);
    acao('[data-encerrar]', (id) =>
      U.pedirJustificativa('Encerrar Invoice', 'As quantidades previstas e não recebidas serão baixadas do estoque futuro. Se isso deixar pedidos pagos sem cobertura, as reservas de quem pagou por último são liberadas (e refeitas pelo estoque disponível, se houver).', (j) => {
        ST.encerrarInvoice(id, j);
        U.toast('Invoice encerrada.');
        V.atualizar();
      })
    );
  };

  /** Cartao de uma Invoice: dados, progresso, itens (previsto / recebido / saiu / no CD) e saidas para pedidos. */
  function cartaoInvoice(inv, saidas, lotes) {
    const prev = inv.itens.reduce((s, i) => s + i.prevista, 0);
    const rec = inv.itens.reduce((s, i) => s + i.recebida, 0);
    const aberta = ST.invoiceAberta(inv);
    const q = quando(inv.previsao);
    const pct = prev ? Math.min(100, Math.round((rec / prev) * 100)) : 0;
    const porModelo = (mid, campo) => lotes.filter((l) => l.modeloId === mid).reduce((s, l) => s + l[campo], 0);
    const visiveis = new Set(ST.pedidosVisiveis().map((p) => p.id));
    return `<div class="cartao invoice">
      <div class="cabecalho-detalhe">
        <div>
          <h3>${U.esc(inv.identificacao)} ${U.badge(ST.STATUS_INVOICE[inv.status], TOM_INV[inv.status])}${inv.origemImportacao ? ' ' + U.badge('Importada', 'neutro') : ''}</h3>
          <div class="inv-meta">
            <span><small>Processo</small><b>${U.esc(inv.processo || '—')}</b></span>
            <span><small>Emissão</small><b>${U.fmtDate(inv.dataEmissao) || '—'}</b></span>
            <span><small>Previsão de chegada</small><b>${U.fmtDate(inv.previsao) || '—'}</b>${aberta ? ` <i class="quando ${q.cls}">${q.txt}</i>` : ''}</span>
            <span class="inv-progresso"><small>Recebido</small><b>${U.num(rec)} de ${U.num(prev)}</b><span class="barra-prog" aria-hidden="true"><i style="width:${pct}%"></i></span></span>
          </div>
          ${inv.obs ? `<p class="mudo pequeno">${U.esc(inv.obs)}</p>` : ''}
        </div>
        <div class="acoes">
          ${aberta && ST.pode('invoice.editar') ? `<button class="btn secundario pequeno" data-editar-inv="${inv.id}">Alterar</button>` : ''}
          ${inv.status === 'PREVISTA' && ST.pode('invoice.editar') ? `<button class="btn fantasma pequeno" data-transito="${inv.id}">Marcar em trânsito</button>` : ''}
          ${aberta && ST.pode('invoice.confirmar_recebimento') ? `<button class="btn primario pequeno" data-receber="${inv.id}">Confirmar recebimento</button>` : ''}
          ${aberta && ST.pode('invoice.confirmar_recebimento') ? `<button class="btn fantasma pequeno" data-encerrar="${inv.id}">Encerrar com divergência</button>` : ''}
        </div>
      </div>
      <div class="grade-invoice">
        <table class="tabela compacta"><thead><tr><th>Modelo</th><th class="num">Prevista</th><th class="num">Recebida</th><th class="num">${aberta ? 'A receber' : 'Diferença'}</th><th class="num">Saíram do CD</th><th class="num">No CD hoje</th></tr></thead><tbody>
          ${inv.itens
            .map((i) => {
              const d = i.recebida - i.prevista;
              const cel = aberta ? (d < 0 ? `<b>${-d}</b>` : d > 0 ? `<span class="pos">+${d}</span>` : '—') : d === 0 ? '—' : `<span class="negativo">${d > 0 ? '+' + d : d}</span>`;
              const saiu = porModelo(i.modeloId, 'saida') - porModelo(i.modeloId, 'devolvido');
              return `<tr><td><b>${U.esc(ST.codigoModelo(i.modeloId))}</b></td><td class="num">${i.prevista}</td><td class="num">${i.recebida}</td><td class="num">${cel}</td><td class="num">${i.recebida ? U.num(saiu) : '—'}</td><td class="num">${i.recebida ? U.num(porModelo(i.modeloId, 'saldo')) : '—'}</td></tr>`;
            })
            .join('')}
        </tbody></table>
        <div class="inv-saidas">
          <h4>Saídas desta Invoice <small>${U.num(saidas.reduce((s, x) => s + x.qtd, 0))} máquina(s)</small></h4>
          ${saidas.length ? `<ul>${saidas
            .slice()
            .sort((a, b) => b.data.localeCompare(a.data))
            .map((s) => `<li><span class="mudo">${U.fmtDate(s.data)}</span> <b>${s.qtd}× ${U.esc(ST.codigoModelo(s.modeloId))}</b> → ${s.pedido ? (visiveis.has(s.pedido.id) ? `<a href="#/pedidos/${s.pedido.id}">pedido ${U.esc(ST.numeroPedido(s.pedido))}</a> · ${U.esc(ST.cliente(s.pedido.clienteId).nome)}` : `pedido ${U.esc(ST.numeroPedido(s.pedido))}`) : U.esc(ST.TIPOS_MOV[s.tipo] || s.tipo)}</li>`)
            .join('')}</ul>` : `<p class="mudo">${rec ? 'Nenhuma máquina desta Invoice saiu do CD ainda.' : 'As saídas aparecem depois do recebimento.'}</p>`}
        </div>
      </div>
      ${inv.recebimentos.length ? `<p class="mudo pequeno">Recebimentos: ${inv.recebimentos.map((r) => `${U.fmtDate(r.data)} por ${U.esc(ST.nomeUsuario(r.usuarioId))} (${r.itens.reduce((s, x) => s + x.qtd, 0)} máq.)${r.obs ? ' – ' + U.esc(r.obs) : ''}`).join('; ')}</p>` : ''}
    </div>`;
  }

  /** Nova Invoice (inv = null) ou alteracao de uma Invoice aberta. */
  function modalInvoice(inv) {
    const novo = !inv;
    const tabela = tabelaModelos('t-inv', 'mais-linha', novo ? null : inv.itens.map((i) => ({ itemId: i.id, modeloId: i.modeloId, qtd: i.prevista, recebida: i.recebida })));
    const v = (k) => U.esc(novo ? '' : inv[k] || '');
    U.modal(
      novo ? 'Nova Invoice' : `Alterar Invoice ${inv.identificacao}`,
      `<div class="grade-campos">
        <label class="campo"><span>Nº do processo</span><input name="processo" placeholder="VDM 0009/26" value="${v('processo')}"></label>
        <label class="campo"><span>Identificação da Invoice *</span><input name="identificacao" value="${v('identificacao')}"></label>
        <label class="campo"><span>Data de emissão</span><input type="date" name="dataEmissao" value="${v('dataEmissao')}"></label>
        <label class="campo"><span>Previsão de chegada</span><input type="date" name="previsao" value="${v('previsao')}"></label>
      </div>
      ${tabela.html}
      <label class="campo"><span>Observações</span><input name="obs" value="${v('obs')}"></label>
      ${novo ? '' : '<p class="nota">Trocar o modelo ou a quantidade ajusta o <b>Estoque futuro</b> com movimentações próprias. Se o futuro de um modelo ficar menor que o já vendido sobre ele, as reservas de quem pagou por último são liberadas. Itens já recebidos não trocam de modelo. Tudo fica na auditoria.</p>'}`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: novo ? 'Salvar (entra no estoque futuro)' : 'Salvar alterações',
          onClick: (dlg) => {
            const g = (n) => U.$(`[name=${n}]`, dlg).value;
            const dados = { processo: g('processo'), identificacao: g('identificacao'), dataEmissao: g('dataEmissao'), previsao: g('previsao'), obs: g('obs'), itens: tabela.linhas(dlg).map((l) => ({ itemId: l.itemId, modeloId: l.modeloId, prevista: l.qtd })) };
            if (novo) ST.criarInvoice(dados);
            else ST.editarInvoice(inv.id, dados);
            U.toast(novo ? 'Invoice cadastrada. Quantidades lançadas no estoque futuro.' : 'Invoice alterada (registrada na auditoria).');
            V.atualizar();
          },
        },
      ],
      { aoAbrir: tabela.ligar }
    );
  }

  function modalReceber(invId) {
    const inv = ST.porId('invoices', invId);
    U.modal(
      `Confirmar recebimento – ${inv.identificacao}`,
      `<p>Informe a quantidade <b>efetivamente recebida</b> por modelo. O sistema baixa o Estoque futuro; as máquinas já vendidas e pagas entram no <b>Estoque reservado</b> e as demais no <b>Estoque disponível</b>.</p>
      <table class="tabela compacta"><thead><tr><th>Modelo</th><th class="num">Prevista</th><th class="num">Já recebida</th><th class="num">Recebida agora</th></tr></thead><tbody>
      ${inv.itens.map((i) => `<tr data-item="${i.id}"><td>${U.esc(ST.codigoModelo(i.modeloId))}</td><td class="num">${i.prevista}</td><td class="num">${i.recebida}</td><td class="num"><input type="number" min="0" class="curto" value="${Math.max(0, i.prevista - i.recebida)}"></td></tr>`).join('')}
      </tbody></table>
      <div class="grade-campos"><label class="campo"><span>Data do recebimento</span><input type="date" name="data" value="${U.today()}"></label><label class="campo largo2"><span>Observações</span><input name="obs"></label></div>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Confirmar recebimento',
          onClick: (dlg) => {
            const ls = U.$$('tr[data-item]', dlg).map((tr) => ({ itemId: Number(tr.dataset.item), qtd: Number(tr.querySelector('input').value) }));
            const r = ST.confirmarRecebimento(invId, ls, U.$('[name=data]', dlg).value, U.$('[name=obs]', dlg).value);
            U.toast(`Recebimento confirmado: Invoice ${ST.STATUS_INVOICE[r.status].toLowerCase()}.`);
            V.atualizar();
          },
        },
      ]
    );
  }
})(window.VDM);
