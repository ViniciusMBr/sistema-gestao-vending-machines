/*
 * Testes de fluxo: usam as telas como uma pessoa (preenchem formularios e clicam), do login ao pagamento
 * da comissao. Executados por tools/rodar-testes.ps1 sobre o index.html, num navegador sem janela.
 */
document.addEventListener('DOMContentLoaded', async () => {
  const V = window.VDM;
  const U = V.util;
  const ST = V.store;
  const resultados = [];
  const errosPagina = [];
  window.addEventListener('error', (e) => errosPagina.push(e.message));
  window.addEventListener('unhandledrejection', (e) => errosPagina.push(String(e.reason)));
  window.confirm = () => true;

  const espera = (ms) => new Promise((ok) => setTimeout(ok, ms || 30));
  const exigir = (cond, msg) => {
    if (!cond) throw new Error(msg);
  };
  const el = (sel, raiz) => {
    const x = (raiz || document).querySelector(sel);
    exigir(x, 'não encontrado na tela: ' + sel);
    return x;
  };
  const S = () => ST.estado();
  const modal = () => document.querySelector('dialog');
  const preencher = (nome, valor, raiz) => {
    const campo = el(`[name="${nome}"]`, raiz || modal() || el('#conteudo'));
    campo.value = valor;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const clicar = async (sel, raiz) => {
    el(sel, raiz).click();
    await espera();
  };
  const botao = async (rotulo) => {
    const b = [...el('dialog footer').querySelectorAll('button')].find((x) => x.textContent.startsWith(rotulo));
    exigir(b, 'botão não encontrado: ' + rotulo);
    b.click();
    await espera(50);
  };
  const semModal = () => exigir(!modal(), 'a janela continuou aberta: ' + [...document.querySelectorAll('#toasts .erro')].map((t) => t.textContent).join(' / '));
  const ir = async (hash) => {
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    location.hash = hash;
    await espera(60);
  };
  const fluxo = async (nome, fn) => {
    document.querySelectorAll('#toasts > *').forEach((t) => t.remove());
    document.body.dataset.fluxo = nome; // se o navegador parar no meio, mostra onde
    try {
      await fn();
      resultados.push({ nome, ok: true });
    } catch (e) {
      const avisos = [...document.querySelectorAll('#toasts .erro')].map((t) => t.textContent).join(' / ');
      resultados.push({ nome, ok: false, msg: e.message + (avisos ? ' — ' + avisos : '') });
    }
    document.querySelectorAll('dialog').forEach((d) => d.remove());
  };

  // arquivos anexados ficam em memoria (o IndexedDB nao conclui no navegador sem janela)
  const guardados = new Map();
  Object.assign(V.arquivos, {
    hash: async () => 'abc',
    salvar: async (chave, arquivo) => void guardados.set(chave, { blob: arquivo, nome: arquivo.name, tipo: arquivo.type }),
    ler: async (chave) => guardados.get(chave),
    remover: async (chave) => void guardados.delete(chave),
    limpar: async () => guardados.clear(),
  });
  const baixados = [];
  U.baixarArquivo = (nome, conteudo) => baixados.push({ nome, conteudo });
  const escolherArquivo = async (nome, tipo, conteudo) => {
    const input = el('#arq-anexo');
    const dt = new DataTransfer();
    dt.items.add(new File([conteudo || 'conteudo'], nome, { type: tipo }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await espera();
  };

  ST.limpar();
  V.seed();
  S().sessao.usuarioId = S().usuarios.find((u) => u.perfil === 'ADM' && u.ativo).id; // base zerada: um dos administradores
  await ST.criarAcesso({ nome: 'Teste Fluxos', email: 'fluxos@teste.com', senha: 'senha-fluxos', perfil: 'ADM' });
  ST.sair();
  V.renderizar();
  const modelo = S().modelos.find((m) => m.controlaEstoque);
  const interno = S().vendedores.find((v) => v.nome === 'Rodrigo' && v.categoria === 'INTERNO');
  let pedido;

  await fluxo('Login: senha errada é recusada e a certa entra', async () => {
    preencher('email', 'fluxos@teste.com', el('#f-login'));
    preencher('senha', 'errada', el('#f-login'));
    el('#f-login').requestSubmit();
    await espera(200);
    exigir(el('#erro-login').textContent.includes('inválidos'), 'sem mensagem de erro');
    preencher('senha', 'senha-fluxos', el('#f-login'));
    el('#f-login').requestSubmit();
    await espera(200);
    exigir(ST.usuarioAtual() && ST.usuarioAtual().email === 'fluxos@teste.com', 'não entrou');
  });

  await fluxo('Inserir estoque pela janela', async () => {
    await ir('#/estoque');
    await clicar('#inserir-estoque');
    preencher('modelo', modelo.id);
    preencher('qtd', 10);
    preencher('just', 'Carga inicial pelo teste de fluxo');
    await botao('Inserir no estoque');
    semModal();
    exigir(ST.saldoModelo(modelo.id).livreDisp === 10, 'estoque não entrou');
  });

  await fluxo('Pedido novo com pagamento e anexo', async () => {
    await ir('#/pedidos/novo');
    const f = el('#f-novo');
    preencher('empresaId', S().empresas[0].id, f);
    preencher('numero', 'FLX-1', f);
    preencher('clienteNome', 'Cliente do Fluxo', f);
    // sem endereco o pedido nao e criado
    preencher('origem', 'PROPRIA', f);
    preencher('vendedorInternoId', interno.id, f);
    preencher('modelo', modelo.id, el('#t-itens'));
    preencher('qtd', 4, el('#t-itens'));
    preencher('unit', 1000, el('#t-itens'));
    f.requestSubmit();
    await espera(150);
    exigir(!S().pedidos.some((p) => p.numero === 'FLX-1'), 'criou pedido sem endereço');
    f.querySelector('[type=submit]').disabled = false;
    preencher('endereco', 'Rua do Fluxo, 123 – Centro – Vitória/ES', f);
    preencher('origem', 'PROPRIA', f);
    preencher('vendedorInternoId', interno.id, f);
    preencher('modelo', modelo.id, el('#t-itens'));
    preencher('qtd', 4, el('#t-itens'));
    preencher('unit', 1000, el('#t-itens'));
    preencher('valor', 1000, el('#t-pag'));
    preencher('status', 'PAGO', el('#t-pag'));
    await escolherArquivo('contrato.pdf', 'application/pdf');
    f.requestSubmit();
    await espera(200);
    pedido = S().pedidos.find((p) => p.numero === 'FLX-1');
    exigir(pedido, 'pedido não criado');
    exigir(ST.anexosAtivos(pedido).length === 1, 'anexo não gravado');
    exigir(location.hash === '#/pedidos/' + pedido.id, 'não abriu o detalhe');
    exigir(ST.saldoModelo(modelo.id).resD === 4, 'não reservou');
  });

  await fluxo('Endereços: segundo endereço de coleta pela janela', async () => {
    await ir('#/pedidos/' + pedido.id);
    exigir(document.body.textContent.includes('Rua do Fluxo, 123'), 'endereço do cliente não aparece no pedido');
    await clicar('#a-enderecos');
    await clicar('dialog [data-mais-end]');
    const campos = document.querySelectorAll('dialog [data-end] input');
    exigir(campos.length === 2, 'não abriu o 2º endereço');
    campos[1].value = 'Galpão do Fluxo, Rod. ES-010, km 3 – Serra/ES';
    await botao('Salvar endereços');
    semModal();
    const ends = ST.enderecosPedido(ST.pedido(pedido.id)).map((e) => e.texto);
    exigir(ends.length === 2 && ends[1].startsWith('Galpão do Fluxo'), 'endereços: ' + ends.join(' | '));
    exigir(document.body.textContent.includes('Endereço de coleta 2'), 'coleta não aparece no pedido');
  });

  await fluxo('Editar pedido: alterar o valor do item pela janela (21/12/2026)', async () => {
    await ir('#/pedidos/' + pedido.id);
    await clicar('#a-editar');
    const campo = el(`[data-valor-item="${pedido.itens[0].id}"]`, modal());
    campo.value = '4400';
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    await botao('Salvar alterações');
    semModal();
    exigir(ST.pedido(pedido.id).valorTotal === 4400, 'valor não mudou: ' + ST.pedido(pedido.id).valorTotal);
    // devolve ao valor original para não afetar os fluxos seguintes
    await clicar('#a-editar');
    const campo2 = el(`[data-valor-item="${pedido.itens[0].id}"]`, modal());
    campo2.value = '4000';
    campo2.dispatchEvent(new Event('input', { bubbles: true }));
    await botao('Salvar alterações');
    semModal();
    exigir(ST.pedido(pedido.id).valorTotal === 4000, 'valor não voltou ao original');
  });

  await fluxo('Anexos: incluir e excluir só valem depois de salvar', async () => {
    await ir('#/pedidos/' + pedido.id);
    await escolherArquivo('foto.png', 'image/png');
    await clicar('[data-excluir-anexo]');
    exigir(ST.anexosAtivos(ST.pedido(pedido.id)).length === 1, 'gravou antes de salvar');
    await clicar('#a-salvar-anexos');
    await espera(100);
    const nomes = ST.anexosAtivos(ST.pedido(pedido.id)).map((a) => a.nome).join();
    exigir(nomes === 'foto.png', 'anexos após salvar: ' + nomes);
  });

  await fluxo('Anexos: imagem abre no sistema; SVG é baixado', async () => {
    await ir('#/pedidos/' + pedido.id);
    await clicar('[data-abrir-anexo]');
    await espera(80);
    exigir(document.querySelector('dialog .visualizador img'), 'imagem não abriu');
    await ir('#/pedidos');
    await ir('#/pedidos/' + pedido.id);
    await escolherArquivo('desenho.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>');
    await clicar('#a-salvar-anexos');
    await espera(100);
    const botoes = document.querySelectorAll('[data-abrir-anexo]');
    const antes = baixados.length;
    botoes[botoes.length - 1].click();
    await espera(100);
    exigir(!modal() && baixados.length === antes + 1, 'SVG foi aberto no navegador em vez de baixado');
  });

  await fluxo('Pagamento, edição e faturamento pelas janelas', async () => {
    await ir('#/pedidos/' + pedido.id);
    await clicar('#a-pag');
    preencher('valor', 500);
    await botao('Salvar alterações');
    semModal();
    await clicar('#a-editar');
    preencher('processo', 'VDM 0042/26');
    await botao('Salvar alterações');
    semModal();
    await clicar('#a-faturar');
    preencher('nf', '123');
    await botao('Confirmar faturamento');
    semModal();
    const p = ST.pedido(pedido.id);
    exigir(ST.recebidoPedido(p) === 1500 && p.processo === 'VDM 0042/26' && p.status === 'FATURADO', 'estado: ' + [ST.recebidoPedido(p), p.processo, p.status]);
    exigir(ST.saldoModelo(modelo.id).disp === 6, 'não saiu do CD');
  });

  await fluxo('Busca da lista de pedidos filtra, mantém o cursor e a linha abre o pedido', async () => {
    await ir('#/pedidos');
    const busca = el('#f-ped [name=busca]');
    busca.value = 'nada-que-exista';
    busca.dispatchEvent(new Event('input', { bubbles: true }));
    await espera(500);
    exigir(el('#conteudo tbody').textContent.includes('Nenhum pedido'), 'não filtrou');
    exigir(document.activeElement.name === 'busca', 'perdeu o cursor');
    await clicar('#f-limpar');
    await clicar('tr.clicavel');
    await espera(60);
    exigir(location.hash === '#/pedidos/' + pedido.id, 'linha não abriu o pedido');
  });

  await fluxo('Invoice: cadastrar e receber', async () => {
    await ir('#/invoices');
    await clicar('#nova-inv');
    preencher('identificacao', 'INV-FLX');
    preencher('modelo', modelo.id);
    const qtd = modal().querySelector('tbody input[type=number]');
    qtd.value = 3;
    qtd.dispatchEvent(new Event('input', { bubbles: true }));
    await botao('Salvar');
    semModal();
    exigir(ST.saldoModelo(modelo.id).fut === 3, 'não entrou no futuro');
    await clicar('[data-receber]');
    await botao('Confirmar recebimento');
    semModal();
    exigir(ST.saldoModelo(modelo.id).disp === 9 && ST.saldoModelo(modelo.id).fut === 0, 'recebimento não movimentou');
  });

  await fluxo('Comissões: ajuste em lote e registro do pagamento', async () => {
    await ir('#/comissoes');
    await clicar('[data-aba="lancamentos"]');
    const antes = ST.valorFinal(S().comissoes[0]);
    await clicar('#sel-todas');
    await clicar('[data-acao="ajustar-lote"]');
    preencher('tipo', 'valor');
    preencher('valor', 5);
    preencher('just', 'Ajuste em lote do teste de fluxo');
    await botao('Confirmar');
    semModal();
    exigir(ST.valorFinal(S().comissoes[0]) === antes + 5, 'não ajustou');
    await clicar('#sel-todas');
    await clicar('[data-acao="pagar"]');
    await botao('Registrar pagamento');
    semModal();
    exigir(S().comissoes.every((c) => c.status === 'PAGA'), 'não pagou');
  });

  await fluxo('Negociação: cadastrar pela janela', async () => {
    await ir('#/negociacoes');
    await clicar('#nova-neg');
    preencher('origem', 'LEAD_META');
    preencher('cliente', 'Lead do Fluxo');
    preencher('interno', interno.id);
    await botao('Salvar');
    semModal();
    exigir(S().negociacoes.some((n) => n.clienteNome === 'Lead do Fluxo'), 'não gravou');
  });

  await fluxo('Importação por arquivo CSV', async () => {
    await ir('#/importacao');
    const csv = 'Processo;Invoice;Data de emissão;Previsão de chegada;Modelo;Quantidade;Observações\r\nVDM 9/26;INV-CSV;01/03/2026;01/04/2026;' + modelo.codigo + ';2;teste\r\n';
    const input = el('#arquivo');
    const dt = new DataTransfer();
    dt.items.add(new File([csv], 'invoices.csv', { type: 'text/csv' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 100 && !document.querySelector('#confirmar'); i++) await espera(100); // leitura do arquivo
    exigir(document.querySelector('#confirmar'), 'prévia não apareceu: ' + [...document.querySelectorAll('#toasts > *')].map((t) => t.textContent).join(' / ') + ' | ' + el('#conteudo').textContent.replace(/\s+/g, ' ').slice(0, 200));
    exigir(!document.querySelector('#usar-exemplo'), 'botão de dados fictícios ainda aparece');
    await clicar('#confirmar');
    exigir(!S().invoices.some((i) => i.identificacao === 'INV-CSV'), 'gravou antes da confirmação');
    await botao('Confirmar e salvar');
    semModal();
    exigir(S().invoices.some((i) => i.identificacao === 'INV-CSV'), 'não importou');
    exigir(S().importacoes.length === 1, 'sem registro no histórico de importações');
  });

  await fluxo('Leads externos: importar a planilha cria só leads (nenhum pedido)', async () => {
    const pedidosAntes = S().pedidos.length;
    await ir('#/negociacoes');
    await clicar('#imp-leads');
    exigir(document.querySelector('#painel-imp'), 'painel não abriu: ' + el('#conteudo').textContent.replace(/\s+/g, ' ').slice(0, 300) + ' | ' + [...document.querySelectorAll('#toasts > *')].map((t) => t.textContent).join(' / '));
    const csv = 'Data de envio;Cliente;Telefone;Vendedor externo\r\n01/03/2026;Lead Planilha Um;(11) 98888-1111;Marcelo\r\n';
    const dt = new DataTransfer();
    dt.items.add(new File([csv], 'leads.csv', { type: 'text/csv' }));
    const input = el('#imp-arquivo');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    for (let i = 0; i < 100 && !document.querySelector('#imp-confirmar'); i++) await espera(100);
    exigir(document.querySelector('#imp-confirmar'), 'prévia não apareceu: ' + [...document.querySelectorAll('#toasts > *')].map((t) => t.textContent).join(' / '));
    await clicar('#imp-confirmar');
    const lead = S().negociacoes.find((n) => n.clienteNome === 'Lead Planilha Um');
    exigir(lead && lead.origem === 'VENDEDOR_EXTERNO', 'não importou o lead');
    exigir(S().pedidos.length === pedidosAntes, 'a importação criou pedido');
    exigir(S().importacoes.some((i) => i.tipo === 'LEADS'), 'sem registro no histórico de importações');
  });

  await fluxo('Comissões: o filtro de faturamento só tem Faturado e Não faturado', async () => {
    await ir('#/comissoes');
    await clicar('[data-aba="pedidos"]');
    const valores = [...el('select[name="fat"]').options].map((o) => o.value);
    exigir(valores.join(',') === ',FATURADO,NAO_FATURADO', 'opções: ' + valores.join(','));
  });

  await fluxo('Comissões: pedido faturado pela carga histórica mostra o valor da comissão da Jordana (5%)', async () => {
    const jordana = S().vendedores.find((v) => v.nome === 'Jordana' && v.categoria === 'EXTERNO');
    const p = ST.criarPedidoInterno({
      empresaId: S().empresas[0].id, numero: 'HIST-1', dataPedido: '2026-12-01', clienteNome: 'Cliente Histórico', origem: 'INDICACAO_EXTERNA',
      vendedorInternoId: interno.id, vendedorExternoId: jordana.id, itens: [{ modeloId: modelo.id, quantidade: 1, valorTotal: 10490 }],
      pagamentos: [{ forma: 'PIX', valor: 10490, status: 'PAGO', data: '2026-12-01' }], reservar: false,
    });
    ST.faturarInterno(p.id, p.itens.map((i) => ({ itemId: i.id, qtd: i.quantidade })), { data: '2026-12-01', legado: true, ignorarEstoque: true, gerarComissao: false });
    ST.salvar();
    exigir(S().pedidos.find((x) => x.id === p.id).vendedorInternoId !== interno.id, 'a Nexa deveria ser a vendedora interna');
    await ir('#/comissoes');
    await clicar('[data-aba="pedidos"]');
    preencher('vendedor', jordana.id, el('#f-com-ped'));
    await espera(100);
    const linha = [...document.querySelectorAll('#t-com-ped tbody tr')].find((tr) => tr.textContent.includes('HIST-1'));
    exigir(linha, 'pedido não listado');
    exigir(linha.textContent.includes('524,50'), 'sem o valor da comissão no faturado: ' + linha.textContent.replace(/\s+/g, ' '));
    preencher('fat', 'NAO_FATURADO', el('#f-com-ped'));
    await espera(100);
    exigir(![...document.querySelectorAll('#t-com-ped tbody tr')].some((tr) => tr.textContent.includes('HIST-1')), 'o filtro Não faturado ainda mostra o faturado');
  });

  await fluxo('Acessos: criar, redefinir senha (janelas que aguardam) e exportar sem senhas', async () => {
    await ir('#/config');
    await clicar('#novo-acesso');
    preencher('nome', 'Vendedora Nova');
    preencher('email', 'nova@teste.com');
    preencher('senha', 'abcd');
    await botao('Adicionar acesso');
    await espera(150);
    semModal();
    exigir(S().usuarios.some((u) => u.email === 'nova@teste.com'), 'não criou');
    await clicar('[data-senha]');
    preencher('s', 'efgh');
    await botao('Redefinir');
    await espera(150);
    semModal();
    await clicar('[data-aba="dados"]');
    await clicar('#exportar');
    const json = baixados[baixados.length - 1].conteudo;
    exigir(json.includes('nova@teste.com'), 'exportação incompleta');
    exigir(!json.includes('PBKDF2') && !json.includes('"salt"'), 'a exportação leva os hashes de senha');
  });

  await fluxo('Acessos: erro assíncrono mantém a janela aberta', async () => {
    await ir('#/config');
    await clicar('[data-aba="acessos"]');
    await clicar('#novo-acesso');
    preencher('nome', 'Repetida');
    preencher('email', 'nova@teste.com');
    preencher('senha', 'abcd');
    await botao('Adicionar acesso');
    await espera(150);
    exigir(modal(), 'fechou mesmo com erro');
  });

  await fluxo('Alterar a própria senha e sair', async () => {
    await clicar('#btn-senha');
    preencher('atual', 'senha-fluxos');
    preencher('nova', 'senha-nova');
    preencher('conf', 'senha-nova');
    await botao('Salvar');
    await espera(150);
    semModal();
    await clicar('#btn-sair');
    el('#f-login');
  });

  await fluxo('Nenhum erro de JavaScript durante os fluxos', async () => exigir(!errosPagina.length, errosPagina.join(' | ')));

  const ok = resultados.filter((r) => r.ok).length;
  document.body.insertAdjacentHTML(
    'beforeend',
    `<p id="resumo">${ok} de ${resultados.length} fluxos aprovados</p><ul>${resultados.map((r) => `<li class="${r.ok ? 'ok' : 'falha'}">${U.esc(r.nome)}${r.msg ? ' — ' + U.esc(r.msg) : ''}</li>`).join('')}</ul>`
  );
  ST.limpar();
});
