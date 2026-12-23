/* Importacao da planilha de vendas: pedidos, faturamentos historicos e reservas. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const importacaoInterno = (V.importacaoInterno = V.importacaoInterno || {});
  const { achaCabecalho, getter, modeloDe, sessao, UF_NOME } = importacaoInterno;

  // ------------------------------------------------------------------ ANALISE: VENDAS
  const empresaDe = (txt) => {
    const n = U.normaliza(txt);
    if (!n) return { erro: 'Empresa vendedora não informada' };
    if (n.includes('/')) return { erro: `Empresa combinada (“${txt}”): definir a empresa faturadora` };
    if (n === 'VTR' || n === 'VTR SP') return { id: S().empresas.find((e) => e.nome === 'VTR SP').id };
    const e = S().empresas.find((x) => U.normaliza(x.nome) === n);
    return e ? { id: e.id } : { erro: `Empresa “${txt}” não cadastrada` };
  };
  /** Matriz Vendedor (AA) x Responsavel (AB) -> origem e vendedores. */
  const origemDe = (vendTxt, respTxt) => {
    const vInt = ST.vendedorPorNome(vendTxt, 'INTERNO');
    const vExt = ST.vendedorPorNome(vendTxt, 'EXTERNO');
    const rInt = ST.vendedorPorNome(respTxt, 'INTERNO');
    const resp = U.normaliza(respTxt);
    // 26/11/2026: Vendedor "Nexa" = venda de origem Nexa, sem comissao (vendedor interno Nexa)
    if (U.normaliza(vendTxt) === 'NEXA') {
      const nexa = ST.vendedorPorNome('Nexa', 'INTERNO');
      return nexa ? { origem: 'NEXA', interno: nexa.id } : { erro: 'Vendedor interno “Nexa” não cadastrado (Configurações → Vendedores)' };
    }
    const nexaInt = ST.vendedorPorNome('Nexa', 'INTERNO');
    // Gustavo, Jordana, Regina e Caio como externos: a vendedora interna e sempre a Nexa (qualquer Responsavel)
    if (vExt && (vExt.socio || vExt.internoNexa)) {
      if (!nexaInt) return { erro: `Venda de ${vExt.nome} exige a vendedora interna “Nexa” cadastrada` };
      const aviso = rInt && rInt.id !== nexaInt.id ? `Responsável “${respTxt}” substituído por Nexa (venda de ${vExt.nome})` : '';
      return { origem: 'INDICACAO_EXTERNA', interno: nexaInt.id, externo: vExt.id, aviso };
    }
    // outro externo com Responsavel Nexa: indicacao (externo 5%; Nexa nao recebe)
    if (resp === 'NEXA' && vExt && nexaInt) return { origem: 'INDICACAO_EXTERNA', interno: nexaInt.id, externo: vExt.id };
    // 18/12/2026: Responsavel = socio (Gustavo) com outro externo -> a interna e a Nexa (decisao do responsavel)
    const rSocio = ST.vendedorPorNome(respTxt, 'EXTERNO');
    if (rSocio && rSocio.socio && vExt && nexaInt) return { origem: 'INDICACAO_EXTERNA', interno: nexaInt.id, externo: vExt.id, aviso: `Responsável “${respTxt}” (sócio) lido como Nexa, vendedora interna` };
    if (resp === 'NEXA') return { erro: `Vendedor “${vendTxt || '(vazio)'}” com Responsável “Nexa”: definir se é origem Nexa (sem comissão) e quem é o vendedor interno` };
    if (vExt && !resp) return { erro: `Indicação de ${vExt.nome} sem Responsável (vendedor interno): informe quem fechou a venda` };
    if (resp === 'LEAD - META' || resp === 'LEAD META') {
      if (vInt) return { origem: 'LEAD_META', interno: vInt.id };
      return { erro: `Lead Meta sem vendedor interno identificado (Vendedor = “${vendTxt}”)` };
    }
    if (vExt && rInt) return { origem: 'INDICACAO_EXTERNA', interno: rInt.id, externo: vExt.id };
    if (vInt && rInt && vInt.id === rInt.id) return { origem: 'PROPRIA', interno: vInt.id };
    // 19/11/2026: indicacao sem vendedor externo e venda do vendedor interno (Regra A, 1%)
    if (resp === 'INDICACAO' && vInt) return { origem: 'INDICACAO_EXTERNA', interno: vInt.id, aviso: 'Responsável “Indicação” sem vendedor externo: venda do vendedor interno (Regra A, 1%)' };
    if (resp === 'INDICACAO') return { erro: 'Responsável = “Indicação” sem vendedor externo identificado' };
    // 18/12/2026 (carga forcada): vendedor que o sistema nao conhece, com um interno no Responsavel -> novo vendedor externo
    if (!vInt && !vExt && U.normaliza(vendTxt) && rInt) return { origem: 'INDICACAO_EXTERNA', interno: rInt.id, novoExterno: String(vendTxt).trim(), aviso: `Vendedor “${String(vendTxt).trim()}” não cadastrado: será cadastrado como vendedor externo` };
    // 18/12/2026 (carga forcada): sem vendedor conhecido e sem Responsavel (ex.: "Projeto") -> pedido sem vendedor
    if (!vInt && !vExt && !resp) return { origem: 'PROPRIA', interno: null, aviso: `Sem vendedor identificado (Vendedor “${vendTxt || '(vazio)'}”, Responsável vazio): o pedido entra sem vendedor` };
    return { erro: `Combinação Vendedor “${vendTxt || '(vazio)'}” × Responsável “${respTxt || '(vazio)'}” não reconhecida` };
  };

  /**
   * Pedido ja existente para a linha (reimportacao ou pedido lancado a mao): mesmo cliente (nome ou CPF/CNPJ),
   * mesma data, mesmo total, um item com o mesmo modelo e quantidade, e numero/empresa compativeis.
   * `usados` evita que duas linhas iguais do arquivo apontem para o mesmo pedido.
   */
  const pedidoJaImportado = (r, usados) => {
    if (!r.cliente || !r.data) return null;
    const mesmoCliente = (x) => {
      const c = ST.cliente(x.clienteId) || {};
      return U.normaliza(c.nome) === U.normaliza(r.cliente) || (!!r.documento && c.documento === r.documento);
    };
    return (
      S().pedidos.find(
        (x) =>
          !usados.has(x.id) &&
          x.dataPedido === r.data &&
          Math.abs(x.valorTotal - (r.total || 0)) < 0.01 &&
          mesmoCliente(x) &&
          x.itens.length === 1 &&
          x.itens[0].quantidade === r.qtd &&
          (!r.modeloId || x.itens[0].modeloId === r.modeloId) &&
          (!r.numero || !x.numero || U.normaliza(x.numero) === U.normaliza(r.numero)) &&
          (!r.empresaId || !x.empresaId || x.empresaId === r.empresaId)
      ) || null
    );
  };

  /**
   * Carga historica (decisoes de 10/12 e 18/12/2026, importacao "a forca" da planilha anual):
   *  - cada linha da planilha e UM pedido, mesmo quando o nº se repete (o mesmo cliente pode ter varias compras);
   *  - campos obrigatorios do pedido manual NAO bloqueiam: empresa, nº e endereco em branco ficam "a completar";
   *    total vazio/zero entra como R$ 0,00; modelo e vendedor externo desconhecidos sao cadastrados na importacao;
   *    "Aluguel" vira Comodato; empresa combinada ("NEXA / ORB") usa a primeira empresa e o primeiro nº;
   *  - faturado ou nao segue a coluna "Status Faturado / Não faturado".
   * So ficam pendentes linhas sem cliente, sem data valida ou sem quantidade valida (nao ha como criar o pedido).
   */
  const analisarVendas = (linhas) => {
    const cab = achaCabecalho(linhas, ['Modelo', 'Cliente', 'Nº do Pedido']);
    if (!cab) throw new Error('Cabeçalho não encontrado. Use o layout da aba “Dados Anuais dos clientes”.');
    const g = getter(cab);
    const regs = [];
    let ultimo = null;
    for (let i = cab.linha + 1; i < linhas.length; i++) {
      const l = linhas[i];
      if (!l || !l.some((c) => String(c || '').trim())) continue;
      const r = { linha: i + 1, status: 'OK', msg: [] };
      r.modeloTxt = g(l, 'Modelo');
      r.qtdTxt = g(l, 'Quantidade');
      r.cliente = g(l, 'Cliente');
      r.numero = g(l, 'Nº do Pedido');
      r.endereco = g(l, 'Endereço');
      if (!r.modeloTxt && !r.cliente && !r.numero && !r.qtdTxt) {
        r.status = 'IGNORADA';
        r.msg.push(r.endereco ? `Linha só com endereço: concatenado ao da linha ${ultimo ? ultimo.linha : '?'}` : 'Linha sem dados de pedido');
        if (r.endereco && ultimo) ultimo.endereco = (ultimo.endereco + ' ' + r.endereco).trim();
        regs.push(r);
        continue;
      }
      ultimo = r;
      r.motivos = []; // 22/12/2026: só os motivos que de fato bloqueiam a linha (para agrupar na tela)
      const aviso = (m) => r.msg.push(m);
      const pend = (m) => {
        r.status = 'PENDENTE';
        r.msg.push(m);
        r.motivos.push(m);
      };
      r.qtd = Number(r.qtdTxt);
      const totalTxt = g(l, 'Total');
      r.total = U.parseValorFlex(totalTxt);
      if (r.total == null || !Number.isFinite(r.total) || r.total < 0) {
        aviso(String(totalTxt || '').trim() ? `Total “${totalTxt}” ilegível: entra com R$ 0,00` : 'Total vazio na planilha: entra com R$ 0,00');
        r.total = 0;
      } else if (r.total === 0) aviso('Total zero na planilha: entra com R$ 0,00');
      else if (typeof totalTxt === 'string' && (totalTxt.match(/\./g) || []).length > 1) aviso(`Total “${totalTxt}” lido como ${U.brl(r.total)}`);
      r.pago = U.parseValorFlex(g(l, 'Valor pago')) || 0;
      r.receber = U.parseValorFlex(g(l, 'Valor a receber')) || 0;
      r.forma = g(l, 'Forma de pagamento');
      r.parcelas = parseInt(g(l, 'Parcelamento'), 10) || 1;
      r.statusPag = g(l, 'Status do pagamento');
      r.data = U.parseDataFlex(g(l, 'Data'));
      r.dataColeta = U.parseDataFlex(g(l, 'Data da coleta'));
      r.faturado = U.normaliza(g(l, 'Status Faturado / Não faturado')) === 'FATURADO';
      r.saiu = U.normaliza(g(l, 'Status Saída das máquinas')) === 'SAIU DO ESTOQUE';
      r.transportadora = g(l, 'Transportadora');
      r.documento = U.digitos(g(l, 'CNPJ / CPF'));
      r.uf = UF_NOME[U.normaliza(g(l, 'Estado'))] || '';
      r.telefone = g(l, 'Contato');
      r.segmento = g(l, 'Segmentos');
      r.processo = g(l, 'Processo');
      r.vendTxt = g(l, 'Vendedor');
      r.respTxt = g(l, 'Responsável');
      r.obsExtra = [];
      if (!r.cliente) pend('Cliente vazio');
      if (!r.data) pend('Data inválida');
      if (!Number.isInteger(r.qtd) || r.qtd <= 0) pend(`Quantidade inválida (“${r.qtdTxt}”)`);
      if (r.saiu && !r.faturado) aviso('“Saiu do estoque” sem estar faturado: segue a coluna Status (não faturado)');
      if (U.normaliza(r.statusPag) === 'ALUGUEL') {
        r.tipoNegocio = 'COMODATO';
        aviso('Status de pagamento “Aluguel”: entra como Comodato (o tipo Aluguel foi retirado em 19/11/2026)');
        r.obsExtra.push('Planilha: status de pagamento “Aluguel”.');
      }
      if (r.faturado && !r.saiu) aviso('Faturado mas “em estoque” na planilha: no sistema, faturado = saída do CD (entra como histórico)');
      if (!U.normaliza(r.modeloTxt)) pend('Modelo vazio');
      else {
        const m = modeloDe(r.modeloTxt);
        if (!m) {
          r.modeloDesconhecido = true;
          aviso(`Modelo “${r.modeloTxt}” não cadastrado: será cadastrado com esse nome (ou associe abaixo a um modelo existente)`);
        } else {
          r.modeloId = m.id;
          if (U.normaliza(m.codigo) !== U.normaliza(r.modeloTxt)) aviso(`“${r.modeloTxt}” reconhecido como ${m.codigo}`);
        }
      }
      // empresa combinada ("NEXA / ORB"): primeira empresa e primeiro numero; o resto vai para a observacao
      let empTxt = g(l, 'Empresa vendedora');
      if (String(empTxt).includes('/')) {
        const original = { emp: empTxt, num: r.numero };
        empTxt = String(empTxt).split('/')[0].trim();
        if (String(r.numero).includes('/')) r.numero = String(r.numero).split('/')[0].trim();
        r.obsExtra.push(`Planilha: empresa “${String(original.emp).trim()}” e nº “${String(original.num).trim()}” (considerados a primeira empresa e o primeiro número).`);
        aviso(`Empresa combinada “${String(original.emp).trim()}”: considerada ${empTxt}, nº ${r.numero || '(em branco)'}`);
      }
      if (!r.numero) {
        r.semNumero = true;
        aviso('Nº do pedido em branco na planilha: o pedido entra sem número, para completar depois');
      }
      r.semEmpresa = !U.normaliza(empTxt);
      if (r.semEmpresa) {
        r.empresaId = null;
        aviso('Empresa vendedora em branco na planilha: o pedido entra sem empresa, para completar depois');
      } else {
        const emp = empresaDe(empTxt);
        if (emp.erro) pend(emp.erro);
        else r.empresaId = emp.id;
      }
      const org = origemDe(r.vendTxt, r.respTxt);
      if (org.erro) pend(org.erro);
      else {
        Object.assign(r, { origem: org.origem, internoId: org.interno, externoId: org.externo || null, novoExterno: org.novoExterno || null });
        if (org.aviso) aviso(org.aviso);
      }
      // 18/12/2026: cada linha e um pedido (mesmo com o nº repetido)
      r.grupo = `linha ${r.linha}`;
      regs.push(r);
    }
    // pedidos ja existentes (reimportacao ou lancados a mao)
    const usados = new Set();
    regs.filter((r) => r.status === 'OK').forEach((r) => {
      const existe = pedidoJaImportado(r, usados);
      if (!existe) return;
      usados.add(existe.id);
      r.status = 'IGNORADA';
      r.msg = [`Pedido ${ST.numeroPedido(existe)} (${existe.dataPedido.split('-').reverse().join('/')}) já existe no sistema`];
    });
    // impacto
    const ok = regs.filter((r) => r.status === 'OK');
    // nao faturados e com pagamento (total ou parcial): geram reserva no CD ou no estoque futuro
    const pagoLinha = (r) => r.pago > 0 || U.normaliza(r.statusPag) === 'PAGO';
    const abertos = ok.filter((r) => !r.faturado && pagoLinha(r));
    const sim = {};
    Object.values(ST.saldos()).forEach((s) => (sim[s.modeloId] = { ld: s.livreDisp, lf: s.livreFut }));
    const reservas = {};
    abertos.forEach((r) => {
      const chave = r.modeloId || `novo:${r.modeloTxt}`;
      const s = sim[r.modeloId] || { ld: 0, lf: 0 };
      const d = Math.max(0, Math.min(r.qtd, s.ld));
      const f = Math.max(0, Math.min(r.qtd - d, s.lf));
      s.ld -= d;
      s.lf -= f;
      const x = (reservas[chave] = reservas[chave] || { modelo: r.modeloId ? ST.codigoModelo(r.modeloId) : String(r.modeloTxt).toUpperCase(), d: 0, f: 0, falta: 0 });
      x.d += d;
      x.f += f;
      x.falta += r.qtd - d - f;
    });
    const fat = ok.filter((r) => r.faturado);
    const novosModelos = [...new Set(ok.filter((r) => r.modeloDesconhecido).map((r) => String(r.modeloTxt).trim().toUpperCase()))];
    const novosExternos = [...new Set(ok.filter((r) => r.novoExterno).map((r) => r.novoExterno))];
    return {
      tipo: 'VENDAS',
      regs,
      resumo: [
        ['Pedidos a criar', ok.length],
        ['Máquinas', ok.reduce((s, r) => s + r.qtd, 0)],
        ['Valor total', U.brl(ok.reduce((s, r) => s + r.total, 0))],
        ['Faturados – já saíram do CD (histórico)', fat.length],
        ['Valor faturado', U.brl(fat.reduce((s, r) => s + r.total, 0))],
        ['Máquinas faturadas', fat.reduce((s, r) => s + r.qtd, 0)],
        ['Pagos e não faturados (vão para o reservado)', abertos.length],
        ['Não faturados sem pagamento (não reservam)', ok.filter((r) => !r.faturado && !pagoLinha(r)).length],
        ['Linhas pendentes', regs.filter((r) => r.status === 'PENDENTE' || r.status === 'BLOQUEADA').length],
        ['Linhas ignoradas', regs.filter((r) => r.status === 'IGNORADA').length],
        ['Pedidos sem empresa vendedora (completar depois)', ok.filter((r) => r.semEmpresa).length],
        ['Pedidos sem nº do pedido (completar depois)', ok.filter((r) => r.semNumero).length],
        ['Modelos novos a cadastrar', novosModelos.length ? novosModelos.join(', ') : 0],
        ['Vendedores externos novos', novosExternos.length ? novosExternos.join(', ') : 0],
      ],
      reservas: Object.values(reservas),
    };
  };

  const aplicarVendas = (an) => {
    let n = 0, nf = 0, nr = 0;
    an.regs
      .filter((r) => r.status === 'OK')
      .forEach((r) => {
        const total = U.round2(r.total || 0);
        // pagamentos nunca passam do total do pedido
        const pago = Math.min(r.pago, total);
        const receber = Math.min(r.receber, U.round2(total - pago));
        const forma = /PIX/i.test(r.forma) ? 'PIX' : /CART|CR[EÉ]DITO/i.test(r.forma) ? 'CARTAO' : /BOLETO/i.test(r.forma) ? 'BOLETO' : 'OUTRO';
        let pagamentos;
        if (pago > 0 || receber > 0) pagamentos = [pago > 0 && { forma, valor: pago, parcelas: 1, status: 'PAGO', data: r.data }, receber > 0 && { forma, valor: receber, parcelas: r.parcelas, status: 'PENDENTE' }].filter(Boolean);
        else pagamentos = [{ forma, valor: total, parcelas: r.parcelas, status: U.normaliza(r.statusPag) === 'PAGO' ? 'PAGO' : 'PENDENTE', data: U.normaliza(r.statusPag) === 'PAGO' ? r.data : '' }];
        // modelo ainda sem de-para e vendedor externo desconhecido: cadastrados agora com o nome da planilha
        const modeloId = r.modeloId || (modeloDe(r.modeloTxt) || ST.cadastrarModeloImportado(r.modeloTxt)).id;
        const externoId = r.externoId || (r.novoExterno ? ST.cadastrarExternoImportado(r.novoExterno).id : null);
        const p = ST.criarPedidoInterno({
          empresaId: r.empresaId,
          numero: r.numero,
          processo: r.processo,
          dataPedido: r.data,
          clienteNome: r.cliente,
          documento: r.documento,
          uf: r.uf,
          telefone: r.telefone,
          segmento: r.segmento,
          origem: r.origem,
          tipoNegocio: r.tipoNegocio || 'VENDA',
          vendedorInternoId: r.internoId,
          vendedorExternoId: externoId,
          itens: [{ modeloId, quantidade: r.qtd, valorTotal: total }],
          pagamentos,
          transportadora: r.transportadora,
          // endereco da planilha; em branco fica "a completar"
          enderecos: [String(r.endereco || '').replace(/\s+/g, ' ').trim()].filter(Boolean),
          observacoes:
            `Importado da planilha (linha ${r.linha}). Forma original: ${r.forma || '—'}.` +
            (r.semEmpresa ? ' Empresa vendedora em branco na planilha.' : '') +
            (r.semNumero ? ' Nº do pedido em branco na planilha.' : '') +
            (r.obsExtra.length ? ' ' + r.obsExtra.join(' ') : ''),
          historico: true, // carga historica: campos obrigatorios do pedido manual nao se aplicam
          origemImportacao: sessao.arquivo,
          reservar: !r.faturado, // nao faturado: reserva se houver pagamento
        });
        if (r.faturado) {
          // faturado = ja saiu do CD antes do sistema: historico sem movimentar estoque (saldo vem do inventario)
          ST.faturarInterno(p.id, p.itens.map((i) => ({ itemId: i.id, qtd: i.quantidade })), { data: r.dataColeta || r.data, legado: true, ignorarEstoque: true, gerarComissao: sessao.gerarComissao });
          nf++;
        } else nr++;
        n++;
      });
    return `${n} pedido(s) criado(s): ${nf} faturado(s) (histórico, já saíram do CD) e ${nr} em aberto (reservados quando há pagamento).`;
  };

  Object.assign(importacaoInterno, { analisarVendas, aplicarVendas });
})(window.VDM);
