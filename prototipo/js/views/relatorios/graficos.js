/* Relatorios: graficos estaticos do documento (tela e PDF). */
(function (V) {
  'use strict';
  const U = V.util;
  const relatoriosInterno = (V.relatoriosInterno = V.relatoriosInterno || {});

  const e = U.esc;

  // ---------------------------------------------------------------------------
  // Graficos do documento (estaticos, para tela e PDF). Paleta categorica validada (a mesma dos
  // graficos do sistema), em ordem fixa; texto sempre na cor do texto, nunca na cor da serie.
  // ---------------------------------------------------------------------------
  const COR = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100'];
  const curto = (v, moeda) => V.charts.compacto(v, moeda);
  const fmtValor = (v, moeda) => (moeda ? U.brl(v) : U.num(v));
  const legendaRel = (series) => (series.length < 2 ? '' : `<div class="rel-legenda">${series.map((s, i) => `<span><i style="background:${s.cor || COR[i]}"></i>${e(s.nome)}</span>`).join('')}</div>`);
  const figura = (titulo, corpo) => `<figure class="rel-grafico"><figcaption>${e(titulo)}</figcaption>${corpo}</figure>`;
  /** Ranking em barras horizontais. itens: [{rotulo, valor}] (os maiores primeiro). */
  const grafBarras = (titulo, itens, o) => {
    const op = o || {};
    const lista = itens.filter((x) => x.valor > 0).slice(0, op.max || 10);
    if (!lista.length) return '';
    const max = Math.max(...lista.map((x) => x.valor));
    return figura(
      titulo,
      `<div class="rel-hbarras">${lista
        .map((x) => `<div class="rel-hbar"><span class="r" title="${e(x.rotulo)}">${e(x.rotulo)}</span><span class="t"><i style="width:${Math.max(1, (x.valor / max) * 100)}%;background:${op.cor || COR[0]}"></i></span><span class="v">${op.moeda ? curto(x.valor, true) : U.num(x.valor)}</span></div>`)
        .join('')}</div>${itens.filter((x) => x.valor > 0).length > lista.length ? `<p class="rel-nota-graf">Mostrando os ${lista.length} maiores.</p>` : ''}`
    );
  };
  /** Barras horizontais empilhadas. linhas: [{rotulo, partes:[n]}]; series: [{nome}]. */
  const grafEmpilhado = (titulo, linhas, series, o) => {
    const op = o || {};
    const ls = linhas.filter((l) => l.partes.some((v) => v > 0));
    if (!ls.length) return '';
    const max = Math.max(...ls.map((l) => l.partes.reduce((s, v) => s + Math.max(0, v), 0)));
    return figura(
      titulo,
      legendaRel(series) +
        `<div class="rel-hbarras">${ls
          .map((l) => {
            const tot = l.partes.reduce((s, v) => s + Math.max(0, v), 0);
            return `<div class="rel-hbar"><span class="r">${e(l.rotulo)}</span><span class="t empilhado">${l.partes.map((v, k) => (v > 0 ? `<i style="width:${(v / max) * 100}%;background:${series[k].cor || COR[k]}"></i>` : '')).join('')}</span><span class="v">${op.moeda ? curto(tot, true) : U.num(tot)}</span></div>`;
          })
          .join('')}</div>`
    );
  };
  /** Colunas verticais (agrupadas quando ha mais de uma serie), um unico eixo. */
  const grafColunas = (titulo, categorias, series, o) => {
    const op = o || {};
    const max0 = Math.max(0, ...series.flatMap((s) => s.valores));
    if (!categorias.length || max0 <= 0) return '';
    const W = 760, H = 210, m = { t: 10, r: 8, b: 26, l: 62 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const bruto = max0 / 4, mag = Math.pow(10, Math.floor(Math.log10(bruto))), n = bruto / mag;
    const passo = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    const topo = Math.ceil(max0 / passo) * passo;
    const y = (v) => m.t + ih - (v / topo) * ih;
    const banda = iw / categorias.length;
    const ns = series.length;
    const larg = Math.max(3, Math.min(26, (banda * 0.7 - 2 * (ns - 1)) / ns));
    const pular = Math.ceil(categorias.length / 16); // no maximo ~16 rotulos no eixo
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="rel-svg" role="img" aria-label="${e(titulo)}">`;
    for (let v = 0; v <= topo + 1e-9; v += passo) svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'base' : 'grade'}"/><text x="${m.l - 6}" y="${y(v) + 3.5}" text-anchor="end" class="eixo">${curto(v, op.moeda)}</text>`;
    categorias.forEach((cat, i) => {
      const x0 = m.l + banda * i + (banda - (larg * ns + 2 * (ns - 1))) / 2;
      series.forEach((s, k) => {
        const v = s.valores[i] || 0;
        const h = y(0) - y(v);
        if (h <= 0) return;
        const x = x0 + k * (larg + 2), r = Math.min(3, larg / 2, h);
        svg += `<path d="M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + larg - r} Q${x + larg},${y(v)} ${x + larg},${y(v) + r} V${y(0)} Z" fill="${s.cor || COR[k]}"><title>${e(cat)} · ${e(s.nome)}: ${fmtValor(v, op.moeda)}</title></path>`;
      });
      if (i % pular === 0) svg += `<text x="${m.l + banda * i + banda / 2}" y="${H - 8}" text-anchor="middle" class="eixo">${e(cat)}</text>`;
    });
    return figura(titulo, legendaRel(series) + svg + '</svg>');
  };
  const graficos = (...gs) => {
    const ok = gs.filter(Boolean);
    return ok.length ? `<div class="rel-graficos${ok.length === 1 ? ' um' : ''}">${ok.join('')}</div>` : '';
  };
  /** Conta os itens por rotulo: [{rotulo, valor}] do maior para o menor. */
  const contarPor = (lista, rotuloDe) => {
    const m = {};
    lista.forEach((x) => (m[rotuloDe(x)] = (m[rotuloDe(x)] || 0) + 1));
    return Object.entries(m).map(([rotulo, valor]) => ({ rotulo, valor })).sort((a, b) => b.valor - a.valor);
  };
  /** Meses (aaaa-mm) entre duas datas ISO, limitado ao que tem dado. */
  const mesesEntre = (datas) => {
    const d = datas.filter(Boolean).sort();
    if (!d.length) return [];
    const r = [];
    for (let mk = d[0].slice(0, 7) + '-01'; mk.slice(0, 7) <= d[d.length - 1].slice(0, 7); mk = U.addMonths(mk, 1)) r.push(mk.slice(0, 7));
    return r;
  };

  Object.assign(relatoriosInterno, { e, COR, grafBarras, grafEmpilhado, grafColunas, graficos, contarPor, mesesEntre });
})(window.VDM);
