# Guia do protótipo

Abra `index.html` no Chrome ou no Edge. Os acessos de demonstração estão no [README](../README.md) e na tela de login.

Todos os dados são fictícios e ficam só no seu navegador. **Zerar dados** apaga tudo e deixa apenas os cadastros. Para voltar à base de demonstração, limpe os dados do site no navegador e abra a página de novo.

## Roteiro sugerido (10 minutos)

1. **Dashboard:** compare vendido, faturado e recebido; clique em um estado do mapa para filtrar.
2. **Pedidos:** crie um pedido sem pagamento, registre um pagamento e veja a máquina ir para o reservado.
3. **Faturamento:** fature parte do pedido e veja a saída no estoque e a comissão gerada.
4. **Estoque e Invoices:** abra um modelo para ver a origem das máquinas; confirme a chegada de uma Invoice.
5. **Comissões:** veja o previsto, o gerado e o pago por vendedor.
6. **Relatórios:** marque alguns relatórios e gere o PDF pela impressão do navegador.
7. **Permissões:** saia e entre como vendedor. Ele vê só as próprias vendas e a própria comissão.

## Principais regras

**Estoque**
- Criar o pedido não reserva máquina. O primeiro pagamento, total ou parcial, reserva o pedido inteiro.
- Sem máquina no centro de distribuição (CD), a reserva é feita sobre o estoque futuro.
- O faturamento é a saída da máquina e exige pagamento confirmado.
- A mesma movimentação nunca é lançada duas vezes.

**Comissões**

| Regra | Quando | Quem recebe |
|---|---|---|
| A | Venda própria ou lead de anúncio | Vendedor interno: 1% do valor faturado |
| B | Indicação de vendedor externo | Externo: 5% do faturado; interno: R$ 50 por máquina |
| S | Toda venda faturada, com exceções | Sócio: 1% do valor faturado |

- O ciclo vai do dia 20 ao dia 19 do mês seguinte.
- Cancelar uma venda faturada estorna a comissão. Se ela já foi paga, o desconto passa para os próximos ciclos.
- Alguns vendedores são cadastrados como "sem comissão".

**Controle**
- Faturar com valor diferente do pedido exige autorização do administrador, com justificativa.
- As operações relevantes ficam na auditoria, com usuário, data e valores antes e depois.
