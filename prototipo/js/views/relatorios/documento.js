/* Relatorios: montagem do documento e impressao em PDF. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});
  const { contexto, disponiveis, e, f, intervalo, nomeUF, opcoes } = relatoriosInterno;

  // ---------------------------------------------------------------------------
  // Documento (previa e PDF)
  // ---------------------------------------------------------------------------
  const descreverFiltros = () => {
    const [de, ate] = intervalo();
    const partes = [f.periodo === 'tudo' ? 'Período: todo o histórico' : f.periodo === 'dia' ? `Dia: ${U.fmtDate(de)}` : f.periodo === 'mesesp' ? `Mês: ${U.fmtCompetencia(de)} (${U.fmtDate(de)} a ${U.fmtDate(ate)})` : `Período: ${U.fmtDate(de)} a ${U.fmtDate(ate)}`];
    const escopo = ST.escopoRelatorio();
    if (escopo.restrito) partes.push('Vendedor: ' + ST.nomeVendedor(escopo.vendedorId) + ' (somente os próprios dados)');
    else if (f.vendedor) partes.push('Vendedor: ' + ST.nomeVendedor(f.vendedor));
    if (f.modelo) partes.push('Modelo: ' + ST.codigoModelo(f.modelo));
    if (f.origem) partes.push('Origem: ' + ST.rotuloOrigem(f.origem));
    if (f.uf) partes.push(`Estado: ${nomeUF(f.uf)} (${f.uf})`);
    return partes.join(' · ');
  };

  /** Monta o HTML do documento com os relatorios escolhidos, na ordem do catalogo. */
  const montarDocumento = (ids) => {
    // so os relatorios que o usuario pode gerar, mesmo que outro id seja pedido
    const escolhidos = disponiveis().filter((r) => ids.includes(r.id));
    const c = contexto();
    const u = ST.usuarioAtual();
    const secoes = escolhidos.map((r, i) => {
      let corpo;
      try {
        corpo = r.gerar(c);
      } catch (err) {
        console.error(err);
        corpo = `<p class="rel-aviso">Não foi possível montar este relatório: ${e(err.message)}</p>`;
      }
      return `<section class="rel-secao${opcoes.novaPagina && i > 0 ? ' nova-pagina' : ''}" id="rel-${r.id}">
        <h2><span class="rel-num">${i + 1}</span>${e(r.titulo)}<small>${e(r.grupo)}</small></h2>
        <p class="rel-escopo">${e(r.escopo)}</p>
        ${corpo}
      </section>`;
    });
    return `<article class="rel-doc">
      <header class="rel-cabecalho">
        <div class="rel-logo"><img src="assets/logo.png" alt="Gestão VDM"></div>
        <div class="rel-titulos">
          <span class="rel-sobretitulo">Sistema de Gestão VDM</span>
          <h1>${escolhidos.length === 1 ? e(escolhidos[0].titulo) : 'Relatórios gerenciais'}</h1>
          <p>Emitido em ${e(U.fmtDateTime(U.nowISO()))} por ${e(u ? u.nome : '—')} · <span class="rel-prototipo">protótipo de validação</span></p>
        </div>
      </header>
      <div class="rel-filtros"><b>Filtros</b>${descreverFiltros().split(' · ').map((x) => `<span>${e(x)}</span>`).join('')}</div>
      ${escolhidos.length > 1 ? `<nav class="rel-sumario"><b>Conteúdo</b><ol>${escolhidos.map((r) => `<li><span>${e(r.titulo)}</span><small>${e(r.grupo)}</small></li>`).join('')}</ol></nav>` : ''}
      ${secoes.join('')}
    </article>`;
  };

  /** Imprime somente o documento; no destino da impressao escolha "Salvar como PDF". */
  const imprimir = (html) => {
    let area = document.getElementById('impressao');
    if (!area) {
      area = document.createElement('div');
      area.id = 'impressao';
      document.body.appendChild(area);
    }
    area.innerHTML = html;
    let estilo = document.getElementById('estilo-pagina');
    if (!estilo) {
      estilo = document.createElement('style');
      estilo.id = 'estilo-pagina';
      document.head.appendChild(estilo);
    }
    estilo.textContent = `@page { size: A4 ${opcoes.orientacao}; margin: 12mm 10mm 14mm;
      @bottom-left { content: "Sistema de Gestão VDM"; font: 8pt system-ui, sans-serif; color: #77756f; }
      @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8pt system-ui, sans-serif; color: #77756f; } }`;
    const tituloAntes = document.title;
    document.title = `Relatorio VDM ${U.today()}`; // nome sugerido para o arquivo PDF
    document.body.classList.add('imprimindo');
    const fim = () => {
      window.removeEventListener('afterprint', fim);
      document.body.classList.remove('imprimindo');
      document.title = tituloAntes;
      area.innerHTML = '';
    };
    window.addEventListener('afterprint', fim);
    setTimeout(() => window.print(), 60);
  };

  Object.assign(relatoriosInterno, { descreverFiltros, montarDocumento, imprimir });
})(window.VDM);
