# 01 — Requisitos do sistema

> Requisitos levantados antes do protótipo. Empresas, pessoas e contatos são fictícios nesta versão pública.
> Algumas regras evoluíram durante a validação com os usuários. Onde houver diferença, vale o que está em [`prototipo/LEIA-ME.md`](../prototipo/LEIA-ME.md).

## 1. OBJETIVO DO PROJETO

Desenvolver um sistema web completo para gestão das operações de Vending Machines (VDM), centralizando informações comerciais, pedidos, faturamento, estoque, Invoices, comissões, leads, remessas e indicadores gerenciais.

O sistema deverá ser funcional, multiusuário, seguro e preparado para implantação no servidor da empresa.

A equipe técnica deverá realizar a configuração da infraestrutura e a implantação, sem precisar reconstruir funcionalidades ou desenvolver o sistema novamente.

## 2. ARQUITETURA E PREMISSAS TÉCNICAS

Arquitetura inicialmente proposta:

- Frontend: HTML, CSS e JavaScript.
- Backend: Python com FastAPI.
- Banco de dados: PostgreSQL.
- Comunicação: API REST.
- Autenticação segura e controle de permissões.
- Armazenamento de documentos e anexos.
- Histórico de alterações e auditoria.

Estrutura organizada em módulos independentes:

- Frontend: páginas, componentes, estilos e scripts.
- Backend: rotas, regras de negócio, serviços, segurança e permissões.
- Database: estrutura, migrações e dados iniciais.
- Storage: documentos e anexos.
- Tests: testes automatizados.
- Docs: documentação técnica e operacional.

Credenciais e informações sensíveis não poderão ficar diretamente gravadas no código.

## 3. MÓDULOS DO SISTEMA

### 3.1. Dados anuais dos clientes

O sistema deverá importar e preservar os campos existentes na planilha original:

1. Modelo.
2. Quantidade.
3. Valor pago.
4. Valor a receber.
5. Total.
6. Forma de pagamento.
7. Parcelamento.
8. Status do pagamento.
9. Empresa vendedora.
10. Sistema de Pagamento.
11. Nº do Pedido.
12. Processo.
13. Data.
14. Cliente.
15. Status Faturado / Não faturado.
16. Data da coleta.
17. Status Saída das máquinas.
18. CNPJ / CPF.
19. IE.
20. Endereço.
21. Estado.
22. Região.
23. País.
24. Transportadora.
25. Segmentos.
26. Contato.
27. Vendedor.
28. Responsável.

Regras e funcionalidades adicionais:

- Todos os campos deverão estar disponíveis para consulta e edição conforme as permissões.
- O número do processo poderá ficar em branco.
- Permitir anexar contrato e comprovante de pagamento.
- Incluir status do pedido: Em aberto, Faturado ou Cancelado.
- Incluir data de faturamento.
- Incluir origem da venda.
- Identificar quando a venda tiver participação de vendedor externo.
- Registrar quantidade efetivamente faturada.
- Registrar valor efetivamente faturado.
- Permitir faturamento parcial.

**Regra fundamental:** somente a quantidade efetivamente faturada poderá gerar baixa de estoque e comissão.

Caso um faturamento parcial tenha valores ou condições diferentes das condições originais do pedido, será necessária autorização do ADM, com justificativa e registro de usuário, data e horário.

### 3.2. Notas fiscais (Invoice)

Criar módulo específico para controle de Invoices e recebimento de máquinas.

Campos previstos:

- Número do processo.
- Identificação da Invoice.
- Data de emissão, quando aplicável.
- Previsão de chegada.
- Modelos das máquinas.
- Quantidade por modelo.
- Observações.
- Status de recebimento.

Funcionalidades:

- Permitir múltiplos modelos e quantidades em uma mesma Invoice.
- Permitir confirmação manual do recebimento.
- Registrar a quantidade efetivamente recebida por modelo.
- Exibir diferenças entre quantidade prevista e recebida.
- Impedir movimentações duplicadas.

A Invoice deverá alimentar o estoque previsto. Somente após a confirmação do recebimento a quantidade deverá entrar no estoque disponível.

### 3.3. Controle de estoque

O estoque deverá apresentar:

- Modelo da máquina.
- Quantidade disponível.
- Quantidade prevista.
- Quantidade reservada, caso essa funcionalidade seja aprovada.
- Quantidade vendida.
- Quantidade recebida.
- Histórico de movimentações.

Regras:

- Criar pedido não reduz estoque.
- Somente o faturamento confirmado reduz estoque.
- Faturamento parcial reduz apenas a quantidade faturada.
- Recebimento de Invoice só aumenta o estoque disponível após confirmação.
- Cancelamentos e estornos deverão gerar movimentações próprias, com histórico e autorização.
- Não permitir duplicidade de movimentações.

### 3.4. Histórico de estoque

A planilha histórica deverá ser analisada e incorporada ao sistema, contemplando:

- Número do processo.
- Data do pedido.
- Modelo.
- Quantidade.
- Cliente.
- Situação.
- Observações.

A finalidade será preservar o histórico e permitir consultas.

Antes da importação, deverá ser feita uma conciliação com os demais controles para evitar duplicidade de estoque ou de movimentações.

### 3.5. Dashboard gerencial

O painel deverá apresentar indicadores como:

- Quantidade de vendas.
- Quantidade de máquinas vendidas.
- Valor total dos pedidos.
- Valor faturado.
- Valor não faturado.
- Vendas por modelo.
- Vendas por vendedor.
- Vendas por período.
- Vendas por origem.
- Evolução mensal.

Filtros:

- Período.
- Vendedor.
- Modelo.
- Origem da venda.
- Status do pedido.
- Status do faturamento.

Os indicadores deverão diferenciar claramente pedidos realizados, valores faturados e pagamentos efetivamente recebidos.

### 3.6. Controle de Correios e remessas

Campos:

- Data do envio.
- Cliente.
- Estado.
- Código de rastreio.
- Transportadora.
- Observações.
- Responsável.
- Comprovante de envio.

Permitir anexar comprovante individualmente a cada remessa e identificar registros sem comprovante.

### 3.7. Leads Meta

O sistema deverá identificar os registros da planilha original em que o campo Responsável esteja preenchido como "Lead - Meta".

Dados a aproveitar:

- Data.
- Cliente.
- Telefone.
- Modelo da máquina.
- Quantidade.
- Valor.
- Vendedor.

Adicionar data de início da negociação.

O módulo deverá ser integrado ao controle comercial, evitando duplicidade de clientes e negociações.

### 3.8. Negociações comerciais em aberto

Criar módulo para acompanhar negociações encaminhadas por vendedores externos.

Campos:

- Vendedor externo.
- Data de envio.
- Cliente.
- Telefone.
- Vendedor interno responsável.
- Data de início da negociação.
- Status.
- Observações.

Status disponíveis:

- Novo lead.
- Em contato.
- Em negociação.
- Aguardando retorno.
- Convertido em venda.
- Perdido.

Ao converter uma negociação em venda, o sistema deverá permitir vinculá-la ao pedido correspondente e atualizar automaticamente o status, preservando o histórico da negociação.

### 3.9. Comissões

Criar um módulo centralizado de comissões, sem necessidade de abas individuais por mês.

Filtros:

- Período.
- Vendedor.
- Cliente.
- Pedido.
- Status da comissão.

Informações exibidas:

- Vendedor.
- Cliente.
- Pedido.
- Origem da venda.
- Quantidade faturada.
- Valor faturado.
- Percentual ou regra aplicada.
- Valor calculado da comissão.
- Valor ajustado, quando houver.
- Data do faturamento.
- Status.
- Data de aprovação.
- Data de pagamento.

#### Regras de cálculo

**Regra A — Venda própria ou Lead Meta**

- Comissão de 1% sobre o valor efetivamente faturado para o vendedor interno responsável.

**Regra B — Indicação de vendedor externo**

- Vendedor externo: 5% sobre o valor efetivamente faturado.
- Vendedor interno responsável: R$ 50,00 por máquina efetivamente faturada.

Exemplo validado:

- 10 máquinas faturadas.
- Valor faturado: R$ 20.000,00.
- Comissão do vendedor externo: R$ 1.000,00.
- Comissão do vendedor interno: R$ 500,00.
- Total de comissões: R$ 1.500,00.

Toda venda por indicação externa deverá estar vinculada a um vendedor externo cadastrado.

**Regra C — Demais origens**

- Comissão de 1% sobre o valor efetivamente faturado para o vendedor interno responsável.

As regras serão gerais, sem percentuais individuais por vendedor. Os vendedores internos iniciais serão Rodrigo, Helena e Luana, com possibilidade de cadastro e manutenção de novos vendedores.

#### Faturamento parcial

A comissão será calculada somente sobre a quantidade e o valor efetivamente faturados.

Pedidos não faturados não geram comissão.

#### Fechamento mensal

O fechamento ocorrerá todo dia 19 de cada mês.

O período de apuração será:

**Do dia 20 do mês anterior ao dia 19 do mês atual.**

Exemplo: o ciclo de novembro considera os faturamentos realizados de 20 de outubro a 19 de novembro.

O sistema deverá manter os ciclos fechados e seus históricos, sem alterar retroativamente os resultados já consolidados, salvo procedimento autorizado e auditado.

#### Ajustes manuais pela gestora

Regina será a gestora responsável pela validação das comissões.

Ela poderá aumentar ou reduzir o valor calculado por vendedor ou cliente, desde que informe obrigatoriamente uma justificativa.

O sistema deverá preservar:

- Valor original calculado.
- Valor ajustado.
- Diferença entre os valores.
- Justificativa.
- Vendedor.
- Cliente.
- Pedido.
- Usuário responsável pelo ajuste.
- Data e horário da alteração.

O valor original nunca deverá ser apagado ou substituído sem histórico.

#### Cancelamentos após faturamento

Quando uma venda faturada for cancelada posteriormente, a comissão correspondente deverá ser estornada.

O valor estornado será descontado do próximo ciclo de comissão do vendedor.

Se o valor da próxima comissão não for suficiente, o saldo negativo será transportado automaticamente para os ciclos seguintes, sem prazo de expiração, até sua compensação integral.

O sistema deverá:

- Identificar a comissão de origem.
- Registrar o motivo do estorno.
- Identificar o vendedor afetado.
- Registrar o valor compensado em cada ciclo.
- Manter o saldo negativo pendente.
- Impedir descontos duplicados.

Em cancelamentos parciais, o estorno deverá considerar somente a comissão correspondente à parcela cancelada.

#### Fluxo de aprovação e pagamento

Estados previstos:

1. Calculada.
2. Em validação.
3. Ajustada.
4. Aprovada.
5. Liberada para pagamento.
6. Paga.

Regina será responsável por validar, ajustar, aprovar e liberar as comissões para pagamento, dentro de suas permissões.

O pagamento será realizado externamente pelo Financeiro. O sistema não executará transferências bancárias.

Após a confirmação externa do pagamento, Regina poderá marcar a comissão como Paga, registrando a data e o usuário responsável.

### 3.10. Login e controle de permissões

O sistema será multiusuário, com autenticação individual.

**ADM**

- Acesso geral ao sistema.
- Cadastro e edição de registros.
- Configuração de usuários e permissões.
- Cadastro de vendedores e modelos.
- Acesso às configurações.
- Acesso ao histórico de auditoria.
- Autorização de alterações excepcionais em faturamentos parciais.
- Acesso e gestão administrativa das comissões.

**Vendedor**

- Acesso conforme permissões do módulo.
- Cadastro de informações comerciais.
- Edição dos próprios pedidos, respeitando as regras.
- Consulta das próprias vendas.
- Consulta das próprias comissões.
- Sem acesso às comissões de outros vendedores.
- Sem permissão para alterar regras ou configurações administrativas.

**Gestora VDM — Regina**

- Visualização e gestão das comissões.
- Validação das comissões.
- Ajustes de valores por vendedor ou cliente, sempre com justificativa.
- Aprovação e liberação para pagamento.
- Marcação como Paga após confirmação externa.
- Consulta do histórico de ajustes e aprovações.

A permissão da Regina deverá ser específica para a gestão de comissões, sem conceder automaticamente privilégios de administração técnica do sistema.

**Usuários autorizados para faturamento**

A confirmação de faturamento deverá ser liberada somente para usuários selecionados nas configurações do sistema.

#### Configurações de usuários

O ADM poderá configurar:

- Nome do usuário.
- Perfil de acesso.
- Categoria: interno ou externo.
- Status: ativo ou inativo.
- Permissão para confirmar faturamento.
- Permissões de aprovação, ajuste e pagamento de comissões.

As permissões deverão ser validadas no backend, não apenas ocultadas na interface.

### 3.11. Auditoria e histórico

O sistema deverá registrar operações relevantes, incluindo:

- Criação e edição de registros.
- Cancelamentos.
- Confirmações de faturamento.
- Movimentações de estoque.
- Ajustes e aprovações de comissões.
- Marcações de pagamento.
- Alterações de permissões.
- Estornos e compensações.

Cada registro de auditoria deverá conter:

- Usuário responsável.
- Data e horário.
- Módulo.
- Registro afetado.
- Tipo de operação.
- Campo alterado.
- Valor anterior.
- Novo valor.
- Justificativa, quando aplicável.

O histórico de auditoria não poderá ser alterado por usuários comuns.

## 4. ETAPAS DE DESENVOLVIMENTO

O desenvolvimento deverá seguir etapas controladas:

1. Análise da planilha original, levantamento de inconsistências e definição do modelo de dados.
2. Estrutura técnica, banco de dados, login e permissões.
3. Módulos de pedidos, Invoice e estoque.
4. Módulos comerciais, Leads Meta e negociações.
5. Comissões, Correios e Dashboard.
6. Integração, testes, documentação e preparação para implantação.

Cada etapa deverá ser validada antes de avançar para a seguinte.

## 5. ENTREGÁVEIS OBRIGATÓRIOS

O projeto deverá ser entregue com:

- Código-fonte completo.
- Frontend funcional.
- Backend funcional.
- Banco de dados estruturado.
- Scripts de criação e migração.
- Arquivo de configuração de exemplo.
- Dependências e instruções de instalação.
- Testes automatizados.
- Documentação técnica.
- Documentação da API.
- Manual de utilização.
- Instruções de implantação no servidor.
- Orientações de backup e recuperação.
- Procedimentos de homologação.

## 6. REGRAS GERAIS DO PROJETO

- Não desenvolver funcionalidades com base em suposições sem validação.
- Não alterar regras já aprovadas sem autorização.
- Identificar inconsistências entre planilhas e processos antes da implementação.
- Preservar histórico e rastreabilidade.
- Evitar exclusão definitiva de registros financeiros e operacionais.
- Priorizar segurança, integridade dos dados e facilidade de manutenção.
- Garantir que o sistema seja realmente funcional, não apenas visual.
- Entregar uma solução que a TI possa implantar e manter, sem precisar reconstruir o projeto.
