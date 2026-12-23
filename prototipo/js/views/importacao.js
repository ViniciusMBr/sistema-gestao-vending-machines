/* Importacao de planilhas: tela com pre-visualizacao, pendencias e de-para de modelos.
   As regras de leitura e conciliacao estao em js/importacao/.  */
(function (V) {
  'use strict';
  const U = V.util;
  const ST = V.store;
  const X = V.xlsx;
  const S = () => ST.estado();
  const importacaoInterno = (V.importacaoInterno = V.importacaoInterno || {});
  const { analisarInvoice, analisarVendas, aplicarInvoice, aplicarVendas, detectarTipo, exemploInvoice, exemploVendas, sessao } = importacaoInterno;

  // ------------------------------------------------------------------ TELA
  V.views.importacao = (el) => {
    const an = sessao.analise;
    el.innerHTML = `
      <div class="passos">
        <div class="cartao">
          <h3>1. O que deseja importar?</h3>
          <div class="opcoes-tipo">
            <label class="opcao ${sessao.tipo === 'INVOICE' ? 'sel' : ''}"><input type="radio" name="tipo" value="INVOICE" ${sessao.tipo === 'INVOICE' ? 'checked' : ''}>
              <b>Invoices / Processos → Estoque futuro</b><small>Modelos e quantidades de máquinas a receber. Entram no <b>estoque futuro</b> e passam ao disponível na confirmação do recebimento.</small></label>
            <label class="opcao ${sessao.tipo === 'VENDAS' ? 'sel' : ''}"><input type="radio" name="tipo" value="VENDAS" ${sessao.tipo === 'VENDAS' ? 'checked' : ''}>
              <b>Planilha de vendas (layout “Dados Anuais dos clientes”)</b><small>Cria clientes e pedidos. Vendas pagas e ainda não faturadas entram no <b>Estoque reservado</b> (ou no futuro); as faturadas ficam como histórico (já saíram do CD).</small></label>
          </div>
        </div>
        <div class="cartao">
          <h3>2. Arquivo</h3>
          <p>Formatos aceitos: <b>.xlsx</b> ou <b>.csv</b> (separador “;”). O arquivo é lido <b>somente neste computador</b>.</p>
          <div class="linha-form">
            <label class="btn primario arquivo">Selecionar arquivo…<input type="file" id="arquivo" accept=".xlsx,.csv,.txt" hidden></label>
            <button class="btn secundario" id="baixar-exemplo">Baixar modelo vazio (.csv)</button>
          </div>
          <p class="nota">Depois de escolher o arquivo, confira a pré-visualização e clique em <b>Salvar importação</b>. Nada é gravado antes disso.</p>
          ${sessao.arquivo ? `<p>Arquivo: <b>${U.esc(sessao.arquivo)}</b></p>` : ''}
          ${
            sessao.tipo === 'VENDAS'
              ? `<label class="check"><input type="checkbox" id="opt-com" ${sessao.gerarComissao ? 'checked' : ''}><span>Gerar comissões para pedidos já faturados (normalmente <b>não</b>: as comissões históricas já foram pagas fora do sistema, ver V-13)</span></label>

          <p class="nota">Carga histórica: linhas com <b>Empresa vendedora</b> ou <b>Nº do pedido</b> em branco entram com o campo em branco (a planilha não informa a empresa até março/2026). Esses pedidos ficam marcados como <b>“a completar”</b> e os campos são preenchidos depois, no próprio pedido. Pedidos novos continuam exigindo os dois.</p>`
              : ''
          }
        </div>
      </div>
      ${sessao.resultado ? `<div class="cartao sucesso"><h3>✓ Importação salva</h3><p>${U.esc(sessao.resultado)}</p>${sessao.tipo === 'VENDAS' ? '<p class="nota">Os pedidos ficam com a data da planilha. Nas telas com filtro de mês (Pedidos, Comissões, Dashboard), escolha o mês desejado ou “Todos” para vê-los.</p>' : ''}<p><a href="#/${sessao.tipo === 'INVOICE' ? 'invoices' : 'pedidos'}">Ver ${sessao.tipo === 'INVOICE' ? 'Invoices' : 'pedidos'}</a> · <a href="#/estoque">Ver estoque</a></p></div>` : ''}
      ${an ? previa(an) : ''}
      ${historico()}`;

    U.$$('[name=tipo]').forEach((r) =>
      r.addEventListener('change', () => {
        Object.assign(sessao, { tipo: r.value, arquivo: null, linhas: null, analise: null, resultado: null, mapa: {} });
        V.atualizar();
      })
    );
    // 10/12/2026: sem dados ficticios na importacao; o modelo baixado traz so o cabecalho
    U.$('#baixar-exemplo').addEventListener('click', () => {
      const nome = sessao.tipo === 'INVOICE' ? 'modelo-importacao-invoices.csv' : 'modelo-importacao-vendas.csv';
      U.baixarArquivo(nome, X.gerarCsv([(sessao.tipo === 'INVOICE' ? exemploInvoice() : exemploVendas())[0]]), 'text/csv;charset=utf-8');
    });
    U.$('#arquivo').addEventListener('change', async (e) => {
      const arq = e.target.files[0];
      if (!arq) return;
      try {
        const abas = await X.lerArquivo(arq);
        // 10/12/2026: o tipo vem do cabecalho da planilha. Se a planilha for de vendas com "Invoices" marcado
        // (ou o contrario), a tela troca o tipo e avisa, em vez de mostrar todas as linhas pendentes.
        const tipoDe = (a) => detectarTipo(a.linhas);
        const aba =
          abas.find((a) => U.normaliza(a.nome).startsWith('DADOS ANUAIS') && tipoDe(a) === 'VENDAS') ||
          abas.find((a) => tipoDe(a) === sessao.tipo) ||
          abas.find((a) => tipoDe(a)) ||
          abas[0];
        const tipo = tipoDe(aba);
        if (tipo && tipo !== sessao.tipo) {
          Object.assign(sessao, { tipo, analise: null, resultado: null, mapa: {} });
          U.toast(tipo === 'VENDAS' ? 'O arquivo é uma planilha de vendas (tem Cliente e Nº do Pedido): a importação foi trocada para “Planilha de vendas”.' : 'O arquivo é uma planilha de Invoices: a importação foi trocada para “Invoices / Processos”.', 'aviso');
        }
        carregar(aba.linhas, arq.name + (abas.length > 1 ? ` (aba “${aba.nome}”)` : ''));
      } catch (err) {
        U.toast(err.message, 'erro');
      }
    });
    const oc = U.$('#opt-com');
    if (oc) oc.addEventListener('change', () => (sessao.gerarComissao = oc.checked));
    if (an) ligarPrevia();
  };

  function carregar(linhas, nome) {
    sessao.linhas = linhas;
    sessao.arquivo = nome;
    sessao.mapa = {};
    sessao.resultado = null;
    reanalisar();
  }
  function reanalisar() {
    try {
      sessao.analise = sessao.tipo === 'INVOICE' ? analisarInvoice(sessao.linhas) : analisarVendas(sessao.linhas);
    } catch (e) {
      sessao.analise = null;
      U.toast(e.message, 'erro');
    }
    V.atualizar();
  }

  const ROT = { OK: ['Pronta', 'ok'], PENDENTE: ['Pendente', 'erro'], BLOQUEADA: ['Bloqueada', 'aviso'], IGNORADA: ['Ignorada', 'neutro'] };
  /** Texto do cliente/pedido de uma linha, para localizar na planilha (22/12/2026). */
  const identificaLinha = (an, r) => (an.tipo === 'INVOICE' ? `Processo ${r.processo || '(vazio)'} / Invoice ${r.invoice || '(vazia)'}` : `${r.numero ? 'Pedido ' + r.numero : 'sem nº'}${r.cliente ? ' — ' + r.cliente : ''}`);
  /** Agrupa um texto de motivo removendo valores entre aspas e números, para juntar ocorrências parecidas. */
  const motivoChave = (m) => m.replace(/“[^”]*”/g, '“…”').replace(/\d+/g, '#');
  /**
   * Explicação detalhada das linhas que não serão gravadas (22/12/2026): um resumo agrupado por motivo
   * e, logo abaixo, uma tabela com cada linha, o pedido/cliente e o motivo completo — sem precisar rolar
   * a lista inteira do arquivo para encontrar as poucas linhas com problema.
   */
  function explicacaoPendencias(an) {
    const pendBloq = an.regs.filter((r) => r.status === 'PENDENTE' || r.status === 'BLOQUEADA');
    if (!pendBloq.length) return '';
    const grupos = {};
    pendBloq.forEach((r) => {
      (r.motivos && r.motivos.length ? r.motivos : r.msg).forEach((m) => {
        const k = motivoChave(m);
        const g = (grupos[k] = grupos[k] || { exemplo: m, linhas: [] });
        if (!g.linhas.includes(r.linha)) g.linhas.push(r.linha);
      });
    });
    const listaMotivos = Object.values(grupos).sort((a, b) => b.linhas.length - a.linhas.length);
    return `
      <div class="alerta-inline">
        <h4>⚠ ${pendBloq.length} linha(s) não serão gravadas: precisam de correção na planilha</h4>
        <p>Agrupadas pelo motivo (clique no número da linha para localizá-la na lista abaixo):</p>
        <ul>${listaMotivos.map((g) => `<li><b>${g.linhas.length}×</b> ${U.esc(g.exemplo)} — linha${g.linhas.length > 1 ? 's' : ''} ${g.linhas.slice(0, 25).map((n) => `<a href="#linha-${n}">${n}</a>`).join(', ')}${g.linhas.length > 25 ? ` e mais ${g.linhas.length - 25}` : ''}</li>`).join('')}</ul>
        <table class="tabela compacta"><thead><tr><th>Linha</th><th>Situação</th><th>Pedido / Cliente</th><th>Motivo completo</th></tr></thead><tbody>
          ${pendBloq.map((r) => `<tr id="linha-${r.linha}"><td><b>${r.linha}</b></td><td>${U.badge(ROT[r.status][0], ROT[r.status][1])}</td><td>${U.esc(identificaLinha(an, r))}</td><td class="msg">${(r.motivos && r.motivos.length ? r.motivos : r.msg).map(U.esc).join('<br>')}</td></tr>`).join('')}
        </tbody></table>
        <p class="nota">Corrija essas linhas na planilha (ou associe o modelo no de-para abaixo, quando for o caso) e selecione o arquivo de novo: as linhas já prontas de antes são reconhecidas e não duplicam.</p>
      </div>`;
  }
  function previa(an) {
    const st = S();
    const desconhecidos = [...new Set(an.regs.filter((r) => r.modeloDesconhecido).map((r) => r.modeloTxt))];
    const prontas = an.regs.filter((r) => r.status === 'OK').length;
    return `
      <div class="cartao">
        <h3>3. Pré-visualização <small>nada foi gravado ainda: confira e clique em “Salvar importação”</small></h3>
        <div class="tiles compactos">${an.resumo.map(([k, v]) => `<div class="tile"><span class="tile-rotulo">${U.esc(k)}</span><span class="tile-valor">${typeof v === 'number' ? U.num(v) : U.esc(v)}</span></div>`).join('')}</div>
        ${barraSalvar(prontas, 'topo')}
        ${explicacaoPendencias(an)}
        ${desconhecidos.length ? `<div class="alerta-inline"><p><b>De-para de modelos.</b> Associe as grafias desconhecidas a um modelo cadastrado (ou cadastre o modelo em Configurações):</p>
          ${desconhecidos.map((t) => `<div class="linha-form"><span class="rotulo-depara">“${U.esc(t)}”</span> → <select data-depara="${U.esc(t)}">${U.options(st.modelos.map((m) => ({ value: m.id, label: m.codigo })), '', 'Selecione o modelo…')}</select></div>`).join('')}
          <label class="check"><input type="checkbox" id="opt-alias" ${sessao.salvarAlias ? 'checked' : ''}> Salvar as associações como apelidos do modelo (próximas importações reconhecem automaticamente)</label></div>` : ''}
        ${an.tipo === 'INVOICE' && an.impacto.length ? `<h4>Impacto no estoque futuro</h4><table class="tabela compacta"><thead><tr><th>Modelo</th><th class="num">Futuro hoje</th><th class="num">Entrada</th><th class="num">Futuro após importar</th></tr></thead><tbody>${an.impacto.map((x) => `<tr><td>${U.esc(x.modelo)}</td><td class="num">${x.antes}</td><td class="num pos">+${x.q}</td><td class="num"><b>${x.depois}</b></td></tr>`).join('')}</tbody></table>` : ''}
        ${an.tipo === 'VENDAS' && an.reservas.length ? `<h4>Máquinas pagas e ainda não faturadas (reserva)</h4><table class="tabela compacta"><thead><tr><th>Modelo</th><th class="num">Disponível → Reservado</th><th class="num">Vendidas no Estoque futuro</th><th class="num">Sem máquina</th></tr></thead><tbody>${an.reservas.map((x) => `<tr><td>${U.esc(x.modelo)}</td><td class="num">${x.d}</td><td class="num">${x.f}</td><td class="num ${x.falta ? 'negativo' : ''}">${x.falta}</td></tr>`).join('')}</tbody></table>` : ''}
        <h4>Linhas do arquivo <small>(${an.regs.length} ao todo; as pendentes/bloqueadas também aparecem destacadas acima)</small></h4>
        <div class="rolagem alta"><table class="tabela compacta">
          <thead><tr><th>Linha</th><th>Situação</th>${an.tipo === 'INVOICE' ? '<th>Processo</th><th>Invoice</th>' : '<th>Pedido</th><th>Cliente</th>'}<th>Modelo</th><th class="num">Qtd</th>${an.tipo === 'VENDAS' ? '<th class="num">Total</th><th>Faturado?</th><th>Origem</th>' : '<th>Previsão</th>'}<th>Observação</th></tr></thead>
          <tbody>${an.regs
            .map((r) => `<tr class="linha-${r.status.toLowerCase()}" id="linha-tabela-${r.linha}">
              <td>${r.linha}</td><td>${U.badge(ROT[r.status][0], ROT[r.status][1])}</td>
              ${an.tipo === 'INVOICE' ? `<td>${U.esc(r.processo)}</td><td>${U.esc(r.invoice)}</td>` : `<td>${r.numero ? U.esc(r.numero) : r.cliente ? '<small class="mudo">em branco</small>' : ''}</td><td class="trunca">${U.esc(r.cliente || '')}</td>`}
              <td>${U.esc(r.modeloTxt || '')}</td><td class="num">${U.esc(r.qtdTxt || '')}</td>
              ${an.tipo === 'VENDAS' ? `<td class="num">${r.total ? U.brl(r.total) : ''}</td><td>${r.cliente ? (r.faturado ? 'Sim' : 'Não') : ''}</td><td>${r.origem ? U.esc(ST.rotuloOrigem(r.origem)) : ''}</td>` : `<td>${U.fmtDate(r.previsao)}</td>`}
              <td class="msg">${r.msg.map(U.esc).join('<br>')}</td></tr>`)
            .join('')}</tbody></table></div>
        ${barraSalvar(prontas, 'fim')}
        <p class="nota">Linhas pendentes ou bloqueadas não são importadas. Corrija o arquivo (ou o de-para) e importe novamente. As linhas já importadas serão reconhecidas e ignoradas.</p>
      </div>`;
  }
  /** Botoes Descartar / Salvar importacao (no topo da previa e no fim da lista de linhas). */
  const barraSalvar = (prontas, onde) => `
        <div class="acoes-form barra-salvar">
          ${prontas ? '' : '<span class="mudo">Nenhuma linha pronta para salvar.</span>'}
          <button type="button" class="btn secundario" data-descartar>Descartar</button>
          <button type="button" class="btn primario" ${onde === 'fim' ? 'id="confirmar"' : ''} data-salvar ${prontas ? '' : 'disabled'}>💾 Salvar importação (${prontas} linha${prontas === 1 ? '' : 's'})</button>
        </div>`;

  function ligarPrevia() {
    U.$$('[data-depara]').forEach((s) =>
      s.addEventListener('change', () => {
        if (s.value) sessao.mapa[U.normaliza(s.dataset.depara)] = Number(s.value);
        reanalisar();
      })
    );
    const oa = U.$('#opt-alias');
    if (oa) oa.addEventListener('change', () => (sessao.salvarAlias = oa.checked));
    U.$$('[data-descartar]').forEach((b) =>
      b.addEventListener('click', () => {
        Object.assign(sessao, { arquivo: null, linhas: null, analise: null, mapa: {} });
        V.atualizar();
      })
    );
    // 10/12/2026: "Salvar importacao" pede confirmacao com o resumo antes de gravar
    U.$$('[data-salvar]').forEach((b) =>
      b.addEventListener('click', () => {
        const an = sessao.analise;
        const prontas = an.regs.filter((r) => r.status === 'OK').length;
        const fora = an.regs.filter((r) => r.status === 'PENDENTE' || r.status === 'BLOQUEADA').length;
        U.modal(
          'Salvar importação',
          `<p>Arquivo <b>${U.esc(sessao.arquivo || '')}</b>: serão gravadas <b>${prontas} linha(s)</b>.</p>
           <ul>${an.resumo.filter(([, v]) => v && v !== 'R$ 0,00').map(([k, v]) => `<li>${U.esc(k)}: <b>${typeof v === 'number' ? U.num(v) : U.esc(v)}</b></li>`).join('')}</ul>
           ${fora ? `<p class="alerta-inline">${fora} linha(s) pendente(s) ou bloqueada(s) <b>não</b> serão gravadas.</p>` : ''}
           <p>Depois de salvar, a importação fica registrada na auditoria.</p>`,
          [
            { rotulo: 'Cancelar', classe: 'secundario' },
            { rotulo: 'Confirmar e salvar', classe: 'primario', onClick: salvar },
          ]
        );
      })
    );
  }
  function salvar() {
    {
      try {
        const msg = ST.tx(() => {
          ST.exigir('importacao.executar');
          // de-para usados nesta importacao viram apelidos (se marcado)
          if (sessao.salvarAlias) {
            Object.entries(sessao.mapa).forEach(([txt, mid]) => {
              const original = sessao.analise.regs.find((r) => U.normaliza(r.modeloTxt) === txt);
              if (original) ST.adicionarApelidoImportado(mid, original.modeloTxt);
            });
          }
          const r = sessao.tipo === 'INVOICE' ? aplicarInvoice(sessao.analise) : aplicarVendas(sessao.analise);
          const resumo = Object.fromEntries(['OK', 'PENDENTE', 'BLOQUEADA', 'IGNORADA'].map((k) => [k, sessao.analise.regs.filter((x) => x.status === k).length]));
          ST.registrarImportacao({ tipo: sessao.tipo, arquivo: sessao.arquivo, resumo, mensagem: r });
          return r;
        });
        Object.assign(sessao, { resultado: msg, analise: null, linhas: null, mapa: {} });
        U.toast('Importação salva.');
        V.atualizar();
      } catch (e) {
        U.toast(e.message, 'erro');
      }
    }
  }

  // exposto para os testes automatizados (testes.html)
  V.importacao = {
    exemploInvoice,
    exemploVendas,
    analisarInvoice,
    analisarVendas,
    aplicarInvoice: (an) => ((sessao.arquivo = 'teste'), aplicarInvoice(an)),
    aplicarVendas: (an) => ((sessao.arquivo = 'teste'), aplicarVendas(an)),
    mapear: (texto, modeloId) => (sessao.mapa[U.normaliza(texto)] = modeloId),
    limparMapa: () => (sessao.mapa = {}),
  };

  function historico() {
    const imps = S().importacoes.slice().reverse();
    if (!imps.length) return '';
    return `<div class="cartao"><h3>Importações realizadas</h3><table class="tabela compacta"><thead><tr><th>Data</th><th>Tipo</th><th>Arquivo</th><th>Usuário</th><th class="num">Importadas</th><th class="num">Pendentes</th><th class="num">Ignoradas</th><th>Resultado</th></tr></thead><tbody>
      ${imps.map((i) => `<tr><td>${U.fmtDateTime(i.em)}</td><td>${{ INVOICE: 'Invoices', VENDAS: 'Vendas', LEADS: 'Leads' }[i.tipo] || U.esc(i.tipo)}</td><td>${U.esc(i.arquivo)}</td><td>${U.esc(ST.nomeUsuario(i.usuarioId))}</td><td class="num">${i.resumo.OK}</td><td class="num">${i.resumo.PENDENTE + i.resumo.BLOQUEADA}</td><td class="num">${i.resumo.IGNORADA}</td><td>${U.esc(i.mensagem)}</td></tr>`).join('')}
    </tbody></table></div>`;
  }
})(window.VDM);
