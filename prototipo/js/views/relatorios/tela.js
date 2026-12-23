/* Relatorios: tela de escolha, filtros e previa. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { data, descreverFiltros, disponiveis, e, estados, f, F_VAZIOS, imprimir, mesesComDados, montarDocumento, opcoes, R, selecionados } = relatoriosInterno;

  // ---------------------------------------------------------------------------
  // Tela
  // ---------------------------------------------------------------------------
  let previaAberta = false;

  V.views.relatorios = (el) => {
    if (!ST.pode('relatorio.gerar')) {
      el.innerHTML = '<div class="cartao"><p class="erro">Sem permissão para gerar relatórios.</p></div>';
      return;
    }
    const S = ST.estado();
    const escopo = ST.escopoRelatorio();
    const lista = disponiveis();
    [...selecionados].forEach((id) => !lista.some((r) => r.id === id) && selecionados.delete(id));
    const grupos = [...new Set(lista.map((r) => r.grupo))];
    const vendedores = ST.vendedoresParaFiltro();
    const est = estados();
    const campoVendedor = escopo.restrito
      ? `<label>Vendedor<select name="vendedor" disabled><option>${U.esc(ST.nomeVendedor(escopo.vendedorId))}</option></select></label>`
      : `<label>Vendedor<select name="vendedor">${U.options(vendedores, f.vendedor, 'Todos')}</select></label>`;

    el.innerHTML = `
      <p class="nota">Marque um ou mais relatórios, ajuste os filtros e clique em <b>Gerar PDF</b>. Na janela que abrir, escolha <b>“Salvar como PDF”</b> no campo Destino/Impressora. Cada emissão fica registrada na auditoria.</p>
      ${escopo.restrito ? '<div class="alerta-inline"><p>Os relatórios trazem <b>somente os seus dados</b>: os seus pedidos, faturamentos, negociações e apenas a <b>sua</b> comissão.</p></div>' : ''}

      <div class="cartao">
        <h3>1. Filtros</h3>
        <form class="filtros" id="f-rel" aria-label="Filtros dos relatórios">
          <label>Período<select name="periodo">${U.options(U.PERIODOS, f.periodo)}</select></label>
          <label class="${f.periodo === 'mesesp' ? '' : 'oculto'}">Mês<select name="mesRef">${U.options(mesesComDados(), f.mesRef || U.today().slice(0, 7))}</select></label>
          <label class="${f.periodo === 'dia' ? '' : 'oculto'}">Dia<input type="date" name="dia" value="${f.dia || U.today()}"></label>
          <label class="${f.periodo === 'custom' ? '' : 'oculto'}">De<input type="date" name="de" value="${f.de}"></label>
          <label class="${f.periodo === 'custom' ? '' : 'oculto'}">Até<input type="date" name="ate" value="${f.ate}"></label>
          ${campoVendedor}
          <label>Modelo<select name="modelo">${U.options(S.modelos.map((m) => ({ value: m.id, label: m.codigo })), f.modelo, 'Todos')}</select></label>
          <label>Origem da venda<select name="origem">${U.options(ST.ORIGENS, f.origem, 'Todas')}</select></label>
          <label>Estado<select name="uf">${U.options(est.map((x) => ({ value: x.uf, label: `${x.nome} (${x.uf})` })), f.uf, 'Todos')}</select></label>
          <button type="button" class="btn fantasma pequeno" id="rel-limpar-filtros">Limpar filtros</button>
        </form>
        <p class="periodo-atual">${e(descreverFiltros())}</p>
        <div class="rel-atalho">
          <span><b>Saídas de máquinas de um dia</b> <small class="mudo">o que saiu do CD no dia escolhido, com pedido, cliente e Invoice de origem</small></span>
          <input type="date" id="rel-dia-atalho" value="${f.periodo === 'dia' && f.dia ? f.dia : U.today()}" aria-label="Dia">
          <button type="button" class="btn secundario pequeno" id="rel-dia-ver">Ver saídas do dia</button>
        </div>
      </div>

      <div class="cartao">
        <div class="rel-topo-lista">
          <h3>2. Relatórios <small id="rel-contagem"></small></h3>
          <div class="rel-acoes-sel">
            <button type="button" class="btn fantasma pequeno" id="rel-todos">Selecionar todos</button>
            <button type="button" class="btn fantasma pequeno" id="rel-nenhum">Limpar seleção</button>
          </div>
        </div>
        <div class="rel-grupos">
          ${grupos
            .map(
              (g) => `<fieldset class="rel-grupo">
                <legend>${e(g)} <button type="button" class="btn-link" data-grupo="${e(g)}">marcar o grupo</button></legend>
                ${lista.filter((r) => r.grupo === g)
                  .map(
                    (r) => `<label class="rel-opcao">
                      <input type="checkbox" name="rel" value="${r.id}" ${selecionados.has(r.id) ? 'checked' : ''}>
                      <span><b>${e(r.titulo)}</b><small>${e(r.desc)}</small></span>
                    </label>`
                  )
                  .join('')}
              </fieldset>`
            )
            .join('')}
        </div>
      </div>

      <div class="cartao rel-gerar">
        <h3>3. Gerar</h3>
        <div class="rel-gerar-linha">
          <label class="campo-inline">Orientação da página
            <select id="rel-orientacao">${U.options([{ value: 'landscape', label: 'Paisagem (deitada) – recomendado' }, { value: 'portrait', label: 'Retrato (em pé)' }], opcoes.orientacao)}</select>
          </label>
          <label class="check"><input type="checkbox" id="rel-nova-pagina" ${opcoes.novaPagina ? 'checked' : ''}> Cada relatório em uma nova página</label>
          <span class="espaco"></span>
          <button type="button" class="btn secundario" id="rel-previa">Pré-visualizar</button>
          <button type="button" class="btn primario" id="rel-pdf">⇩ Gerar PDF</button>
        </div>
      </div>

      <div id="rel-area-previa" aria-live="polite"></div>`;

    // ---- selecao
    const caixas = () => U.$$('input[name=rel]', el);
    const atualizarContagem = () => {
      const n = selecionados.size;
      U.$('#rel-contagem').textContent = n ? `· ${n} selecionado(s)` : '· nenhum selecionado';
      U.$('#rel-pdf').disabled = !n;
      U.$('#rel-previa').disabled = !n;
    };
    const sincronizar = () => {
      caixas().forEach((cx) => (cx.checked = selecionados.has(cx.value)));
      atualizarContagem();
      if (previaAberta) mostrarPrevia();
    };
    caixas().forEach((cx) =>
      cx.addEventListener('change', () => {
        if (cx.checked) selecionados.add(cx.value);
        else selecionados.delete(cx.value);
        atualizarContagem();
        if (previaAberta) mostrarPrevia();
      })
    );
    U.$('#rel-todos').addEventListener('click', () => {
      lista.forEach((r) => selecionados.add(r.id));
      sincronizar();
    });
    U.$('#rel-nenhum').addEventListener('click', () => {
      selecionados.clear();
      sincronizar();
    });
    U.$$('[data-grupo]', el).forEach((b) =>
      b.addEventListener('click', () => {
        const doGrupo = lista.filter((r) => r.grupo === b.dataset.grupo);
        const todos = doGrupo.every((r) => selecionados.has(r.id));
        doGrupo.forEach((r) => (todos ? selecionados.delete(r.id) : selecionados.add(r.id)));
        sincronizar();
      })
    );

    // ---- opcoes
    U.$('#rel-orientacao').addEventListener('change', (ev) => (opcoes.orientacao = ev.target.value));
    U.$('#rel-nova-pagina').addEventListener('change', (ev) => {
      opcoes.novaPagina = ev.target.checked;
      if (previaAberta) mostrarPrevia();
    });

    // ---- filtros
    const form = U.$('#f-rel');
    form.addEventListener('change', () => {
      const d = new FormData(form);
      Object.keys(f).forEach((k) => d.has(k) && (f[k] = d.get(k)));
      V.atualizar();
    });
    U.$('#rel-limpar-filtros').addEventListener('click', () => {
      Object.assign(f, F_VAZIOS);
      V.atualizar();
    });
    U.$('#rel-dia-ver').addEventListener('click', () => {
      Object.assign(f, { periodo: 'dia', dia: U.$('#rel-dia-atalho').value || U.today() });
      selecionados.clear();
      selecionados.add('saidasDia');
      previaAberta = true;
      V.atualizar();
      const area = U.$('#rel-area-previa');
      if (area) area.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // ---- previa e PDF
    const idsSelecionados = () => lista.filter((r) => selecionados.has(r.id)).map((r) => r.id);
    function mostrarPrevia() {
      const ids = idsSelecionados();
      const area = U.$('#rel-area-previa');
      if (!area) return;
      if (!ids.length) {
        area.innerHTML = '';
        previaAberta = false;
        return;
      }
      area.innerHTML = `<h2 class="secao">Pré-visualização <small>é assim que o PDF vai ficar (sem as quebras de página)</small></h2><div class="rel-papel ${opcoes.orientacao}">${montarDocumento(ids)}</div>`;
      previaAberta = true;
    }
    U.$('#rel-previa').addEventListener('click', () => {
      mostrarPrevia();
      U.$('#rel-area-previa').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    U.$('#rel-pdf').addEventListener('click', () => {
      const ids = idsSelecionados();
      try {
        ST.registrarRelatorio(lista.filter((r) => ids.includes(r.id)).map((r) => r.titulo), descreverFiltros(), ids);
      } catch (err) {
        U.toast(err.message, 'erro');
        return;
      }
      imprimir(montarDocumento(ids));
    });

    atualizarContagem();
    if (previaAberta) mostrarPrevia();
  };

  // usado pelos testes automatizados
  V.relatorios = { catalogo: () => R.map(({ id, grupo, titulo }) => ({ id, grupo, titulo })), montar: montarDocumento, filtros: f };
})(window.VDM);
