# 02 — Modelo de Dados

**Projeto:** Sistema de Gestão VDM
**Etapa:** 1 — Modelo de dados (para validação)
**Banco:** PostgreSQL 14+
**DDL de referência:** [`database/schema_rascunho.sql`](../database/schema_rascunho.sql)
**Base:** [`01-requisitos.md`](01-requisitos.md)

> **Validação técnica pendente:** o DDL foi revisado manualmente, mas **ainda não foi executado** num PostgreSQL (não havia PostgreSQL nem Docker no ambiente de elaboração). O primeiro passo da Etapa 2 é executá-lo num banco de teste e convertê-lo em migrações.

---

## Atualizações posteriores à Etapa 1 (26/11 a 08/12/2026)

Decisões tomadas na validação e já refletidas em `database/schema_rascunho.sql` e no protótipo. Onde este documento disser outra coisa, valem estas:

| Assunto | Modelo atual |
|---|---|
| Origem da venda | inclui `NEXA` (não gera comissão) |
| Vendedor | `sem_comissao` (Nexa, Regina, Caio), `socio` (Gustavo, Regra S, 10/12/2026: 1% ao Gustavo em toda venda faturada, com papel SOCIO; na venda dele como externo ninguém recebe) e `interno_nexa` (Gustavo, Jordana, Regina, Caio: a vendedora interna é sempre a Nexa; a Jordana recebe 5%, Regra B) |
| Leads | importação de planilha cria só `negociacao` (com `importacao_registro_id`), nunca pedido, cliente ou reserva |
| Comissão | status `CALCULADA`, `AJUSTADA`, `PENDENTE`, `PAGA`; sem aprovação e liberação |
| Estoque | movimentos `ENTRADA_MANUAL` e `AJUSTE_INVOICE`; rastreio por lote (`movimentacao_lote`, `invoice_id`) |
| Pedido | `transportadora_id`, `codigo_rastreio` |
| Pagamento | `previsao_pagamento` |
| Anexo | exclusão lógica (`ativo`, `excluido_por`, `excluido_em`) |

## 1. Princípios de modelagem

1. **Nada financeiro ou operacional é apagado.** Registros são cancelados, estornados ou inativados (`ativo = false`) e nunca excluídos. As tabelas financeiras não aceitam `DELETE` para o usuário da aplicação.
2. **Valores originais são imutáveis.** Comissão calculada, quantidade prevista da Invoice e valores do pedido original não são sobrescritos: ajustes e correções geram registros próprios.
3. **Estoque é um razão (ledger).** O saldo é sempre a soma das movimentações. Cada movimentação tem uma **chave de idempotência única** derivada da sua origem, o que impede duplicidade no nível do banco.
4. **Comissão nasce do faturamento**, não do pedido. Cada faturamento confirmado gera as comissões por beneficiário. Cada cancelamento gera o estorno correspondente.
5. **Permissões no backend**, a partir de perfis e permissões granulares gravadas no banco.
6. **Auditoria append-only**, protegida por trigger contra `UPDATE`/`DELETE`.
7. **Rastreabilidade da carga**: todo registro importado guarda o lote e a linha de origem da planilha.
8. Convenções: chave `id bigint identity`; datas/horas em `timestamptz` (UTC no banco, America/Sao_Paulo na interface); dinheiro em `numeric(14,2)`; domínios em `text` com `CHECK` (mais simples de evoluir por migração que `ENUM`); colunas `criado_em/criado_por/atualizado_em/atualizado_por` nas tabelas de negócio.

---

## 2. Visão geral (diagrama ER simplificado)

```mermaid
erDiagram
    CLIENTE ||--o{ PEDIDO : faz
    EMPRESA_VENDEDORA ||--o{ PEDIDO : emite
    VENDEDOR ||--o{ PEDIDO : "interno / externo"
    PROCESSO_IMPORTACAO ||--o{ PEDIDO : "opcional"
    PEDIDO ||--|{ PEDIDO_ITEM : contem
    MODELO_MAQUINA ||--o{ PEDIDO_ITEM : ""
    PEDIDO ||--o{ PEDIDO_PAGAMENTO : ""
    PEDIDO ||--o{ FATURAMENTO : ""
    FATURAMENTO ||--|{ FATURAMENTO_ITEM : ""
    PEDIDO_ITEM ||--o{ FATURAMENTO_ITEM : ""
    FATURAMENTO ||--o{ CANCELAMENTO : ""
    CANCELAMENTO ||--|{ CANCELAMENTO_ITEM : ""
    FATURAMENTO ||--o{ COMISSAO : gera
    VENDEDOR ||--o{ COMISSAO : recebe
    CICLO_COMISSAO ||--o{ COMISSAO : ""
    COMISSAO ||--o{ COMISSAO_AJUSTE : ""
    COMISSAO ||--o{ COMISSAO_ESTORNO : ""
    COMISSAO_ESTORNO ||--o{ COMISSAO_COMPENSACAO : ""
    CICLO_COMISSAO ||--o{ COMISSAO_COMPENSACAO : ""
    PROCESSO_IMPORTACAO ||--o{ INVOICE : ""
    INVOICE ||--|{ INVOICE_ITEM : ""
    INVOICE ||--o{ INVOICE_RECEBIMENTO : ""
    INVOICE_RECEBIMENTO ||--|{ INVOICE_RECEBIMENTO_ITEM : ""
    MODELO_MAQUINA ||--o{ MOVIMENTACAO_ESTOQUE : ""
   CLIENTE ||--o{ NEGOCIACAO : ""
    NEGOCIACAO }o--o| PEDIDO : "convertida em"
    USUARIO ||--o| VENDEDOR : "pode ser"
    USUARIO ||--o{ AUDITORIA : ""
```

---

## 3. Entidades

Notação: **PK** chave primária · **FK** estrangeira · **UQ** única · **★** obrigatório.

### 3.1 Segurança e usuários (§3.10)

**usuario**: nome★, email★ UQ, senha_hash★ (argon2/bcrypt), perfil_id★ FK, categoria★ (`INTERNO`/`EXTERNO`), ativo★, ultimo_login_em, tentativas_falhas, bloqueado_ate.

**perfil**: codigo★ UQ (`ADM`, `VENDEDOR_INTERNO`, `VENDEDOR_EXTERNO`; decidido em 18/11/2026), nome★, descricao. Papéis específicos (gestão de comissões, confirmar faturamento, receber Invoices, importar; "registrar retirada" deixou de existir em 19/11/2026) são **pacotes de permissões adicionais** gravados em `usuario_permissao`.

**permissao**: codigo★ UQ, descricao. Catálogo inicial:

| Código | Concede |
|---|---|
| `pedido.ler_todos` / `pedido.ler_proprios` | Consulta de pedidos |
| `pedido.editar_todos` / `pedido.editar_proprios` | Edição de pedidos |
| `faturamento.confirmar` | Confirmar faturamento (**só para usuários selecionados**) |
| `faturamento.autorizar_excecao` | Autorizar faturamento parcial com condição divergente (ADM) |
| `faturamento.cancelar` | Cancelar ou estornar faturamento |
| `estoque.ler`, `estoque.ajustar` | Estoque e ajuste de inventário |
| `invoice.editar`, `invoice.confirmar_recebimento` | Invoices |
| `comissao.ler_todas` / `comissao.ler_proprias` | Consulta de comissões |
| `comissao.ajustar`, `comissao.marcar_paga` | Fluxo de comissões (Regina) |
| `comissao.fechar_ciclo`, `comissao.reabrir_ciclo` | Ciclos (reabrir: ADM) |
| `cadastro.vendedores`, `cadastro.modelos`, `cadastro.geral` | Cadastros |
| `usuario.gerenciar` | Usuários e permissões |
| `auditoria.ler` | Histórico de auditoria |
| `negociacao.editar`, `dashboard.ler` | Módulos comerciais |

**perfil_permissao** (perfil_id, permissao_id) PK composta: permissões padrão do perfil.
**usuario_permissao** (usuario_id, permissao_id, concedido★ bool) PK composta: concessão ou revogação individual. É assim que o ADM marca "pode confirmar faturamento" sem mudar o perfil da pessoa.

Permissão efetiva = permissões do perfil + concessões individuais − revogações individuais. A Gestora (Regina) recebe o perfil `GESTORA_COMISSOES` + `comissao.*`, **sem** `usuario.gerenciar` nem `cadastro.*`.

**sessao_usuario** (opcional, para revogação de tokens): usuario_id, token_hash, criado_em, expira_em, revogado_em, ip, user_agent.

### 3.2 Cadastros

**vendedor**: nome★, apelido_planilha, categoria★ (`INTERNO`/`EXTERNO`), usuario_id FK UQ (opcional: externos podem não ter login), documento, telefone, email, chave_pix/dados de pagamento (texto), ativo★.
- Iniciais internos: Rodrigo, Helena, Luana. Externos: Marcelo, Renato, Jordana, Bianca, Otto, Valmir, Tatiana.

**empresa_vendedora**: nome★ UQ (VTR SP, Nexa, ORB, "Não informada"), cnpj, ativo.

**modelo_maquina**: codigo★ UQ (ex.: `6N`, `8G V10`), descricao, linha (N/G/C), tipo_item★ (`MAQUINA`/`PECA`/`OUTRO`), controla_estoque★, gera_comissao★, ativo.
**modelo_alias**: alias★ UQ (texto normalizado: maiúsculas, sem acento, espaços colapsados), modelo_id★ FK. Usado na importação e na busca.

**cliente**: tipo_pessoa (`PF`/`PJ`), documento (só dígitos, UQ parcial quando não nulo), nome★ (razão social/nome), nome_fantasia, nome_contato, ie, segmento_id FK, email, observacoes, ativo.
**cliente_endereco**: cliente_id★, logradouro, numero, complemento, bairro, cidade, uf (2), cep, pais (padrão "Brasil"), endereco_original (texto legado), principal bool.
**cliente_telefone**: cliente_id★, numero (só dígitos), tipo (`CELULAR`/`FIXO`/`WHATSAPP`), nome_contato, valido bool (falso para telefones corrompidos na planilha).

**uf**: sigla PK, nome, regiao. A região deixa de ser digitada e passa a ser derivada da UF.

**segmento**: nome★ UQ. **transportadora**: nome★ UQ, tipo (`TRANSPORTADORA`/`CORREIOS`/`RETIRADA`/`MOTORISTA_PROPRIO`), ativo. **transportadora_alias**: alias★ UQ, transportadora_id★.

**processo_importacao** (o "Processo VDM"): codigo★ UQ normalizado `VDM 0005/25`, codigo_legado ("VDM 5"), data_abertura, observacoes, status (`ABERTO`/`ENCERRADO`).

### 3.3 Pedidos (§3.1)

**pedido**
| Campo | Tipo | Regra |
|---|---|---|
| empresa_vendedora_id★ | FK | |
| numero★ | text | **UQ (empresa_vendedora_id, numero)** |
| numero_secundario | text | Para números compostos legados ("1001 / 02") |
| processo_id | FK | Pode ficar em branco |
| data_pedido★ | date | |
| cliente_id★ | FK | |
| origem★ | text | `PROPRIA` · `LEAD_META` · `INDICACAO_EXTERNA` ("Outras origens" retirada em 19/11/2026) |
| vendedor_interno_id★ | FK vendedor (INTERNO) | Responsável interno |
| vendedor_externo_id | FK vendedor (EXTERNO) | **Opcional** (19/11/2026). Só pode ser preenchido quando origem = `INDICACAO_EXTERNA` (CHECK). Indicação sem externo = venda do interno (Regra A) |
| tipo_negocio★ | text | `VENDA` · `COMODATO` · `TRANSFERENCIA` (Aluguel retirado em 19/11/2026) |
| status★ | text | `EM_ABERTO` · `FATURADO` · `CANCELADO` |
| situacao_faturamento★ | text (derivado) | `NAO_FATURADO` · `PARCIAL` · `TOTAL` (atualizado pelos faturamentos) |
| valor_total★ | numeric | Soma dos itens (consistência verificada) |
| observacoes | text | |
| legado_status_pagamento, legado_sistema_pagamento, legado_forma_pagamento, legado_parcelamento | text | Texto original da planilha, preservado |
| importacao_registro_id | FK | Origem da carga |

Regras:
- `status = FATURADO` quando todas as quantidades dos itens foram faturadas; `CANCELADO` só se nada estiver faturado ou se todo o faturado for cancelado.
- O vendedor só edita os próprios pedidos (vendedor_interno = o vendedor dele) e **somente enquanto não houver faturamento**. Depois disso, alterações de valor/quantidade exigem ADM.
- **Criar pedido não movimenta estoque.** O primeiro pagamento confirmado (total ou parcial) reserva o pedido inteiro (19/11/2026).

**pedido_item**: pedido_id★, modelo_id★, quantidade★ (>0), valor_unitario★, valor_total★ (= qtd × unitário, admite desconto informado), quantidade_faturada (derivada), quantidade_cancelada (derivada), status_saida (`EM_ESTOQUE`/`SAIU`, legado), observacoes.
CHECK: `quantidade_faturada - quantidade_cancelada <= quantidade`.

**pedido_pagamento**: pedido_id★, forma★ (`PIX`/`CARTAO`/`BOLETO`/`TRANSFERENCIA`/`OUTRO`), valor★, parcelas, status★ (`PENDENTE`/`PAGO`/`ESTORNADO`), data_pagamento, id_transacao_externa ("Sistema de Pagamento"), observacoes.
- Valor pago do pedido = soma dos pagamentos `PAGO`. Valor a receber = total − pago. Isso substitui as colunas C/D da planilha.

**anexo** (genérico): entidade★ (`PEDIDO`/`PAGAMENTO`/`INVOICE`/`FATURAMENTO`/`NEGOCIACAO`), entidade_id★, tipo_documento★ (`CONTRATO`/`COMPROVANTE_PAGAMENTO`/`INVOICE`/`NOTA_FISCAL`/`OUTRO`), nome_original★, caminho_storage★, mime_type★, tamanho_bytes★, sha256★, enviado_por★, enviado_em★, ativo★. Arquivos ficam no storage (disco/volume do servidor) com nome gerado pelo sistema. No banco só fica o metadado. O hash permite detectar o mesmo arquivo anexado duas vezes.

### 3.4 Faturamento e cancelamento (§3.1, §3.3)

**faturamento**: pedido_id★, data_faturamento★ (date, define o ciclo de comissão), numero_nota_fiscal, status★ (`CONFIRMADO`/`CANCELADO_PARCIAL`/`CANCELADO`), confirmado_por★, confirmado_em★, divergente★ bool, autorizacao_id FK, observacoes.

**faturamento_item**: faturamento_id★, pedido_item_id★, quantidade★ (>0), valor★ (≥0).
- CHECK por trigger: a soma faturada não pode passar da quantidade do item.

**autorizacao_excecao**: tipo★ (`FATURAMENTO_DIVERGENTE`/`REABERTURA_CICLO`/`AJUSTE_ESTOQUE`/`OUTRO`), entidade, entidade_id, justificativa★ (mín. 10 caracteres), autorizado_por★ (ADM), autorizado_em★, dados_json (o que foi autorizado).
- Um faturamento é **divergente** quando o valor unitário faturado ≠ valor unitário do item, ou quando há outra condição alterada. Nesse caso a confirmação exige `autorizacao_id` de um usuário com `faturamento.autorizar_excecao`.

**cancelamento**: faturamento_id (cancelamento após faturar) ou pedido_id (cancelamento antes de faturar), tipo★ (`TOTAL`/`PARCIAL`), motivo★, solicitado_por★, autorizado_por★, data_cancelamento★.
**cancelamento_item**: cancelamento_id★, faturamento_item_id★, quantidade★, valor★. A soma cancelada não pode passar do faturado.

Efeitos automáticos (transação única) da **confirmação de faturamento**:
1. Grava faturamento + itens.
2. Gera `movimentacao_estoque` tipo `SAIDA_FATURAMENTO` por item: −físico no CD e −reservado (consome a reserva do item no CD; se faltar, usa o disponível livre). O faturamento **é a saída do CD** (19/11/2026). Idempotência: `FAT_ITEM:{faturamento_item_id}`. Só é permitido com pagamento confirmado (total ou parcial), exceto carga histórica.
3. Gera as comissões (seção 3.7). Idempotência: UQ (faturamento_id, vendedor_id, papel).
4. Atualiza a situação/status do pedido.
5. Grava a auditoria.

Efeitos do **cancelamento de faturamento**: movimentação `ENTRADA_CANCELAMENTO` (+disponível, chave `CANC_ITEM:{id}`), estorno de comissão proporcional (seção 3.7) e atualização de status.

### 3.5 Invoices e estoque (§3.2, §3.3)

**invoice**: processo_id FK, identificacao★, data_emissao, previsao_chegada, status★ (`PREVISTA`/`EM_TRANSITO`/`RECEBIDA_PARCIAL`/`RECEBIDA`/`RECEBIDA_COM_DIVERGENCIA`/`CANCELADA`), observacoes. UQ (processo_id, identificacao).
**invoice_item**: invoice_id★, modelo_id★, quantidade_prevista★ (>0). UQ (invoice_id, modelo_id).
**invoice_recebimento**: invoice_id★, data_recebimento★, confirmado_por★, confirmado_em★, observacoes.
**invoice_recebimento_item**: recebimento_id★, invoice_item_id★, quantidade_recebida★ (≥0).
- Diferença por modelo = prevista − Σ recebida, exibida na tela e numa view.

Fluxo:
1. Invoice salva → movimentação `PREVISTO_INVOICE` (+previsto) por item. Chave `INV_ITEM:{invoice_item_id}`. Mudanças na quantidade prevista geram movimentação de ajuste (`AJUSTE_PREVISTO`, chave `INV_ITEM_AJ:{auditoria_id}`), nunca uma edição da movimentação original.
2. Recebimento confirmado → `RECEBIMENTO_INVOICE` com −previsto (até o saldo previsto do item) e +disponível (quantidade recebida). Chave `REC_ITEM:{invoice_recebimento_item_id}`.
3. Ao encerrar a Invoice com divergência, o saldo previsto restante é baixado (`BAIXA_PREVISTO`, chave `INV_ENCERRA:{invoice_item_id}`).

**movimentacao_estoque** (razão)
| Campo | Regra |
|---|---|
| modelo_id★ | |
| tipo★ | `SALDO_INICIAL`, `PREVISTO_INVOICE`, `AJUSTE_PREVISTO`, `BAIXA_PREVISTO`, `RECEBIMENTO_INVOICE`, `SAIDA_FATURAMENTO`, `ENTRADA_CANCELAMENTO`, `AJUSTE_INVENTARIO`, `RESERVA`, `LIBERACAO_RESERVA` |
| delta_disponivel★, delta_previsto★ (futuro), delta_reservado_disp★, delta_reservado_fut★ | inteiros com sinal |
| origem_tabela★, origem_id★ | registro que gerou a movimentação |
| chave_idempotencia★ | **UQ**, impede movimentação duplicada |
| data_movimento★, usuario_id★, justificativa (obrigatória em ajuste), autorizacao_id | |
| estorno_de_id | FK para a movimentação estornada (quando for o caso) |

A tabela não aceita UPDATE nem DELETE: correções são feitas por nova movimentação.

**View `vw_estoque_saldo`** por modelo: disponível, previsto, reservado, vendido (Σ saídas por faturamento − entradas por cancelamento), recebido (Σ recebimentos).
**Regra de saldo negativo:** por padrão, a confirmação de faturamento é bloqueada quando o disponível < quantidade, salvo autorização de exceção (validar, V-18).

**Posições de estoque (decididas em 18/11/2026; regra de reserva e saída revista em 19/11/2026):**

| Posição | Significado | Entra | Sai |
|---|---|---|---|
| **Estoque disponível** | No CD, aguardando venda | Recebimento de Invoice (não vendidas), devolução, ajuste | Pagamento do pedido (vai para o reservado) |
| **Estoque reservado** | Pago (total ou parcial), aguardando faturamento | Pagamento do pedido (do disponível) ou chegada de máquina já paga no futuro | **Faturamento** (sai do CD) ou cancelamento |
| **Estoque futuro** | A chegar (Invoices) | Cadastro/importação de Invoice | Recebimento ou encerramento da Invoice |

Regras (implementadas no protótipo `prototipo/`):
- **Total no CD** = disponível + reservado. No banco, `delta_disponivel` representa o físico no CD, e o "disponível" exibido = físico − reservado no CD.
- Criar o pedido não reserva. No primeiro pagamento confirmado, cada máquina do pedido é reservada primeiro no CD e, se faltar, no estoque futuro (`delta_reservado_fut`). O que não couber fica "pago, sem máquina".
- No recebimento da Invoice, as máquinas já pagas no futuro passam direto para o reservado (`TRANSFERE_RESERVA`, FIFO).
- O **faturamento é a saída do CD** (`SAIDA_FATURAMENTO`): exige a máquina no CD e pagamento confirmado, e gera a comissão. Não existe etapa separada de retirada (19/11/2026).
- Cancelamento de faturamento: a máquina volta ao disponível como **devolução** (`ENTRADA_CANCELAMENTO`).
- A tabela `reserva` (pedido_item, modelo, fonte, quantidade, ativa) registra quem reservou o quê.

### 3.6 Histórico "Estoque Julho Atualizado" (§3.4)

**estoque_historico**: processo_texto, processo_id FK (quando conciliado), data_pedido, modelo_texto★, modelo_id FK, quantidade, cliente_texto, cliente_id FK, situacao, observacoes, conciliacao_status★ (`PENDENTE`/`CONCILIADO_PEDIDO`/`CONCILIADO_INVOICE`/`SEM_CORRESPONDENCIA`/`DUPLICADO`), pedido_id / invoice_id (vínculo da conciliação), importacao_registro_id★.
Tabela **somente de consulta**: não gera movimentação de estoque. O saldo inicial vem do inventário de corte (`SALDO_INICIAL`).

### 3.7 Comissões (§3.9)

**parametro_comissao** (regras gerais, sem percentual individual): regra★ (`A`/`B`), papel★ (`INTERNO`/`EXTERNO`), tipo_calculo★ (`PERCENTUAL_VALOR`/`VALOR_POR_MAQUINA`), valor★, vigente_desde★, vigente_ate. Carga inicial:

| Regra | Origem do pedido | Papel | Cálculo |
|---|---|---|---|
| A | PROPRIA, LEAD_META, ou INDICACAO_EXTERNA sem vendedor externo | INTERNO | 1% do valor faturado |
| B | INDICACAO_EXTERNA com vendedor externo | EXTERNO | 5% do valor faturado |
| B | INDICACAO_EXTERNA com vendedor externo | INTERNO | R$ 50,00 × máquinas faturadas |

A Regra C ("Demais origens") foi retirada em 19/11/2026.

Mudança de regra = novo registro com nova vigência (aprovada e auditada). As comissões já calculadas guardam um snapshot do parâmetro usado.

**ciclo_comissao**: competencia★ UQ (primeiro dia do mês: `2026-11-01`), data_inicio★ (dia 20 do mês anterior), data_fim★ (dia 19 do mês), status★ (`ABERTO`/`EM_FECHAMENTO`/`FECHADO`), fechado_por, fechado_em.
- Competência de uma data de faturamento `d`: se `dia(d) ≥ 20` → mês seguinte; senão → mês de `d`. Ex.: 20/10/2026 → ciclo 11/2026; 19/11/2026 → ciclo 11/2026; 20/11/2026 → ciclo 12/2026.

**comissao**
| Campo | Regra |
|---|---|
| faturamento_id★, pedido_id★, cliente_id★ | origem (desnormalizado para filtros) |
| vendedor_id★, papel★ (`INTERNO`/`EXTERNO`) | **UQ (faturamento_id, vendedor_id, papel)** |
| ciclo_id★ | pelo data_faturamento |
| origem_venda★, regra★, tipo_calculo★, parametro_valor★ | snapshot da regra |
| base_quantidade★, base_valor★ | quantidade e valor **efetivamente faturados** |
| valor_calculado★ | imutável (trigger) |
| valor_ajustado | nulo enquanto não houver ajuste |
| valor_final | gerado: `coalesce(valor_ajustado, valor_calculado)` |
| status★ | `CALCULADA` (a pagar) → (`AJUSTADA`) → `PAGA`; `PENDENTE` = em espera, volta ao status anterior (30/11/2026: sem Aprovar/Liberar) |
| status_antes_pendente, pendente_motivo/por/em, pago_por/em, data_pagamento | |

Arredondamento: 2 casas, meio para cima, aplicado por comissão.

**Exemplo validado (regra B):** faturamento de 10 máquinas, R$ 20.000,00 → comissão do externo = 5% × 20.000 = **R$ 1.000,00**; comissão do interno = 50 × 10 = **R$ 500,00**; total **R$ 1.500,00**. Faturamento parcial de 4 dessas máquinas por R$ 8.000,00 → R$ 400,00 + R$ 200,00.

**comissao_ajuste** (histórico, sem update): comissao_id★, valor_anterior★, valor_novo★, diferenca (gerada), justificativa★, ajustado_por★, ajustado_em★. O ajuste grava `valor_ajustado` na comissão e muda o status para `AJUSTADA`. Ajustes são permitidos até `APROVADA`; depois disso, só com reabertura.
- Ajuste "por vendedor ou cliente" = a interface aplica o ajuste em lote às comissões filtradas, gerando **um registro de ajuste por comissão** (preserva vendedor, cliente e pedido).

**comissao_estorno**: comissao_id★ (origem), cancelamento_id★, vendedor_id★, valor★ (>0), motivo★, ciclo_lancamento_id★ (primeiro ciclo **aberto** do vendedor na data do cancelamento), criado_por/em. **UQ (comissao_id, cancelamento_id)** impede estorno duplicado.
- Cálculo proporcional à parcela cancelada: percentual → `parametro × valor cancelado`; por máquina → `R$ 50 × quantidade cancelada`. Se a comissão tiver sido ajustada, aplica-se a proporção `valor_final / valor_calculado` (V-17).
- Estorno de comissão ainda **não paga** e em ciclo aberto: a comissão de origem é reduzida por um ajuste automático (não gera saldo negativo). Já paga ou em ciclo fechado: gera desconto em ciclo futuro.

**comissao_compensacao**: estorno_id★, ciclo_id★, valor_compensado★ (>0), criado_em. **UQ (estorno_id, ciclo_id)**.
- Saldo pendente do estorno = valor − Σ compensado. O CHECK por trigger impede compensar mais que o valor do estorno.

**comissao_extrato_ciclo** (fotografia do fechamento por vendedor): ciclo_id★, vendedor_id★ (**UQ juntos**), total_comissoes★, total_estornos_compensados★, valor_liquido★ (≥0), saldo_negativo_transportado★, gerado_em★.

**Fechamento do ciclo (dia 19)** — para cada vendedor:
1. Crédito = Σ `valor_final` das comissões do ciclo (aprovadas).
2. Débitos = estornos com saldo pendente, do mais antigo para o mais novo.
3. Compensa enquanto houver crédito, gravando `comissao_compensacao` por estorno.
4. O saldo não compensado continua pendente e é transportado automaticamente para os próximos ciclos, **sem expiração**.
5. Grava o extrato, muda o ciclo para `FECHADO` e bloqueia (trigger) qualquer alteração em comissões de ciclo fechado.
6. Reabertura: só com `comissao.reabrir_ciclo` + `autorizacao_excecao` com justificativa, e auditada.

### 3.8 Leads Meta e Negociações (§3.7, §3.8)

Uma única entidade, para não duplicar clientes nem negociações:

**negociacao**: origem★ (`LEAD_META`/`VENDEDOR_EXTERNO`/`OUTRA`), vendedor_externo_id (obrigatório se origem = VENDEDOR_EXTERNO), vendedor_interno_id, cliente_id (vínculo ao cadastro quando identificado), nome_cliente★ (texto do lead), telefone (dígitos), uf (informada ou deduzida do DDD do telefone; usada no mapa do dashboard), modelo_id, quantidade, valor_estimado, data_envio★, data_inicio_negociacao, status★ (`NOVO_LEAD`/`EM_CONTATO`/`EM_NEGOCIACAO`/`AGUARDANDO_RETORNO`/`CONVERTIDO`/`PERDIDO`), motivo_perda, pedido_id FK (obrigatório quando CONVERTIDO), observacoes.
**negociacao_historico**: negociacao_id★, status_anterior, status_novo★, observacao, usuario_id★, data_hora★.

Regras:
- Antes de criar, o sistema procura negociação aberta ou cliente com o mesmo telefone/documento e alerta sobre possível duplicidade.
- Vincular um pedido muda o status para `CONVERTIDO` automaticamente (com histórico) e preenche `pedido.origem`/`vendedor_externo_id` a partir da negociação, quando estiverem vazios.
- Os itens "Lead - Meta" da planilha viram negociações `LEAD_META` já `CONVERTIDO` e ligadas ao pedido. Os leads da aba "Leads externos" viram `VENDEDOR_EXTERNO`/`NOVO_LEAD`.

### 3.9 Remessas (§3.6) — retirado em 19/11/2026

A tela "Correios e remessas" e a tabela `remessa` foram retiradas por decisão do responsável pelo projeto. A transportadora e o código de rastreio passam a ficar no **pedido** (`pedido.transportadora_id`, `pedido.codigo_rastreio`); a "Data da coleta" da planilha vira a data do faturamento (que é a saída do CD).

### 3.10 Auditoria (§3.11)

**auditoria**: id, data_hora★ (default now()), usuario_id (nulo só para processos do sistema), modulo★, entidade★, entidade_id★, operacao★ (`CRIAR`/`EDITAR`/`CANCELAR`/`CONFIRMAR_FATURAMENTO`/`MOVIMENTAR_ESTOQUE`/`AJUSTAR_COMISSAO`/`APROVAR_COMISSAO`/`MARCAR_PAGA`/`ALTERAR_PERMISSAO`/`ESTORNAR`/`COMPENSAR`/`LOGIN`/`IMPORTAR`/…), campo, valor_anterior (text/jsonb), valor_novo, justificativa, ip, correlacao_id (agrupa os registros de uma mesma operação).
- Trigger `BEFORE UPDATE OR DELETE` → exceção. O papel `vdm_app` só tem `INSERT`/`SELECT`. Nenhum usuário do sistema, nem o ADM, altera a auditoria. Só o DBA, fora da aplicação.
- Gravação na camada de serviço (com usuário, motivo e campo) e, como rede de segurança, triggers genéricos nas tabelas críticas.

### 3.11 Importação (rastreabilidade da carga)

**importacao_lote**: arquivo★, sha256★ UQ (impede reimportar o mesmo arquivo), aba★, iniciado_por★, iniciado_em★, status, resumo_json.
**importacao_registro**: lote_id★, linha_planilha★, dados_originais★ jsonb, status★ (`IMPORTADO`/`IGNORADO`/`PENDENTE_REVISAO`/`ERRO`), mensagem, entidade, entidade_id.

---

## 4. Views para o Dashboard (§3.5)

| View | Conteúdo |
|---|---|
| `vw_pedido_resumo` | Pedido com totais: valor do pedido, valor faturado, valor cancelado, valor recebido (pagamentos PAGO), quantidades |
| `vw_vendas_mensal` | Por mês/vendedor/modelo/origem/empresa: nº de pedidos, máquinas, valor pedido, valor faturado, valor não faturado, valor recebido |
| `vw_estoque_saldo` | Saldos por modelo |
| `vw_comissao_saldo_vendedor` | Saldo negativo pendente por vendedor |
| `vw_vendas_por_uf` | Por UF do cliente: pedidos vendidos e cancelados (qtd, máquinas, valor) e negociações em andamento (UF da negociação) — mapa do dashboard |

As três medidas exigidas — **pedido realizado**, **valor faturado** e **pagamento recebido** — vêm de tabelas diferentes (pedido_item, faturamento_item, pedido_pagamento) e nunca são confundidas.

---

## 5. Pendências de validação que afetam o modelo

Principais pontos em aberto:

| ID | Pergunta | Proposta atual |
|---|---|---|
| V-17 | No estorno, usar o valor calculado ou o ajustado da comissão? | Proporcional ao valor final (ajustado) |
| V-18 | Bloquear o faturamento sem saldo disponível? | Bloquear, salvo autorização de exceção |
| V-19 | As comissões precisam passar por todos os estados ou podem ir de Calculada direto para Aprovada? | Permitir pular "Em validação" e "Ajustada" |
| V-20 | O estorno de comissão já paga desconta do próximo ciclo mesmo que este ainda não tenha comissões aprovadas? | Sim: o saldo é transportado até haver crédito |

---

## 6. Rastreabilidade: requisito → modelo

| Requisito (doc 01) | Onde está no modelo |
|---|---|
| 3.1 Campos 1–28 da planilha | pedido, pedido_item, pedido_pagamento, cliente(+endereço/telefone), empresa_vendedora, processo_importacao, transportadora (no pedido), segmento, vendedor; textos originais em `legado_*` e `importacao_registro` |
| 3.1 Anexar contrato/comprovante | anexo (CONTRATO, COMPROVANTE_PAGAMENTO) |
| 3.1 Status Em aberto/Faturado/Cancelado, data de faturamento | pedido.status, faturamento.data_faturamento |
| 3.1 Origem da venda, vendedor externo | pedido.origem, pedido.vendedor_externo_id |
| 3.1 Qtd/valor efetivamente faturados, parcial | faturamento_item |
| 3.1 Autorização ADM em parcial divergente | faturamento.divergente + autorizacao_excecao |
| 3.2 Invoice com vários modelos, recebimento manual, diferença, sem duplicidade | invoice, invoice_item, invoice_recebimento(_item), UQ de chave_idempotencia |
| 3.3 Disponível/previsto/reservado/vendido/recebido/histórico | movimentacao_estoque + vw_estoque_saldo |
| 3.3 Pagamento reserva; faturamento = saída do CD; cancelamento gera movimentação própria | RESERVA / SAIDA_FATURAMENTO / ENTRADA_CANCELAMENTO |
| 3.4 Histórico de estoque + conciliação | estoque_historico.conciliacao_status |
| 3.5 Indicadores e filtros | views do §4 |
| 3.6 Remessas | Retirado em 19/11/2026 (transportadora e rastreio no pedido) |
| 3.7 Leads Meta + data de início, sem duplicidade | negociacao (origem LEAD_META), data_inicio_negociacao, verificação de duplicidade |
| 3.8 Negociações externas, status, conversão vinculada | negociacao, negociacao_historico, pedido_id |
| 3.9 Regras A/B gerais (C retirada) | parametro_comissao, comissao (snapshot) |
| 3.9 Ciclo 20→19 e ciclos fechados imutáveis | ciclo_comissao + trigger de bloqueio |
| 3.9 Ajustes da gestora com histórico | comissao_ajuste, valor_calculado imutável |
| 3.9 Estorno, saldo negativo transportado sem expiração, sem desconto duplicado | comissao_estorno (UQ), comissao_compensacao (UQ), extrato |
| 3.9 Fluxo Calculada → Paga | comissao.status + carimbos de usuário/data |
| 3.10 Perfis, faturamento por usuário selecionado, permissões no backend | perfil, permissao, usuario_permissao |
| 3.11 Auditoria completa e inalterável | auditoria + trigger + GRANT |
