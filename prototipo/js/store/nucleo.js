/*
 * Estado, persistencia (localStorage), transacao atomica, identificadores e auditoria.
 * Todos os outros modulos do store dependem deste.
 */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  /** Compartilhado entre os modulos do store; nao e API para as telas. */
  const N = (ST.interno = {
    S: null, // estado atual (reatribuido ao carregar e ao desfazer uma transacao)
    chaves: new Set(), // chaves de idempotencia de movimentacoes
    geracao: 0, // muda a cada alteracao do estado (invalida os calculos em cache)
  });
  // v4 (19/11/2026): reserva pelo pagamento, faturamento = saida do CD, sem tela de remessas
  // v5 (23/11/2026): base zerada (sem dados ficticios); a chave nova descarta os dados de exemplo ja salvos
  const CHAVE_STORAGE = V.CHAVE_STORAGE || 'vdm-demo-v1';
  let semSnapshot = false; // true durante a geracao de dados de exemplo
  let relogio = null; // data ficticia usada pela geracao de exemplo

  // --------------------------------------------------------------------------
  // Persistencia
  // --------------------------------------------------------------------------
  ST.estado = () => N.S;
  ST.vazio = () => ({
    versao: 1,
    geradoEm: U.nowISO(),
    seq: {},
    sessao: { usuarioId: null },
    usuarios: [],
    vendedores: [],
    modelos: [],
    empresas: [],
    clientes: [],
    pedidos: [],
    reservas: [],
    faturamentos: [],
    cancelamentos: [],
    invoices: [],
    movimentos: [],
    params: [],
    ciclos: [],
    comissoes: [],
    ajustes: [],
    estornos: [],
    compensacoes: [],
    negociacoes: [],
    auditoria: [],
    importacoes: [],
  });
  const reindexar = () => {
    N.chaves = new Set(N.S.movimentos.map((m) => m.chave));
    N.geracao++;
  };
  ST.carregar = () => {
    try {
      const raw = localStorage.getItem(CHAVE_STORAGE);
      if (raw) {
        N.S = JSON.parse(raw);
        reindexar();
        return true;
      }
    } catch (e) {
      console.warn('Falha ao ler dados salvos', e);
    }
    return false;
  };
  ST.salvar = () => {
    if (semSnapshot) return;
    try {
      localStorage.setItem(CHAVE_STORAGE, JSON.stringify(N.S));
    } catch (e) {
      U.toast('Não foi possível salvar no navegador (limite de armazenamento).', 'erro');
    }
  };
  ST.definirEstado = (novo) => {
    N.S = novo;
    reindexar();
  };
  ST.limpar = () => localStorage.removeItem(CHAVE_STORAGE);

  /** Executa uma operacao de forma atomica: se der erro, desfaz tudo. */
  let profundidade = 0;
  const tx = (fn) => {
    if (semSnapshot || profundidade > 0) return fn(); // transacao aninhada: a externa controla
    const snap = JSON.stringify(N.S);
    profundidade++;
    try {
      const r = fn();
      profundidade--;
      ST.salvar();
      return r;
    } catch (e) {
      profundidade--;
      N.S = JSON.parse(snap);
      reindexar();
      throw e;
    }
  };
  ST.tx = tx;
  ST.modoGeracao = (on) => {
    semSnapshot = on;
  };
  ST.definirRelogio = (iso) => {
    relogio = iso;
  };
  const hoje = () => relogio || U.today();
  const agora = () => (relogio ? relogio + 'T' + String(9 + (N.S.auditoria.length % 9)).padStart(2, '0') + ':' + String(N.S.auditoria.length % 60).padStart(2, '0') + ':00' : U.nowISO());
  ST.hoje = hoje;

  const novoId = (ent) => {
    N.S.seq[ent] = (N.S.seq[ent] || 0) + 1;
    return N.S.seq[ent];
  };
  ST.novoId = novoId;

  // --------------------------------------------------------------------------
  // Auditoria (somente insercao)
  // --------------------------------------------------------------------------
  const auditar = (modulo, entidade, entidadeId, operacao, det) => {
    N.geracao++; // toda alteracao relevante passa pela auditoria
    N.S.auditoria.push(
      Object.assign(
        { id: novoId('auditoria'), em: agora(), usuarioId: N.uid(), modulo, entidade, entidadeId, operacao },
        det || {}
      )
    );
  };
  ST.auditar = auditar;

  const porId = (lista, id) => N.S[lista].find((x) => x.id === Number(id));
  ST.porId = porId;

  /** Justificativa/motivo obrigatorio: devolve o texto sem espacos nas pontas ou falha com `mensagem`. */
  const exigirTexto = (valor, mensagem) => {
    const texto = String(valor || '').trim();
    if (texto.length < ST.MIN_JUSTIFICATIVA) throw new Error(mensagem);
    return texto;
  };

  Object.assign(N, { tx, hoje, agora, novoId, auditar, porId, exigirTexto });
})(window.VDM);
