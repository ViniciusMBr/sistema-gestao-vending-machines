/* Graficos SVG simples, com tooltip por marca. Paleta categorica fixa (ordem nunca alterada). */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const U = V.util;
  const C = (V.charts = {});
  C.SERIE = ['var(--serie-1)', 'var(--serie-2)', 'var(--serie-3)', 'var(--serie-4)'];

  const tip = () => {
    let t = document.getElementById('tooltip');
    if (!t) {
      t = document.createElement('div');
      t.id = 'tooltip';
      t.setAttribute('role', 'tooltip');
      document.body.appendChild(t);
    }
    return t;
  };
  const ligarTooltip = (raiz) => {
    const t = tip();
    raiz.querySelectorAll('[data-tip]').forEach((el) => {
      el.addEventListener('mouseenter', () => {
        t.innerHTML = el.getAttribute('data-tip');
        t.style.display = 'block';
        el.classList.add('hover');
      });
      el.addEventListener('mousemove', (e) => {
        const w = t.offsetWidth;
        let x = e.clientX + 14;
        if (x + w > window.innerWidth - 8) x = e.clientX - w - 14;
        t.style.left = x + 'px';
        t.style.top = e.clientY + 14 + 'px';
      });
      el.addEventListener('mouseleave', () => {
        t.style.display = 'none';
        el.classList.remove('hover');
      });
    });
  };

  const escala = (max) => {
    if (max <= 0) return { max: 1, passos: [0, 1] };
    const bruto = max / 4;
    const mag = Math.pow(10, Math.floor(Math.log10(bruto)));
    const n = bruto / mag;
    const passo = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    const topo = Math.ceil(max / passo) * passo;
    const passos = [];
    for (let v = 0; v <= topo + 1e-9; v += passo) passos.push(v);
    return { max: topo, passos };
  };
  const compacto = (v, moeda) => {
    const a = Math.abs(v);
    const pre = moeda ? 'R$ ' : '';
    if (a >= 1e6) return pre + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
    if (a >= 1e3) return pre + (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil';
    return pre + v.toLocaleString('pt-BR');
  };
  C.compacto = compacto;

  const legenda = (series) =>
    series.length < 2
      ? ''
      : `<div class="legenda">${series.map((s, i) => `<span><i style="background:${s.cor || C.SERIE[i]}"></i>${U.esc(s.nome)}</span>`).join('')}</div>`;

  /**
   * Barras verticais agrupadas (ex.: evolucao mensal de pedidos x faturado).
   * cfg: {categorias:[rotulo], series:[{nome, valores:[n], cor}], moeda:bool, altura}
   */
  C.barrasAgrupadas = (el, cfg) => {
    const W = Math.max(480, Math.round(el.clientWidth || 720));
    const H = cfg.altura || 280;
    const m = { t: 12, r: 8, b: 30, l: 64 };
    const iw = W - m.l - m.r;
    const ih = H - m.t - m.b;
    const max = Math.max(0, ...cfg.series.flatMap((s) => s.valores));
    const esc = escala(max);
    const n = cfg.categorias.length || 1;
    const banda = iw / n;
    const ns = cfg.series.length;
    const larg = Math.max(4, Math.min(28, (banda * 0.72 - 2 * (ns - 1)) / ns));
    const grupo = larg * ns + 2 * (ns - 1);
    const y = (v) => m.t + ih - (v / esc.max) * ih;
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="grafico" role="img" aria-label="${U.esc(cfg.titulo || '')}">`;
    esc.passos.forEach((v) => {
      svg += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="${v === 0 ? 'base' : 'grade'}"/>`;
      svg += `<text x="${m.l - 8}" y="${y(v) + 4}" class="eixo" text-anchor="end">${compacto(v, cfg.moeda)}</text>`;
    });
    cfg.categorias.forEach((cat, i) => {
      const x0 = m.l + banda * i + (banda - grupo) / 2;
      cfg.series.forEach((s, k) => {
        const v = s.valores[i] || 0;
        const h = Math.max(0, y(0) - y(v));
        const x = x0 + k * (larg + 2);
        const r = Math.min(4, larg / 2, h);
        const cor = s.cor || C.SERIE[k];
        const linhasTip = cfg.series.map((ss, kk) => `<div><i style="background:${ss.cor || C.SERIE[kk]}"></i>${U.esc(ss.nome)}: <b>${cfg.moeda ? U.brl(ss.valores[i] || 0) : U.num(ss.valores[i] || 0)}</b></div>`).join('');
        const tipHtml = U.esc(`<strong>${cat}</strong>${linhasTip}`);
        // barra com cantos arredondados apenas no topo (ancorada na base)
        const path = h > 0 ? `M${x},${y(0)} V${y(v) + r} Q${x},${y(v)} ${x + r},${y(v)} H${x + larg - r} Q${x + larg},${y(v)} ${x + larg},${y(v) + r} V${y(0)} Z` : '';
        svg += `<g class="marca" data-tip="${tipHtml}"><rect x="${x - 1}" y="${m.t}" width="${larg + 2}" height="${ih}" fill="transparent"/>${path ? `<path d="${path}" fill="${cor}"/>` : ''}</g>`;
      });
      svg += `<text x="${m.l + banda * i + banda / 2}" y="${H - 10}" class="eixo" text-anchor="middle">${U.esc(cat)}</text>`;
    });
    svg += '</svg>';
    el.innerHTML = legenda(cfg.series) + svg;
    ligarTooltip(el);
  };

  /**
   * Barras horizontais ordenadas (ranking).
   * cfg: {itens:[{rotulo, valor, extra}], moeda, cor, max}
   */
  C.barrasHorizontais = (el, cfg) => {
    const itens = cfg.itens.slice(0, cfg.max || 10);
    if (!itens.length) {
      el.innerHTML = '<p class="vazio">Sem dados para os filtros selecionados.</p>';
      return;
    }
    const max = Math.max(...itens.map((i) => i.valor), 1);
    el.innerHTML =
      '<div class="hbarras">' +
      itens
        .map((i) => {
          const pct = Math.max(0.5, (i.valor / max) * 100);
          const val = cfg.moeda ? U.brl(i.valor) : U.num(i.valor);
          const tipHtml = U.esc(`<strong>${U.esc(i.rotulo)}</strong><div>${val}</div>${i.extra ? `<div class="sub">${U.esc(i.extra)}</div>` : ''}`);
          return `<div class="hbarra marca" data-tip="${tipHtml}">
            <span class="hrotulo" title="${U.esc(i.rotulo)}">${U.esc(i.rotulo)}</span>
            <span class="htrilho"><span class="hvalor" style="width:${pct}%;background:${cfg.cor || C.SERIE[0]}"></span></span>
            <span class="hnum">${cfg.moeda ? compacto(i.valor, true) : U.num(i.valor)}</span>
          </div>`;
        })
        .join('') +
      '</div>';
    ligarTooltip(el);
  };

  /**
   * Mapa do Brasil por estado (coropletico, uma cor do claro ao escuro).
   * cfg: {valores:{UF:n}, tips:{UF:html}, selecionado:UF, aoClicar:(uf)=>{}, moeda, tituloLegenda}
   * Estado sem valor fica em cinza. Clique/Enter em um estado chama aoClicar.
   */
  // cores vindas do tema (claro/escuro) em css/app.css: --seq-0 = sem valor, --seq-1..5 = faixas
  C.SEQUENCIAL = ['var(--seq-1)', 'var(--seq-2)', 'var(--seq-3)', 'var(--seq-4)', 'var(--seq-5)'];
  const MINI_ROTULO = new Set(['DF', 'SE', 'AL', 'PB', 'RN']); // estados pequenos e proximos: sigla em fonte menor
  C.mapaBrasil = (el, cfg) => {
    const M = V.MAPA_BR;
    if (!M) {
      el.innerHTML = '<p class="vazio">Mapa indisponível.</p>';
      return;
    }
    const max = Math.max(0, ...Object.values(cfg.valores));
    const passo = max / C.SEQUENCIAL.length;
    const faixa = (v) => (v > 0 ? Math.min(C.SEQUENCIAL.length - 1, Math.floor((v - 1e-9) / passo)) : -1);
    const cor = (v) => (faixa(v) < 0 ? 'var(--seq-0)' : C.SEQUENCIAL[faixa(v)]);
    const fmt = (v) => compacto(v, cfg.moeda);
    let svg = `<svg viewBox="0 0 ${M.largura} ${M.altura}" class="mapa-br" role="group" aria-label="${U.esc(cfg.titulo || 'Mapa do Brasil por estado')}">`;
    M.estados.forEach((e) => {
      const v = cfg.valores[e.uf] || 0;
      const sel = cfg.selecionado === e.uf;
      svg += `<path d="${e.d}" fill="${cor(v)}" class="uf${sel ? ' sel' : ''}" data-uf="${e.uf}" tabindex="0" role="button" aria-pressed="${sel}" aria-label="${U.esc(e.nome)}" data-tip="${U.esc(cfg.tips[e.uf] || `<strong>${U.esc(e.nome)}</strong>`)}"/>`;
    });
    // siglas: a classe f0..f4 indica a faixa; o CSS escolhe a cor do texto conforme o tema
    M.estados.forEach((e) => {
      const fx = faixa(cfg.valores[e.uf] || 0);
      const mini = MINI_ROTULO.has(e.uf);
      svg += `<text x="${e.x}" y="${e.y + (mini ? 3 : 4)}" text-anchor="middle" class="uf-rotulo${mini ? ' mini' : ''}${fx >= 0 ? ' f' + fx : ''}">${e.uf}</text>`;
    });
    // selecionado por cima, para o contorno nao ficar escondido pelos vizinhos
    const s = M.estados.find((e) => e.uf === cfg.selecionado);
    if (s) svg += `<path d="${s.d}" class="uf-contorno" aria-hidden="true"/>`;
    svg += '</svg>';
    const legenda = `<div class="legenda-mapa"><span class="mudo">${U.esc(cfg.tituloLegenda || '')}</span>
      <span><i style="background:var(--seq-0)"></i>sem vendas</span>
      ${max > 0 ? C.SEQUENCIAL.map((c, i) => `<span><i style="background:${c}"></i>${i === 0 ? 'até ' + fmt(passo) : fmt(passo * i) + '–' + fmt(passo * (i + 1))}</span>`).join('') : ''}</div>`;
    el.innerHTML = svg + legenda;
    ligarTooltip(el);
    el.querySelectorAll('path[data-uf]').forEach((p) => {
      p.addEventListener('click', () => cfg.aoClicar && cfg.aoClicar(p.dataset.uf));
      p.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (cfg.aoClicar) cfg.aoClicar(p.dataset.uf);
        }
      });
    });
  };

  /**
   * Barras horizontais empilhadas (ex.: estoque por modelo: disponivel livre / reservado / futuro livre).
   * cfg: {linhas:[{rotulo, partes:[n...]}], series:[{nome, cor}]}
   */
  C.empilhadas = (el, cfg) => {
    const totais = cfg.linhas.map((l) => l.partes.reduce((s, v) => s + Math.max(0, v), 0));
    const max = Math.max(1, ...totais);
    el.innerHTML =
      legenda(cfg.series) +
      '<div class="hbarras">' +
      cfg.linhas
        .map((l, i) => {
          const tipHtml = U.esc(`<strong>${U.esc(l.rotulo)}</strong>` + cfg.series.map((s, k) => `<div><i style="background:${s.cor || C.SERIE[k]}"></i>${U.esc(s.nome)}: <b>${U.num(l.partes[k])}</b></div>`).join('') + (l.extra ? `<div class="sub">${U.esc(l.extra)}</div>` : ''));
          const segs = l.partes
            .map((v, k) => (v > 0 ? `<span class="hseg" style="width:${(v / max) * 100}%;background:${cfg.series[k].cor || C.SERIE[k]}"></span>` : ''))
            .join('');
          return `<div class="hbarra marca" data-tip="${tipHtml}">
            <span class="hrotulo">${U.esc(l.rotulo)}</span>
            <span class="htrilho empilhado">${segs}</span>
            <span class="hnum">${U.num(totais[i])}</span>
          </div>`;
        })
        .join('') +
      '</div>';
    ligarTooltip(el);
  };
})(window.VDM);
