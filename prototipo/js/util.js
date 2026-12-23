/* Utilitarios gerais do prototipo (sem dependencias externas). */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  V.views = V.views || {};
  const U = (V.util = {});

  const fmtBRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  const fmtNum = new Intl.NumberFormat('pt-BR');
  const fmtPct = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
  const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

  U.brl = (n) => fmtBRL.format(Number(n) || 0);
  U.num = (n) => fmtNum.format(Number(n) || 0);
  U.pct = (n) => fmtPct.format(Number(n) || 0);
  U.round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  /** Escapa texto para uso em innerHTML. */
  U.esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  // ---------------- Datas (sempre ISO yyyy-mm-dd, sem fuso) ----------------
  const pad = (n) => String(n).padStart(2, '0');
  U.isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  U.today = () => U.isoDate(new Date());
  U.nowISO = () => new Date().toISOString();
  U.parseISO = (s) => {
    const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  U.addDays = (iso, n) => {
    const d = U.parseISO(iso);
    d.setDate(d.getDate() + n);
    return U.isoDate(d);
  };
  U.addMonths = (iso, n) => {
    const d = U.parseISO(iso);
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    return U.isoDate(d);
  };
  /** Data no formato AAAA-MM-DD que existe no calendario (rejeita 2026-02-31, "ontem" etc.). */
  U.dataIsoValida = (s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return false;
    const dt = new Date(s + 'T00:00:00Z');
    return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === s;
  };
  U.fmtDate = (iso) => {
    if (!iso) return '';
    const s = String(iso).slice(0, 10).split('-');
    return `${s[2]}/${s[1]}/${s[0]}`;
  };
  U.fmtDateTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  U.fmtMonth = (key) => {
    const [y, m] = key.split('-').map(Number);
    return `${MESES[m - 1]}/${String(y).slice(2)}`;
  };
  /** Converte serial do Excel (1900) em ISO. */
  U.excelSerialToISO = (n) => {
    const ms = Math.round((Number(n) - 25569) * 86400 * 1000);
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  };
  /** Aceita serial do Excel, dd/mm/aaaa ou aaaa-mm-dd. Retorna ISO ou null. */
  U.parseDataFlex = (v) => {
    if (v == null || v === '') return null;
    const s = String(v).trim();
    if (/^\d+(\.\d+)?$/.test(s) && Number(s) > 20000 && Number(s) < 80000) return U.excelSerialToISO(Number(s));
    // data que nao existe no calendario (31/02, mes 13) e tratada como nao informada
    const existente = (iso) => (U.dataIsoValida(iso) ? iso : null);
    let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
    if (m) {
      const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
      return existente(`${y}-${pad(m[2])}-${pad(m[1])}`);
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return existente(`${m[1]}-${m[2]}-${m[3]}`);
    return null;
  };
  /** Aceita 17745 | 17745.5 | 17.745,50 | R$ 17.745,50. */
  U.parseValorFlex = (v) => {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return v;
    let s = String(v).replace(/R\$|\s/g, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1) {
      // varios pontos (ex.: "13.149.00" digitado na planilha): o ultimo e decimal se tiver 1 ou 2 digitos
      const partes = s.split('.');
      const ult = partes.pop();
      s = ult.length <= 2 ? partes.join('') + '.' + ult : partes.join('') + ult;
    }
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  /**
   * Ciclo de comissao: do dia 20 do mes anterior ao dia 19 do mes.
   * Retorna a competencia (yyyy-mm-01).
   */
  U.competencia = (iso) => {
    const d = U.parseISO(iso);
    if (d.getDate() >= 20) d.setMonth(d.getMonth() + 1, 1);
    else d.setDate(1);
    return U.isoDate(d);
  };
  U.cicloInicio = (comp) => U.addDays(U.addMonths(comp, -1), 19);
  U.cicloFim = (comp) => U.addDays(comp, 18);
  U.fmtCompetencia = (comp) => {
    const [y, m] = comp.split('-').map(Number);
    return `${MESES[m - 1]}/${y}`;
  };
  /** Ultimo dia do mes "aaaa-mm" (ISO). */
  U.fimDoMes = (mes) => U.addDays(U.addMonths(mes + '-01', 1), -1);

  // ---------------- Filtro de periodo (Mes / De / Ate), usado em todas as abas ----------------
  /**
   * Meses (aaaa-mm) para o seletor "Mes": os meses que aparecem nas datas informadas e o mes atual,
   * do mais recente para o mais antigo.
   */
  U.opcoesMeses = (datas) => {
    const meses = new Set([U.today().slice(0, 7)]);
    (datas || []).forEach((d) => d && /^\d{4}-\d{2}/.test(String(d)) && meses.add(String(d).slice(0, 7)));
    return [...meses].sort().reverse().map((k) => ({ value: k, label: U.fmtCompetencia(k + '-01') }));
  };
  /** Campos Mes / De / Ate. `f` precisa ter mes, de e ate. */
  U.camposPeriodo = (f, datas, rotuloData) =>
    `<label>Mês${rotuloData ? ` <small class="mudo">(${U.esc(rotuloData)})</small>` : ''}<select name="mes">${U.options(U.opcoesMeses(datas), f.mes, 'Todos')}</select></label>
     <label>De<input type="date" name="de" value="${U.esc(f.de)}"></label>
     <label>Até<input type="date" name="ate" value="${U.esc(f.ate)}"></label>`;
  /**
   * Le Mes / De / Ate do formulario para `f`. Escolher um mes preenche De/Ate com o mes inteiro;
   * mudar De/Ate a mao desmarca o mes. Retorna true se o periodo mudou.
   */
  U.lerPeriodo = (form, f) => {
    const antes = `${f.mes}|${f.de}|${f.ate}`;
    const mes = form.mes ? form.mes.value : '';
    if (mes !== f.mes) {
      f.mes = mes;
      f.de = mes ? mes + '-01' : '';
      f.ate = mes ? U.fimDoMes(mes) : '';
    } else {
      f.de = form.de ? form.de.value : '';
      f.ate = form.ate ? form.ate.value : '';
      if (f.mes && (f.de !== f.mes + '-01' || f.ate !== U.fimDoMes(f.mes))) f.mes = '';
    }
    if (f.de && f.ate && f.de > f.ate) [f.de, f.ate] = [f.ate, f.de];
    return antes !== `${f.mes}|${f.de}|${f.ate}`;
  };
  /** A data (ISO) esta dentro do periodo De/Ate? Periodo vazio aceita tudo; data vazia so passa sem periodo. */
  U.noPeriodo = (iso, f) => {
    if (!f.de && !f.ate) return true;
    const d = String(iso || '').slice(0, 10);
    if (!d) return false;
    return (!f.de || d >= f.de) && (!f.ate || d <= f.ate);
  };
  /**
   * Periodos prontos do Dashboard e dos Relatorios. `f` = {periodo, mesRef, dia, de, ate}.
   * Retorna [de, ate] em ISO. "dia" = um dia especifico (30/11/2026: saidas de maquinas por dia).
   */
  U.PERIODOS = [
    { value: '12m', label: 'Últimos 12 meses' },
    { value: 'ano', label: 'Ano atual' },
    { value: 'mes', label: 'Mês atual' },
    { value: 'mesant', label: 'Mês anterior' },
    { value: 'mesesp', label: 'Mês específico…' },
    { value: 'dia', label: 'Dia específico…' },
    { value: 'ciclo', label: 'Ciclo de comissão atual (20→19)' },
    { value: 'cicloant', label: 'Ciclo de comissão anterior' },
    { value: 'tudo', label: 'Todo o histórico' },
    { value: 'custom', label: 'Personalizado…' },
  ];
  U.intervaloPeriodo = (f) => {
    const hoje = U.today();
    const mes1 = hoje.slice(0, 8) + '01';
    const ciclo = (n) => {
      const comp = U.addMonths(U.competencia(hoje), n);
      return [U.cicloInicio(comp), U.cicloFim(comp)];
    };
    switch (f.periodo) {
      case 'mesesp': {
        const m = f.mesRef || hoje.slice(0, 7);
        return [m + '-01', U.fimDoMes(m)];
      }
      case 'dia':
        return [f.dia || hoje, f.dia || hoje];
      case 'mes':
        return [mes1, hoje];
      case 'mesant':
        return [U.addMonths(mes1, -1), U.addDays(mes1, -1)];
      case 'ciclo':
        return ciclo(0);
      case 'cicloant':
        return ciclo(-1);
      case 'ano':
        return [hoje.slice(0, 4) + '-01-01', hoje];
      case 'tudo':
        return ['1900-01-01', '9999-12-31'];
      case 'custom':
        return [f.de || '1900-01-01', f.ate || hoje];
      default:
        return [U.addMonths(mes1, -11), hoje];
    }
  };

  /** Texto curto do periodo escolhido (ex.: "Nov/2026" ou "01/11/2026 a 19/11/2026"). */
  U.textoPeriodo = (f) => {
    if (f.mes) return U.fmtCompetencia(f.mes + '-01');
    if (f.de && f.ate) return `${U.fmtDate(f.de)} a ${U.fmtDate(f.ate)}`;
    if (f.de) return `a partir de ${U.fmtDate(f.de)}`;
    if (f.ate) return `até ${U.fmtDate(f.ate)}`;
    return '';
  };

  // ---------------- Texto ----------------
  U.normaliza = (s) =>
    String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '') // acentos separados pelo NFD
      .toUpperCase()
      .replace(/\s+/g, ' ')
      .trim();
  U.digitos = (s) => String(s == null ? '' : s).replace(/\D/g, '');
  /** UF pelo DDD do telefone (tabela da Anatel). Retorna '' se nao reconhecer. */
  const DDD_UF = { SP: [11, 12, 13, 14, 15, 16, 17, 18, 19], RJ: [21, 22, 24], ES: [27, 28], MG: [31, 32, 33, 34, 35, 37, 38], PR: [41, 42, 43, 44, 45, 46], SC: [47, 48, 49], RS: [51, 53, 54, 55], DF: [61], GO: [62, 64], TO: [63], MT: [65, 66], MS: [67], AC: [68], RO: [69], BA: [71, 73, 74, 75, 77], SE: [79], PE: [81, 87], AL: [82], PB: [83], RN: [84], CE: [85, 88], PI: [86, 89], MA: [98, 99], PA: [91, 93, 94], AM: [92, 97], AP: [96], RR: [95] };
  const UF_DE_DDD = {};
  Object.entries(DDD_UF).forEach(([uf, ds]) => ds.forEach((d) => (UF_DE_DDD[d] = uf)));
  U.ufDoDDD = (tel) => {
    let d = U.digitos(tel).replace(/^0+/, '');
    if (d.startsWith('55') && d.length >= 12) d = d.slice(2); // codigo do pais
    return d.length >= 10 ? UF_DE_DDD[Number(d.slice(0, 2))] || '' : '';
  };
  U.DDD_UF = DDD_UF;

  // ---------------- Aleatorio deterministico (dados ficticios) ----------------
  U.rng = (seed) => {
    let a = seed >>> 0;
    const f = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.int = (min, max) => Math.floor(f() * (max - min + 1)) + min;
    f.pick = (arr) => arr[Math.floor(f() * arr.length)];
    f.weighted = (pairs) => {
      const total = pairs.reduce((s, p) => s + p[1], 0);
      let r = f() * total;
      for (const [v, w] of pairs) {
        if ((r -= w) < 0) return v;
      }
      return pairs[pairs.length - 1][0];
    };
    return f;
  };

  // ---------------- DOM ----------------
  U.$ = (sel, root) => (root || document).querySelector(sel);
  U.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  U.toast = (msg, tipo) => {
    const box = U.$('#toasts');
    const el = document.createElement('div');
    el.className = 'toast ' + (tipo || 'ok');
    el.setAttribute('role', 'status');
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.classList.add('saindo'), 3800);
    setTimeout(() => el.remove(), 4300);
  };

  /**
   * Abre um modal. `corpo` = HTML; `acoes` = [{rotulo, classe, onClick(dialog) -> false mantém aberto}].
   */
  U.modal = (titulo, corpo, acoes, opts) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'modal' + (opts && opts.largo ? ' largo' : '');
    dlg.innerHTML = `
      <form method="dialog" class="modal-form" novalidate>
        <header><h2>${U.esc(titulo)}</h2><button type="button" class="btn-icone" data-fechar aria-label="Fechar">✕</button></header>
        <div class="modal-corpo">${corpo}</div>
        <footer></footer>
      </form>`;
    const footer = dlg.querySelector('footer');
    (acoes || [{ rotulo: 'Fechar', classe: 'secundario' }]).forEach((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (a.classe || 'primario');
      b.textContent = a.rotulo;
      b.addEventListener('click', () => {
        const falhou = (e) => U.toast(e.message, 'erro');
        try {
          const r = a.onClick ? a.onClick(dlg) : undefined;
          if (r && typeof r.then === 'function') {
            // acao assincrona (ex.: gerar hash de senha): fecha so se der certo e nao aceita clique duplo
            b.disabled = true;
            r.then(
              (ok) => (ok !== false ? fechar() : (b.disabled = false)),
              (e) => ((b.disabled = false), falhou(e))
            );
          } else if (r !== false) fechar();
        } catch (e) {
          falhou(e);
        }
      });
      footer.appendChild(b);
    });
    const fechar = () => {
      dlg.close();
      dlg.remove();
    };
    dlg.querySelector('[data-fechar]').addEventListener('click', fechar);
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      fechar();
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    if (opts && opts.aoAbrir) opts.aoAbrir(dlg);
    return dlg;
  };

  U.confirmar = (titulo, mensagem, onOk, rotuloOk) =>
    U.modal(titulo, `<p>${mensagem}</p>`, [
      { rotulo: 'Cancelar', classe: 'secundario' },
      { rotulo: rotuloOk || 'Confirmar', classe: 'primario', onClick: onOk },
    ]);

  /** Pede uma justificativa obrigatoria (min. 10 caracteres). */
  U.pedirJustificativa = (titulo, mensagem, onOk, extraHtml) =>
    U.modal(
      titulo,
      `<p>${mensagem}</p>${extraHtml || ''}
       <label class="campo"><span>Justificativa (obrigatória)</span>
       <textarea name="just" rows="3" required minlength="10"></textarea></label>`,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Confirmar',
          onClick: (dlg) => {
            const j = dlg.querySelector('[name=just]').value.trim();
            if (j.length < V.store.MIN_JUSTIFICATIVA) {
              U.toast(`Informe uma justificativa com pelo menos ${V.store.MIN_JUSTIFICATIVA} caracteres.`, 'erro');
              return false;
            }
            return onOk(j, dlg);
          },
        },
      ]
    );

  U.badge = (texto, tom) => `<span class="badge ${tom || ''}">${U.esc(texto)}</span>`;

  /** Baixa um texto ou um Blob (mantendo o tipo do Blob) com o nome informado. */
  U.baixarArquivo = (nome, conteudo, mime) => {
    const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  /**
   * Liga um formulario de filtros: aplica ao mudar um campo e, no campo "busca", 350 ms depois de parar de
   * digitar, devolvendo o cursor ao campo (a tela e redesenhada).
   */
  U.ligarFiltros = (form, aplicar) => {
    form.addEventListener('change', aplicar);
    if (!form.busca) return;
    let espera;
    form.busca.addEventListener('input', () => {
      clearTimeout(espera);
      espera = setTimeout(() => {
        aplicar();
        const busca = U.$(`#${form.id} [name=busca]`);
        busca.focus();
        busca.setSelectionRange(busca.value.length, busca.value.length);
      }, 350);
    });
  };

  /** Linhas de tabela que abrem algo com clique ou Enter. */
  U.linhasClicaveis = (seletor, abrir) =>
    U.$$(seletor).forEach((tr) => {
      tr.addEventListener('click', () => abrir(tr));
      tr.addEventListener('keydown', (e) => e.key === 'Enter' && abrir(tr));
    });
  U.options = (lista, valorSel, rotuloVazio) =>
    (rotuloVazio != null ? `<option value="">${U.esc(rotuloVazio)}</option>` : '') +
    lista
      .map((o) => `<option value="${U.esc(o.value)}"${String(o.value) === String(valorSel) ? ' selected' : ''}>${U.esc(o.label)}</option>`)
      .join('');
})(window.VDM);
