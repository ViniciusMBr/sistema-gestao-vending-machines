/*
 * Comissoes: regras A, B e S, ciclo 20->19, estornos, ajustes, pagamento e fechamento.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const N = ST.interno;
  const { tx, hoje, agora, novoId, auditar, porId, exigir, uid } = N;

  // --------------------------------------------------------------------------
  // COMISSOES
  // --------------------------------------------------------------------------
  /**
   * Regra A: venda propria ou Lead Meta -> 1% para o vendedor interno.
   * Regra B: indicacao de vendedor externo -> 5% para o externo + R$ 50/maquina para o interno.
   * Indicacao sem vendedor externo informado e tratada como venda do interno (Regra A) - decisao de 19/11/2026.
   * ("Demais origens" / Regra C foi retirada em 19/11/2026.)
   */
  /**
   * Decisoes de 26/11/2026:
   *  - Nexa (interna ou externa) NUNCA recebe comissao (vendedor com `semComissao`);
   *  - origem Nexa ou Nexa como vendedora EXTERNA -> 'SEM' (ninguem recebe);
   *  - Regra S (socio): Gustavo como externo (vendedor com `socio`) -> 1% para ele; o interno e sempre a Nexa (0);
   *  - Nexa como interna com outro externo -> Regra B, mas so o externo recebe (5%);
   *  - Regra A com a Nexa como interna -> 'SEM'.
   */
  const semComissao = (id) => !!(id && (ST.vendedor(id) || {}).semComissao);
  ST.vendedorSemComissao = semComissao;
  ST.ehSocio = (id) => !!(id && (ST.vendedor(id) || {}).socio);
  /**
   * Decisao de 09/12/2026: a venda de alguns vendedores externos (Gustavo, Jordana, Regina e Caio) leva SEMPRE
   * a Nexa como vendedora interna (campo travado, validado no store).
   */
  ST.exigeInternoNexa = (id) => {
    const v = id ? ST.vendedor(id) : null;
    return !!(v && (v.socio || v.internoNexa));
  };
  /**
   * Decisao de 10/12/2026 (substitui a Regra S de 26/11): o socio (Gustavo) recebe 1% do valor faturado de TODA venda,
   * somado as demais comissoes e inclusive nas vendas sem comissao (origem Nexa, Regina, Caio...). Unica excecao:
   * a venda em que ele e o vendedor externo (a interna e sempre a Nexa) -> ninguem recebe.
   */
  ST.vendaDoSocio = (p) => !!(p.origem === 'INDICACAO_EXTERNA' && p.vendedorExternoId && ST.ehSocio(Number(p.vendedorExternoId)));
  ST.sociosComissionados = () => N.S.vendedores.filter((v) => v.socio && v.ativo);
  ST.rotuloPapel = (papel) => ({ INTERNO: 'Interno', EXTERNO: 'Externo', SOCIO: 'Sócio' }[papel] || papel);
  ST.regraDoPedido = (p) => {
    if (p.origem === 'NEXA') return 'SEM';
    const ext = p.origem === 'INDICACAO_EXTERNA' && p.vendedorExternoId ? Number(p.vendedorExternoId) : null;
    if (ext && semComissao(ext)) return 'SEM';
    if (ext && ST.ehSocio(ext)) return 'SEM';
    if (ext) return 'B';
    return semComissao(p.vendedorInternoId) ? 'SEM' : 'A';
  };
  /** Vendedor interno que acompanha obrigatoriamente o socio (Gustavo): a Nexa interna. */
  ST.internoDoSocio = () => N.S.vendedores.find((v) => v.categoria === 'INTERNO' && v.semComissao && v.ativo);
  ST.descricaoRegra = (c) =>
    c.tipo === 'PERCENTUAL' ? `Regra ${c.regra} – ${U.pct(c.paramValor)} do faturado` : `Regra ${c.regra} – ${U.brl(c.paramValor)} por máquina`;
  ST.valorFinal = (c) => (c.valorAjustado != null ? c.valorAjustado : c.valorCalculado);

  const ciclo = (comp) => {
    let c = N.S.ciclos.find((x) => x.comp === comp);
    if (!c) {
      c = { id: novoId('ciclo'), comp, inicio: U.cicloInicio(comp), fim: U.cicloFim(comp), status: 'ABERTO', extratos: [] };
      N.S.ciclos.push(c);
      N.S.ciclos.sort((a, b) => a.comp.localeCompare(b.comp));
    }
    return c;
  };
  ST.ciclo = ciclo;
  /** Ciclo aberto que recebe lancamentos de uma data (pula ciclos ja fechados). */
  const cicloAbertoPara = (data) => {
    let comp = U.competencia(data);
    let c = ciclo(comp);
    while (c.status !== 'ABERTO') {
      comp = U.addMonths(comp, 1);
      c = ciclo(comp);
    }
    return c;
  };
  ST.cicloAbertoPara = cicloAbertoPara;
  ST.cicloPorId = (id) => porId('ciclos', id);

  /** Maquinas geram comissao; pecas e servicos marcados no cadastro nao. */
  const modeloGeraComissao = (item) => (ST.modelo(item.modeloId) || {}).geraComissao !== false;
  /** Quem recebe e quanto, sobre uma base (quantidade e valor): [{vendedorId, papel, tipo, paramValor, valor}]. */
  const partesDaComissao = (p, regra, baseQtd, baseValor) => {
    const calc = (pr) => U.round2((pr.tipo === 'PERCENTUAL' ? baseValor : baseQtd) * pr.valor);
    const partes = N.S.params
      .filter((pr) => pr.regra === regra && pr.papel !== 'SOCIO')
      .map((pr) => {
        const vendedorId = pr.papel === 'INTERNO' ? p.vendedorInternoId : p.vendedorExternoId;
        if (!vendedorId || semComissao(vendedorId)) return null; // Nexa nao recebe comissao
        return { vendedorId, papel: pr.papel, regra, tipo: pr.tipo, paramValor: pr.valor, valor: calc(pr) };
      })
      .filter(Boolean);
    // 10/12/2026: participacao do socio (1%) em toda venda, menos na venda dele mesmo como externo
    if (!ST.vendaDoSocio(p)) {
      N.S.params
        .filter((pr) => pr.regra === 'S' && pr.papel === 'SOCIO')
        .forEach((pr) => ST.sociosComissionados().forEach((v) => partes.push({ vendedorId: v.id, papel: 'SOCIO', regra: 'S', tipo: pr.tipo, paramValor: pr.valor, valor: calc(pr) })));
    }
    return partes.filter((x) => x.valor > 0); // pedido de valor zero (ex.: comodato) nao gera comissao de R$ 0,00
  };

  const gerarComissoes = (fat, p) => {
    const regra = ST.regraDoPedido(p);
    const itensCom = fat.itens.filter(modeloGeraComissao);
    const baseQtd = itensCom.reduce((s, i) => s + i.quantidade, 0);
    const baseValor = U.round2(itensCom.reduce((s, i) => s + i.valor, 0));
    if (!baseQtd) return;
    const cic = cicloAbertoPara(fat.data);
    partesDaComissao(p, regra, baseQtd, baseValor).forEach(({ vendedorId, papel, regra, tipo, paramValor, valor }) => {
      if (N.S.comissoes.some((c) => c.faturamentoId === fat.id && c.vendedorId === vendedorId && c.papel === papel)) return; // idempotente
      const c = {
        id: novoId('comissao'),
        faturamentoId: fat.id,
        pedidoId: p.id,
        clienteId: p.clienteId,
        vendedorId,
        papel,
        cicloId: cic.id,
        origem: p.origem,
        regra,
        tipo,
        paramValor,
        baseQtd,
        baseValor,
        valorCalculado: valor,
        valorAjustado: null,
        status: 'CALCULADA',
        dataFaturamento: fat.data,
        criadoEm: agora(),
      };
      N.S.comissoes.push(c);
      auditar('Comissões', 'comissao', c.id, 'CALCULAR', { depois: `${ST.nomeVendedor(vendedorId)} ${U.brl(valor)} (${ST.descricaoRegra(c)})` });
    });
  };
  const estornarComissoes = (fat, canc) => {
    const comissionaveis = canc.itens.filter(modeloGeraComissao);
    const qtdCanc = comissionaveis.reduce((s, i) => s + i.quantidade, 0);
    const valCanc = comissionaveis.reduce((s, i) => s + i.valor, 0);
    N.S.comissoes
      .filter((c) => c.faturamentoId === fat.id)
      .forEach((c) => {
        if (N.S.estornos.some((e) => e.comissaoId === c.id && e.cancelamentoId === canc.id)) return; // sem duplicidade
        const bruto = c.tipo === 'PERCENTUAL' ? c.paramValor * valCanc : c.paramValor * qtdCanc;
        const escala = c.valorCalculado > 0 ? ST.valorFinal(c) / c.valorCalculado : 0;
        const valor = Math.min(U.round2(bruto * escala), ST.valorFinal(c));
        if (valor <= 0) return;
        const cic = ST.cicloPorId(c.cicloId);
        if (c.status !== 'PAGA' && cic.status === 'ABERTO') {
          // Ainda nao paga e ciclo aberto: reduz a propria comissao (ajuste automatico).
          const anterior = ST.valorFinal(c);
          c.valorAjustado = U.round2(anterior - valor);
          N.S.ajustes.push({ id: novoId('ajuste'), comissaoId: c.id, anterior, novo: c.valorAjustado, justificativa: `Estorno automático: ${canc.motivo}`, automatico: true, usuarioId: uid(), em: agora() });
          auditar('Comissões', 'comissao', c.id, 'ESTORNAR', { campo: 'valor', antes: U.brl(anterior), depois: U.brl(c.valorAjustado), justificativa: canc.motivo });
        } else {
          const destino = cicloAbertoPara(canc.data);
          const e = { id: novoId('estorno'), comissaoId: c.id, cancelamentoId: canc.id, vendedorId: c.vendedorId, valor, motivo: canc.motivo, cicloId: destino.id, em: agora() };
          N.S.estornos.push(e);
          auditar('Comissões', 'estorno', e.id, 'ESTORNAR', { depois: `${ST.nomeVendedor(c.vendedorId)} −${U.brl(valor)} a descontar a partir de ${U.fmtCompetencia(destino.comp)}`, justificativa: canc.motivo });
        }
      });
  };

  ST.compensadoDoEstorno = (estId) => N.S.compensacoes.filter((x) => x.estornoId === estId).reduce((s, x) => s + x.valor, 0);
  ST.saldoNegativoVendedor = (vendedorId) =>
    U.round2(N.S.estornos.filter((e) => e.vendedorId === vendedorId).reduce((s, e) => s + e.valor - ST.compensadoDoEstorno(e.id), 0));

  /**
   * Registro do pagamento da comissao (30/11/2026: sem as etapas Aprovar/Liberar). O pagamento e feito
   * pelo Financeiro fora do sistema; aqui so se registra a data. Comissao pendente ou ja paga nao muda.
   */
  ST.registrarPagamentoComissoes = (ids, dataPagamento) =>
    tx(() => {
      exigir('comissao.marcar_paga');
      if (dataPagamento && !U.dataIsoValida(dataPagamento)) throw new Error('Data do pagamento inválida.');
      let n = 0;
      ids.forEach((id) => {
        const c = porId('comissoes', id);
        if (!c || !ST.comissaoPagavel(c)) return;
        const antes = c.status;
        Object.assign(c, { status: 'PAGA', dataPagamento: dataPagamento || hoje(), pagoPor: uid(), pagoEm: agora() });
        auditar('Comissões', 'comissao', c.id, 'MARCAR_PAGA', { campo: 'status', antes, depois: `PAGA em ${U.fmtDate(c.dataPagamento)}` });
        n++;
      });
      if (!n) throw new Error('Nenhuma comissão selecionada está a pagar (comissões pagas ou pendentes não mudam).');
      return n;
    });
  /** Totais de comissao de uma lista: calculado, final, pago e a pagar (pendentes contam como a pagar). */
  ST.totaisComissao = (lista) => {
    const t = { calculado: 0, final: 0, pago: 0, aPagar: 0 };
    lista.forEach((c) => {
      t.calculado += c.valorCalculado;
      t.final += ST.valorFinal(c);
      if (c.status === 'PAGA') t.pago += ST.valorFinal(c);
      else t.aPagar += ST.valorFinal(c);
    });
    Object.keys(t).forEach((k) => (t[k] = U.round2(t[k])));
    return t;
  };
  /**
   * Comissao que o pedido ainda vai gerar sobre o que falta faturar (previsao pela regra atual do pedido):
   * [{vendedorId, papel, valor}]. Nao e lancamento: a comissao so nasce no faturamento.
   */
  ST.comissaoPrevistaPedido = (p) => {
    if (p.status === 'CANCELADO') return [];
    const its = p.itens.filter(modeloGeraComissao);
    const qtd = its.reduce((s, i) => s + Math.max(0, N.pendenteItem(i)), 0);
    const valor = its.reduce((s, i) => s + i.valorUnitario * Math.max(0, N.pendenteItem(i)), 0);
    if (!qtd) return [];
    return partesDaComissao(p, ST.regraDoPedido(p), qtd, valor).map((x) => ({ vendedorId: x.vendedorId, papel: x.papel, valor: x.valor }));
  };
  /**
   * Comissao de REFERENCIA (09/12/2026): pedido faturado pela carga historica nao gera lancamento (as comissoes
   * antigas foram pagas fora do sistema), mas o valor que a regra atual daria sobre o faturado liquido aparece
   * na tela. Nao e lancamento e nao entra em "falta pagar": [{vendedorId, papel, valor}].
   */
  ST.comissaoReferenciaPedido = (p) => {
    if (p.status === 'CANCELADO') return [];
    const soma = {};
    N.S.faturamentos
      .filter((f) => f.pedidoId === p.id && f.legado && f.status !== 'CANCELADO' && !N.S.comissoes.some((c) => c.faturamentoId === f.id))
      .forEach((f) => {
        const its = f.itens.filter(modeloGeraComissao);
        const qtd = its.reduce((s, i) => s + i.quantidade - i.qtdCancelada, 0);
        const valor = its.reduce((s, i) => s + i.valor - i.valorCancelado, 0);
        if (qtd <= 0) return;
        partesDaComissao(p, ST.regraDoPedido(p), qtd, U.round2(valor)).forEach((x) => {
          const k = x.vendedorId + ':' + x.papel;
          soma[k] = soma[k] || { vendedorId: x.vendedorId, papel: x.papel, valor: 0 };
          soma[k].valor = U.round2(soma[k].valor + x.valor);
        });
      });
    return Object.values(soma);
  };
  /** Sigilo das comissoes: quem nao ve todas so enxerga a parte do proprio vendedor. */
  ST.parteVisivel = (lista) => {
    if (ST.pode('comissao.ler_todas')) return lista;
    const u = ST.usuarioAtual();
    return u && u.vendedorId ? lista.filter((x) => x.vendedorId === u.vendedorId) : [];
  };

  /**
   * Status Pendente (26/11/2026): coloca em espera qualquer comissao ainda nao paga, com justificativa.
   * Enquanto pendente nao pode ser ajustada nem paga. Ao retirar, volta ao status anterior.
   */
  ST.marcarPendente = (ids, justificativa) =>
    tx(() => {
      exigir('comissao.marcar_paga');
      const just = N.exigirTexto(justificativa, 'Informe o motivo da pendência (mín. 10 caracteres).');
      let n = 0;
      ids.forEach((id) => {
        const c = porId('comissoes', id);
        if (!c || ['PAGA', 'PENDENTE'].includes(c.status)) return;
        c.statusAntesPendente = c.status;
        c.status = 'PENDENTE';
        c.pendenteMotivo = just;
        c.pendentePor = uid();
        c.pendenteEm = agora();
        auditar('Comissões', 'comissao', c.id, 'MARCAR_PENDENTE', { campo: 'status', antes: c.statusAntesPendente, depois: 'PENDENTE', justificativa: just });
        n++;
      });
      if (!n) throw new Error('Nenhuma comissão selecionada pode ficar pendente (comissões pagas ou já pendentes não mudam).');
      return n;
    });
  ST.retirarPendente = (ids, justificativa) =>
    tx(() => {
      exigir('comissao.marcar_paga');
      const just = N.exigirTexto(justificativa, 'Informe como a pendência foi resolvida (mín. 10 caracteres).');
      let n = 0;
      ids.forEach((id) => {
        const c = porId('comissoes', id);
        if (!c || c.status !== 'PENDENTE') return;
        const volta = c.statusAntesPendente || 'CALCULADA';
        c.status = volta;
        auditar('Comissões', 'comissao', c.id, 'RETIRAR_PENDENTE', { campo: 'status', antes: 'PENDENTE', depois: volta, justificativa: just });
        c.pendenteResolvido = { motivo: c.pendenteMotivo, solucao: just, por: uid(), em: agora() };
        delete c.statusAntesPendente;
        delete c.pendenteMotivo;
        n++;
      });
      if (!n) throw new Error('Nenhuma comissão selecionada está pendente.');
      return n;
    });

  ST.ajustarComissao = (id, novoValor, justificativa) =>
    tx(() => {
      exigir('comissao.ajustar');
      const c = porId('comissoes', id);
      if (!c) throw new Error('Comissão não encontrada.');
      if (!ST.comissaoPagavel(c)) throw new Error('Só é possível ajustar comissão a pagar (paga ou pendente não pode ser ajustada).');
      if (ST.cicloPorId(c.cicloId).status !== 'ABERTO') throw new Error('Ciclo fechado: ajuste exige reabertura autorizada.');
      justificativa = N.exigirTexto(justificativa, 'Justificativa obrigatória.');
      const v = U.round2(Number(novoValor));
      // campo vazio viraria zero e apagaria a comissao sem ninguem ter digitado zero
      if (String(novoValor == null ? '' : novoValor).trim() === '' || !(v >= 0)) throw new Error('Valor inválido.');
      const anterior = ST.valorFinal(c);
      if (v === anterior) throw new Error('O novo valor é igual ao atual.');
      c.valorAjustado = v;
      const antesStatus = c.status;
      c.status = 'AJUSTADA';
      N.S.ajustes.push({ id: novoId('ajuste'), comissaoId: c.id, anterior, novo: v, justificativa, automatico: false, usuarioId: uid(), em: agora() });
      auditar('Comissões', 'comissao', c.id, 'AJUSTAR_COMISSAO', { campo: 'valor', antes: U.brl(anterior), depois: U.brl(v), justificativa });
      if (antesStatus !== 'AJUSTADA') auditar('Comissões', 'comissao', c.id, 'ALTERAR_STATUS', { campo: 'status', antes: antesStatus, depois: 'AJUSTADA' });
    });

  /**
   * Ajuste em lote: percentual ('pct') ou valor fixo ('valor') sobre cada comissao a pagar de ciclo aberto
   * (as demais sao ignoradas). Cada uma recebe o proprio registro de ajuste. Tudo ou nada.
   */
  ST.ajustarComissoesEmLote = (ids, tipo, ajuste, justificativa) =>
    tx(() => {
      exigir('comissao.ajustar');
      const v = Number(ajuste);
      if (!v) throw new Error('Informe o valor do ajuste.');
      let n = 0;
      ids.forEach((id) => {
        const c = porId('comissoes', id);
        if (!c || !ST.comissaoPagavel(c) || ST.cicloPorId(c.cicloId).status !== 'ABERTO') return;
        const atual = ST.valorFinal(c);
        ST.ajustarComissao(id, Math.max(0, tipo === 'pct' ? atual * (1 + v / 100) : atual + v), justificativa);
        n++;
      });
      if (!n) throw new Error('Nenhuma comissão selecionada pode ser ajustada (somente a pagar, em ciclo aberto).');
      return n;
    });

  /** Fecha o ciclo: consolida por vendedor e compensa estornos pendentes (FIFO). */
  const fecharCicloInterno = (cicloId) => {
    const cic = ST.cicloPorId(cicloId);
    if (cic.status !== 'ABERTO') throw new Error('Ciclo já fechado.');
    const anteriorAberto = N.S.ciclos.find((c) => c.comp < cic.comp && c.status === 'ABERTO' && N.S.comissoes.some((x) => x.cicloId === c.id));
    if (anteriorAberto) throw new Error(`Feche antes o ciclo ${U.fmtCompetencia(anteriorAberto.comp)}.`);
    const vendedores = new Set(N.S.comissoes.filter((c) => c.cicloId === cic.id).map((c) => c.vendedorId));
    N.S.estornos.forEach((e) => {
      if (ST.cicloPorId(e.cicloId).comp <= cic.comp && e.valor - ST.compensadoDoEstorno(e.id) > 0) vendedores.add(e.vendedorId);
    });
    cic.extratos = [];
    vendedores.forEach((vid) => {
      const total = U.round2(N.S.comissoes.filter((c) => c.cicloId === cic.id && c.vendedorId === vid).reduce((s, c) => s + ST.valorFinal(c), 0));
      let credito = total;
      let compensado = 0;
      N.S.estornos
        .filter((e) => e.vendedorId === vid && ST.cicloPorId(e.cicloId).comp <= cic.comp)
        .sort((a, b) => a.id - b.id)
        .forEach((e) => {
          const pend = U.round2(e.valor - ST.compensadoDoEstorno(e.id));
          if (pend <= 0 || credito <= 0) return;
          if (N.S.compensacoes.some((x) => x.estornoId === e.id && x.cicloId === cic.id)) return; // sem desconto duplicado
          const v = U.round2(Math.min(pend, credito));
          N.S.compensacoes.push({ id: novoId('compensacao'), estornoId: e.id, cicloId: cic.id, valor: v });
          auditar('Comissões', 'estorno', e.id, 'COMPENSAR', { depois: `${ST.nomeVendedor(vid)} −${U.brl(v)} em ${U.fmtCompetencia(cic.comp)}` });
          credito = U.round2(credito - v);
          compensado = U.round2(compensado + v);
        });
      cic.extratos.push({ vendedorId: vid, total, compensado, liquido: credito, saldoTransportado: ST.saldoNegativoVendedor(vid) });
    });
    cic.status = 'FECHADO';
    cic.fechadoEm = agora();
    cic.fechadoPor = uid();
    ciclo(U.addMonths(cic.comp, 1));
    auditar('Comissões', 'ciclo', cic.id, 'FECHAR_CICLO', { depois: U.fmtCompetencia(cic.comp) });
  };
  ST.fecharCicloInterno = fecharCicloInterno;
  ST.fecharCiclo = (cicloId) =>
    tx(() => {
      exigir('comissao.fechar_ciclo');
      fecharCicloInterno(cicloId);
    });

  Object.assign(N, { gerarComissoes, estornarComissoes });
})(window.VDM);
