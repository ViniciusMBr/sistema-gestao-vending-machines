/*
 * Constantes de dominio: origens, status, tipos de movimentacao, perfis e permissoes.
 * Espelha docs/02-modelo-de-dados.md.
 */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const ST = (V.store = {});

  // --------------------------------------------------------------------------
  // Constantes de dominio
  // --------------------------------------------------------------------------
  ST.ORIGENS = [
    { value: 'PROPRIA', label: 'Venda própria' },
    { value: 'LEAD_META', label: 'Lead Meta' },
    { value: 'INDICACAO_EXTERNA', label: 'Indicação de vendedor externo' },
    // 26/11/2026: venda de origem Nexa nao gera comissao para ninguem (sem vendedor externo)
    { value: 'NEXA', label: 'Nexa' },
  ];
  /** Origens que nao admitem vendedor externo. */
  ST.ORIGENS_SEM_EXTERNO = ['PROPRIA', 'LEAD_META', 'NEXA'];
  const ORIGEM_CURTA = { PROPRIA: 'Própria', LEAD_META: 'Lead Meta', INDICACAO_EXTERNA: 'Indicação', NEXA: 'Nexa' };
  ST.rotuloOrigemCurto = (v) => ORIGEM_CURTA[v] || v;
  /** Tipo de negocio do pedido (19/11/2026: retirado Aluguel, incluida Transferencia). */
  ST.TIPOS_NEGOCIO = [
    { value: 'VENDA', label: 'Venda' },
    { value: 'COMODATO', label: 'Comodato' },
    { value: 'TRANSFERENCIA', label: 'Transferência' },
  ];
  ST.rotuloTipoNegocio = (v) => (ST.TIPOS_NEGOCIO.find((t) => t.value === v) || {}).label || v;
  ST.STATUS_PEDIDO = { EM_ABERTO: 'Em aberto', FATURADO: 'Faturado', CANCELADO: 'Cancelado' };
  ST.SITUACAO_FAT = { NAO_FATURADO: 'Não faturado', PARCIAL: 'Faturado parcial', TOTAL: 'Faturado total' };
  /**
   * Status da comissao (30/11/2026: sem as etapas Aprovar/Liberar; a comissao fica "A pagar" ate o
   * registro do pagamento). EM_VALIDACAO, APROVADA e LIBERADA so existem em bases antigas e valem "A pagar".
   * PENDENTE (26/11/2026): em espera, com justificativa; nao pode ser ajustada nem paga ate ser retirada.
   */
  ST.STATUS_COMISSAO = {
    CALCULADA: 'A pagar',
    AJUSTADA: 'Ajustada – a pagar',
    PENDENTE: 'Pendente (em espera)',
    PAGA: 'Paga',
  };
  const A_PAGAR = ['CALCULADA', 'EM_VALIDACAO', 'AJUSTADA', 'APROVADA', 'LIBERADA'];
  ST.rotuloStatusComissao = (s) => ST.STATUS_COMISSAO[s] || (A_PAGAR.includes(s) ? 'A pagar' : s);
  /** Comissao ainda nao paga e fora de Pendente: pode ser ajustada e paga. */
  ST.comissaoPagavel = (c) => A_PAGAR.includes(c.status);
  ST.STATUS_NEGOCIACAO = {
    NOVO_LEAD: 'Novo lead',
    EM_CONTATO: 'Em contato',
    EM_NEGOCIACAO: 'Em negociação',
    AGUARDANDO_RETORNO: 'Aguardando retorno',
    CONVERTIDO: 'Convertido em venda',
    PERDIDO: 'Perdido',
  };
  /** Origem de um lead/negociacao (diferente da origem da venda). */
  ST.ORIGENS_NEGOCIACAO = { LEAD_META: 'Lead Meta', VENDEDOR_EXTERNO: 'Vendedor externo', OUTRA: 'Outra' };
  ST.STATUS_INVOICE = {
    PREVISTA: 'Prevista',
    EM_TRANSITO: 'Em trânsito',
    RECEBIDA_PARCIAL: 'Recebida parcial',
    RECEBIDA: 'Recebida',
    RECEBIDA_COM_DIVERGENCIA: 'Recebida c/ divergência',
    CANCELADA: 'Cancelada',
  };
  const INVOICE_ABERTA = ['PREVISTA', 'EM_TRANSITO', 'RECEBIDA_PARCIAL'];
  /** Invoice ainda com maquinas a chegar. */
  ST.invoiceAberta = (inv) => INVOICE_ABERTA.includes(inv.status);
  /** Negociacao em andamento (nem convertida, nem perdida). */
  ST.negociacaoAberta = (n) => !['CONVERTIDO', 'PERDIDO'].includes(n.status);
  ST.TIPOS_MOV = {
    SALDO_INICIAL: 'Saldo inicial',
    PREVISTO_INVOICE: 'Entrada no estoque futuro (Invoice)',
    BAIXA_PREVISTO: 'Baixa de estoque futuro',
    AJUSTE_INVOICE: 'Alteração de Invoice (estoque futuro)',
    RECEBIMENTO_INVOICE: 'Chegada ao CD (recebimento de Invoice)',
    RESERVA: 'Pagamento: máquina reservada',
    LIBERACAO_RESERVA: 'Reserva liberada',
    TRANSFERE_RESERVA: 'Máquina paga chegou (futuro → reservado)',
    SAIDA_FATURAMENTO: 'Saída do CD (faturamento)',
    ENTRADA_CANCELAMENTO: 'Devolução ao CD (cancelamento de faturamento)',
    AJUSTE_INVENTARIO: 'Ajuste de inventário',
    ENTRADA_MANUAL: 'Entrada manual de estoque (administrador)',
  };
  /** Nomenclatura oficial das posicoes de estoque (18/11/2026; regra de reserva revista em 19/11/2026). */
  ST.NOMES_ESTOQUE = {
    disponivel: ['Estoque disponível', 'no CD, aguardando venda'],
    reservado: ['Estoque reservado', 'pago, aguardando faturamento'],
    futuro: ['Estoque futuro', 'a chegar (Invoices)'],
  };
  /** Tamanho minimo de justificativas e motivos. */
  ST.MIN_JUSTIFICATIVA = 10;
  ST.FORMAS_PAGAMENTO = ['PIX', 'CARTAO', 'BOLETO', 'TRANSFERENCIA', 'OUTRO'];
  ST.PERFIS = {
    ADM: 'Administrador',
    VENDEDOR_INTERNO: 'Vendedor interno',
    VENDEDOR_EXTERNO: 'Vendedor externo',
  };
  ST.DESCRICAO_PERFIL = {
    ADM: 'Acesso geral: cadastros, faturamento, estoque, comissões, importação, acessos e auditoria.',
    VENDEDOR_INTERNO: 'Cadastra pedidos e negociações; vê apenas as próprias vendas e comissões.',
    VENDEDOR_EXTERNO: 'Envia indicações (leads); acompanha apenas as próprias indicações e comissões.',
  };
  /** Permissoes adicionais concedidas por usuario (ex.: Regina = Gestao de comissoes). */
  ST.PERMISSOES_ADICIONAIS = {
    comissoes: { rotulo: 'Gestão de comissões', desc: 'ver todas, ajustar, colocar em espera, registrar o pagamento e fechar ciclo', perms: ['comissao.ler_todas', 'comissao.ajustar', 'comissao.marcar_paga', 'comissao.fechar_ciclo', 'pedido.ler_todos', 'dashboard.ler'] },
    faturamento: { rotulo: 'Confirmar faturamento', desc: 'confirmar faturamentos (saída das máquinas do CD) e cancelá-los', perms: ['faturamento.confirmar', 'faturamento.cancelar', 'pedido.ler_todos'] },
    invoices: { rotulo: 'Receber Invoices', desc: 'cadastrar Invoices e confirmar recebimento', perms: ['invoice.editar', 'invoice.confirmar_recebimento', 'estoque.ler'] },
    importacao: { rotulo: 'Importar planilhas', desc: 'importar Invoices e vendas', perms: ['importacao.executar', 'invoice.editar'] },
    todosPedidos: { rotulo: 'Ver todos os pedidos', desc: 'consulta de pedidos de todos os vendedores', perms: ['pedido.ler_todos', 'estoque.ler'] },
  };
  ST.PERMISSOES = {
    'dashboard.ler': 'Ver dashboard',
    'pedido.ler_todos': 'Ver todos os pedidos',
    'pedido.ler_proprios': 'Ver os próprios pedidos',
    'pedido.criar': 'Cadastrar pedidos',
    'pedido.editar_todos': 'Editar qualquer pedido',
    'pedido.editar_proprios': 'Editar os próprios pedidos',
    'pedido.cancelar': 'Cancelar pedidos',
    'faturamento.confirmar': 'Confirmar faturamento',
    'faturamento.autorizar_excecao': 'Autorizar faturamento divergente',
    'faturamento.cancelar': 'Cancelar/estornar faturamento',
    'estoque.ler': 'Ver estoque',
    'estoque.ajustar': 'Ajustar inventário',
    'estoque.inserir': 'Inserir estoque (entrada manual)',
    'estoque.reservar': 'Reservar/liberar máquinas',
    'invoice.editar': 'Cadastrar Invoices',
    'invoice.confirmar_recebimento': 'Confirmar recebimento de Invoice',
    'importacao.executar': 'Importar planilhas',
    'comissao.ler_todas': 'Ver todas as comissões',
    'comissao.ler_proprias': 'Ver as próprias comissões',
    'comissao.ajustar': 'Ajustar comissão',
    'comissao.marcar_paga': 'Registrar pagamento de comissão',
    'comissao.fechar_ciclo': 'Fechar ciclo',
    'negociacao.editar': 'Gerenciar negociações',
    'cadastro.geral': 'Cadastros (vendedores, modelos)',
    'usuario.gerenciar': 'Usuários e permissões',
    'auditoria.ler': 'Ver auditoria',
    'relatorio.gerar': 'Gerar relatórios (PDF; vendedor só com os próprios dados)',
  };
  ST.PERFIL_PERMISSOES = {
    ADM: Object.keys(ST.PERMISSOES).filter((p) => p !== 'pedido.ler_proprios' && p !== 'comissao.ler_proprias' && p !== 'pedido.editar_proprios'),
    // relatorio.gerar para vendedores (10/12/2026): so com os proprios dados (ST.escopoRelatorio)
    VENDEDOR_INTERNO: ['dashboard.ler', 'pedido.ler_proprios', 'pedido.criar', 'pedido.editar_proprios', 'estoque.ler', 'estoque.reservar', 'comissao.ler_proprias', 'negociacao.editar', 'relatorio.gerar'],
    VENDEDOR_EXTERNO: ['dashboard.ler', 'pedido.ler_proprios', 'comissao.ler_proprias', 'negociacao.editar', 'relatorio.gerar'],
  };
  /** Relatorios que exigem permissao alem de relatorio.gerar (os demais saem com os dados do escopo do usuario). */
  ST.PERM_RELATORIO = {
    auditoria: 'auditoria.ler',
    acessos: 'usuario.gerenciar',
    movimentos: 'pedido.ler_todos', // as movimentacoes citam pedidos e clientes de todos os vendedores
    estoque: 'estoque.ler',
    reservas: 'estoque.ler',
    invoices: 'estoque.ler',
    saidasInvoice: 'estoque.ler',
  };
})(window.VDM);
