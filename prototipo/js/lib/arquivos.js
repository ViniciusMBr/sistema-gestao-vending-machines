/*
 * Arquivos anexados (contrato, comprovante de pagamento) guardados NESTE navegador (IndexedDB).
 * O localStorage guarda so os dados do anexo (nome, tamanho, hash); o conteudo fica aqui.
 * No sistema definitivo o arquivo vai para o storage do servidor (ver README).
 */
window.VDM = window.VDM || {};
(function (V) {
  'use strict';
  const BANCO = 'vdm-demo-anexos';
  const LOJA = 'arquivos';

  const abrir = () =>
    new Promise((ok, erro) => {
      if (!window.indexedDB) return erro(new Error('Este navegador não permite guardar arquivos (use Chrome ou Edge atualizados).'));
      const r = indexedDB.open(BANCO, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(LOJA);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(r.error || new Error('Não foi possível abrir o armazenamento de arquivos.'));
    });
  /** Executa uma operacao na loja de arquivos e devolve o resultado quando a transacao termina. */
  const operar = async (modo, fn) => {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const t = db.transaction(LOJA, modo);
      const req = fn(t.objectStore(LOJA));
      t.oncomplete = () => {
        db.close();
        ok(req ? req.result : undefined);
      };
      t.onerror = t.onabort = () => {
        db.close();
        erro(t.error || new Error('Falha no armazenamento de arquivos (espaço insuficiente?).'));
      };
    });
  };
  const hex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');

  V.arquivos = {
    /** Tamanho maximo de um anexo no prototipo. */
    LIMITE: 10 * 1024 * 1024,
    /** Chave unica para o arquivo. */
    novaChave: () => 'arq-' + Date.now().toString(36) + '-' + Array.from(crypto.getRandomValues(new Uint8Array(6))).map((b) => b.toString(16).padStart(2, '0')).join(''),
    /** SHA-256 do conteudo (integridade, como no storage do sistema definitivo). */
    hash: async (arquivo) => (crypto.subtle ? hex(await crypto.subtle.digest('SHA-256', await arquivo.arrayBuffer())) : ''),
    salvar: (chave, arquivo) => operar('readwrite', (s) => s.put({ blob: arquivo, nome: arquivo.name, tipo: arquivo.type || '' }, chave)),
    ler: (chave) => operar('readonly', (s) => s.get(chave)),
    remover: (chave) => operar('readwrite', (s) => s.delete(chave)),
    limpar: () => operar('readwrite', (s) => s.clear()),
  };
})(window.VDM);
