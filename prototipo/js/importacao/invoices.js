/* Importacao de Invoices / processos (alimentam o ESTOQUE FUTURO): analise (dry-run) e gravacao. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const importacaoInterno = (V.importacaoInterno = V.importacaoInterno || {});
  const { achaCabecalho, CAB_INVOICE, getter, modeloDe, sessao } = importacaoInterno;

  // ------------------------------------------------------------------ ANALISE: INVOICES
  const analisarInvoice = (linhas) => {
    const cab = achaCabecalho(linhas, ['Modelo', 'Quantidade']);
    if (!cab) throw new Error('Cabeçalho não encontrado. A planilha precisa das colunas: ' + CAB_INVOICE.join(', ') + '.');
    const g = getter(cab);
    const regs = [];
    const grupos = {};
    for (let i = cab.linha + 1; i < linhas.length; i++) {
      const l = linhas[i];
      if (!l || !l.some((c) => String(c || '').trim())) continue;
      const r = { linha: i + 1, processo: g(l, 'Processo'), invoice: g(l, 'Invoice') || g(l, 'Identificação da Invoice'), modeloTxt: g(l, 'Modelo'), qtdTxt: g(l, 'Quantidade'), emissao: U.parseDataFlex(g(l, 'Data de emissão')), previsao: U.parseDataFlex(g(l, 'Previsão de chegada')), obs: g(l, 'Observações'), status: 'OK', msg: [] };
      const q = Number(String(r.qtdTxt).replace(',', '.'));
      r.qtd = q;
      if (!r.invoice) {
        r.status = 'PENDENTE';
        r.msg.push('Identificação da Invoice vazia');
      }
      if (!Number.isInteger(q) || q <= 0) {
        r.status = 'PENDENTE';
        r.msg.push(`Quantidade inválida (“${r.qtdTxt}”)`);
      }
      const m = modeloDe(r.modeloTxt);
      if (!m) {
        r.status = 'PENDENTE';
        r.modeloDesconhecido = true;
        if (U.normaliza(r.modeloTxt)) r.msg.push(`Modelo “${r.modeloTxt}” não cadastrado: associe a um modelo`);
        else {
          r.modeloDesconhecido = false;
          r.msg.push('Modelo vazio');
        }
      } else {
        r.modeloId = m.id;
        if (U.normaliza(m.codigo) !== U.normaliza(r.modeloTxt)) r.msg.push(`“${r.modeloTxt}” reconhecido como ${m.codigo}`);
      }
      const existe = S().invoices.find((x) => U.normaliza(x.identificacao) === U.normaliza(r.invoice) && U.normaliza(x.processo) === U.normaliza(r.processo));
      if (existe) {
        r.status = 'IGNORADA';
        r.msg = ['Invoice já cadastrada no sistema (evita entrada duplicada no estoque futuro)'];
      }
      const chave = U.normaliza(r.processo) + '|' + U.normaliza(r.invoice);
      (grupos[chave] = grupos[chave] || []).push(r);
      r.grupo = chave;
      regs.push(r);
    }
    // grupo com pendencia nao entra (a Invoice e importada inteira ou nao e importada)
    Object.values(grupos).forEach((rs) => {
      const pend = rs.some((r) => r.status === 'PENDENTE');
      rs.forEach((r) => {
        if (pend && r.status === 'OK') {
          r.status = 'BLOQUEADA';
          r.msg.push('Aguardando correção de outra linha da mesma Invoice');
        }
      });
      const vistos = {};
      rs.filter((r) => r.status === 'OK').forEach((r) => {
        if (vistos[r.modeloId]) {
          r.msg.push('Modelo repetido nesta Invoice: quantidades serão somadas');
        }
        vistos[r.modeloId] = true;
      });
    });
    const ok = regs.filter((r) => r.status === 'OK');
    const porModelo = {};
    ok.forEach((r) => (porModelo[r.modeloId] = (porModelo[r.modeloId] || 0) + r.qtd));
    const invoices = new Set(ok.map((r) => r.grupo));
    return {
      tipo: 'INVOICE',
      regs,
      resumo: [
        ['Invoices a criar', invoices.size],
        ['Máquinas para o estoque futuro', ok.reduce((s, r) => s + r.qtd, 0)],
        ['Linhas pendentes', regs.filter((r) => r.status === 'PENDENTE' || r.status === 'BLOQUEADA').length],
        ['Linhas ignoradas', regs.filter((r) => r.status === 'IGNORADA').length],
      ],
      impacto: Object.entries(porModelo).map(([mid, q]) => {
        const s = ST.saldoModelo(Number(mid));
        return { modelo: ST.codigoModelo(mid), antes: s.fut, depois: s.fut + q, q };
      }),
    };
  };

  const aplicarInvoice = (an) => {
    const grupos = {};
    an.regs.filter((r) => r.status === 'OK').forEach((r) => (grupos[r.grupo] = grupos[r.grupo] || []).push(r));
    let n = 0;
    Object.values(grupos).forEach((rs) => {
      const itens = {};
      rs.forEach((r) => (itens[r.modeloId] = (itens[r.modeloId] || 0) + r.qtd));
      ST.criarInvoice({
        processo: rs[0].processo,
        identificacao: rs[0].invoice,
        dataEmissao: rs.find((r) => r.emissao) ? rs.find((r) => r.emissao).emissao : '',
        previsao: rs.find((r) => r.previsao) ? rs.find((r) => r.previsao).previsao : '',
        obs: rs.map((r) => r.obs).filter(Boolean).join(' · '),
        origemImportacao: sessao.arquivo,
        itens: Object.entries(itens).map(([modeloId, prevista]) => ({ modeloId: Number(modeloId), prevista })),
      });
      n++;
    });
    return `${n} Invoice(s) criada(s); quantidades lançadas no estoque futuro.`;
  };

  Object.assign(importacaoInterno, { analisarInvoice, aplicarInvoice });
})(window.VDM);
