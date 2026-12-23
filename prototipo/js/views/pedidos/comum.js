/* Pedidos: textos, selos e controles usados pela lista, pelo cadastro e pelo detalhe. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});

  const TEXTO_REGRA = {
    A: 'Regra A – 1% do valor faturado para o vendedor interno',
    B: 'Regra B – 5% do valor faturado para o vendedor externo + R$ 50,00 por máquina faturada para o vendedor interno',
    SEM: 'Os vendedores do pedido não recebem comissão (Nexa, Regina e Caio não recebem)',
  };
  /** 10/12/2026: o socio (Gustavo) recebe 1% de toda venda, menos da venda dele como externo (interna Nexa). */
  const textoSocio = (ped) => {
    if (ST.vendaDoSocio(ped)) return 'Venda do Gustavo com a Nexa: não gera comissão para ninguém (nem para o Gustavo).';
    const socios = ST.sociosComissionados();
    return socios.length ? ` Além disso, 1% do valor faturado para o sócio ${socios.map((v) => v.nome).join(' e ')}.` : '';
  };

  /**
   * Texto da regra de comissao que sera aplicada. Sigilo (30/11/2026): quem nao ve todas as comissoes
   * (vendedores) so ve a propria parte, nunca quanto o outro vendedor do pedido vai receber.
   */
  const textoRegra = (origem, externoId, internoId) => {
    if (!origem) return '';
    const ped = { origem, vendedorExternoId: externoId ? Number(externoId) : null, vendedorInternoId: internoId ? Number(internoId) : null };
    const regra = ST.regraDoPedido(ped);
    if (!ST.pode('comissao.ler_todas')) return textoMinhaParte(ped, regra);
    if (ST.vendaDoSocio(ped)) return textoSocio(ped);
    if (origem === 'INDICACAO_EXTERNA' && !externoId && regra === 'A') return 'Indicação sem vendedor externo: a venda é do vendedor interno – Regra A, 1% do valor faturado para o vendedor interno.' + textoSocio(ped);
    if (regra === 'B' && ST.vendedorSemComissao(internoId)) return 'Regra B – 5% do valor faturado para o vendedor externo; a Nexa (vendedora interna) não recebe.' + textoSocio(ped);
    return TEXTO_REGRA[regra] + '.' + textoSocio(ped);
  };
  const textoMinhaParte = (ped, regra) => {
    const eu = (ST.usuarioAtual() || {}).vendedorId;
    const papel = eu && eu === ped.vendedorInternoId ? 'INTERNO' : eu && eu === ped.vendedorExternoId ? 'EXTERNO' : null;
    const pr = papel && regra !== 'SEM' && !ST.vendedorSemComissao(eu) && ST.estado().params.find((x) => x.regra === regra && x.papel === papel);
    if (!pr) return 'Sua comissão neste pedido: não há.';
    return `Sua comissão neste pedido: ${pr.tipo === 'PERCENTUAL' ? U.pct(pr.valor) + ' do valor faturado' : U.brl(pr.valor) + ' por máquina faturada'}.`;
  };

  /**
   * Origem x vendedor externo (19/11/2026): escolher um externo torna a venda uma indicacao.
   * 30/11/2026: o campo do externo nunca fica bloqueado (antes, escolher Lead Meta ou venda propria
   * primeiro travava o campo e parecia impossivel incluir o externo). Se a origem mudar para uma que
   * nao admite externo, o externo escolhido e retirado com aviso.
   */
  const ligarOrigemExterno = (selOrigem, selExt, aoMudar, bloqueado, selInterno) => {
    const retirarExternoSeOrigemNaoAdmite = () => {
      if (bloqueado || !ST.ORIGENS_SEM_EXTERNO.includes(selOrigem.value) || !selExt.value) return;
      selExt.value = '';
      U.toast(`${ST.rotuloOrigem(selOrigem.value)} não tem vendedor externo: o vendedor externo foi retirado.`, 'aviso');
    };
    // Gustavo, Jordana, Regina e Caio como externos: a vendedora interna e sempre a Nexa (campo travado)
    const internoOriginalDesabilitado = selInterno ? selInterno.disabled : false;
    const sincronizarSocio = () => {
      if (!selInterno || bloqueado) return;
      if (ST.exigeInternoNexa(selExt.value)) {
        const nexa = ST.internoDoSocio();
        if (nexa) selInterno.value = String(nexa.id);
        selInterno.disabled = true;
        selInterno.title = `Venda de ${ST.nomeVendedor(selExt.value)}: a vendedora interna é sempre a Nexa`;
      } else {
        selInterno.disabled = internoOriginalDesabilitado;
        selInterno.title = '';
      }
    };
    selExt.addEventListener('change', () => {
      if (selExt.value) selOrigem.value = 'INDICACAO_EXTERNA';
      sincronizarSocio();
      if (aoMudar) aoMudar();
    });
    if (selInterno) selInterno.addEventListener('change', () => aoMudar && aoMudar());
    selOrigem.addEventListener('change', () => {
      retirarExternoSeOrigemNaoAdmite();
      // origem Nexa: sugere o vendedor interno "Nexa" (pode ser trocado)
      if (selInterno && !selInterno.disabled && selOrigem.value === 'NEXA' && !selInterno.value) {
        const nexa = ST.vendedorPorNome('Nexa', 'INTERNO');
        if (nexa && nexa.ativo) selInterno.value = String(nexa.id);
      }
      sincronizarSocio();
      if (aoMudar) aoMudar();
    });
    sincronizarSocio();
  };
  /** Sugestoes de transportadora ja usadas (evita grafias diferentes da mesma empresa). */
  const datalistTransportadoras = () => {
    const nomes = [...new Set(S().pedidos.map((p) => (p.transportadora || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return `<datalist id="dl-transp">${nomes.map((n) => `<option value="${U.esc(n)}">`).join('')}</datalist>`;
  };

  const tomStatus = { EM_ABERTO: 'aviso', FATURADO: 'ok', CANCELADO: 'neutro' };
  ST.badgeStatusPedido = (p) => U.badge(ST.STATUS_PEDIDO[p.status], tomStatus[p.status]) + (p.situacaoFat === 'PARCIAL' ? ' ' + U.badge('Parcial', 'info') : '');

  /** Situacao das maquinas do pedido (regra no store) com o selo para exibir. */
  const situacaoEstoque = (p) => {
    const s = ST.situacaoEstoquePedido(p);
    return { cod: s.cod, html: s.cod ? U.badge(s.rotulo, s.tom) : '<span class="mudo">—</span>' };
  };

  const resumoItens = (p) => p.itens.map((i) => `${i.quantidade}× ${ST.codigoModelo(i.modeloId)}`).join(', ');
  const faturadoLiquido = (p) => S().faturamentos.filter((f) => f.pedidoId === p.id).reduce((s, f) => s + f.itens.reduce((a, fi) => a + fi.valor - fi.valorCancelado, 0), 0);
  /** Recompra = mesmo cliente (mesmo nome) com mais de um pedido. */
  const chaveCliente = (p) => U.normaliza(ST.cliente(p.clienteId).nome);
  const contarPorCliente = (ps) => {
    const n = {};
    ps.forEach((p) => (n[chaveCliente(p)] = (n[chaveCliente(p)] || 0) + 1));
    return n;
  };

  const LINK_VOLTAR = '<a class="btn-voltar" href="#/pedidos"><span aria-hidden="true">←</span> Voltar para pedidos</a>';

  // ---- Enderecos (10/12/2026): 1o = endereco do cliente (obrigatorio); os demais = enderecos de coleta
  const MAX_END = 5;
  const linhaEndereco = (texto, i) => `<div class="linha-endereco" data-end>
      <label class="campo"><span data-rotulo>${i === 0 ? 'Endereço do cliente *' : `Endereço de coleta ${i + 1}`}</span>
        <input name="endereco" value="${U.esc(texto || '')}" maxlength="300" list="dl-enderecos" autocomplete="off" placeholder="Rua, nº, complemento, bairro, cidade/UF, CEP" ${i === 0 ? 'required' : ''}></label>
      ${i === 0 ? '' : '<button type="button" class="btn-icone" data-tirar-end aria-label="Retirar este endereço de coleta">✕</button>'}
    </div>`;
  /** Campos de endereco (novo pedido e edicao). `sugestoes` = enderecos ja usados pelo cliente. */
  const camposEnderecos = (lista, sugestoes) => {
    const l = lista && lista.length ? lista : [''];
    return `<div class="enderecos" data-enderecos>
        ${l.map((t, i) => linhaEndereco(t, i)).join('')}
      </div>
      <datalist id="dl-enderecos">${(sugestoes || []).map((t) => `<option value="${U.esc(t)}">`).join('')}</datalist>
      <button type="button" class="btn secundario pequeno" data-mais-end>+ Endereço de coleta</button>
      <p class="nota">O endereço do cliente é obrigatório. Use “+ Endereço de coleta” quando a máquina for retirada ou entregue em outro local do mesmo cliente.</p>`;
  };
  const renumerarEnderecos = (box) =>
    U.$$('[data-end]', box).forEach((d, i) => {
      d.querySelector('[data-rotulo]').textContent = i === 0 ? 'Endereço do cliente *' : `Endereço de coleta ${i + 1}`;
    });
  const ligarEnderecos = (raiz) => {
    const box = U.$('[data-enderecos]', raiz);
    const mais = U.$('[data-mais-end]', raiz);
    const atualizarBotao = () => (mais.disabled = U.$$('[data-end]', box).length >= MAX_END);
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tirar-end]');
      if (!b) return;
      b.closest('[data-end]').remove();
      renumerarEnderecos(box);
      atualizarBotao();
    });
    mais.addEventListener('click', () => {
      box.insertAdjacentHTML('beforeend', linhaEndereco('', U.$$('[data-end]', box).length));
      U.$$('[data-end] input', box).slice(-1)[0].focus();
      atualizarBotao();
    });
    atualizarBotao();
  };
  const lerEnderecos = (raiz) => U.$$('[data-end] input', raiz).map((i) => i.value.trim()).filter((t, i) => t || i === 0);
  const preencherEnderecoCliente = (raiz, cliente) => {
    const dl = U.$('#dl-enderecos', raiz);
    if (dl) dl.innerHTML = ((cliente && cliente.enderecos) || []).map((t) => `<option value="${U.esc(t)}">`).join('');
    const prim = U.$('[data-end] input', raiz);
    if (prim && !prim.value && cliente && cliente.endereco) prim.value = cliente.endereco;
  };

  Object.assign(telaPedidos, { textoRegra, ligarOrigemExterno, datalistTransportadoras, situacaoEstoque, resumoItens, faturadoLiquido, chaveCliente, contarPorCliente, LINK_VOLTAR, camposEnderecos, ligarEnderecos, lerEnderecos, preencherEnderecoCliente });
})(window.VDM);
