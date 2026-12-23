/*
 * Importacao de leads (aba "Leads externos", decisao de 09/12/2026): le a planilha e prepara negociacoes.
 * Controle separado dos pedidos: nada aqui cria pedido, cliente, reserva ou comissao.
 * 10/12/2026: aceita o formato da planilha do Marcelo ("Clientes enviados dia:", "Vendedor" = vendedor interno,
 * status proprios como "Negociando" e "Venda Realizada", linhas so com observacao e contatos duplicados).
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const importacaoInterno = (V.importacaoInterno = V.importacaoInterno || {});

  const CAB_LEADS = ['Data de envio', 'Cliente', 'Telefone', 'Estado', 'Modelo', 'Quantidade', 'Valor', 'Vendedor externo', 'Vendedor interno', 'Origem', 'Status', 'Início da negociação', 'Canal', 'Observações'];
  // nomes de coluna aceitos (comparados sem acento, sem pontuacao e em maiusculas)
  const COLUNAS = {
    data: ['DATA', 'DATA DE ENVIO', 'DATA DO LEAD', 'ENVIO', 'ENVIADO EM', 'CLIENTES ENVIADOS DIA', 'ENVIADOS DIA', 'DIA'],
    cliente: ['CLIENTE', 'NOME', 'NOME DO CLIENTE', 'LEAD'],
    telefone: ['TELEFONE', 'CONTATO', 'CELULAR', 'WHATSAPP', 'FONE'],
    uf: ['UF', 'ESTADO'],
    modelo: ['MODELO', 'MODELO DE INTERESSE', 'MODELO DA MAQUINA'],
    qtd: ['QUANTIDADE', 'QTD'],
    valor: ['VALOR', 'VALOR ESTIMADO'],
    externo: ['VENDEDOR EXTERNO', 'INDICADO POR', 'INDICACAO', 'EXTERNO'],
    interno: ['VENDEDOR INTERNO', 'RESPONSAVEL', 'INTERNO'],
    // coluna "Vendedor" sem dizer se e interno ou externo: na planilha do Marcelo e quem atende o lead (interno)
    vendedor: ['VENDEDOR', 'VENDEDORA', 'ATENDENTE'],
    origem: ['ORIGEM'],
    status: ['STATUS', 'SITUACAO'],
    inicio: ['INICIO DA NEGOCIACAO', 'DATA DE INICIO', 'INICIO'],
    canal: ['CANAL', 'WHATSAPP OU CONVERSAS', 'MEIO DE CONTATO'],
    obs: ['OBSERVACOES', 'OBSERVACAO', 'OBS'],
  };
  const nomeColuna = (c) => U.normaliza(c).replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // textos da planilha que significam "sem vendedor"
  const SEM_VENDEDOR = ['SEM NOME', 'SEM VENDEDOR', 'NAO INFORMADO', 'N A', 'NA', '-', '--'];
  const semVendedor = (txt) => SEM_VENDEDOR.includes(nomeColuna(txt) || U.normaliza(txt));
  // status usados nas planilhas de leads -> status do sistema (o texto original fica na observacao)
  const STATUS_SINONIMOS = {
    NOVO: 'NOVO_LEAD',
    'NAO RESPONDE': 'AGUARDANDO_RETORNO',
    'SEM RESPOSTA': 'AGUARDANDO_RETORNO',
    'TENTANDO CONTATO': 'EM_CONTATO',
    CONTATO: 'EM_CONTATO',
    NEGOCIANDO: 'EM_NEGOCIACAO',
    'CLIENTE INTERESSADO': 'EM_NEGOCIACAO',
    INTERESSADO: 'EM_NEGOCIACAO',
    'VENDA REALIZADA': 'CONVERTIDO',
    VENDIDO: 'CONVERTIDO',
    COMPROU: 'CONVERTIDO',
    'VENDA CANCELADA': 'PERDIDO',
    CANCELADO: 'PERDIDO',
    'COMPROU COM O CONCORRENTE': 'PERDIDO',
    'SEM INTERESSE': 'PERDIDO',
    DESISTIU: 'PERDIDO',
  };

  const exemploLeads = () => {
    const d = (n) => U.fmtDate(U.addDays(U.today(), -n));
    return [
      CAB_LEADS,
      [d(5), 'Padaria Exemplo Aurora', '(11) 98888-0001', 'SP', '6N', '1', '12000', 'Marcelo', 'Rodrigo', '', 'Em contato', d(4), 'Whatsapp', 'lead de exemplo'],
      [d(3), 'Academia Exemplo Forte', '(41) 97777-0002', 'PR', '8G', '2', '', '', '', 'Lead Meta', '', '', '', ''],
      [d(1), 'Café Exemplo Central', '(31) 96666-0003', '', '', '', '', '', '', '', '', '', '', 'sem vendedor externo: usa o escolhido na tela'],
    ];
  };

  /** Acha a linha de cabecalho (precisa ter a coluna Cliente) e o indice de cada coluna conhecida. */
  const achaCabecalho = (linhas) => {
    for (let i = 0; i < Math.min(linhas.length, 15); i++) {
      const nomes = (linhas[i] || []).map(nomeColuna);
      const idx = {};
      Object.entries(COLUNAS).forEach(([campo, apelidos]) => {
        const k = nomes.findIndex((n) => n && apelidos.includes(n));
        if (k >= 0) idx[campo] = k;
      });
      if (idx.cliente != null) return { linha: i, idx };
    }
    return null;
  };

  /** Status do sistema para o texto da planilha: codigo, rotulo do sistema ou sinonimo (null = desconhecido). */
  const statusDe = (txt) => {
    const n = nomeColuna(txt);
    if (!n) return 'NOVO_LEAD';
    return Object.keys(ST.STATUS_NEGOCIACAO).find((k) => k === n.replace(/ /g, '_') || nomeColuna(ST.STATUS_NEGOCIACAO[k]) === n) || STATUS_SINONIMOS[n] || null;
  };
  // nome do cliente para achar repeticoes ("Fulano - Contato duplicado" = "Fulano")
  const chaveNome = (nome) => U.normaliza(nome).replace(/\s*-?\s*CONTATO DUPLICADO\s*$/, '').trim();
  const META = /(^|[^A-Z])META($|[^A-Z])/;

  /**
   * Analisa as linhas sem gravar nada. opcoes.externoPadraoId = vendedor externo das linhas que nao informam
   * vendedor externo nem origem. Retorna {tipo, regs, resumo}; cada reg tem status OK, PENDENTE ou IGNORADA
   * e `dados` (o que sera gravado). Linhas so com observacao sao juntadas ao lead de cima; linhas repetidas
   * (mesmo telefone ou nome) sao ignoradas e o que elas trazem vai para a observacao da primeira.
   */
  const analisarLeads = (linhas, opcoes) => {
    const op = opcoes || {};
    const cab = achaCabecalho(linhas);
    if (!cab) throw new Error('Cabeçalho não encontrado: a planilha precisa ter ao menos a coluna “Cliente”. Use “Baixar modelo” para conferir as colunas.');
    const get = (l, campo) => {
      const k = cab.idx[campo];
      const v = k == null ? '' : l[k];
      return v == null ? '' : String(v).trim();
    };
    const temColunaData = cab.idx.data != null;
    const juntarObs = (r, txt) => (r.dados.obs = [r.dados.obs, txt].filter(Boolean).join(' | '));
    const regs = [];
    const vistos = []; // linhas com cliente ou telefone (qualquer situacao), para achar repeticoes no arquivo
    let ultimaData = '';
    let anterior = null; // ultimo lead lido: recebe as linhas que so tem observacao

    for (let i = cab.linha + 1; i < linhas.length; i++) {
      const l = linhas[i];
      if (!l || !l.some((c) => String(c == null ? '' : c).trim())) continue;
      const cliente = get(l, 'cliente');
      const telefone = U.digitos(get(l, 'telefone'));

      // linha sem cliente e sem telefone: continuacao (observacao) do lead de cima
      if (!cliente && !telefone) {
        const r = { linha: i + 1, status: 'IGNORADA', msg: [], cliente: '', telefone: '', origem: '', externoId: null, internoId: null, statusNeg: null, statusTxt: '', uf: '', dataEnvio: '', dados: null };
        const txt = [get(l, 'obs'), get(l, 'canal') && `Canal: ${get(l, 'canal')}`].filter(Boolean).join(' · ');
        const alvo = anterior && (anterior.alvo || anterior);
        if (alvo && txt) {
          juntarObs(alvo, `Linha ${r.linha}: ${txt}`);
          alvo.msg.push(`Recebeu a observação da linha ${r.linha}`);
          r.msg.push(`Só observação: juntada ao lead da linha ${alvo.linha}`);
        } else r.msg.push('Linha sem cliente e sem telefone');
        regs.push(r);
        continue;
      }

      const r = { linha: i + 1, status: 'OK', msg: [], cliente, telefone };
      const pend = (m) => {
        r.status = 'PENDENTE';
        r.msg.push(m);
      };
      if (!cliente) pend('Cliente vazio');

      // data de envio: sem data (ou invalida) usa a da linha anterior, pois a planilha segue a ordem dos envios
      const dataTxt = get(l, 'data');
      let dataEnvio = dataTxt ? U.parseDataFlex(dataTxt) || '' : '';
      if (dataEnvio) ultimaData = dataEnvio;
      else if (temColunaData && ultimaData) {
        dataEnvio = ultimaData;
        r.msg.push(`${dataTxt ? `Data de envio inválida (“${dataTxt}”)` : 'Sem data de envio'}: usada a da linha anterior (${U.fmtDate(ultimaData)}), confira`);
      } else if (dataTxt) pend(`Data de envio inválida (“${dataTxt}”)`);
      else {
        dataEnvio = ST.hoje();
        r.msg.push('Sem data de envio: usada a data de hoje');
      }
      const inicioTxt = get(l, 'inicio');
      const dataInicio = inicioTxt ? U.parseDataFlex(inicioTxt) : '';
      if (inicioTxt && !dataInicio) pend(`Início da negociação inválido (“${inicioTxt}”)`);

      // UF: sigla ou nome do estado; sem informar, o sistema deduz pelo DDD do telefone
      let uf = '';
      const ufTxt = U.normaliza(get(l, 'uf'));
      if (ufTxt) {
        uf = importacaoInterno.UF_NOME[ufTxt] || (Object.keys(U.DDD_UF).includes(ufTxt) ? ufTxt : '');
        if (!uf) r.msg.push(`Estado “${get(l, 'uf')}” não reconhecido: será deduzido pelo DDD`);
      }
      let modeloId = null;
      const modeloTxt = get(l, 'modelo');
      if (modeloTxt) {
        const m = ST.modeloPorTexto(modeloTxt);
        if (m) modeloId = m.id;
        else r.msg.push(`Modelo “${modeloTxt}” não reconhecido: lead importado sem modelo`);
      }
      let quantidade = null;
      const qtdTxt = get(l, 'qtd');
      if (qtdTxt) {
        if (Number.isInteger(Number(qtdTxt)) && Number(qtdTxt) >= 1) quantidade = Number(qtdTxt);
        else r.msg.push(`Quantidade “${qtdTxt}” inválida: ignorada`);
      }
      const valorTxt = get(l, 'valor');
      let valor = valorTxt ? U.parseValorFlex(valorTxt) : null;
      if (valorTxt && (valor == null || valor < 0)) {
        r.msg.push(`Valor “${valorTxt}” inválido: ignorado`);
        valor = null;
      }

      // origem e vendedores
      const limpa = (t) => {
        if (t && semVendedor(t)) {
          r.msg.push(`Vendedor “${t}”: tratado como não informado`);
          return '';
        }
        return t;
      };
      const extTxt = limpa(get(l, 'externo'));
      const intTxt = limpa(get(l, 'interno'));
      const vendTxt = limpa(get(l, 'vendedor'));
      const origemTxt = U.normaliza(get(l, 'origem'));
      const meta = [origemTxt, U.normaliza(extTxt), U.normaliza(intTxt), U.normaliza(vendTxt)].some((x) => META.test(x));
      let externoId = null;
      let internoId = null;
      if (extTxt && !meta) {
        const ext = ST.vendedorPorNome(extTxt, 'EXTERNO');
        const int = ST.vendedorPorNome(extTxt, 'INTERNO');
        if (ext) externoId = ext.id;
        else if (int && !intTxt) internoId = int.id;
        else pend(`Vendedor externo “${extTxt}” não cadastrado`);
      }
      if (intTxt && !meta) {
        const int = ST.vendedorPorNome(intTxt, 'INTERNO');
        if (int) internoId = int.id;
        else pend(`Vendedor interno “${intTxt}” não cadastrado`);
      }
      // coluna "Vendedor": vendedor interno cadastrado (quem atende o lead); senao, externo cadastrado
      if (vendTxt && !meta) {
        const int = ST.vendedorPorNome(vendTxt, 'INTERNO');
        const ext = ST.vendedorPorNome(vendTxt, 'EXTERNO');
        if (int) {
          if (!internoId) internoId = int.id;
          else if (internoId !== int.id) r.msg.push(`Coluna Vendedor (“${vendTxt}”) diferente do vendedor interno: mantido ${ST.nomeVendedor(internoId)}`);
        } else if (ext) {
          if (!externoId) externoId = ext.id;
        } else pend(`Vendedor “${vendTxt}” não cadastrado`);
      }
      let origem = 'OUTRA';
      if (meta) origem = 'LEAD_META';
      else if (externoId) origem = 'VENDEDOR_EXTERNO';
      else if (op.externoPadraoId && origemTxt !== 'OUTRA') {
        externoId = Number(op.externoPadraoId);
        origem = 'VENDEDOR_EXTERNO';
      }

      // status: o texto original da planilha fica na observacao quando difere do nome usado no sistema
      const statusTxt = get(l, 'status');
      const status = statusDe(statusTxt);
      const obsPartes = [get(l, 'obs')];
      if (get(l, 'canal')) obsPartes.push(`Canal: ${get(l, 'canal')}`);
      if (!status) pend(`Status “${statusTxt}” desconhecido`);
      else {
        if (statusTxt && nomeColuna(statusTxt) !== nomeColuna(ST.STATUS_NEGOCIACAO[status])) obsPartes.push(`Status na planilha: ${statusTxt}`);
        if (status === 'CONVERTIDO') r.msg.push('Venda realizada: entra como “Convertido em venda” sem pedido; use “Vincular pedido” na lista');
      }

      r.origem = origem;
      r.externoId = externoId;
      r.internoId = internoId;
      r.statusNeg = status;
      r.statusTxt = statusTxt;
      r.uf = uf;
      r.dataEnvio = dataEnvio;
      r.dados = { origem, vendedorExternoId: externoId, vendedorInternoId: internoId, clienteNome: cliente, telefone, uf, modeloId, quantidade, valor, dataEnvio, dataInicio, status: status || 'NOVO_LEAD', obs: obsPartes.filter(Boolean).join(' · ') };

      // repeticao: ja cadastrada em Leads ou repetida no proprio arquivo (mesmo telefone ou nome)
      const nome = chaveNome(cliente);
      const igual = (tel, nm) => (telefone.length >= 8 && U.digitos(tel) === telefone) || (!!nome && chaveNome(nm) === nome);
      const existente = S().negociacoes.find((x) => igual(x.telefone, x.clienteNome));
      const repetido = vistos.find((x) => igual(x.telefone, x.cliente));
      if (existente) {
        r.status = 'IGNORADA';
        r.msg = [`Já existe a negociação #${existente.id} (${existente.clienteNome})`];
      } else if (repetido) {
        r.status = 'IGNORADA';
        r.alvo = repetido;
        r.msg = [`Repetida: mesmo cliente ou telefone da linha ${repetido.linha}`];
        const info = [statusTxt && `status “${statusTxt}”`, get(l, 'obs')].filter(Boolean).join(' – ');
        if (info) {
          juntarObs(repetido, `Linha ${r.linha} (repetida): ${info}`);
          r.msg.push(`dados juntados à linha ${repetido.linha}`);
        }
        // a planilha segue a ordem dos envios: o status da linha mais recente prevalece (venda ja registrada nao volta atras)
        const ant = repetido.dados.status;
        if (statusTxt && status && status !== ant && ant !== 'CONVERTIDO' && (!repetido.dataEnvio || !dataEnvio || dataEnvio >= repetido.dataEnvio)) {
          repetido.dados.status = status;
          repetido.statusNeg = status;
          repetido.statusTxt = statusTxt;
          repetido.msg.push(`Status atualizado pela linha ${r.linha} (mais recente): ${ST.STATUS_NEGOCIACAO[ant]} → ${ST.STATUS_NEGOCIACAO[status]}`);
          if (status === 'CONVERTIDO') repetido.msg.push('Venda realizada: entra como “Convertido em venda” sem pedido; use “Vincular pedido” na lista');
        } else if (info) repetido.msg.push(`A linha ${r.linha} repete este cliente: o que ela traz foi para a observação`);
      } else vistos.push(r);
      regs.push(r);
      anterior = r;
    }
    const conta = (s) => regs.filter((r) => r.status === s).length;
    return {
      tipo: 'LEADS',
      regs,
      resumo: [['Linhas lidas', regs.length], ['Leads a importar', conta('OK')], ['Pendentes', conta('PENDENTE')], ['Ignoradas (repetidas, já existentes ou só observação)', conta('IGNORADA')]],
    };
  };

  Object.assign(importacaoInterno, { analisarLeads, exemploLeads, CAB_LEADS });
})(window.VDM);
