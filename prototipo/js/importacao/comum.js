/* Importacao de planilhas: sessao (arquivo e de-para), exemplos ficticios e leitura das linhas. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const importacaoInterno = (V.importacaoInterno = V.importacaoInterno || {});

  // sessao de importacao: arquivo carregado, de-para escolhido e opcoes marcadas na tela
  const sessao = { tipo: 'INVOICE', arquivo: null, linhas: null, mapa: {}, analise: null, gerarComissao: false, salvarAlias: true, resultado: null };

  const CAB_INVOICE = ['Processo', 'Invoice', 'Data de emissão', 'Previsão de chegada', 'Modelo', 'Quantidade', 'Observações'];
  const CAB_VENDAS = ['Modelo', 'Quantidade', 'Valor pago', 'Valor a receber', 'Total ', 'Forma de pagamento', 'Parcelamento ', 'Status do pagamento', 'Empresa vendedora ', 'Sistema de Pagamento', 'Nº do Pedido', 'Processo', 'Data ', 'Cliente', 'Status Faturado / Não faturado', 'Data da coleta', 'Status Saída das máquinas', 'CNPJ / CPF', 'IE', 'Endereço', 'Estado', 'Região ', 'País ', 'Transportadora', 'Segmentos', 'Contato', 'Vendedor', 'Responsável'];
  const UF_NOME = { 'SAO PAULO': 'SP', 'RIO DE JANEIRO': 'RJ', 'MINAS GERAIS': 'MG', GOIAS: 'GO', PARANA: 'PR', 'RIO GRANDE DO SUL': 'RS', PARA: 'PA', 'SANTA CATARINA': 'SC', PERNAMBUCO: 'PE', CEARA: 'CE', AMAZONAS: 'AM', BAHIA: 'BA', 'MATO GROSSO': 'MT', 'DISTRITO FEDERAL': 'DF', BRASILIA: 'DF', PARAIBA: 'PB', 'MATO GROSSO DO SUL': 'MS', 'RIO GRANDE DO NORTE': 'RN', SERGIPE: 'SE', MARANHAO: 'MA', ALAGOAS: 'AL', 'ESPIRITO SANTO': 'ES', AMAPA: 'AP', PIAUI: 'PI', RONDONIA: 'RO', TOCANTINS: 'TO', RORAIMA: 'RR', ACRE: 'AC' };

  // ------------------------------------------------------------------ exemplos ficticios
  const exemploInvoice = () => {
    const a = U.today().slice(2, 4);
    const prev1 = U.addDays(U.today(), 30);
    const prev2 = U.addDays(U.today(), 60);
    const em = U.fmtDate(U.addDays(U.today(), -2));
    return [
      CAB_INVOICE,
      [`VDM 0009/${a}`, `INV-${a}201`, em, U.fmtDate(prev1), '6N', '25', 'Lote principal'],
      [`VDM 0009/${a}`, `INV-${a}201`, em, U.fmtDate(prev1), '8G', '15', ''],
      [`VDM 0009/${a}`, `INV-${a}201`, em, U.fmtDate(prev1), '10N', '12', ''],
      [`VDM 0009/${a}`, `INV-${a}201`, em, U.fmtDate(prev1), '6GV10', '3', 'grafia antiga da planilha'],
      [`VDM 0009/${a}`, `INV-${a}201`, em, U.fmtDate(prev1), '10C V10 - VINHO', '2', 'modelo não cadastrado'],
      [`VDM 0010/${a}`, `INV-${a}215`, '', U.fmtDate(prev2), '8G V10', '6', ''],
      [`VDM 0010/${a}`, `INV-${a}215`, '', U.fmtDate(prev2), '12N', '4', ''],
      [`VDM 0010/${a}`, `INV-${a}215`, '', U.fmtDate(prev2), '10N V10 C/ ELEVADOR', '2', ''],
      [`VDM 0011/${a}`, `INV-${a}230`, '', U.fmtDate(prev2), '10C V22', 'dez', 'quantidade inválida'],
      [`VDM 0007/${a}`, `INV-${a}091`, '', U.fmtDate(U.addDays(U.today(), 12)), '6N', '30', 'já cadastrada no sistema'],
    ];
  };
  const exemploVendas = () => {
    const d = (n) => U.fmtDate(U.addDays(U.today(), -n));
    const L = (o) => CAB_VENDAS.map((c) => (o[c.trim()] != null ? o[c.trim()] : ''));
    return [
      CAB_VENDAS,
      L({ Modelo: '6N', Quantidade: '2', 'Valor pago': '7000', 'Valor a receber': '16380', Total: '23380', 'Forma de pagamento': 'PIX / Cartão', Parcelamento: '10', 'Status do pagamento': 'Pendente', 'Empresa vendedora': 'VTR SP', 'Nº do Pedido': '19501', Data: d(9), Cliente: 'Lavanderia Exemplo Azul Ltda', 'Status Faturado / Não faturado': 'NÃO FATURADO', 'CNPJ / CPF': '11.111.111/0001-11', Estado: 'São Paulo', Contato: '(11) 99999-0001', Vendedor: 'Marcelo', Responsável: 'Rodrigo' }),
      L({ Modelo: '10N', Quantidade: '1', 'Valor pago': '16990', Total: '16990', 'Forma de pagamento': 'cartão', Parcelamento: '10x', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'Nexa', 'Nº do Pedido': '18901', Data: d(20), Cliente: 'Academia Exemplo Forte', 'Status Faturado / Não faturado': 'FATURADO', 'Data da coleta': d(15), 'Status Saída das máquinas': 'Saiu do estoque', 'CNPJ / CPF': '22.222.222/0001-22', Estado: 'Paraná', Transportadora: 'Velo Cargas', Contato: '(41) 98888-0002', Vendedor: 'Helena', Responsável: 'Lead - Meta' }),
      L({ Modelo: '8G', Quantidade: '1', 'Valor pago': '15490', Total: '15490', 'Forma de pagamento': 'PIX', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'Nexa', 'Nº do Pedido': '18902', Data: d(12), Cliente: 'Café Exemplo Central', 'Status Faturado / Não faturado': 'FATURADO', 'Status Saída das máquinas': 'Em estoque', Estado: 'Minas Gerais', Contato: '(31) 97777-0003', Vendedor: 'Luana', Responsável: 'Luana' }),
      L({ Modelo: '6N', Quantidade: '1', Total: '11990', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'VTR SP', 'Nº do Pedido': '19502', Data: d(6), Cliente: 'Mercado Exemplo Bom Preço', 'Status Faturado / Não faturado': 'NÃO FATURADO', Estado: 'Goiás', Vendedor: 'Renato', Responsável: 'Rodrigo' }),
      L({ Modelo: '8G', Quantidade: '1', Total: '15990', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'VTR SP', 'Nº do Pedido': '19502', Data: d(6), Cliente: 'Mercado Exemplo Bom Preço', 'Status Faturado / Não faturado': 'NÃO FATURADO', Estado: 'Goiás', Vendedor: 'Renato', Responsável: 'Rodrigo' }),
      L({ Endereço: 'continuação do endereço da linha anterior – CEP 74000-000' }),
      L({ Modelo: '10C V22', Quantidade: '3', 'Valor pago': '20000', 'Valor a receber': '37470', Total: '57470', 'Forma de pagamento': 'Boleto', 'Status do pagamento': 'Pendente', 'Empresa vendedora': 'ORB', 'Nº do Pedido': '501', Data: d(3), Cliente: 'Hotel Exemplo Litoral', 'Status Faturado / Não faturado': 'NÃO FATURADO', Estado: 'Bahia', Vendedor: 'Jordana', Responsável: 'Helena' }),
      L({ Modelo: '8G V10', Quantidade: '2', Total: '38980', 'Status do pagamento': 'Pendente', 'Empresa vendedora': 'VTR SP', 'Nº do Pedido': '19503', Data: d(2), Cliente: 'Clínica Exemplo Viva', 'Status Faturado / Não faturado': 'NÃO FATURADO', Estado: 'Rio de Janeiro', Vendedor: 'Rodrigo', Responsável: 'Lead - Meta' }),
      L({ Modelo: 'Maq. de café', Quantidade: '1', Total: '22500', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'ORB', 'Nº do Pedido': '502', Data: d(8), Cliente: 'Escola Exemplo Saber', 'Status Faturado / Não faturado': 'NÃO FATURADO', Estado: 'Ceará', Vendedor: 'Bianca', Responsável: 'Rodrigo' }),
      L({ Modelo: '6N', Quantidade: '1', Total: '10990', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'Nexa', 'Nº do Pedido': '18903', Data: d(18), Cliente: 'Padaria Exemplo Trigo', 'Status Faturado / Não faturado': 'FATURADO', Estado: 'Pará', Vendedor: 'Nexa', Responsável: 'Nexa' }),
      L({ Modelo: '12N', Quantidade: '1', Total: '21990', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'VTR SP / ORB', 'Nº do Pedido': '19504', Data: d(11), Cliente: 'Posto Exemplo Rota', 'Status Faturado / Não faturado': 'FATURADO', Estado: 'Santa Catarina', Vendedor: 'Otto', Responsável: 'Helena' }),
      L({ Modelo: '10N', Quantidade: '1', 'Valor pago': '16990', Total: '16990', 'Forma de pagamento': 'cartão', Parcelamento: '10x', 'Status do pagamento': 'Pago', 'Empresa vendedora': 'Nexa', 'Nº do Pedido': '18901', Data: d(20), Cliente: 'Academia Exemplo Forte', 'Status Faturado / Não faturado': 'FATURADO', 'Data da coleta': d(15), Estado: 'Paraná', Vendedor: 'Helena', Responsável: 'Lead - Meta' }),
    ];
  };

  // ------------------------------------------------------------------ utilitarios de leitura
  const achaCabecalho = (linhas, obrigatorias) => {
    for (let i = 0; i < Math.min(linhas.length, 15); i++) {
      const l = (linhas[i] || []).map((c) => U.normaliza(c));
      if (obrigatorias.every((o) => l.includes(U.normaliza(o)))) {
        const idx = {};
        l.forEach((c, k) => c && idx[c] == null && (idx[c] = k));
        return { linha: i, idx };
      }
    }
    return null;
  };
  const getter = (cab) => (linha, nome) => {
    const k = cab.idx[U.normaliza(nome)];
    const v = k == null ? '' : linha[k];
    return v == null ? '' : String(v).trim();
  };
  const modeloDe = (txt) => {
    if (!U.normaliza(txt)) return null; // modelo vazio nao e "reconhecido" como nenhum modelo
    if (sessao.mapa[U.normaliza(txt)]) return ST.modelo(sessao.mapa[U.normaliza(txt)]);
    return ST.modeloPorTexto(txt);
  };

  /**
   * Tipo de planilha pelo cabecalho (10/12/2026): a planilha de vendas tem Cliente e Nº do Pedido; a de Invoices,
   * Modelo e Quantidade com Invoice ou Processo. Evita ler a planilha de vendas como Invoices (e vice-versa).
   */
  const detectarTipo = (linhas) => {
    if (achaCabecalho(linhas, ['Modelo', 'Cliente', 'Nº do Pedido'])) return 'VENDAS';
    if (achaCabecalho(linhas, ['Modelo', 'Quantidade', 'Invoice']) || achaCabecalho(linhas, ['Modelo', 'Quantidade', 'Identificação da Invoice']) || achaCabecalho(linhas, ['Modelo', 'Quantidade', 'Processo'])) return 'INVOICE';
    return null;
  };

  Object.assign(importacaoInterno, { sessao, CAB_INVOICE, UF_NOME, exemploInvoice, exemploVendas, achaCabecalho, getter, modeloDe, detectarTipo });
})(window.VDM);
