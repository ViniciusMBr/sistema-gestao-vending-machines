-- =============================================================================
-- SISTEMA DE GESTAO VDM - ESQUEMA DE BANCO (RASCUNHO PARA VALIDACAO - ETAPA 1)
-- PostgreSQL 14+
-- Referencia: docs/02-modelo-de-dados.md
--
-- ATENCAO: rascunho de modelagem. Na Etapa 2 sera convertido em migracoes
-- versionadas (Alembic). Nao executar em producao.
-- =============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS vdm;
SET search_path TO vdm, public;

-- -----------------------------------------------------------------------------
-- 0. Funcoes utilitarias
-- -----------------------------------------------------------------------------

-- Competencia (1o dia do mes) do ciclo de comissao: dia 20 do mes anterior ao dia 19 do mes.
CREATE OR REPLACE FUNCTION competencia_ciclo(p_data date) RETURNS date
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN extract(day FROM p_data) >= 20
              THEN (date_trunc('month', p_data) + interval '1 month')::date
              ELSE date_trunc('month', p_data)::date END
$$;

CREATE OR REPLACE FUNCTION fn_bloquear_alteracao() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tabela % e somente-insercao: % nao permitido', TG_TABLE_NAME, TG_OP;
END $$;

CREATE OR REPLACE FUNCTION fn_atualizado_em() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.atualizado_em := now();
  RETURN NEW;
END $$;

-- -----------------------------------------------------------------------------
-- 1. Seguranca
-- -----------------------------------------------------------------------------
CREATE TABLE perfil (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo      text NOT NULL UNIQUE,
  nome        text NOT NULL,
  descricao   text
);

CREATE TABLE permissao (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo      text NOT NULL UNIQUE,
  descricao   text NOT NULL
);

CREATE TABLE perfil_permissao (
  perfil_id    bigint NOT NULL REFERENCES perfil(id),
  permissao_id bigint NOT NULL REFERENCES permissao(id),
  PRIMARY KEY (perfil_id, permissao_id)
);

CREATE TABLE usuario (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome              text NOT NULL,
  email             text NOT NULL,
  senha_hash        text NOT NULL,
  perfil_id         bigint NOT NULL REFERENCES perfil(id),
  categoria         text NOT NULL CHECK (categoria IN ('INTERNO','EXTERNO')),
  ativo             boolean NOT NULL DEFAULT true,
  tentativas_falhas int NOT NULL DEFAULT 0,
  bloqueado_ate     timestamptz,
  ultimo_login_em   timestamptz,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_usuario_email ON usuario (lower(email));

CREATE TABLE usuario_permissao (
  usuario_id   bigint NOT NULL REFERENCES usuario(id),
  permissao_id bigint NOT NULL REFERENCES permissao(id),
  concedido    boolean NOT NULL,           -- true = concede, false = revoga a do perfil
  definido_por bigint NOT NULL REFERENCES usuario(id),
  definido_em  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, permissao_id)
);

CREATE TABLE sessao_usuario (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  usuario_id  bigint NOT NULL REFERENCES usuario(id),
  token_hash  text NOT NULL UNIQUE,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  expira_em   timestamptz NOT NULL,
  revogado_em timestamptz,
  ip          inet,
  user_agent  text
);

CREATE TABLE autorizacao_excecao (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo           text NOT NULL CHECK (tipo IN ('FATURAMENTO_DIVERGENTE','REABERTURA_CICLO','AJUSTE_ESTOQUE','SALDO_NEGATIVO','OUTRO')),
  entidade       text,
  entidade_id    bigint,
  justificativa  text NOT NULL CHECK (length(trim(justificativa)) >= 10),
  dados_json     jsonb,
  autorizado_por bigint NOT NULL REFERENCES usuario(id),
  autorizado_em  timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Importacao (rastreabilidade)
-- -----------------------------------------------------------------------------
CREATE TABLE importacao_lote (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  arquivo       text NOT NULL,
  sha256        text NOT NULL,
  aba           text NOT NULL,
  status        text NOT NULL CHECK (status IN ('EM_ANDAMENTO','CONCLUIDO','FALHOU','DESFEITO')),
  resumo_json   jsonb,
  iniciado_por  bigint NOT NULL REFERENCES usuario(id),
  iniciado_em   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sha256, aba)
);

CREATE TABLE importacao_registro (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  lote_id          bigint NOT NULL REFERENCES importacao_lote(id),
  linha_planilha   int NOT NULL,
  dados_originais  jsonb NOT NULL,
  status           text NOT NULL CHECK (status IN ('IMPORTADO','IGNORADO','PENDENTE_REVISAO','ERRO')),
  mensagem         text,
  entidade         text,
  entidade_id      bigint,
  UNIQUE (lote_id, linha_planilha)
);

-- -----------------------------------------------------------------------------
-- 3. Cadastros
-- -----------------------------------------------------------------------------
CREATE TABLE uf (
  sigla   char(2) PRIMARY KEY,
  nome    text NOT NULL UNIQUE,
  regiao  text NOT NULL CHECK (regiao IN ('Norte','Nordeste','Centro-Oeste','Sudeste','Sul'))
);

CREATE TABLE segmento (
  id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome  text NOT NULL UNIQUE,
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE empresa_vendedora (
  id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome  text NOT NULL UNIQUE,
  cnpj  text,
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE vendedor (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome             text NOT NULL,
  apelido_planilha text,
  categoria        text NOT NULL CHECK (categoria IN ('INTERNO','EXTERNO')),
  usuario_id       bigint UNIQUE REFERENCES usuario(id),
  documento        text,
  telefone         text,
  email            text,
  dados_pagamento  text,
  sem_comissao     boolean NOT NULL DEFAULT false,   -- 26/11/2026: Nexa nunca recebe comissao
  socio            boolean NOT NULL DEFAULT false,   -- Gustavo (Regra S, 10/12/2026: 1% de toda venda faturada, papel SOCIO na comissao; na venda dele como externo ninguem recebe)
  interno_nexa    boolean NOT NULL DEFAULT false,   -- 09/12/2026: externo cuja venda leva SEMPRE a Nexa como interna (Gustavo, Jordana, Regina, Caio)
  ativo            boolean NOT NULL DEFAULT true,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  atualizado_em    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (nome, categoria),
  CHECK (NOT interno_nexa OR categoria = 'EXTERNO'),
  CHECK (NOT socio OR interno_nexa)
);

CREATE TABLE modelo_maquina (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo           text NOT NULL UNIQUE,
  descricao        text,
  linha            text,
  tipo_item        text NOT NULL DEFAULT 'MAQUINA' CHECK (tipo_item IN ('MAQUINA','PECA','OUTRO')),
  controla_estoque boolean NOT NULL DEFAULT true,
  gera_comissao    boolean NOT NULL DEFAULT true,
  ativo            boolean NOT NULL DEFAULT true
);

CREATE TABLE modelo_alias (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alias     text NOT NULL UNIQUE,      -- normalizado: maiusculo, sem acento, espacos colapsados
  modelo_id bigint NOT NULL REFERENCES modelo_maquina(id)
);

CREATE TABLE transportadora (
  id    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome  text NOT NULL UNIQUE,
  tipo  text NOT NULL DEFAULT 'TRANSPORTADORA'
        CHECK (tipo IN ('TRANSPORTADORA','CORREIOS','RETIRADA','MOTORISTA_PROPRIO')),
  ativo boolean NOT NULL DEFAULT true
);

CREATE TABLE transportadora_alias (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  alias             text NOT NULL UNIQUE,
  transportadora_id bigint NOT NULL REFERENCES transportadora(id)
);

CREATE TABLE processo_importacao (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo         text NOT NULL UNIQUE,          -- 'VDM 0005/25'
  codigo_legado  text,                          -- 'VDM 5'
  data_abertura  date,
  status         text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO','ENCERRADO')),
  observacoes    text
);

CREATE TABLE cliente (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo_pessoa            char(2) CHECK (tipo_pessoa IN ('PF','PJ')),
  documento              text CHECK (documento ~ '^\d{11}$|^\d{14}$'),
  nome                   text NOT NULL,
  nome_fantasia          text,
  nome_contato           text,
  ie                     text,
  segmento_id            bigint REFERENCES segmento(id),
  email                  text,
  observacoes            text,
  ativo                  boolean NOT NULL DEFAULT true,
  importacao_registro_id bigint REFERENCES importacao_registro(id),
  criado_em              timestamptz NOT NULL DEFAULT now(),
  criado_por             bigint REFERENCES usuario(id),
  atualizado_em          timestamptz NOT NULL DEFAULT now(),
  atualizado_por         bigint REFERENCES usuario(id)
);
CREATE UNIQUE INDEX uq_cliente_documento ON cliente (documento) WHERE documento IS NOT NULL;
CREATE INDEX ix_cliente_nome ON cliente (lower(nome));

CREATE TABLE cliente_endereco (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id         bigint NOT NULL REFERENCES cliente(id),
  logradouro         text,
  numero             text,
  complemento        text,
  bairro             text,
  cidade             text,
  uf                 char(2) REFERENCES uf(sigla),
  cep                char(8) CHECK (cep ~ '^\d{8}$'),
  pais               text NOT NULL DEFAULT 'Brasil',
  endereco_original  text,
  principal          boolean NOT NULL DEFAULT true
);

CREATE TABLE cliente_telefone (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id   bigint NOT NULL REFERENCES cliente(id),
  numero       text NOT NULL,                  -- somente digitos
  tipo         text CHECK (tipo IN ('CELULAR','FIXO','WHATSAPP')),
  nome_contato text,
  valido       boolean NOT NULL DEFAULT true
);
CREATE INDEX ix_cliente_telefone_numero ON cliente_telefone (numero);

-- -----------------------------------------------------------------------------
-- 4. Pedidos
-- -----------------------------------------------------------------------------
CREATE TABLE pedido (
  id                        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- 10/12/2026: empresa e número podem ficar em branco SOMENTE na carga histórica ("a completar");
  -- pedidos novos exigem os dois (validado no backend). A unicidade empresa+número vale só quando ambos existem.
  empresa_vendedora_id      bigint REFERENCES empresa_vendedora(id),
  numero                    text,
  numero_secundario         text,
  processo_id               bigint REFERENCES processo_importacao(id),
  data_pedido               date NOT NULL,
  cliente_id                bigint NOT NULL REFERENCES cliente(id),
  origem                    text NOT NULL CHECK (origem IN ('PROPRIA','LEAD_META','INDICACAO_EXTERNA','NEXA')),  -- 'OUTRAS' retirada em 19/11; NEXA em 26/11/2026
  vendedor_interno_id       bigint NOT NULL REFERENCES vendedor(id),
  vendedor_externo_id       bigint REFERENCES vendedor(id),
  tipo_negocio              text NOT NULL DEFAULT 'VENDA' CHECK (tipo_negocio IN ('VENDA','COMODATO','TRANSFERENCIA')),  -- Aluguel retirado em 19/11/2026
  status                    text NOT NULL DEFAULT 'EM_ABERTO' CHECK (status IN ('EM_ABERTO','FATURADO','CANCELADO')),
  situacao_faturamento      text NOT NULL DEFAULT 'NAO_FATURADO' CHECK (situacao_faturamento IN ('NAO_FATURADO','PARCIAL','TOTAL')),
  valor_total               numeric(14,2) NOT NULL DEFAULT 0 CHECK (valor_total >= 0),
  observacoes               text,
  transportadora_id         bigint REFERENCES transportadora(id),
  codigo_rastreio           text,
  legado_status_pagamento   text,
  legado_sistema_pagamento  text,
  legado_forma_pagamento    text,
  legado_parcelamento       text,
  importacao_registro_id    bigint REFERENCES importacao_registro(id),
  criado_em                 timestamptz NOT NULL DEFAULT now(),
  criado_por                bigint REFERENCES usuario(id),
  atualizado_em             timestamptz NOT NULL DEFAULT now(),
  atualizado_por            bigint REFERENCES usuario(id),
  UNIQUE (empresa_vendedora_id, numero),
  -- 19/11/2026: vendedor externo opcional; quando existe, a origem e obrigatoriamente indicacao
  -- (indicacao sem externo = venda do interno, Regra A). Lead Meta e venda propria nao tem externo.
  CONSTRAINT ck_pedido_vendedor_externo
    CHECK (vendedor_externo_id IS NULL OR origem = 'INDICACAO_EXTERNA')
);
CREATE INDEX ix_pedido_data ON pedido (data_pedido);
CREATE INDEX ix_pedido_cliente ON pedido (cliente_id);
CREATE INDEX ix_pedido_vend_int ON pedido (vendedor_interno_id);
CREATE INDEX ix_pedido_vend_ext ON pedido (vendedor_externo_id);

CREATE TABLE pedido_item (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id            bigint NOT NULL REFERENCES pedido(id),
  modelo_id            bigint NOT NULL REFERENCES modelo_maquina(id),
  quantidade           int NOT NULL CHECK (quantidade > 0),
  valor_unitario       numeric(14,2) NOT NULL CHECK (valor_unitario >= 0),
  valor_total          numeric(14,2) NOT NULL CHECK (valor_total >= 0),
  quantidade_faturada  int NOT NULL DEFAULT 0 CHECK (quantidade_faturada >= 0),
  quantidade_cancelada int NOT NULL DEFAULT 0 CHECK (quantidade_cancelada >= 0),
  -- 19/11/2026: o faturamento e a saida do CD (sem etapa de retirada); a devolucao vem do cancelamento
  status_saida_legado  text,
  observacoes          text,
  CONSTRAINT ck_item_saldo CHECK (quantidade_faturada - quantidade_cancelada <= quantidade
                                  AND quantidade_cancelada <= quantidade_faturada)
);
CREATE INDEX ix_pedido_item_pedido ON pedido_item (pedido_id);

-- 10/12/2026: enderecos do pedido. ordem 1 = endereco do cliente (obrigatorio em pedido novo, validado no backend);
-- ordem 2..5 = enderecos de coleta adicionais do mesmo cliente. Visiveis e editaveis por TODOS os perfis nos
-- pedidos que o usuario enxerga (pedido cancelado nao muda). Alteracoes vao para a auditoria; a carga historica
-- pode vir sem endereco (fica no filtro "Sem endereco" para completar).
CREATE TABLE pedido_endereco (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id   bigint NOT NULL REFERENCES pedido(id),
  ordem       smallint NOT NULL CHECK (ordem BETWEEN 1 AND 5),
  tipo        text NOT NULL CHECK (tipo IN ('CLIENTE','COLETA')),
  texto       text NOT NULL CHECK (char_length(texto) BETWEEN 8 AND 300),
  CONSTRAINT uq_pedido_endereco_ordem UNIQUE (pedido_id, ordem),
  CONSTRAINT ck_pedido_endereco_tipo CHECK ((ordem = 1) = (tipo = 'CLIENTE'))
);
-- enderecos ja usados pelo cliente (sugestoes no proximo pedido)
CREATE TABLE cliente_endereco (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cliente_id  bigint NOT NULL REFERENCES cliente(id),
  texto       text NOT NULL,
  principal   boolean NOT NULL DEFAULT false
);

CREATE TABLE pedido_pagamento (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id             bigint NOT NULL REFERENCES pedido(id),
  forma                 text NOT NULL CHECK (forma IN ('PIX','CARTAO','BOLETO','TRANSFERENCIA','OUTRO')),
  valor                 numeric(14,2) NOT NULL CHECK (valor >= 0),
  parcelas              int CHECK (parcelas > 0),
  status                text NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE','PAGO','ESTORNADO')),
  data_pagamento        date,
  previsao_pagamento    date,                              -- quando o cliente deve pagar o saldo pendente
  id_transacao_externa  text,
  observacoes           text,
  criado_em             timestamptz NOT NULL DEFAULT now(),
  criado_por            bigint REFERENCES usuario(id),
  CHECK (status <> 'PAGO' OR data_pagamento IS NOT NULL OR observacoes IS NOT NULL)
);
CREATE INDEX ix_pagamento_pedido ON pedido_pagamento (pedido_id);

CREATE TABLE anexo (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entidade        text NOT NULL CHECK (entidade IN ('PEDIDO','PAGAMENTO','INVOICE','FATURAMENTO','NEGOCIACAO')),
  entidade_id     bigint NOT NULL,
  tipo_documento  text NOT NULL CHECK (tipo_documento IN ('CONTRATO','COMPROVANTE_PAGAMENTO','INVOICE','NOTA_FISCAL','OUTRO')),
  nome_original   text NOT NULL,
  caminho_storage text NOT NULL UNIQUE,
  mime_type       text NOT NULL,
  tamanho_bytes   bigint NOT NULL CHECK (tamanho_bytes > 0),
  sha256          text NOT NULL,
  ativo           boolean NOT NULL DEFAULT true,
  enviado_por     bigint NOT NULL REFERENCES usuario(id),
  enviado_em      timestamptz NOT NULL DEFAULT now(),
  excluido_por    bigint REFERENCES usuario(id),          -- 08/12/2026: exclusao logica (arquivo preservado)
  excluido_em     timestamptz,
  CHECK (ativo = (excluido_em IS NULL))
);
CREATE INDEX ix_anexo_entidade ON anexo (entidade, entidade_id) WHERE ativo;

-- -----------------------------------------------------------------------------
-- 5. Faturamento e cancelamento
-- -----------------------------------------------------------------------------
CREATE TABLE faturamento (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id            bigint NOT NULL REFERENCES pedido(id),
  data_faturamento     date NOT NULL,
  numero_nota_fiscal   text,
  status               text NOT NULL DEFAULT 'CONFIRMADO' CHECK (status IN ('CONFIRMADO','CANCELADO_PARCIAL','CANCELADO')),
  divergente           boolean NOT NULL DEFAULT false,
  autorizacao_id       bigint REFERENCES autorizacao_excecao(id),
  observacoes          text,
  legado               boolean NOT NULL DEFAULT false,   -- gerado na carga historica
  confirmado_por       bigint NOT NULL REFERENCES usuario(id),
  confirmado_em        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_fat_divergente_autorizado CHECK (NOT divergente OR autorizacao_id IS NOT NULL)
);
CREATE INDEX ix_faturamento_pedido ON faturamento (pedido_id);
CREATE INDEX ix_faturamento_data ON faturamento (data_faturamento);

CREATE TABLE faturamento_item (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  faturamento_id  bigint NOT NULL REFERENCES faturamento(id),
  pedido_item_id  bigint NOT NULL REFERENCES pedido_item(id),
  quantidade      int NOT NULL CHECK (quantidade > 0),
  valor           numeric(14,2) NOT NULL CHECK (valor >= 0),
  UNIQUE (faturamento_id, pedido_item_id)
);

-- Impede faturar acima da quantidade do item.
CREATE OR REPLACE FUNCTION fn_check_faturamento_item() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_qtd int; v_fat int;
BEGIN
  SELECT quantidade INTO v_qtd FROM pedido_item WHERE id = NEW.pedido_item_id FOR UPDATE;
  SELECT coalesce(sum(quantidade),0) INTO v_fat FROM faturamento_item WHERE pedido_item_id = NEW.pedido_item_id;
  IF v_fat + NEW.quantidade > v_qtd THEN
    RAISE EXCEPTION 'Quantidade faturada (% + %) excede a do item (%)', v_fat, NEW.quantidade, v_qtd;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_faturamento_item_qtd BEFORE INSERT ON faturamento_item
  FOR EACH ROW EXECUTE FUNCTION fn_check_faturamento_item();
CREATE TRIGGER trg_faturamento_item_imutavel BEFORE UPDATE OR DELETE ON faturamento_item
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

CREATE TABLE cancelamento (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id          bigint NOT NULL REFERENCES pedido(id),
  faturamento_id     bigint REFERENCES faturamento(id),   -- nulo = cancelamento antes de faturar
  tipo               text NOT NULL CHECK (tipo IN ('TOTAL','PARCIAL')),
  motivo             text NOT NULL CHECK (length(trim(motivo)) >= 5),
  data_cancelamento  date NOT NULL,
  solicitado_por     bigint NOT NULL REFERENCES usuario(id),
  autorizado_por     bigint NOT NULL REFERENCES usuario(id),
  criado_em          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cancelamento_item (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cancelamento_id      bigint NOT NULL REFERENCES cancelamento(id),
  faturamento_item_id  bigint NOT NULL REFERENCES faturamento_item(id),
  quantidade           int NOT NULL CHECK (quantidade > 0),
  valor                numeric(14,2) NOT NULL CHECK (valor >= 0),
  UNIQUE (cancelamento_id, faturamento_item_id)
);

CREATE OR REPLACE FUNCTION fn_check_cancelamento_item() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_fat_q int; v_fat_v numeric; v_canc_q int; v_canc_v numeric;
BEGIN
  SELECT quantidade, valor INTO v_fat_q, v_fat_v FROM faturamento_item WHERE id = NEW.faturamento_item_id FOR UPDATE;
  SELECT coalesce(sum(quantidade),0), coalesce(sum(valor),0) INTO v_canc_q, v_canc_v
    FROM cancelamento_item WHERE faturamento_item_id = NEW.faturamento_item_id;
  IF v_canc_q + NEW.quantidade > v_fat_q OR v_canc_v + NEW.valor > v_fat_v THEN
    RAISE EXCEPTION 'Cancelamento excede o faturado no item %', NEW.faturamento_item_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_cancelamento_item_qtd BEFORE INSERT ON cancelamento_item
  FOR EACH ROW EXECUTE FUNCTION fn_check_cancelamento_item();
CREATE TRIGGER trg_cancelamento_item_imutavel BEFORE UPDATE OR DELETE ON cancelamento_item
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

-- -----------------------------------------------------------------------------
-- 6. Invoices e estoque
-- -----------------------------------------------------------------------------
CREATE TABLE invoice (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  processo_id      bigint REFERENCES processo_importacao(id),
  identificacao    text NOT NULL,
  data_emissao     date,
  previsao_chegada date,
  status           text NOT NULL DEFAULT 'PREVISTA'
                   CHECK (status IN ('PREVISTA','EM_TRANSITO','RECEBIDA_PARCIAL','RECEBIDA','RECEBIDA_COM_DIVERGENCIA','CANCELADA')),
  observacoes      text,
  criado_em        timestamptz NOT NULL DEFAULT now(),
  criado_por       bigint REFERENCES usuario(id),
  UNIQUE (processo_id, identificacao)
);

CREATE TABLE invoice_item (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id          bigint NOT NULL REFERENCES invoice(id),
  modelo_id           bigint NOT NULL REFERENCES modelo_maquina(id),
  quantidade_prevista int NOT NULL CHECK (quantidade_prevista > 0),
  UNIQUE (invoice_id, modelo_id)
);

CREATE TABLE invoice_recebimento (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id       bigint NOT NULL REFERENCES invoice(id),
  data_recebimento date NOT NULL,
  observacoes      text,
  confirmado_por   bigint NOT NULL REFERENCES usuario(id),
  confirmado_em    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invoice_recebimento_item (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recebimento_id     bigint NOT NULL REFERENCES invoice_recebimento(id),
  invoice_item_id    bigint NOT NULL REFERENCES invoice_item(id),
  quantidade_recebida int NOT NULL CHECK (quantidade_recebida >= 0),
  UNIQUE (recebimento_id, invoice_item_id)
);
CREATE TRIGGER trg_receb_item_imutavel BEFORE UPDATE OR DELETE ON invoice_recebimento_item
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

CREATE TABLE movimentacao_estoque (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  modelo_id           bigint NOT NULL REFERENCES modelo_maquina(id),
  tipo                text NOT NULL CHECK (tipo IN (
                        'SALDO_INICIAL','PREVISTO_INVOICE','AJUSTE_PREVISTO','BAIXA_PREVISTO',
                        'RECEBIMENTO_INVOICE','SAIDA_FATURAMENTO','ENTRADA_CANCELAMENTO',
                        'AJUSTE_INVENTARIO','RESERVA','LIBERACAO_RESERVA','TRANSFERE_RESERVA',   -- SAIDA_RETIRADA retirada em 19/11/2026
                        'ENTRADA_MANUAL','AJUSTE_INVOICE')),
  delta_disponivel    int NOT NULL DEFAULT 0,              -- fisico no CD (disponivel exibido = fisico - reservado no CD)
  delta_previsto      int NOT NULL DEFAULT 0,              -- estoque futuro
  delta_reservado_disp int NOT NULL DEFAULT 0,             -- reservado sobre o disponivel
  delta_reservado_fut  int NOT NULL DEFAULT 0,             -- reservado sobre o estoque futuro
  origem_tabela       text NOT NULL,
  origem_id           bigint NOT NULL,
  chave_idempotencia  text NOT NULL UNIQUE,
  data_movimento      timestamptz NOT NULL DEFAULT now(),
  usuario_id          bigint NOT NULL REFERENCES usuario(id),
  justificativa       text,
  autorizacao_id      bigint REFERENCES autorizacao_excecao(id),
  estorno_de_id       bigint REFERENCES movimentacao_estoque(id),
  invoice_id          bigint REFERENCES invoice(id),       -- chegada ao CD: de qual Invoice (rastreio por lote)
  CHECK (delta_disponivel <> 0 OR delta_previsto <> 0 OR delta_reservado_disp <> 0 OR delta_reservado_fut <> 0),
  CHECK (tipo NOT IN ('AJUSTE_INVENTARIO','AJUSTE_PREVISTO','ENTRADA_MANUAL') OR justificativa IS NOT NULL)
);
CREATE INDEX ix_mov_estoque_modelo ON movimentacao_estoque (modelo_id, data_movimento);
-- 30/11/2026: rastreio por Invoice/processo. Cada entrada no CD e um lote (a propria movimentacao de
-- entrada); cada saida ou devolucao registra de quais lotes saiu/voltou.
CREATE TABLE movimentacao_lote (
  movimentacao_id       bigint NOT NULL REFERENCES movimentacao_estoque(id),
  lote_movimentacao_id  bigint NOT NULL REFERENCES movimentacao_estoque(id),
  quantidade            int NOT NULL CHECK (quantidade > 0),
  PRIMARY KEY (movimentacao_id, lote_movimentacao_id)
);

CREATE TRIGGER trg_mov_estoque_imutavel BEFORE UPDATE OR DELETE ON movimentacao_estoque
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

-- Reservas de pedidos em aberto (aprovado em 18/11/2026: estoque futuro / reservado / disponivel)
CREATE TABLE reserva (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id       bigint NOT NULL REFERENCES pedido(id),
  pedido_item_id  bigint NOT NULL REFERENCES pedido_item(id),
  modelo_id       bigint NOT NULL REFERENCES modelo_maquina(id),
  fonte           text NOT NULL CHECK (fonte IN ('DISPONIVEL','FUTURO')),
  quantidade      int NOT NULL CHECK (quantidade >= 0),   -- saldo ainda reservado
  ativa           boolean NOT NULL DEFAULT true,
  origem_reserva_id bigint REFERENCES reserva(id),        -- reserva futura convertida no recebimento
  criado_em       timestamptz NOT NULL DEFAULT now(),
  criado_por      bigint REFERENCES usuario(id)
);
CREATE INDEX ix_reserva_ativa ON reserva (modelo_id, fonte) WHERE ativa;

CREATE TABLE estoque_historico (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  processo_texto         text,
  processo_id            bigint REFERENCES processo_importacao(id),
  data_pedido            date,
  modelo_texto           text NOT NULL,
  modelo_id              bigint REFERENCES modelo_maquina(id),
  quantidade             int,
  cliente_texto          text,
  cliente_id             bigint REFERENCES cliente(id),
  situacao               text,
  observacoes            text,
  conciliacao_status     text NOT NULL DEFAULT 'PENDENTE'
                         CHECK (conciliacao_status IN ('PENDENTE','CONCILIADO_PEDIDO','CONCILIADO_INVOICE','SEM_CORRESPONDENCIA','DUPLICADO')),
  pedido_id              bigint REFERENCES pedido(id),
  invoice_id             bigint REFERENCES invoice(id),
  importacao_registro_id bigint NOT NULL REFERENCES importacao_registro(id)
);

-- -----------------------------------------------------------------------------
-- 7. Comissoes
-- -----------------------------------------------------------------------------
CREATE TABLE parametro_comissao (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  regra         char(1) NOT NULL CHECK (regra IN ('A','B','S')),  -- C retirada em 19/11; S (socio) em 26/11/2026
  papel         text NOT NULL CHECK (papel IN ('INTERNO','EXTERNO','SOCIO')),
  tipo_calculo  text NOT NULL CHECK (tipo_calculo IN ('PERCENTUAL_VALOR','VALOR_POR_MAQUINA')),
  valor         numeric(10,4) NOT NULL CHECK (valor >= 0),   -- 0.0100 = 1%; 50.0000 = R$ 50
  vigente_desde date NOT NULL,
  vigente_ate   date,
  UNIQUE (regra, papel, vigente_desde)
);

CREATE TABLE ciclo_comissao (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  competencia  date NOT NULL UNIQUE CHECK (extract(day FROM competencia) = 1),
  data_inicio  date NOT NULL,
  data_fim     date NOT NULL,
  status       text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO','EM_FECHAMENTO','FECHADO')),
  fechado_por  bigint REFERENCES usuario(id),
  fechado_em   timestamptz,
  CHECK (data_inicio = (competencia - interval '1 month')::date + 19),
  CHECK (data_fim = competencia + 18)
);

CREATE TABLE comissao (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  faturamento_id    bigint NOT NULL REFERENCES faturamento(id),
  pedido_id         bigint NOT NULL REFERENCES pedido(id),
  cliente_id        bigint NOT NULL REFERENCES cliente(id),
  vendedor_id       bigint NOT NULL REFERENCES vendedor(id),
  papel             text NOT NULL CHECK (papel IN ('INTERNO','EXTERNO','SOCIO')),
  ciclo_id          bigint NOT NULL REFERENCES ciclo_comissao(id),
  origem_venda      text NOT NULL,
  regra             char(1) NOT NULL CHECK (regra IN ('A','B','S')),
  parametro_id      bigint NOT NULL REFERENCES parametro_comissao(id),
  tipo_calculo      text NOT NULL,
  parametro_valor   numeric(10,4) NOT NULL,
  base_quantidade   int NOT NULL CHECK (base_quantidade >= 0),
  base_valor        numeric(14,2) NOT NULL CHECK (base_valor >= 0),
  valor_calculado   numeric(14,2) NOT NULL CHECK (valor_calculado >= 0),
  valor_ajustado    numeric(14,2) CHECK (valor_ajustado >= 0),
  valor_final       numeric(14,2) GENERATED ALWAYS AS (coalesce(valor_ajustado, valor_calculado)) STORED,
  status            text NOT NULL DEFAULT 'CALCULADA'
                    CHECK (status IN ('CALCULADA','AJUSTADA','PENDENTE','PAGA')),  -- sem Aprovar/Liberar (30/11/2026)
  status_antes_pendente text CHECK (status_antes_pendente IN ('CALCULADA','AJUSTADA')),
  pendente_motivo   text,
  pendente_por      bigint REFERENCES usuario(id),
  pendente_em       timestamptz,
  pago_por          bigint REFERENCES usuario(id),
  pago_em           timestamptz,
  data_pagamento    date,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (faturamento_id, vendedor_id, papel),
  CHECK (status <> 'PAGA' OR (pago_por IS NOT NULL AND data_pagamento IS NOT NULL)),
  CHECK (status <> 'PENDENTE' OR (pendente_motivo IS NOT NULL AND status_antes_pendente IS NOT NULL))
);
CREATE INDEX ix_comissao_ciclo_vendedor ON comissao (ciclo_id, vendedor_id);
CREATE INDEX ix_comissao_pedido ON comissao (pedido_id);

-- valor_calculado imutavel; comissao de ciclo FECHADO nao pode ser alterada; sem DELETE.
CREATE OR REPLACE FUNCTION fn_protege_comissao() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_status text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Comissao nao pode ser excluida';
  END IF;
  IF NEW.valor_calculado IS DISTINCT FROM OLD.valor_calculado
     OR NEW.base_valor IS DISTINCT FROM OLD.base_valor
     OR NEW.base_quantidade IS DISTINCT FROM OLD.base_quantidade
     OR NEW.vendedor_id IS DISTINCT FROM OLD.vendedor_id
     OR NEW.faturamento_id IS DISTINCT FROM OLD.faturamento_id THEN
    RAISE EXCEPTION 'Campos de calculo da comissao sao imutaveis';
  END IF;
  SELECT status INTO v_status FROM ciclo_comissao WHERE id = OLD.ciclo_id;
  -- Em ciclo fechado so e permitido registrar o pagamento.
  IF v_status = 'FECHADO'
     AND (NEW.valor_ajustado IS DISTINCT FROM OLD.valor_ajustado OR NEW.ciclo_id <> OLD.ciclo_id) THEN
    RAISE EXCEPTION 'Ciclo fechado: alteracao exige reabertura autorizada';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_comissao_protecao BEFORE UPDATE OR DELETE ON comissao
  FOR EACH ROW EXECUTE FUNCTION fn_protege_comissao();

CREATE TABLE comissao_ajuste (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comissao_id    bigint NOT NULL REFERENCES comissao(id),
  valor_anterior numeric(14,2) NOT NULL,
  valor_novo     numeric(14,2) NOT NULL CHECK (valor_novo >= 0),
  diferenca      numeric(14,2) GENERATED ALWAYS AS (valor_novo - valor_anterior) STORED,
  justificativa  text NOT NULL CHECK (length(trim(justificativa)) >= 10),
  automatico     boolean NOT NULL DEFAULT false,      -- true = gerado por cancelamento em ciclo aberto
  ajustado_por   bigint NOT NULL REFERENCES usuario(id),
  ajustado_em    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_comissao_ajuste_imutavel BEFORE UPDATE OR DELETE ON comissao_ajuste
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

CREATE TABLE comissao_estorno (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  comissao_id         bigint NOT NULL REFERENCES comissao(id),
  cancelamento_id     bigint NOT NULL REFERENCES cancelamento(id),
  vendedor_id         bigint NOT NULL REFERENCES vendedor(id),
  valor               numeric(14,2) NOT NULL CHECK (valor > 0),
  motivo              text NOT NULL,
  ciclo_lancamento_id bigint NOT NULL REFERENCES ciclo_comissao(id),
  criado_por          bigint NOT NULL REFERENCES usuario(id),
  criado_em           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comissao_id, cancelamento_id)                -- impede estorno duplicado
);
CREATE TRIGGER trg_comissao_estorno_imutavel BEFORE UPDATE OR DELETE ON comissao_estorno
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

CREATE TABLE comissao_compensacao (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  estorno_id       bigint NOT NULL REFERENCES comissao_estorno(id),
  ciclo_id         bigint NOT NULL REFERENCES ciclo_comissao(id),
  valor_compensado numeric(14,2) NOT NULL CHECK (valor_compensado > 0),
  criado_em        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (estorno_id, ciclo_id)                        -- impede desconto duplicado no ciclo
);

CREATE OR REPLACE FUNCTION fn_check_compensacao() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_total numeric; v_comp numeric;
BEGIN
  SELECT valor INTO v_total FROM comissao_estorno WHERE id = NEW.estorno_id FOR UPDATE;
  SELECT coalesce(sum(valor_compensado),0) INTO v_comp FROM comissao_compensacao WHERE estorno_id = NEW.estorno_id;
  IF v_comp + NEW.valor_compensado > v_total THEN
    RAISE EXCEPTION 'Compensacao (% + %) excede o estorno (%)', v_comp, NEW.valor_compensado, v_total;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_compensacao_limite BEFORE INSERT ON comissao_compensacao
  FOR EACH ROW EXECUTE FUNCTION fn_check_compensacao();
CREATE TRIGGER trg_compensacao_imutavel BEFORE UPDATE OR DELETE ON comissao_compensacao
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

CREATE TABLE comissao_extrato_ciclo (
  id                           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ciclo_id                     bigint NOT NULL REFERENCES ciclo_comissao(id),
  vendedor_id                  bigint NOT NULL REFERENCES vendedor(id),
  total_comissoes              numeric(14,2) NOT NULL,
  total_estornos_compensados   numeric(14,2) NOT NULL,
  valor_liquido                numeric(14,2) NOT NULL CHECK (valor_liquido >= 0),
  saldo_negativo_transportado  numeric(14,2) NOT NULL CHECK (saldo_negativo_transportado >= 0),
  gerado_em                    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ciclo_id, vendedor_id)
);

-- -----------------------------------------------------------------------------
-- 8. Negociacoes / Leads
-- -----------------------------------------------------------------------------
CREATE TABLE negociacao (
  id                     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  origem                 text NOT NULL CHECK (origem IN ('LEAD_META','VENDEDOR_EXTERNO','OUTRA')),
  vendedor_externo_id    bigint REFERENCES vendedor(id),
  vendedor_interno_id    bigint REFERENCES vendedor(id),
  cliente_id             bigint REFERENCES cliente(id),
  nome_cliente           text NOT NULL,
  telefone               text,
  uf                     char(2) REFERENCES uf(sigla),  -- informada ou deduzida do DDD (mapa do dashboard)
  modelo_id              bigint REFERENCES modelo_maquina(id),
  quantidade             int CHECK (quantidade > 0),
  valor_estimado         numeric(14,2),
  data_envio             date NOT NULL,
  data_inicio_negociacao date,
  status                 text NOT NULL DEFAULT 'NOVO_LEAD'
                         CHECK (status IN ('NOVO_LEAD','EM_CONTATO','EM_NEGOCIACAO','AGUARDANDO_RETORNO','CONVERTIDO','PERDIDO')),
  motivo_perda           text,
  pedido_id              bigint REFERENCES pedido(id),
  observacoes            text,
  importacao_registro_id bigint REFERENCES importacao_registro(id),
  criado_em              timestamptz NOT NULL DEFAULT now(),
  criado_por             bigint REFERENCES usuario(id),
  atualizado_em          timestamptz NOT NULL DEFAULT now(),
  CHECK (origem <> 'VENDEDOR_EXTERNO' OR vendedor_externo_id IS NOT NULL),
  CHECK (status <> 'CONVERTIDO' OR pedido_id IS NOT NULL)
);
CREATE INDEX ix_negociacao_telefone ON negociacao (telefone);
CREATE UNIQUE INDEX uq_negociacao_pedido ON negociacao (pedido_id) WHERE pedido_id IS NOT NULL;

CREATE TABLE negociacao_historico (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  negociacao_id   bigint NOT NULL REFERENCES negociacao(id),
  status_anterior text,
  status_novo     text NOT NULL,
  observacao      text,
  usuario_id      bigint NOT NULL REFERENCES usuario(id),
  data_hora       timestamptz NOT NULL DEFAULT now()
);

-- 9. Remessas: tabela retirada em 19/11/2026 (tela "Correios e remessas" removida;
--    transportadora e codigo de rastreio ficam no pedido).

-- -----------------------------------------------------------------------------
-- 10. Auditoria (append-only)
-- -----------------------------------------------------------------------------
CREATE TABLE auditoria (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  data_hora       timestamptz NOT NULL DEFAULT now(),
  usuario_id      bigint REFERENCES usuario(id),
  modulo          text NOT NULL,
  entidade        text NOT NULL,
  entidade_id     bigint,
  operacao        text NOT NULL,
  campo           text,
  valor_anterior  jsonb,
  valor_novo      jsonb,
  justificativa   text,
  ip              inet,
  correlacao_id   uuid
);
CREATE INDEX ix_auditoria_entidade ON auditoria (entidade, entidade_id);
CREATE INDEX ix_auditoria_data ON auditoria (data_hora);
CREATE TRIGGER trg_auditoria_imutavel BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION fn_bloquear_alteracao();

-- updated_at
CREATE TRIGGER trg_upd_usuario   BEFORE UPDATE ON usuario   FOR EACH ROW EXECUTE FUNCTION fn_atualizado_em();
CREATE TRIGGER trg_upd_vendedor  BEFORE UPDATE ON vendedor  FOR EACH ROW EXECUTE FUNCTION fn_atualizado_em();
CREATE TRIGGER trg_upd_cliente   BEFORE UPDATE ON cliente   FOR EACH ROW EXECUTE FUNCTION fn_atualizado_em();
CREATE TRIGGER trg_upd_pedido    BEFORE UPDATE ON pedido    FOR EACH ROW EXECUTE FUNCTION fn_atualizado_em();
CREATE TRIGGER trg_upd_negociacao BEFORE UPDATE ON negociacao FOR EACH ROW EXECUTE FUNCTION fn_atualizado_em();

-- -----------------------------------------------------------------------------
-- 11. Views
-- -----------------------------------------------------------------------------
CREATE VIEW vw_estoque_saldo AS
SELECT m.id AS modelo_id, m.codigo,
       coalesce(sum(e.delta_disponivel),0)  AS disponivel,
       coalesce(sum(e.delta_previsto),0)    AS futuro,
       coalesce(sum(e.delta_reservado_disp),0) AS reservado_disponivel,
       coalesce(sum(e.delta_reservado_fut),0)  AS reservado_futuro,
       coalesce(sum(e.delta_disponivel - e.delta_reservado_disp),0) AS livre_disponivel,
       coalesce(sum(e.delta_disponivel + e.delta_previsto - e.delta_reservado_disp - e.delta_reservado_fut),0) AS livre_para_venda,
       coalesce(-sum(e.delta_disponivel) FILTER (WHERE e.tipo = 'SAIDA_FATURAMENTO'),0)
         - coalesce(sum(e.delta_disponivel) FILTER (WHERE e.tipo = 'ENTRADA_CANCELAMENTO'),0) AS vendido,
       coalesce(sum(e.delta_disponivel) FILTER (WHERE e.tipo = 'RECEBIMENTO_INVOICE'),0) AS recebido
FROM modelo_maquina m
LEFT JOIN movimentacao_estoque e ON e.modelo_id = m.id
WHERE m.controla_estoque
GROUP BY m.id, m.codigo;

CREATE VIEW vw_invoice_diferenca AS
SELECT ii.invoice_id, ii.id AS invoice_item_id, ii.modelo_id, ii.quantidade_prevista,
       coalesce(sum(ri.quantidade_recebida),0) AS quantidade_recebida,
       coalesce(sum(ri.quantidade_recebida),0) - ii.quantidade_prevista AS diferenca
FROM invoice_item ii
LEFT JOIN invoice_recebimento_item ri ON ri.invoice_item_id = ii.id
GROUP BY ii.id;

CREATE VIEW vw_pedido_resumo AS
SELECT p.id AS pedido_id, p.numero, p.empresa_vendedora_id, p.data_pedido, p.cliente_id,
       p.origem, p.vendedor_interno_id, p.vendedor_externo_id, p.status, p.situacao_faturamento,
       (SELECT coalesce(sum(i.quantidade),0) FROM pedido_item i WHERE i.pedido_id = p.id)  AS qtd_pedida,
       (SELECT coalesce(sum(i.valor_total),0) FROM pedido_item i WHERE i.pedido_id = p.id) AS valor_pedido,
       (SELECT coalesce(sum(fi.quantidade),0) FROM faturamento f JOIN faturamento_item fi ON fi.faturamento_id = f.id
         WHERE f.pedido_id = p.id) AS qtd_faturada_bruta,
       (SELECT coalesce(sum(fi.valor),0) FROM faturamento f JOIN faturamento_item fi ON fi.faturamento_id = f.id
         WHERE f.pedido_id = p.id) AS valor_faturado_bruto,
       (SELECT coalesce(sum(ci.valor),0) FROM cancelamento c JOIN cancelamento_item ci ON ci.cancelamento_id = c.id
         WHERE c.pedido_id = p.id) AS valor_cancelado,
       (SELECT coalesce(sum(pg.valor),0) FROM pedido_pagamento pg WHERE pg.pedido_id = p.id AND pg.status = 'PAGO') AS valor_recebido
FROM pedido p;

CREATE VIEW vw_comissao_saldo_vendedor AS
SELECT e.vendedor_id,
       sum(e.valor) - coalesce(sum(c.compensado),0) AS saldo_negativo_pendente
FROM comissao_estorno e
LEFT JOIN (SELECT estorno_id, sum(valor_compensado) AS compensado
             FROM comissao_compensacao GROUP BY estorno_id) c ON c.estorno_id = e.id
GROUP BY e.vendedor_id;

-- -----------------------------------------------------------------------------
-- 12. Dados iniciais
-- -----------------------------------------------------------------------------
INSERT INTO perfil (codigo, nome, descricao) VALUES
 ('ADM','Administrador','Acesso geral, usuarios, configuracoes e auditoria'),
 ('VENDEDOR_INTERNO','Vendedor interno','Pedidos, negociacoes e comissoes proprios'),
 ('VENDEDOR_EXTERNO','Vendedor externo','Indicacoes e comissoes proprias');

INSERT INTO permissao (codigo, descricao) VALUES
 ('pedido.ler_todos','Consultar todos os pedidos'),
 ('pedido.ler_proprios','Consultar os proprios pedidos'),
 ('pedido.editar_todos','Editar qualquer pedido'),
 ('pedido.editar_proprios','Editar os proprios pedidos'),
 ('faturamento.confirmar','Confirmar faturamento'),
 ('faturamento.autorizar_excecao','Autorizar faturamento divergente'),
 ('faturamento.cancelar','Cancelar/estornar faturamento'),
 ('estoque.ler','Consultar estoque'),
 ('estoque.ajustar','Ajustar inventario'),
 ('invoice.editar','Cadastrar/editar invoices'),
 ('invoice.confirmar_recebimento','Confirmar recebimento de invoice'),
 ('comissao.ler_todas','Consultar todas as comissoes'),
 ('comissao.ler_proprias','Consultar as proprias comissoes'),
 ('comissao.ajustar','Ajustar comissao'),
 ('comissao.marcar_paga','Marcar comissao como paga'),
 ('comissao.fechar_ciclo','Fechar ciclo de comissao'),
 ('comissao.reabrir_ciclo','Reabrir ciclo fechado'),
 ('cadastro.vendedores','Cadastrar vendedores'),
 ('cadastro.modelos','Cadastrar modelos'),
 ('cadastro.geral','Demais cadastros'),
 ('usuario.gerenciar','Gerenciar usuarios e permissoes'),
 ('auditoria.ler','Consultar auditoria'),
 ('negociacao.editar','Gerenciar negociacoes/leads'),
 ('dashboard.ler','Consultar dashboard'),
 ('pedido.criar','Cadastrar pedidos'),
 ('pedido.cancelar','Cancelar pedidos'),
 ('estoque.reservar','Reservar/liberar maquinas'),
 ('estoque.inserir','Inserir estoque (somente ADM)'),
 ('importacao.executar','Importar planilhas'),
 ('relatorio.gerar','Gerar relatorios (ADM: todos os dados; vendedor: so os proprios pedidos, negociacoes e a propria comissao - 10/12/2026)');

-- ADM: tudo (faturamento.confirmar tambem e concedido individualmente a usuarios selecionados)
INSERT INTO perfil_permissao (perfil_id, permissao_id)
SELECT p.id, x.id FROM perfil p CROSS JOIN permissao x WHERE p.codigo = 'ADM';

INSERT INTO perfil_permissao (perfil_id, permissao_id)
SELECT p.id, x.id FROM perfil p JOIN permissao x ON x.codigo IN
 ('pedido.ler_proprios','pedido.criar','pedido.editar_proprios','estoque.ler','estoque.reservar','comissao.ler_proprias','negociacao.editar','dashboard.ler','relatorio.gerar')
WHERE p.codigo = 'VENDEDOR_INTERNO';

INSERT INTO perfil_permissao (perfil_id, permissao_id)
SELECT p.id, x.id FROM perfil p JOIN permissao x ON x.codigo IN
 ('pedido.ler_proprios','comissao.ler_proprias','negociacao.editar','dashboard.ler','relatorio.gerar')
WHERE p.codigo = 'VENDEDOR_EXTERNO';
-- relatorio.gerar para vendedores (10/12/2026): o backend filtra os dados do relatorio pelo vendedor do
-- usuario (proprios pedidos, negociacoes e SOMENTE a propria comissao); auditoria, acessos e movimentacoes
-- de estoque exigem as permissoes auditoria.ler, usuario.gerenciar e pedido.ler_todos.

-- Papeis especificos (ex.: gestao de comissoes da Regina, confirmar faturamento) sao concedidos
-- por usuario em usuario_permissao, como pacotes de permissoes adicionais.

INSERT INTO parametro_comissao (regra, papel, tipo_calculo, valor, vigente_desde) VALUES
 ('A','INTERNO','PERCENTUAL_VALOR',  0.0100, DATE '2024-01-01'),
 ('B','EXTERNO','PERCENTUAL_VALOR',  0.0500, DATE '2024-01-01'),
 ('B','INTERNO','VALOR_POR_MAQUINA',50.0000, DATE '2024-01-01'),
 ('S','SOCIO',  'PERCENTUAL_VALOR',  0.0100, DATE '2024-01-01'); -- 10/12/2026: socio (Gustavo) 1% de toda venda faturada, exceto a venda dele como externo

INSERT INTO empresa_vendedora (nome) VALUES ('VTR SP'),('Nexa'),('ORB'),('Nao informada');

INSERT INTO vendedor (nome, categoria, sem_comissao, socio, interno_nexa) VALUES
 ('Rodrigo','INTERNO',false,false,false),('Helena','INTERNO',false,false,false),('Luana','INTERNO',false,false,false),
 ('Nexa','INTERNO',true,false,false),
 ('Marcelo','EXTERNO',false,false,false),('Renato','EXTERNO',false,false,false),('Jordana','EXTERNO',false,false,true),
 ('Bianca','EXTERNO',false,false,false),('Otto','EXTERNO',false,false,false),('Valmir','EXTERNO',false,false,false),
 ('Gustavo','EXTERNO',false,true,true),('Nexa','EXTERNO',true,false,false),
 ('Regina','EXTERNO',true,false,true),('Caio','EXTERNO',true,false,true);

INSERT INTO uf (sigla, nome, regiao) VALUES
 ('AC','Acre','Norte'),('AL','Alagoas','Nordeste'),('AP','Amapá','Norte'),('AM','Amazonas','Norte'),
 ('BA','Bahia','Nordeste'),('CE','Ceará','Nordeste'),('DF','Distrito Federal','Centro-Oeste'),
 ('ES','Espírito Santo','Sudeste'),('GO','Goiás','Centro-Oeste'),('MA','Maranhão','Nordeste'),
 ('MT','Mato Grosso','Centro-Oeste'),('MS','Mato Grosso do Sul','Centro-Oeste'),('MG','Minas Gerais','Sudeste'),
 ('PA','Pará','Norte'),('PB','Paraíba','Nordeste'),('PR','Paraná','Sul'),('PE','Pernambuco','Nordeste'),
 ('PI','Piauí','Nordeste'),('RJ','Rio de Janeiro','Sudeste'),('RN','Rio Grande do Norte','Nordeste'),
 ('RS','Rio Grande do Sul','Sul'),('RO','Rondônia','Norte'),('RR','Roraima','Norte'),
 ('SC','Santa Catarina','Sul'),('SP','São Paulo','Sudeste'),('SE','Sergipe','Nordeste'),('TO','Tocantins','Norte');

-- -----------------------------------------------------------------------------
-- 13. Papel da aplicacao (sem DELETE em tabelas financeiras/operacionais)
-- -----------------------------------------------------------------------------
-- CREATE ROLE vdm_app LOGIN PASSWORD '<definido pela TI via variavel de ambiente>';
-- GRANT USAGE ON SCHEMA vdm TO vdm_app;
-- GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA vdm TO vdm_app;
-- REVOKE UPDATE ON auditoria, movimentacao_estoque, comissao_ajuste, comissao_estorno,
--                  comissao_compensacao, faturamento_item, cancelamento_item FROM vdm_app;
-- GRANT USAGE ON ALL SEQUENCES IN SCHEMA vdm TO vdm_app;
-- (Nenhum GRANT DELETE.)

COMMIT;
