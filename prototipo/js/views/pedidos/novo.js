/* Pedidos: formulario de pedido novo. */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const S = () => ST.estado();
  const telaPedidos = (V.telaPedidos = V.telaPedidos || {});
  const { camposAnexo, datalistTransportadoras, descartarArquivos, guardarArquivos, ligarCamposAnexo, ligarOrigemExterno, linhaAnexoNovo, LINK_VOLTAR, textoRegra, camposEnderecos, ligarEnderecos, lerEnderecos, preencherEnderecoCliente } = telaPedidos;

  // ------------------------------------------------------------------ NOVO PEDIDO
  function formNovo(el) {
    const st = S();
    const u = ST.usuarioAtual();
    const soProprio = !ST.pode('pedido.editar_todos') && !!u.vendedorId;
    const internos = st.vendedores.filter((v) => v.categoria === 'INTERNO' && v.ativo);
    const externos = st.vendedores.filter((v) => v.categoria === 'EXTERNO' && v.ativo);
    const maquinas = st.modelos.filter((m) => m.ativo);
    const saldos = ST.saldos();
    const optModelos = U.options(maquinas.map((m) => ({ value: m.id, label: m.codigo })), '', 'Selecione…');

    el.innerHTML = `
      ${LINK_VOLTAR}
      <form class="cartao formulario" id="f-novo" novalidate>
        <h2>Adicionar pedido</h2>
        <p class="nota">Quando o cliente <b>paga (total ou parcialmente)</b>, as máquinas do pedido passam do <b>Estoque disponível</b> para o <b>Estoque reservado</b>. Se não houver no CD, a reserva é feita sobre o <b>Estoque futuro</b> e a máquina já chega reservada. Pedido sem pagamento confirmado não reserva. A máquina sai do CD no <b>faturamento</b>, que também é a base da comissão.</p>
        <div class="grade-campos">
          <label class="campo"><span>Empresa vendedora *</span><select name="empresaId" required>${U.options(st.empresas.map((e) => ({ value: e.id, label: e.nome })), '', 'Selecione…')}</select></label>
          <label class="campo"><span>Nº do pedido *</span><input name="numero" required></label>
          <label class="campo"><span>Processo (opcional)</span><input name="processo" placeholder="VDM 0007/26"></label>
          <label class="campo"><span>Data do pedido *</span><input type="date" name="dataPedido" value="${U.today()}" required></label>
        </div>
        <fieldset><legend>Cliente</legend>
          <div class="grade-campos">
            <label class="campo largo2"><span>Nome / razão social *</span><input name="clienteNome" list="dl-clientes" required autocomplete="off"></label>
            <label class="campo"><span>CPF / CNPJ</span><input name="documento" inputmode="numeric"></label>
            <label class="campo"><span>UF</span><input name="uf" maxlength="2"></label>
            <label class="campo"><span>Telefone</span><input name="telefone" inputmode="tel"></label>
          </div>
          <datalist id="dl-clientes">${st.clientes.map((c) => `<option value="${U.esc(c.nome)}">`).join('')}</datalist>
          <p class="nota" id="aviso-cliente"></p>
        </fieldset>
        <fieldset id="fs-enderecos"><legend>Endereços</legend>
          ${camposEnderecos([''], [])}
        </fieldset>
        <fieldset><legend>Origem e comissão</legend>
          <div class="grade-campos">
            <label class="campo"><span>Origem da venda *</span><select name="origem" required>${U.options(ST.ORIGENS, '', 'Selecione…')}</select></label>
            <label class="campo"><span>Vendedor interno responsável *</span><select name="vendedorInternoId" ${soProprio ? 'disabled' : ''}>${U.options(internos.map((v) => ({ value: v.id, label: v.nome })), soProprio ? u.vendedorId : '', 'Selecione…')}</select></label>
            <label class="campo"><span>Vendedor externo (indicação, opcional)</span><select name="vendedorExternoId" title="Ao escolher um vendedor externo, a origem passa a ser “Indicação de vendedor externo”">${U.options(externos.map((v) => ({ value: v.id, label: v.nome })), '', 'Nenhum')}</select></label>
            <label class="campo"><span>Tipo de negócio</span><select name="tipoNegocio">${U.options(ST.TIPOS_NEGOCIO, 'VENDA')}</select></label>
          </div>
          <p class="nota">Indicação de vendedor externo: escolha o vendedor externo (a origem muda sozinha). Lead Meta, venda própria e Nexa não têm vendedor externo.</p>
          <p class="nota" id="regra-comissao"></p>
        </fieldset>
        <fieldset><legend>Transporte</legend>
          <div class="grade-campos">
            <label class="campo"><span>Transportadora</span><input name="transportadora" list="dl-transp" autocomplete="off"></label>
            <label class="campo"><span>Código de rastreio</span><input name="rastreio"></label>
          </div>
          ${datalistTransportadoras()}
        </fieldset>
        <fieldset><legend>Itens</legend>
          <table class="tabela compacta" id="t-itens"><thead><tr><th>Modelo</th><th class="num">Qtd</th><th class="num">Valor unitário (R$)</th><th class="num">Total</th><th>Estoque</th><th></th></tr></thead><tbody></tbody></table>
          <button type="button" class="btn secundario pequeno" id="add-item">+ Item</button>
          <p class="total-form">Total do pedido: <b id="tot-ped">R$ 0,00</b></p>
        </fieldset>
        <fieldset><legend>Pagamentos</legend>
          <table class="tabela compacta" id="t-pag"><thead><tr><th>Forma</th><th class="num">Valor (R$)</th><th class="num">Parcelas</th><th>Status</th><th>Data <small class="mudo">(pago: dia do pagamento · pendente: previsão)</small></th><th></th></tr></thead><tbody></tbody></table>
          <button type="button" class="btn secundario pequeno" id="add-pag">+ Pagamento</button>
          <p class="nota">Ex.: entrada paga em 03/05 (status <b>Pago</b>) e o restante previsto para 20/11 (status <b>Pendente</b>). A entrada já reserva as máquinas; o saldo fica em “A receber” até ser marcado como pago.</p>
        </fieldset>
        <fieldset><legend>Anexos</legend>
          <ul class="lista-anexos" id="novos-anexos"></ul>
          ${camposAnexo()}
        </fieldset>
        <label class="campo"><span>Observações</span><textarea name="observacoes" rows="2"></textarea></label>
        <div class="acoes-form"><a class="btn secundario" href="#/pedidos">Cancelar</a><button class="btn primario" type="submit">Salvar pedido</button></div>
      </form>`;

    const f = U.$('#f-novo');
    const tbI = U.$('#t-itens tbody');
    const tbP = U.$('#t-pag tbody');
    const addItem = () => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><select name="modelo">${optModelos}</select></td>
        <td class="num"><input type="number" name="qtd" min="1" value="1" class="curto"></td>
        <td class="num"><input type="number" name="unit" min="0" step="0.01" class="medio"></td>
        <td class="num" data-tot>—</td><td data-est class="mudo">—</td>
        <td><button type="button" class="btn-icone" aria-label="Remover item">✕</button></td>`;
      tr.querySelector('button').addEventListener('click', () => {
        tr.remove();
        recalc();
      });
      tbI.appendChild(tr);
    };
    const addPag = () => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><select name="forma">${U.options(ST.FORMAS_PAGAMENTO.map((x) => ({ value: x, label: x })), 'PIX')}</select></td>
        <td class="num"><input type="number" name="valor" min="0" step="0.01" class="medio"></td>
        <td class="num"><input type="number" name="parcelas" min="1" value="1" class="curto"></td>
        <td><select name="status">${U.options([{ value: 'PAGO', label: 'Pago' }, { value: 'PENDENTE', label: 'Pendente' }], 'PENDENTE')}</select></td>
        <td><input type="date" name="dataPag" title="Pago: dia do pagamento (vazio = data do pedido). Pendente: previsão de pagamento."></td>
        <td><button type="button" class="btn-icone" aria-label="Remover pagamento">✕</button></td>`;
      tr.querySelector('button').addEventListener('click', () => tr.remove());
      tbP.appendChild(tr);
    };
    const recalc = () => {
      let tot = 0;
      U.$$('tr', tbI).forEach((tr) => {
        const q = Number(tr.querySelector('[name=qtd]').value) || 0;
        const un = Number(tr.querySelector('[name=unit]').value) || 0;
        tr.querySelector('[data-tot]').textContent = U.brl(q * un);
        tot += q * un;
        const mid = Number(tr.querySelector('[name=modelo]').value);
        const s = saldos[mid];
        tr.querySelector('[data-est]').innerHTML = s ? `Disponível <b>${s.livreDisp}</b> · Futuro livre <b>${s.livreFut}</b>` : '—';
      });
      U.$('#tot-ped').textContent = U.brl(tot);
    };
    const regra = () => {
      const txt = textoRegra(f.origem.value, f.vendedorExternoId.value, soProprio ? u.vendedorId : f.vendedorInternoId.value);
      U.$('#regra-comissao').textContent = txt ? txt + (/^Não gera/.test(txt) ? '' : ' A comissão só é gerada sobre o que for efetivamente faturado.') : '';
    };
    ligarOrigemExterno(f.origem, f.vendedorExternoId, regra, false, f.vendedorInternoId);
    f.clienteNome.addEventListener('change', () => {
      const c = st.clientes.find((x) => U.normaliza(x.nome) === U.normaliza(f.clienteNome.value));
      U.$('#aviso-cliente').textContent = c ? `Cliente já cadastrado (${c.uf || 'UF não informada'}). O pedido será vinculado a ele.` : 'Novo cliente: será cadastrado ao salvar.';
      if (c) {
        f.documento.value = c.documento;
        f.uf.value = c.uf;
        f.telefone.value = c.telefone;
      }
      preencherEnderecoCliente(U.$('#fs-enderecos'), c);
    });
    tbI.addEventListener('input', recalc);
    tbI.addEventListener('change', recalc);
    U.$('#add-item').addEventListener('click', addItem);
    U.$('#add-pag').addEventListener('click', addPag);
    ligarEnderecos(U.$('#fs-enderecos'));
    addItem();
    addPag();
    const anexos = [];
    const listarAnexos = () => {
      U.$('#novos-anexos').innerHTML = anexos.map((a, i) => linhaAnexoNovo(a, i)).join('') || '<li class="mudo">Nenhum anexo.</li>';
      U.$$('[data-retirar-novo]').forEach((b) =>
        b.addEventListener('click', () => {
          anexos.splice(Number(b.dataset.retirarNovo), 1);
          listarAnexos();
        })
      );
    };
    ligarCamposAnexo(anexos, listarAnexos);
    listarAnexos();

    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btSalvar = f.querySelector('[type=submit]');
      if (btSalvar.disabled) return;
      btSalvar.disabled = true;
      let guardados = [];
      try {
        const itens = U.$$('tr', tbI).map((tr) => {
          const q = Number(tr.querySelector('[name=qtd]').value);
          const un = Number(tr.querySelector('[name=unit]').value);
          return { modeloId: Number(tr.querySelector('[name=modelo]').value), quantidade: q, valorTotal: q * un };
        });
        const pagamentos = U.$$('tr', tbP).map((tr) => {
          const status = tr.querySelector('[name=status]').value;
          const dt = tr.querySelector('[name=dataPag]').value;
          return { forma: tr.querySelector('[name=forma]').value, valor: Number(tr.querySelector('[name=valor]').value), parcelas: Number(tr.querySelector('[name=parcelas]').value), status, data: status === 'PAGO' ? dt || f.dataPedido.value : '', previsao: status === 'PAGO' ? '' : dt };
        });
        const totItens = itens.reduce((s, i) => s + i.valorTotal, 0);
        const totPag = pagamentos.reduce((s, g) => s + (g.valor || 0), 0);
        if (totPag > totItens + 0.01) throw new Error('A soma dos pagamentos é maior que o total do pedido.');
        // os arquivos sao guardados antes: se falhar, o pedido nao e criado pela metade
        guardados = await guardarArquivos(anexos);
        const p = ST.criarPedido({
          empresaId: f.empresaId.value,
          numero: f.numero.value,
          processo: f.processo.value,
          dataPedido: f.dataPedido.value,
          clienteNome: f.clienteNome.value,
          documento: f.documento.value,
          uf: f.uf.value.toUpperCase(),
          telefone: f.telefone.value,
          enderecos: lerEnderecos(U.$('#fs-enderecos')),
          origem: f.origem.value,
          vendedorInternoId: soProprio ? u.vendedorId : f.vendedorInternoId.value,
          vendedorExternoId: f.vendedorExternoId.value || null,
          tipoNegocio: f.tipoNegocio.value,
          transportadora: f.transportadora.value,
          rastreio: f.rastreio.value,
          itens,
          pagamentos,
          observacoes: f.observacoes.value,
        });
        if (guardados.length) {
          ST.salvarAnexos(p.id, { incluir: guardados });
          guardados = [];
        }
        U.toast(`Pedido ${p.numero} criado.${ST.pedidoPago(p) ? ' Pagamento confirmado: máquinas reservadas.' : ' Sem pagamento confirmado: as máquinas serão reservadas quando o cliente pagar.'}`);
        location.hash = '#/pedidos/' + p.id;
      } catch (err) {
        descartarArquivos(guardados);
        U.toast(err.message, 'erro');
        btSalvar.disabled = false;
      }
    });
  }

  Object.assign(telaPedidos, { formNovo });
})(window.VDM);
