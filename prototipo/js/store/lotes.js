/*
 * Rastreio por Invoice/lote: de qual entrada no CD saiu cada maquina.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { porId } = N;

  // --------------------------------------------------------------------------
  // RASTREIO POR INVOICE / LOTE (30/11/2026): de qual Invoice (processo) saiu cada maquina
  // --------------------------------------------------------------------------
  /*
   * Cada entrada no CD forma um LOTE: chegada de Invoice, entrada manual, saldo inicial ou ajuste positivo.
   * As saidas (faturamento, ajuste negativo) consomem os lotes: o lote escolhido no faturamento e, sem
   * escolha, o mais antigo primeiro (FIFO). A alocacao fica gravada na movimentacao (`lotes`), entao
   * o historico nao muda depois. Devolucao (cancelamento de faturamento) volta ao lote de origem.
   * Faturamentos da carga historica nao movimentam estoque e por isso nao tem lote.
   */
  const ENTRADAS_LOTE = ['RECEBIMENTO_INVOICE', 'ENTRADA_MANUAL', 'SALDO_INICIAL', 'AJUSTE_INVENTARIO', 'ENTRADA_CANCELAMENTO'];
  const SAIDAS_LOTE = ['SAIDA_FATURAMENTO', 'AJUSTE_INVENTARIO'];
  const ROTULO_LOTE = { ENTRADA_MANUAL: 'Entrada manual', SALDO_INICIAL: 'Saldo inicial', AJUSTE_INVENTARIO: 'Ajuste de inventário', ENTRADA_CANCELAMENTO: 'Devolução' };
  /** Invoice de uma chegada ao CD (bases antigas: pela chave REC:<recebimento>:<item>). */
  const invoiceDaChegada = (mv) => {
    if (mv.invoiceId) return porId('invoices', mv.invoiceId);
    const recId = Number(String(mv.chave).split(':')[1]);
    return N.S.invoices.find((i) => i.recebimentos.some((r) => r.id === recId));
  };
  const novoLote = (mv) => {
    const l = { id: mv.id, modeloId: mv.modeloId, data: mv.data, tipo: mv.tipo, invoiceId: null, processo: '', identificacao: '', entrada: mv.disp, saida: 0, devolvido: 0, saldo: mv.disp };
    const inv = mv.tipo === 'RECEBIMENTO_INVOICE' ? invoiceDaChegada(mv) : null;
    if (inv) Object.assign(l, { invoiceId: inv.id, processo: inv.processo || '', identificacao: inv.identificacao });
    l.rotulo = inv ? `Invoice ${inv.identificacao}${inv.processo ? ' · ' + inv.processo : ''}` : `${ROTULO_LOTE[mv.tipo] || mv.tipo} de ${U.fmtDate(mv.data)}`;
    return l;
  };
  /** Distribui `q` unidades pelos lotes com saldo (o preferido primeiro, depois o mais antigo). Sem lote: {lote: null}. */
  const alocar = (lotes, q, preferido) => {
    const ordem = preferido ? lotes.filter((l) => l.id === preferido).concat(lotes.filter((l) => l.id !== preferido)) : lotes;
    const r = [];
    let resta = q;
    ordem.forEach((l) => {
      if (resta <= 0 || l.saldo <= 0) return;
      const x = Math.min(l.saldo, resta);
      r.push({ lote: l.id, qtd: x });
      resta -= x;
    });
    if (resta > 0) r.push({ lote: null, qtd: resta });
    return r;
  };
  let cacheRastreio = null;
  /** Reconstroi os lotes e as saidas a partir do razao de movimentacoes. */
  ST.rastreio = () => {
    if (cacheRastreio && cacheRastreio.geracao === N.geracao && cacheRastreio.n === N.S.movimentos.length) return cacheRastreio;
    const lotes = {};
    const porModelo = {};
    const saidas = [];
    N.S.movimentos
      .slice()
      .sort((a, b) => a.id - b.id)
      .forEach((mv) => {
        if (mv.disp > 0 && ENTRADAS_LOTE.includes(mv.tipo)) {
          // devolucao volta ao lote de onde a maquina saiu; o que nao tiver lote de origem vira um lote novo
          let resto = mv.disp;
          if (mv.tipo === 'ENTRADA_CANCELAMENTO') {
            (mv.lotes || []).forEach((x) => {
              const l = lotes[x.lote];
              if (!l) return;
              l.devolvido += x.qtd;
              l.saldo += x.qtd;
              resto -= x.qtd;
            });
          }
          if (resto <= 0) return;
          const l = novoLote(mv);
          l.entrada = l.saldo = resto;
          lotes[l.id] = l;
          (porModelo[mv.modeloId] = porModelo[mv.modeloId] || []).push(l);
        } else if (mv.disp < 0 && SAIDAS_LOTE.includes(mv.tipo)) {
          const aloc = mv.lotes && mv.lotes.length ? mv.lotes : alocar(porModelo[mv.modeloId] || [], -mv.disp);
          aloc.forEach((x) => {
            const l = lotes[x.lote];
            if (l) {
              l.saida += x.qtd;
              l.saldo -= x.qtd;
            }
            saidas.push({ mov: mv, lote: x.lote, qtd: x.qtd });
          });
        }
      });
    cacheRastreio = { geracao: N.geracao, n: N.S.movimentos.length, lotes, porModelo, saidas };
    return cacheRastreio;
  };
  /** Lotes de um modelo que ainda tem maquinas no CD (do mais antigo para o mais novo). */
  ST.lotesNoCD = (modeloId) => (ST.rastreio().porModelo[Number(modeloId)] || []).filter((l) => l.saldo > 0);
  ST.lote = (id) => ST.rastreio().lotes[id] || null;
  ST.rotuloLote = (id) => (id ? (ST.lote(id) || {}).rotulo || 'Lote #' + id : 'Sem lote de origem');
  /** Faturamento e item de uma saida (chave FAT:<faturamento>:<item do pedido>). */
  const saidaFaturamento = (mv) => {
    const [tipo, fatId, itemId] = String(mv.chave).split(':');
    if (tipo !== 'FAT') return null;
    const fat = porId('faturamentos', fatId);
    return fat ? { fat, itemId: Number(itemId), pedido: ST.pedido(fat.pedidoId) } : null;
  };
  /** De onde sairam as maquinas de um item faturado: [{lote, rotulo, qtd}]. */
  ST.origemFaturamentoItem = (fatId, itemId) =>
    ST.rastreio()
      .saidas.filter((s) => s.mov.chave === `FAT:${fatId}:${itemId}`)
      .map((s) => ({ lote: s.lote, rotulo: ST.rotuloLote(s.lote), qtd: s.qtd }));
  /** Todas as saidas do CD com a origem: [{data, modeloId, qtd, lote, rotulo, invoiceId, fat, pedido, tipo}]. */
  ST.saidasComOrigem = () =>
    ST.rastreio().saidas.map((s) => {
      const l = s.lote ? ST.lote(s.lote) : null;
      const f = saidaFaturamento(s.mov);
      return { data: s.mov.data, modeloId: s.mov.modeloId, qtd: s.qtd, lote: s.lote, rotulo: ST.rotuloLote(s.lote), invoiceId: l ? l.invoiceId : null, fat: f ? f.fat : null, pedido: f ? f.pedido : null, tipo: s.mov.tipo, mov: s.mov };
    });
  /** Devolve ao lote de origem as maquinas de um item faturado que foi cancelado (as ultimas que sairam primeiro). */
  const lotesDaDevolucao = (fatId, fi, q) => {
    const resta = {};
    ST.origemFaturamentoItem(fatId, fi.itemId).forEach((o) => o.lote && (resta[o.lote] = (resta[o.lote] || 0) + o.qtd));
    N.S.movimentos
      .filter((mv) => mv.tipo === 'ENTRADA_CANCELAMENTO' && String(mv.chave).endsWith(':' + fi.id) && mv.lotes)
      .forEach((mv) => mv.lotes.forEach((x) => (resta[x.lote] = (resta[x.lote] || 0) - x.qtd)));
    const r = [];
    let falta = q;
    Object.keys(resta)
      .map(Number)
      .sort((a, b) => b - a)
      .forEach((lote) => {
        if (falta <= 0 || resta[lote] <= 0) return;
        const x = Math.min(resta[lote], falta);
        r.push({ lote, qtd: x });
        falta -= x;
      });
    return r;
  };

  Object.assign(N, { alocar, lotesDaDevolucao });
})(window.VDM);
