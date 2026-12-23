/* Pedidos: tela de detalhe de um pedido. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});
  const { abrirAnexo, anexosPendentes, avisarReserva, camposAnexo, chaveCliente, descartarArquivos, guardarArquivos, ligarCamposAnexo, linhaAnexoNovo, LINK_VOLTAR, modalCancelarFat, modalEditar, modalFaturar, modalPagamento, resumoItens, rotuloTipoAnexo, situacaoEstoque, tamanhoArquivo, camposEnderecos, ligarEnderecos, lerEnderecos } = telaPedidos;

  /** Regra do pedido ao lado da origem. O 1% do socio (10/12/2026) so aparece para quem ve todas as comissoes (sigilo). */
  const rotuloRegraPedido = (p) => {
    if (ST.vendaDoSocio(p)) return 'venda do Gustavo com a Nexa: não gera comissão';
    const regra = ST.regraDoPedido(p);
    const socio = ST.pode('comissao.ler_todas') && ST.sociosComissionados().length ? '1% do sócio ' + ST.sociosComissionados().map((v) => v.nome).join(' e ') : '';
    if (regra === 'SEM') return socio ? `vendedores sem comissão; ${socio}` : 'não gera comissão';
    return 'regra ' + regra + (socio ? ` + ${socio}` : '');
  };

  // ------------------------------------------------------------------ DETALHE
  function detalhe(el, id) {
    const st = S();
    const p = ST.pedido(id);
    if (!p || !ST.pedidosVisiveis().includes(p)) {
      el.innerHTML = `<div class="cartao"><p>Pedido não encontrado ou sem permissão de acesso.</p>${LINK_VOLTAR}</div>`;
      return;
    }
    const c = ST.cliente(p.clienteId);
    const fats = st.faturamentos.filter((f) => f.pedidoId === p.id);
    const comissoes = ST.comissoesVisiveis().filter((x) => x.pedidoId === p.id);
    const prevista = ST.parteVisivel(ST.comissaoPrevistaPedido(p));
    const pend = p.itens.reduce((s, i) => s + ST.pendenteItem(i), 0);
    const pago = p.pagamentos.filter((g) => g.status === 'PAGO').reduce((s, g) => s + g.valor, 0);
    const neg = p.negociacaoId ? ST.porId('negociacoes', p.negociacaoId) : null;
    // historico do pedido: o proprio pedido, seus faturamentos e seus pagamentos (o pagamento e o que reserva)
    const hist = st.auditoria
      .filter((a) => (a.entidade === 'pedido' && a.entidadeId === p.id) || (a.entidade === 'faturamento' && fats.some((f) => f.id === a.entidadeId)) || (a.entidade === 'pagamento' && p.pagamentos.some((g) => g.id === a.entidadeId)))
      .slice(-30)
      .reverse();
    const editavel = ST.podeEditarPedido(p) && p.status !== 'CANCELADO';
    const sit = situacaoEstoque(p);
    const pendentes = anexosPendentes(p.id);
    if (!editavel) {
      pendentes.incluir.length = 0;
      pendentes.excluir.clear();
    }
    const ends = ST.enderecosPedido(p);
    const outros = ST.pedidosVisiveis().filter((x) => x.id !== p.id && chaveCliente(x) === chaveCliente(p)).sort((a, b) => b.dataPedido.localeCompare(a.dataPedido));

    el.innerHTML = `
      ${LINK_VOLTAR}
      <div class="cabecalho-detalhe">
        <div>
          <h2>Pedido ${U.esc(ST.numeroPedido(p))} <small>${U.esc(ST.nomeEmpresa(p.empresaId))}</small></h2>
          <p>${ST.badgeStatusPedido(p)} ${sit.html} ${p.tipoNegocio && p.tipoNegocio !== 'VENDA' ? U.badge(ST.rotuloTipoNegocio(p.tipoNegocio), 'info') : ''} ${outros.length ? `<span class="badge info">Recompra · ${outros.length + 1} pedidos deste cliente</span>` : ''}</p>
        </div>
        <div class="acoes">
          ${ST.pode('faturamento.confirmar') && pend > 0 && p.status !== 'CANCELADO' ? (ST.pedidoPago(p) ? '<button class="btn primario" id="a-faturar">Faturar (saída do CD)</button>' : '<button class="btn primario" disabled title="Registre o pagamento (total ou parcial) antes de faturar">Faturar (aguardando pagamento)</button>') : ''}
          ${ST.pode('estoque.reservar') && p.status !== 'CANCELADO' && sit.cod === 'sem' ? '<button class="btn secundario" id="a-reservar">Reservar máquinas</button>' : ''}
          ${ST.pode('estoque.reservar') && p.status === 'EM_ABERTO' && p.itens.some((i) => ST.reservadoItem(i.id) > 0) ? '<button class="btn fantasma" id="a-liberar">Liberar reservas</button>' : ''}
          ${editavel ? '<button class="btn secundario" id="a-editar">Editar</button>' : ''}
          ${ST.pode('pedido.cancelar') && p.status === 'EM_ABERTO' && !fats.some((f) => f.status !== 'CANCELADO') ? '<button class="btn perigo" id="a-cancelar">Cancelar pedido</button>' : ''}
        </div>
      </div>
      ${
        ST.pedidoIncompleto(p)
          ? `<div class="alerta-inline" id="completar">
        <p><b>Dados a completar</b> (vieram em branco na planilha histórica): ${[!p.empresaId && 'empresa vendedora', !p.numero && 'nº do pedido'].filter(Boolean).join(' e ')}. Preencha quando souber; o que já foi informado não muda por aqui e a alteração fica na auditoria.</p>
        ${
          ST.podeEditarPedido(p)
            ? `<div class="linha-form">
          ${!p.empresaId ? `<label>Empresa vendedora<select id="c-empresa">${U.options(st.empresas.filter((e) => e.ativo !== false).map((e) => ({ value: e.id, label: e.nome })), '', 'Selecione…')}</select></label>` : ''}
          ${!p.numero ? '<label>Nº do pedido<input id="c-numero" maxlength="40"></label>' : ''}
          <button class="btn primario" id="a-completar">Salvar dados</button>
        </div>`
            : '<p class="nota">Peça ao vendedor responsável ou ao administrador para completar.</p>'
        }
      </div>`
          : ''
      }
      <div class="grade-detalhe">
        <div class="cartao">
          <h3>Dados do pedido</h3>
          <dl class="dados">
            <dt>Data</dt><dd>${U.fmtDate(p.dataPedido)}</dd>
            <dt>Processo</dt><dd>${U.esc(p.processo || '—')}</dd>
            <dt>Tipo de negócio</dt><dd>${U.esc(ST.rotuloTipoNegocio(p.tipoNegocio || 'VENDA'))}</dd>
            <dt>Origem</dt><dd>${U.esc(ST.rotuloOrigem(p.origem))} <small class="mudo">(${rotuloRegraPedido(p)})</small></dd>
            <dt>Vendedor interno</dt><dd>${U.esc(ST.nomeVendedor(p.vendedorInternoId))}</dd>
            <dt>Vendedor externo</dt><dd>${U.esc(p.vendedorExternoId ? ST.nomeVendedor(p.vendedorExternoId) : '—')}</dd>
            <dt>Transportadora</dt><dd>${U.esc(p.transportadora || '—')}${p.rastreio ? ` <small class="mudo">· rastreio ${U.esc(p.rastreio)}</small>` : ''}</dd>
            <dt>Negociação</dt><dd>${neg ? `<a href="#/negociacoes">#${neg.id} – ${U.esc(ST.STATUS_NEGOCIACAO[neg.status])}</a>` : '—'}</dd>
            <dt>Observações</dt><dd>${U.esc(p.observacoes || '—')}</dd>
            ${p.motivoCancelamento ? `<dt>Motivo do cancelamento</dt><dd>${U.esc(p.motivoCancelamento)}</dd>` : ''}
            ${p.origemImportacao ? `<dt>Origem do registro</dt><dd>Importado (${U.esc(p.origemImportacao)})</dd>` : ''}
          </dl>
        </div>
        <div class="cartao">
          <h3>Cliente</h3>
          <dl class="dados">
            <dt>Nome</dt><dd>${U.esc(c.nome)}</dd>
            <dt>CPF/CNPJ</dt><dd>${U.esc(c.documento || '—')}</dd>
            <dt>UF / cidade</dt><dd>${U.esc([c.uf, c.cidade].filter(Boolean).join(' – ') || '—')}</dd>
            <dt>Telefone</dt><dd>${U.esc(c.telefone || '—')}</dd>
            <dt>Segmento</dt><dd>${U.esc(c.segmento || '—')}</dd>
          </dl>
          <h4 class="sub-cartao">Endereços</h4>
          ${
            ends.length
              ? `<dl class="dados">${ends.map((e, i) => `<dt>${U.esc(ST.rotuloEndereco(e, i))}</dt><dd>${U.esc(e.texto)}</dd>`).join('')}</dl>`
              : `<p class="alerta-inline"><b>Sem endereço.</b> ${p.origemImportacao ? 'O endereço veio em branco na planilha histórica.' : ''} Informe pelo menos o endereço do cliente.</p>`
          }
          ${p.status !== 'CANCELADO' ? `<button class="btn secundario pequeno" id="a-enderecos">${ends.length ? 'Editar endereços' : 'Informar endereço'}</button>` : ''}
        </div>
      </div>

      <div class="cartao">
        <h3>Itens</h3>
        <div class="rolagem"><table class="tabela compacta">
          <thead><tr><th>Modelo</th><th class="num">Qtd vendida</th><th class="num">Faturada (saiu do CD)</th><th class="num">Cancelada</th><th class="num">A faturar</th><th class="num">Reservada no CD</th><th class="num">Reservada no futuro</th><th class="num">Unitário</th><th class="num">Total</th></tr></thead>
          <tbody>${p.itens
            .map(
              (i) => `<tr><td>${U.esc(ST.codigoModelo(i.modeloId))}</td><td class="num">${i.quantidade}</td><td class="num">${i.qtdFaturada}</td><td class="num">${i.qtdCancelada}</td><td class="num">${ST.pendenteItem(i)}</td><td class="num">${ST.reservadoItem(i.id, 'DISPONIVEL')}</td><td class="num">${ST.reservadoItem(i.id, 'FUTURO')}</td><td class="num">${U.brl(i.valorUnitario)}</td><td class="num">${U.brl(i.valorTotal)}</td></tr>`
            )
            .join('')}</tbody>
          <tfoot><tr><td colspan="8">Total</td><td class="num"><b>${U.brl(p.valorTotal)}</b></td></tr></tfoot>
        </table></div>
      </div>

      <div class="cartao">
        <h3>Faturamentos</h3>
        ${fats.length
          ? `<div class="rolagem"><table class="tabela compacta"><thead><tr><th>Data</th><th>NF</th><th>Itens</th><th>Saiu de (Invoice / lote)</th><th class="num">Valor</th><th class="num">Cancelado</th><th>Status</th><th>Confirmado por</th><th></th></tr></thead><tbody>
            ${fats
              .map(
                (f) => `<tr>
                <td>${U.fmtDate(f.data)}</td><td>${U.esc(f.nf || '—')}</td>
                <td>${f.itens.map((fi) => `${fi.quantidade}× ${U.esc(ST.codigoModelo(fi.modeloId))}`).join(', ')}</td>
                <td><small>${origemFaturamento(f)}</small></td>
                <td class="num">${U.brl(f.itens.reduce((s, x) => s + x.valor, 0))}</td>
                <td class="num">${U.brl(f.itens.reduce((s, x) => s + x.valorCancelado, 0))}</td>
                <td>${U.badge({ CONFIRMADO: 'Confirmado', CANCELADO_PARCIAL: 'Cancelado parcial', CANCELADO: 'Cancelado' }[f.status], f.status === 'CONFIRMADO' ? 'ok' : 'neutro')}${f.divergente ? ' ' + U.badge('Autorizado ADM', 'aviso') : ''}${f.legado ? ' ' + U.badge('Carga histórica', 'neutro') : ''}</td>
                <td>${U.esc(ST.nomeUsuario(f.confirmadoPor))}<br><small class="mudo">${U.fmtDateTime(f.confirmadoEm)}</small></td>
                <td>${ST.pode('faturamento.cancelar') && f.status !== 'CANCELADO' ? `<button class="btn fantasma pequeno" data-cancfat="${f.id}">Cancelar / estornar</button>` : ''}</td>
              </tr>`
              )
              .join('')}</tbody></table></div>`
          : '<p class="mudo">Ainda não faturado. Pedidos sem faturamento não geram comissão.</p>'}
      </div>

      ${outros.length ? `<div class="cartao"><h3>Outros pedidos deste cliente <small>recompra · mesmo nome de cliente</small></h3>
        <table class="tabela compacta"><thead><tr><th>Nº</th><th>Data</th><th>Itens</th><th class="num">Valor</th><th>Status</th></tr></thead><tbody>
        ${outros.map((x) => `<tr><td><a href="#/pedidos/${x.id}">${U.esc(ST.numeroPedido(x))}</a></td><td>${U.fmtDate(x.dataPedido)}</td><td>${U.esc(resumoItens(x))}</td><td class="num">${U.brl(x.valorTotal)}</td><td>${ST.badgeStatusPedido(x)}</td></tr>`).join('')}
        </tbody></table></div>` : ''}

      <div class="grade-detalhe">
        <div class="cartao">
          <h3>Pagamentos <small>recebido ${U.brl(pago)} de ${U.brl(p.valorTotal)}${ST.saldoAReceber(p) > 0 ? ` · <b>a receber ${U.brl(ST.saldoAReceber(p))}</b>` : ''}</small></h3>
          <table class="tabela compacta"><thead><tr><th>Forma</th><th class="num">Valor</th><th class="num">Parc.</th><th>Status</th><th>Pago em</th><th>Previsão</th><th></th></tr></thead><tbody>
            ${p.pagamentos.map((g) => `<tr><td>${U.esc(g.forma)}</td><td class="num">${U.brl(g.valor)}</td><td class="num">${g.parcelas || 1}</td><td>${U.badge(g.status === 'PAGO' ? 'Pago' : 'Pendente', g.status === 'PAGO' ? 'ok' : 'aviso')}</td><td>${U.fmtDate(g.data) || '—'}</td><td>${g.status === 'PENDENTE' ? U.fmtDate(g.previsao) || '<span class="mudo">não informada</span>' : '—'}</td><td>${editavel && g.status === 'PENDENTE' ? `<button class="btn fantasma pequeno" data-pago="${g.id}">Marcar pago</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="vazio">Sem pagamentos registrados.</td></tr>'}
          </tbody></table>
          ${editavel ? '<button class="btn secundario pequeno" id="a-pag">+ Registrar pagamento</button>' : ''}
        </div>
        <div class="cartao">
          <h3>Anexos</h3>
          <ul class="lista-anexos">${ST.anexosAtivos(p)
            .map((a) => {
              const sai = pendentes.excluir.has(a.id);
              return `<li class="${sai ? 'a-excluir' : ''}"><span>📎 <b>${U.esc(a.nome)}</b> <small class="mudo">${rotuloTipoAnexo(a.tipo)}${a.tamanho ? ' · ' + tamanhoArquivo(a.tamanho) : ''} · ${U.fmtDateTime(a.em)} · ${U.esc(ST.nomeUsuario(a.por))}</small>${a.chave ? '' : '<br><small class="mudo">só o nome foi registrado (anexado antes desta versão): anexe o arquivo de novo para poder abri-lo</small>'}</span>
                <span class="acoes-anexo">${sai ? `<span class="badge erro">Será excluído ao salvar</span><button type="button" class="btn fantasma pequeno" data-desfazer-anexo="${a.id}">Desfazer</button>` : `${a.chave ? `<button type="button" class="btn secundario pequeno" data-abrir-anexo="${a.id}">Abrir</button><button type="button" class="btn fantasma pequeno" data-baixar-anexo="${a.id}">Baixar</button>` : ''}${editavel ? `<button type="button" class="btn fantasma pequeno excluir" data-excluir-anexo="${a.id}">Excluir</button>` : ''}`}</span></li>`;
            })
            .concat(pendentes.incluir.map((a, i) => linhaAnexoNovo(a, i)))
            .join('') || '<li class="mudo">Nenhum anexo.</li>'}</ul>
          ${editavel ? `${camposAnexo()}
          <div class="salvar-anexos">
            <span class="mudo">${pendentes.incluir.length || pendentes.excluir.size ? '<b>Há alterações não salvas.</b>' : 'Nenhuma alteração pendente.'}</span>
            <button type="button" class="btn secundario" id="a-descartar-anexos" ${pendentes.incluir.length || pendentes.excluir.size ? '' : 'disabled'}>Descartar</button>
            <button type="button" class="btn primario" id="a-salvar-anexos" ${pendentes.incluir.length || pendentes.excluir.size ? '' : 'disabled'}>Salvar alterações</button>
          </div>` : ''}
        </div>
      </div>
      ${comissoes.length || prevista.length ? `<div class="cartao"><h3>Comissões${ST.pode('comissao.ler_todas') ? '' : ' <small>somente a sua parte</small>'}</h3>
        ${comissoes.length ? `<table class="tabela compacta"><thead><tr><th>Vendedor</th><th>Papel</th><th>Regra</th><th class="num">Base</th><th class="num">Calculada</th><th class="num">Final</th><th>Status</th><th>Pago em</th></tr></thead><tbody>
        ${comissoes.map((x) => `<tr><td>${U.esc(ST.nomeVendedor(x.vendedorId))}</td><td>${ST.rotuloPapel(x.papel)}</td><td>${U.esc(ST.descricaoRegra(x))}</td><td class="num">${x.tipo === 'PERCENTUAL' ? U.brl(x.baseValor) : x.baseQtd + ' máq.'}</td><td class="num">${U.brl(x.valorCalculado)}</td><td class="num">${U.brl(ST.valorFinal(x))}</td><td>${U.badge(ST.rotuloStatusComissao(x.status), x.status === 'PAGA' ? 'ok' : x.status === 'PENDENTE' ? 'erro' : 'aviso')}</td><td>${U.fmtDate(x.dataPagamento) || '—'}</td></tr>`).join('')}
        </tbody></table>` : ''}
        ${prevista.length ? `<p class="nota">Ainda não faturado: comissão prevista de ${prevista.map((x) => `<b>${U.brl(x.valor)}</b> para ${U.esc(ST.nomeVendedor(x.vendedorId))}`).join(' e ')} (só é gerada quando faturar).</p>` : ''}
      </div>` : ''}

      <div class="cartao"><h3>Histórico</h3>
        <ul class="historico">${hist.map((a) => `<li><small class="mudo">${U.fmtDateTime(a.em)} · ${U.esc(ST.nomeUsuario(a.usuarioId))}</small> — ${U.esc(a.operacao)}${a.campo ? ` <b>${U.esc(a.campo)}</b>` : ''}${a.antes ? `: ${U.esc(a.antes)} →` : ''} ${U.esc(a.depois || '')}${a.justificativa ? ` <i>(“${U.esc(a.justificativa)}”)</i>` : ''}</li>`).join('') || '<li class="mudo">Sem registros.</li>'}</ul>
      </div>`;

    const on = (sel, fn) => {
      const x = U.$(sel);
      if (x) x.addEventListener('click', fn);
    };
    on('#a-faturar', () => modalFaturar(p));
    on('#a-reservar', () => {
      try {
        const r = ST.reservarPedido(p.id);
        const falta = r.reduce((s, x) => s + x.falta, 0);
        U.toast(falta ? `Reserva parcial: faltam ${falta} máquina(s) no disponível e no futuro.` : 'Máquinas reservadas.', falta ? 'aviso' : 'ok');
        V.atualizar();
      } catch (e) {
        U.toast(e.message, 'erro');
      }
    });
    on('#a-liberar', () =>
      U.pedirJustificativa('Liberar reservas', 'As máquinas reservadas para este pedido voltarão a ficar livres.', (j) => {
        ST.liberarReservasPedido(p.id, j);
        U.toast('Reservas liberadas.');
        V.atualizar();
      })
    );
    on('#a-cancelar', () =>
      U.pedirJustificativa('Cancelar pedido', `O pedido ${U.esc(ST.numeroPedido(p))} será cancelado e as reservas, liberadas. O registro não é excluído.`, (j) => {
        ST.cancelarPedido(p.id, j);
        U.toast('Pedido cancelado.');
        V.atualizar();
      })
    );
    on('#a-editar', () => modalEditar(p));
    on('#a-completar', () => {
      const emp = U.$('#c-empresa');
      const num = U.$('#c-numero');
      try {
        ST.completarPedido(p.id, { empresaId: emp ? emp.value : '', numero: num ? num.value : '' });
        U.toast('Dados do pedido completados.');
        V.atualizar();
      } catch (e) {
        U.toast(e.message, 'erro');
      }
    });
    on('#a-pag', () => modalPagamento(p));
    on('#a-enderecos', () => {
      const dlg = U.modal(
        `Endereços – pedido ${U.esc(ST.numeroPedido(p))}`,
        `<p class="nota">Cliente: <b>${U.esc(c.nome)}</b>. A alteração fica registrada no histórico do pedido e na auditoria.</p>${camposEnderecos(ends.map((e) => e.texto), c.enderecos || [])}`,
        [
          { rotulo: 'Cancelar', classe: 'secundario' },
          {
            rotulo: 'Salvar endereços',
            onClick: (d) => {
              ST.salvarEnderecos(p.id, lerEnderecos(d));
              U.toast('Endereços salvos.');
              V.atualizar();
            },
          },
        ]
      );
      ligarEnderecos(dlg);
    });
    U.$$('[data-pago]').forEach((b) =>
      b.addEventListener('click', () => {
        const g = p.pagamentos.find((x) => x.id === Number(b.dataset.pago));
        U.modal(
          'Marcar pagamento como pago',
          `<p>${U.esc(g.forma)} · <b>${U.brl(g.valor)}</b>${g.previsao ? ` · previsto para ${U.fmtDate(g.previsao)}` : ''}</p>
           <label class="campo"><span>Data em que o cliente pagou</span><input type="date" name="data" value="${U.today()}"></label>`,
          [
            { rotulo: 'Cancelar', classe: 'secundario' },
            {
              rotulo: 'Marcar como pago',
              onClick: (dlg) => {
                avisarReserva(ST.marcarPagamentoPago(p.id, g.id, U.$('[name=data]', dlg).value));
                V.atualizar();
              },
            },
          ]
        );
      })
    );
    U.$$('[data-cancfat]').forEach((b) => b.addEventListener('click', () => modalCancelarFat(Number(b.dataset.cancfat))));
    U.$$('[data-abrir-anexo]').forEach((b) => b.addEventListener('click', () => abrirAnexo(p.id, Number(b.dataset.abrirAnexo), false)));
    U.$$('[data-baixar-anexo]').forEach((b) => b.addEventListener('click', () => abrirAnexo(p.id, Number(b.dataset.baixarAnexo), true)));
    const limparPendentes = () => {
      pendentes.incluir.length = 0;
      pendentes.excluir.clear();
    };
    U.$$('[data-excluir-anexo]').forEach((b) =>
      b.addEventListener('click', () => {
        pendentes.excluir.add(Number(b.dataset.excluirAnexo));
        V.atualizar();
      })
    );
    U.$$('[data-desfazer-anexo]').forEach((b) =>
      b.addEventListener('click', () => {
        pendentes.excluir.delete(Number(b.dataset.desfazerAnexo));
        V.atualizar();
      })
    );
    U.$$('[data-retirar-novo]').forEach((b) =>
      b.addEventListener('click', () => {
        pendentes.incluir.splice(Number(b.dataset.retirarNovo), 1);
        V.atualizar();
      })
    );
    if (editavel) ligarCamposAnexo(pendentes.incluir, V.atualizar);
    on('#a-descartar-anexos', () => {
      limparPendentes();
      V.atualizar();
    });
    on('#a-salvar-anexos', async () => {
      const bt = U.$('#a-salvar-anexos');
      bt.disabled = true;
      let guardados = [];
      try {
        guardados = await guardarArquivos(pendentes.incluir);
        ST.salvarAnexos(p.id, { incluir: guardados, excluir: [...pendentes.excluir] });
        limparPendentes();
        U.toast('Alterações salvas.');
        V.atualizar();
      } catch (e) {
        descartarArquivos(guardados);
        U.toast(e.message, 'erro');
        bt.disabled = false;
      }
    });
    on('.btn-voltar', (e) => {
      if (!pendentes.incluir.length && !pendentes.excluir.size) return;
      if (window.confirm('Há anexos não salvos neste pedido. Sair sem salvar?')) limparPendentes();
      else e.preventDefault();
    });
  }

  /** De qual Invoice/lote sairam as maquinas do faturamento (texto para a tabela). */
  function origemFaturamento(f) {
    if (f.legado) return '<span class="mudo">carga histórica (antes do sistema)</span>';
    const partes = f.itens.flatMap((fi) => ST.origemFaturamentoItem(f.id, fi.itemId).map((o) => `${o.qtd}× ${U.esc(ST.codigoModelo(fi.modeloId))} – ${o.lote && ST.lote(o.lote).invoiceId ? `<a href="#/invoices">${U.esc(o.rotulo)}</a>` : U.esc(o.rotulo)}`));
    return partes.join('<br>') || '<span class="mudo">—</span>';
  }

  Object.assign(telaPedidos, { detalhe });
})(window.VDM);
