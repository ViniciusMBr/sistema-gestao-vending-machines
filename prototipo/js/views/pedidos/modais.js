/* Pedidos: janelas de faturamento, cancelamento, edicao e pagamento. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});
  const { datalistTransportadoras, ligarOrigemExterno, textoRegra } = telaPedidos;

  /** Mensagem apos um pagamento: mostra o que foi reservado ({d, f, falta}). */
  function avisarReserva(r) {
    if (!r || !(r.d + r.f + r.falta)) return U.toast('Pagamento registrado.');
    const partes = [];
    if (r.d) partes.push(`${r.d} no CD`);
    if (r.f) partes.push(`${r.f} no estoque futuro`);
    U.toast(`Pagamento registrado: máquinas reservadas${partes.length ? ' (' + partes.join(', ') + ')' : ''}.${r.falta ? ` Faltam ${r.falta} máquina(s) sem estoque.` : ''}`, r.falta ? 'aviso' : 'ok');
  }

  // ------------------------------------------------------------------ MODAIS
  function modalFaturar(p) {
    const linhas = p.itens.filter((i) => ST.pendenteItem(i) > 0);
    const saldo = ST.saldoAReceber(p);
    const corpo = `
      ${saldo > 0 ? `<div class="alerta-inline"><p><b>Atenção: o cliente ainda deve ${U.brl(saldo)}</b>${ST.previsaoSaldo(p) ? ` (previsão de pagamento: ${U.fmtDate(ST.previsaoSaldo(p))})` : ''}. A regra permite faturar com a entrada paga; confirme se o saldo já foi acertado antes da saída da máquina.</p></div>` : ''}
      <p>Informe o que está sendo <b>efetivamente faturado</b>. O faturamento registra a <b>saída das máquinas do CD</b> (saem do Estoque reservado) e é a base da comissão: só essa quantidade gera comissão.</p>
      <table class="tabela compacta"><thead><tr><th>Modelo</th><th class="num">A faturar</th><th class="num">No CD p/ faturar</th><th class="num">Qtd a faturar</th><th class="num">Valor faturado (R$)</th><th>Sai de qual Invoice / lote</th></tr></thead><tbody>
      ${linhas
        .map((i) => {
          const ctrl = (ST.modelo(i.modeloId) || {}).controlaEstoque;
          const pode = ST.podeFaturarItem(i);
          const lotes = ctrl ? ST.lotesNoCD(i.modeloId) : [];
          return `<tr data-item="${i.id}" data-unit="${i.valorUnitario}">
            <td>${U.esc(ST.codigoModelo(i.modeloId))}</td><td class="num">${ST.pendenteItem(i)}</td>
            <td class="num">${pode}${ctrl && pode < ST.pendenteItem(i) ? ' <span class="badge erro" title="Máquina ainda não chegou ao CD">aguardando chegada</span>' : ''}</td>
            <td class="num"><input type="number" class="curto" name="qtd" min="0" max="${ST.pendenteItem(i)}" value="${pode}"></td>
            <td class="num"><input type="number" class="medio" name="valor" step="0.01" min="0" value="${(i.valorUnitario * pode).toFixed(2)}"></td>
            <td>${lotes.length ? `<select name="lote">${U.options(lotes.map((l) => ({ value: l.id, label: `${l.rotulo} (${l.saldo} no CD)` })), '', lotes.length > 1 ? 'Automático: a mais antiga primeiro' : null)}</select>` : '<span class="mudo">—</span>'}</td>
          </tr>`;
        })
        .join('')}</tbody></table>
      <p class="nota">A Invoice/lote fica registrada na saída e aparece no pedido, na Invoice e nos relatórios. Se o lote escolhido não tiver máquinas suficientes, o restante sai do mais antigo.</p>
      <div class="grade-campos">
        <label class="campo"><span>Data do faturamento</span><input type="date" name="data" value="${U.today()}"></label>
        <label class="campo"><span>Nº da nota fiscal</span><input name="nf"></label>
      </div>
      <div id="diverg" class="alerta-inline oculto">
        <p><b>Condição diferente do pedido.</b> O valor unitário faturado difere do valor do pedido. É necessária autorização de um ADM com justificativa.</p>
        <label class="campo"><span>Justificativa (obrigatória)</span><textarea name="just" rows="2"></textarea></label>
      </div>
      <p class="nota">Comissão (origem “${U.esc(ST.rotuloOrigem(p.origem))}”): ${U.esc(textoRegra(p.origem, p.vendedorExternoId, p.vendedorInternoId))} Entra no ciclo de comissão da data do faturamento (dia 20 ao dia 19).</p>`;
    U.modal(
      `Faturar pedido ${ST.numeroPedido(p)}`,
      corpo,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Confirmar faturamento',
          onClick: (dlg) => {
            const ls = U.$$('tr[data-item]', dlg).map((tr) => ({ itemId: Number(tr.dataset.item), qtd: Number(tr.querySelector('[name=qtd]').value), valor: tr.querySelector('[name=valor]').value, lote: (tr.querySelector('[name=lote]') || {}).value || null }));
            ST.faturar(p.id, ls, { data: U.$('[name=data]', dlg).value, nf: U.$('[name=nf]', dlg).value, justificativa: U.$('[name=just]', dlg).value.trim() });
            U.toast('Faturamento confirmado: máquinas saíram do CD e comissões calculadas.');
            V.atualizar();
          },
        },
      ],
      {
        largo: true,
        aoAbrir: (dlg) => {
          const verificar = () => {
            let div = false;
            U.$$('tr[data-item]', dlg).forEach((tr) => {
              const q = Number(tr.querySelector('[name=qtd]').value);
              const v = Number(tr.querySelector('[name=valor]').value);
              if (q > 0 && Math.abs(v / q - Number(tr.dataset.unit)) > 0.01) div = true;
            });
            U.$('#diverg', dlg).classList.toggle('oculto', !div);
          };
          U.$$('tr[data-item] [name=qtd]', dlg).forEach((inp) =>
            inp.addEventListener('input', () => {
              const tr = inp.closest('tr');
              tr.querySelector('[name=valor]').value = (Number(tr.dataset.unit) * Number(inp.value || 0)).toFixed(2);
              verificar();
            })
          );
          U.$$('tr[data-item] [name=valor]', dlg).forEach((inp) => inp.addEventListener('input', verificar));
        },
      }
    );
  }

  function modalCancelarFat(fatId) {
    const f = ST.porId('faturamentos', fatId);
    const corpo = `
      <p>As máquinas faturadas já saíram do CD: no cancelamento elas voltam ao <b>Estoque disponível</b> como <b>devolução</b>. A <b>comissão é estornada</b> proporcionalmente; se já foi paga (ou o ciclo está fechado), o valor é descontado do próximo ciclo do vendedor.</p>
      <table class="tabela compacta"><thead><tr><th>Modelo</th><th class="num">Faturado</th><th class="num">Já cancelado</th><th class="num">Cancelar agora</th></tr></thead><tbody>
      ${f.itens.map((fi) => `<tr data-fi="${fi.id}"><td>${U.esc(ST.codigoModelo(fi.modeloId))}</td><td class="num">${fi.quantidade}</td><td class="num">${fi.qtdCancelada}</td><td class="num"><input type="number" class="curto" min="0" max="${fi.quantidade - fi.qtdCancelada}" value="${fi.quantidade - fi.qtdCancelada}"></td></tr>`).join('')}
      </tbody></table>
      <label class="campo"><span>Motivo (obrigatório)</span><textarea name="motivo" rows="2"></textarea></label>`;
    U.modal('Cancelar / estornar faturamento', corpo, [
      { rotulo: 'Voltar', classe: 'secundario' },
      {
        rotulo: 'Confirmar cancelamento',
        classe: 'perigo',
        onClick: (dlg) => {
          const ls = U.$$('tr[data-fi]', dlg).map((tr) => ({ fatItemId: Number(tr.dataset.fi), qtd: Number(tr.querySelector('input').value) }));
          ST.cancelarFaturamento(fatId, ls, U.$('[name=motivo]', dlg).value.trim());
          U.toast('Faturamento cancelado. Estoque devolvido e comissão estornada.');
          V.atualizar();
        },
      },
    ]);
  }

  function modalEditar(p) {
    const st = S();
    const faturado = p.itens.some((i) => i.qtdFaturada > 0);
    const modelosAtivos = st.modelos.filter((m) => m.ativo);
    const corpo = `
      ${faturado ? '<p class="nota">Pedido com faturamento: origem e vendedores ficam bloqueados (afetam comissões já calculadas).</p>' : ''}
      <div class="grade-campos">
        <label class="campo"><span>Processo</span><input name="processo" value="${U.esc(p.processo || '')}"></label>
        <label class="campo"><span>Tipo de negócio</span><select name="tipoNegocio">${U.options(ST.TIPOS_NEGOCIO, p.tipoNegocio || 'VENDA')}</select></label>
        <label class="campo"><span>Origem</span><select name="origem" ${faturado ? 'disabled' : ''}>${U.options(ST.ORIGENS, p.origem)}</select></label>
        <label class="campo"><span>Vendedor interno</span><select name="vendedorInternoId" ${faturado || !ST.pode('pedido.editar_todos') ? 'disabled' : ''}>${U.options(st.vendedores.filter((v) => v.categoria === 'INTERNO' && (v.ativo || v.id === p.vendedorInternoId)).map((v) => ({ value: v.id, label: v.nome + (v.ativo ? '' : ' (inativo)') })), p.vendedorInternoId)}</select></label>
        <label class="campo"><span>Vendedor externo (opcional)</span><select name="vendedorExternoId" ${faturado ? 'disabled' : ''}>${U.options(st.vendedores.filter((v) => v.categoria === 'EXTERNO' && (v.ativo || v.id === p.vendedorExternoId)).map((v) => ({ value: v.id, label: v.nome + (v.ativo ? '' : ' (inativo)') })), p.vendedorExternoId || '', 'Nenhum')}</select></label>
        <label class="campo"><span>Transportadora</span><input name="transportadora" list="dl-transp" autocomplete="off" value="${U.esc(p.transportadora || '')}"></label>
        <label class="campo"><span>Código de rastreio</span><input name="rastreio" value="${U.esc(p.rastreio || '')}"></label>
      </div>
      ${datalistTransportadoras()}
      <fieldset><legend>Modelo e valor da VDM</legend>
        <table class="tabela compacta"><thead><tr><th class="num">Qtd</th><th>Modelo</th><th class="num">Valor total (R$)</th><th></th></tr></thead><tbody>
        ${p.itens
          .map((i) => {
            const opts = modelosAtivos.some((m) => m.id === i.modeloId) ? modelosAtivos : modelosAtivos.concat([ST.modelo(i.modeloId)]);
            return `<tr><td class="num">${i.quantidade}</td><td><select data-modelo-item="${i.id}" ${i.qtdFaturada > 0 ? 'disabled' : ''}>${U.options(opts.map((m) => ({ value: m.id, label: m.codigo })), i.modeloId)}</select></td><td class="num"><input type="number" class="medio" step="0.01" min="0" data-valor-item="${i.id}" value="${i.valorTotal.toFixed(2)}" ${i.qtdFaturada > 0 ? 'disabled' : ''}></td><td class="mudo">${i.qtdFaturada > 0 ? 'já faturado: não pode ser alterado' : ''}</td></tr>`;
          })
          .join('')}
        </tbody></table>
        <p class="nota">Ao trocar o modelo, a reserva do modelo anterior é liberada e, se o pedido já tiver pagamento, o novo modelo é reservado. O novo total não pode ficar abaixo do que já foi lançado em pagamentos. As alterações ficam registradas na auditoria.</p>
      </fieldset>
      <label class="campo"><span>Observações</span><textarea name="observacoes" rows="3">${U.esc(p.observacoes || '')}</textarea></label>`;
    U.modal('Editar pedido ' + ST.numeroPedido(p), corpo, [
      { rotulo: 'Cancelar', classe: 'secundario' },
      {
        rotulo: 'Salvar alterações',
        onClick: (dlg) => {
          const g = (n) => U.$(`[name=${n}]`, dlg);
          const campos = { processo: g('processo').value, observacoes: g('observacoes').value, tipoNegocio: g('tipoNegocio').value, transportadora: g('transportadora').value.trim(), rastreio: g('rastreio').value.trim() };
          if (!faturado) {
            campos.origem = g('origem').value;
            campos.vendedorExternoId = g('vendedorExternoId').value || null;
            if (ST.pode('pedido.editar_todos')) campos.vendedorInternoId = g('vendedorInternoId').value;
          }
          campos.modelos = {};
          U.$$('[data-modelo-item]', dlg).forEach((s) => {
            if (!s.disabled) campos.modelos[s.dataset.modeloItem] = Number(s.value);
          });
          campos.valores = {};
          U.$$('[data-valor-item]', dlg).forEach((i) => {
            if (!i.disabled) campos.valores[i.dataset.valorItem] = i.value;
          });
          ST.editarPedido(p.id, campos);
          U.toast('Pedido atualizado (alterações registradas na auditoria).');
          V.atualizar();
        },
      },
    ], { aoAbrir: (dlg) => ligarOrigemExterno(U.$('[name=origem]', dlg), U.$('[name=vendedorExternoId]', dlg), null, faturado, U.$('[name=vendedorInternoId]', dlg)) });
  }

  function modalPagamento(p) {
    // valor ainda nao lancado (pagos + pendentes nao podem passar do total)
    const saldo = Math.max(0, U.round2(p.valorTotal - p.pagamentos.reduce((s, g) => s + g.valor, 0)));
    const corpo = `<p class="nota">Saldo ainda não pago: <b>${U.brl(ST.saldoAReceber(p))}</b>${saldo < ST.saldoAReceber(p) ? ` (parte dele já lançada como pendente: use “Marcar pago” na linha)` : ''}. A soma dos pagamentos não pode passar do total do pedido (${U.brl(p.valorTotal)}).</p>
    <div class="grade-campos">
      <label class="campo"><span>Forma</span><select name="forma">${U.options(ST.FORMAS_PAGAMENTO.map((x) => ({ value: x, label: x })), 'PIX')}</select></label>
      <label class="campo"><span>Valor (R$)</span><input type="number" step="0.01" min="0" name="valor" value="${saldo > 0 ? saldo.toFixed(2) : ''}"></label>
      <label class="campo"><span>Parcelas</span><input type="number" min="1" value="1" name="parcelas"></label>
      <label class="campo"><span>Status</span><select name="status"><option value="PAGO">Pago</option><option value="PENDENTE">Pendente</option></select></label>
      <label class="campo"><span id="rot-data-pag">Data do pagamento</span><input type="date" name="data" value="${U.today()}"></label>
    </div>`;
    U.modal(
      'Registrar pagamento',
      corpo,
      [
        { rotulo: 'Cancelar', classe: 'secundario' },
        {
          rotulo: 'Salvar alterações',
          onClick: (dlg) => {
            const g = (n) => U.$(`[name=${n}]`, dlg).value;
            avisarReserva(ST.registrarPagamento(p.id, { forma: g('forma'), valor: g('valor'), parcelas: g('parcelas'), status: g('status'), data: g('data') }));
            V.atualizar();
          },
        },
      ],
      {
        aoAbrir: (dlg) => {
          const st = U.$('[name=status]', dlg);
          const dt = U.$('[name=data]', dlg);
          st.addEventListener('change', () => {
            const pago = st.value === 'PAGO';
            U.$('#rot-data-pag', dlg).textContent = pago ? 'Data do pagamento' : 'Previsão de pagamento';
            dt.value = pago ? U.today() : '';
          });
        },
      }
    );
  }

  Object.assign(telaPedidos, { avisarReserva, modalFaturar, modalCancelarFat, modalEditar, modalPagamento });
})(window.VDM);
