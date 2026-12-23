# Sistema de Gestão VDM

Protótipo funcional de um sistema para gerir uma operação de vending machines: pedidos, faturamento, estoque, importações (Invoices), comissões, leads e relatórios em um só lugar.

### ▶ [Abrir demonstração](https://viniciusmbr.github.io/sistema-gestao-vending-machines/prototipo/)

Entre com `admin@exemplo.com` e a senha `demo1234`. Melhor no computador, com Chrome ou Edge.

[![Dashboard](docs/imagens/dashboard.png)](https://viniciusmbr.github.io/sistema-gestao-vending-machines/prototipo/)

> **Versão de demonstração.** Empresas, pessoas, contatos, preços e pedidos são fictícios.

## O problema

A operação era controlada em planilhas. Isso dificultava responder com segurança a perguntas do dia a dia: quantas máquinas estão livres para venda, de qual importação saiu cada uma, o que já foi faturado e quanto cada vendedor tem a receber.

## O que o sistema faz

- **Estoque em três posições:** disponível, reservado (pago, aguardando faturamento) e futuro (a chegar).
- **Reserva automática:** o pagamento reserva a máquina; quem pagou primeiro recebe primeiro.
- **Rastreio por Invoice:** cada máquina que sai é ligada à importação em que chegou.
- **Faturamento parcial e cancelamento**, com devolução ao estoque e estorno da comissão.
- **Comissões** por regra, com ciclo do dia 20 ao dia 19, ajustes justificados e saldo negativo levado aos ciclos seguintes.
- **Importação de planilhas** `.xlsx` e `.csv`, com pré-visualização e tratamento de inconsistências.
- **Perfis de acesso:** cada vendedor vê só as próprias vendas e a própria comissão.
- **Relatórios em PDF, dashboard com mapa do Brasil e auditoria** das operações.

| Estoque | Comissões |
|---|---|
| ![Estoque](docs/imagens/estoque.png) | ![Comissões](docs/imagens/comissoes.png) |

## Como testar

1. [Abra a demonstração](https://viniciusmbr.github.io/sistema-gestao-vending-machines/prototipo/) no Chrome ou no Edge. Não é preciso instalar nada.
2. Entre com um dos acessos:

| Perfil | E-mail | Senha |
|---|---|---|
| Administrador | `admin@exemplo.com` | `demo1234` |
| Vendedor interno | `vendedor@exemplo.com` | `demo1234` |

Entre com os dois para comparar o que cada perfil enxerga. Para usar sem internet, baixe o repositório (**Code → Download ZIP**) e abra `prototipo/index.html`. Há um roteiro em [prototipo/LEIA-ME.md](prototipo/LEIA-ME.md).

## Meu papel

Sou Vinicius Borges, engenheiro de produção, em transição para dados e IA aplicada a negócios. Neste projeto, conduzi o levantamento de requisitos, a definição das regras de negócio e a construção do protótipo, desenvolvido com apoio de IA.

## Tecnologia

- HTML, CSS e JavaScript puros, sem framework, bibliotecas externas ou etapa de build.
- Dados no `localStorage` e anexos no IndexedDB do navegador.
- Leitor de `.xlsx` e gráficos SVG próprios.
- 80 testes de regras de negócio e 20 testes de fluxo nas telas.
- Modelo de dados em PostgreSQL desenhado para a próxima etapa.

```text
├── prototipo/
│   ├── index.html       entrada do sistema
│   ├── testes.html      testes das regras de negócio
│   ├── js/store/        regras de negócio, permissões e auditoria
│   ├── js/importacao/   importação de planilhas
│   ├── js/views/        telas e relatórios
│   └── js/dados/        dados fictícios e mapa do Brasil
├── database/            esquema PostgreSQL (rascunho)
├── docs/                requisitos e modelo de dados
└── tools/               execução dos testes por linha de comando
```

**Testes:** abra `prototipo/testes.html` ou, no Windows, rode:

```powershell
powershell -ExecutionPolicy Bypass -File tools\rodar-testes.ps1
```

## Limitações e próximos passos

É um protótipo só de frontend. O login e as permissões rodam no navegador, então **não oferecem segurança real**, e cada navegador tem a sua própria base.

A próxima etapa prevista é o backend em Python (FastAPI) com PostgreSQL, com autenticação e permissões validadas no servidor.

## Documentação

- [Requisitos](docs/01-requisitos.md)
- [Modelo de dados](docs/02-modelo-de-dados.md)
- [Esquema PostgreSQL](database/schema_rascunho.sql)
