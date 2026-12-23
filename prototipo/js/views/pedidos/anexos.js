/* Pedidos: escolha, guarda, abertura e download de anexos (nada e gravado antes de "Salvar"). */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});

  // ------------------------------------------------------------------ ANEXOS
  const tamanhoArquivo = (n) => (n >= 1048576 ? `${(n / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const rotuloTipoAnexo = (tipo) => (tipo === 'CONTRATO' ? 'Contrato' : 'Comprovante de pagamento');
  /** Anexos escolhidos/marcados no detalhe e ainda nao salvos (por usuario e pedido, enquanto a pagina estiver aberta). */
  const naoSalvos = new Map();
  const anexosPendentes = (pedidoId) => {
    const chave = `${(ST.usuarioAtual() || {}).id}:${pedidoId}`;
    if (!naoSalvos.has(chave)) naoSalvos.set(chave, { incluir: [], excluir: new Set() });
    return naoSalvos.get(chave);
  };
  window.addEventListener('beforeunload', (e) => {
    if ([...naoSalvos.values()].some((x) => x.incluir.length || x.excluir.size)) e.preventDefault();
  });
  /** Escolha do tipo + arquivo (usada no pedido novo e no detalhe). */
  const camposAnexo = () => `<div class="linha-form"><select id="tipo-anexo" aria-label="Tipo de anexo"><option value="CONTRATO">Contrato</option><option value="COMPROVANTE_PAGAMENTO">Comprovante de pagamento</option></select><input type="file" id="arq-anexo" aria-label="Arquivo" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.doc,.docx,.xls,.xlsx,.txt"></div><p class="nota">PDF e imagens abrem numa nova aba; os demais formatos são baixados. Limite de ${tamanhoArquivo(V.arquivos ? V.arquivos.LIMITE : 0)} por arquivo. No protótipo o arquivo fica guardado <b>só neste navegador</b>; no sistema definitivo ele vai para o servidor.</p>`;
  const linhaAnexoNovo = (a, i) =>
    `<li class="a-incluir"><span>📎 <b>${U.esc(a.arquivo.name)}</b> <small class="mudo">${rotuloTipoAnexo(a.tipo)} · ${tamanhoArquivo(a.arquivo.size)}</small></span><span class="acoes-anexo"><span class="badge aviso">Não salvo</span><button type="button" class="btn fantasma pequeno excluir" data-retirar-novo="${i}">Excluir</button></span></li>`;
  /** Ao escolher arquivos, valida e coloca na lista de pendentes (nada e gravado ainda). */
  const ligarCamposAnexo = (lista, aoMudar) => {
    const input = U.$('#arq-anexo');
    input.addEventListener('change', () => {
      const tipo = U.$('#tipo-anexo').value;
      let incluidos = 0;
      [...input.files].forEach((arquivo) => {
        const erro = !arquivo.size ? 'está vazio' : V.arquivos && arquivo.size > V.arquivos.LIMITE ? `é maior que ${tamanhoArquivo(V.arquivos.LIMITE)}` : '';
        if (erro) return U.toast(`${arquivo.name} ${erro}.`, 'erro');
        lista.push({ tipo, arquivo });
        incluidos++;
      });
      input.value = '';
      if (!incluidos) return;
      aoMudar();
      const sel = U.$('#tipo-anexo'); // a tela pode ter sido redesenhada: mantem o tipo escolhido
      if (sel) sel.value = tipo;
    });
  };
  const descartarArquivos = (guardados) => guardados.forEach((g) => V.arquivos.remover(g.arq.chave).catch(() => {}));
  /** Guarda o conteudo no navegador e devolve o que o store precisa para registrar os anexos. */
  async function guardarArquivos(lista) {
    const guardados = [];
    if (lista.length && !V.arquivos) throw new Error('Armazenamento de arquivos indisponível.');
    try {
      for (const { tipo, arquivo } of lista) {
        const chave = V.arquivos.novaChave();
        const sha256 = await V.arquivos.hash(arquivo);
        await V.arquivos.salvar(chave, arquivo);
        guardados.push({ tipo, nome: arquivo.name, arq: { chave, tamanho: arquivo.size, mime: arquivo.type, sha256 } });
      }
    } catch (e) {
      descartarArquivos(guardados);
      throw e;
    }
    return guardados;
  }
  /** Tipos exibidos dentro do sistema. SVG fica de fora: aberto numa aba, poderia executar script. */
  const IMAGENS_VISUALIZAVEIS = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  /**
   * "Abrir": PDF, imagem e texto aparecem num visualizador dentro do sistema (com opcao de nova aba e de baixar);
   * os demais formatos (Word, Excel...) sao baixados para abrir no programa do computador.
   */
  async function abrirAnexo(pedidoId, anexoId, baixar) {
    try {
      const a = ST.anexoDoPedido(pedidoId, anexoId);
      const reg = await V.arquivos.ler(a.chave);
      if (!reg || !reg.blob) throw new Error('Arquivo não encontrado neste navegador. Ele pode ter sido anexado em outro computador ou apagado ao zerar os dados.');
      const mime = a.mime || reg.tipo || '';
      const imagem = IMAGENS_VISUALIZAVEIS.includes(mime);
      const visualizavel = imagem || /^(application\/pdf|text\/plain)/.test(mime);
      if (baixar || !visualizavel) {
        U.baixarArquivo(a.nome, reg.blob);
        if (!baixar) U.toast('Este formato não abre no navegador: o arquivo foi baixado.', 'aviso');
        return;
      }
      const url = URL.createObjectURL(reg.blob);
      const dlg = U.modal(
        a.nome,
        `<div class="visualizador">${imagem ? `<img src="${url}" alt="${U.esc(a.nome)}">` : `<iframe src="${url}" title="${U.esc(a.nome)}"></iframe>`}</div>`,
        [
          { rotulo: 'Abrir em nova aba', classe: 'fantasma', onClick: () => (window.open(url, '_blank'), false) },
          { rotulo: 'Baixar', classe: 'secundario', onClick: () => (U.baixarArquivo(a.nome, reg.blob), false) },
          { rotulo: 'Fechar', classe: 'primario' },
        ],
        { largo: true }
      );
      dlg.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60000));
    } catch (e) {
      U.toast(e.message, 'erro');
    }
  }

  Object.assign(telaPedidos, { tamanhoArquivo, rotuloTipoAnexo, anexosPendentes, camposAnexo, linhaAnexoNovo, ligarCamposAnexo, descartarArquivos, guardarArquivos, abrirAnexo });
})(window.VDM);
