/*
 * Anexos do pedido (contrato e comprovante). A exclusao e logica.
 */
(function (V) {
  'use strict';
  const ST = V.store;
  const N = ST.interno;
  const { tx, agora, novoId, auditar, uid } = N;

  /*
   * Anexos do pedido. `arq` = {chave, tamanho, mime, sha256}: o conteudo fica guardado no navegador
   * (js/arquivos.js) com essa chave, para poder ser aberto depois. Sem `arq.chave` so o nome e registrado.
   * A exclusao e logica: o anexo some do pedido, mas o registro e o arquivo ficam preservados (auditoria).
   */
  const pedidoParaAnexos = (id) => {
    const p = N.pedidoOuErro(id);
    if (!N.podeEditarPedido(p)) throw new Error('Sem permissão para alterar os anexos deste pedido.');
    if (p.status === 'CANCELADO') throw new Error('Pedido cancelado não permite alterar anexos.');
    return p;
  };
  const incluirAnexo = (p, tipo, nomeArquivo, arq) => {
    if (!['CONTRATO', 'COMPROVANTE_PAGAMENTO'].includes(tipo)) throw new Error('Tipo de anexo inválido.');
    nomeArquivo = String(nomeArquivo || '').trim();
    if (!nomeArquivo) throw new Error('Informe o arquivo.');
    p.anexos = p.anexos || [];
    const a = { id: novoId('anexo'), tipo, nome: nomeArquivo, em: agora(), por: uid() };
    if (arq && arq.chave) Object.assign(a, { chave: String(arq.chave), tamanho: Number(arq.tamanho) || 0, mime: arq.mime || '', sha256: arq.sha256 || '' });
    p.anexos.push(a);
    auditar('Pedidos', 'pedido', p.id, 'ANEXAR', { campo: tipo, depois: nomeArquivo + (a.sha256 ? ` (SHA-256 ${a.sha256.slice(0, 12)}…)` : '') });
    return a;
  };
  /** Anexos em vigor (sem os excluidos). */
  ST.anexosAtivos = (p) => (p.anexos || []).filter((a) => !a.excluidoEm);
  ST.anexar = (entidade, id, tipo, nomeArquivo, arq) =>
    tx(() => incluirAnexo(pedidoParaAnexos(entidade === 'pedido' ? id : null), tipo, nomeArquivo, arq));
  /** Grava de uma vez as inclusoes ([{tipo, nome, arq}]) e exclusoes (ids) de anexos: ou tudo, ou nada. */
  ST.salvarAnexos = (pedidoId, { incluir = [], excluir = [] } = {}) =>
    tx(() => {
      const p = pedidoParaAnexos(pedidoId);
      const alvos = excluir.map((id) => {
        const a = ST.anexosAtivos(p).find((x) => x.id === Number(id));
        if (!a) throw new Error('Anexo não encontrado.');
        return a;
      });
      alvos.forEach((a) => {
        a.excluidoEm = agora();
        a.excluidoPor = uid();
        auditar('Pedidos', 'pedido', p.id, 'EXCLUIR_ANEXO', { campo: a.tipo, antes: a.nome });
      });
      incluir.forEach((n) => incluirAnexo(p, n.tipo, n.nome, n.arq));
    });
  /** Anexo de um pedido visivel ao usuario (para abrir/baixar). */
  ST.anexoDoPedido = (pedidoId, anexoId) => {
    const p = N.pedidoVisivelOuErro(pedidoId);
    const a = ST.anexosAtivos(p).find((x) => x.id === Number(anexoId));
    if (!a) throw new Error('Anexo não encontrado.');
    return a;
  };
})(window.VDM);
