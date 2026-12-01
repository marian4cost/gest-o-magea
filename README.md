# MAGEA CRM

Painel interno da MAGEA para acompanhar vendas de produtos impressos em 3D, despesas, resultado, clientes e estoque. O frontend usa Next.js, a API usa NestJS e os dados ficam em SQLite.

## Executar localmente

Use Node.js 22.13 ou superior e npm.

```bash
npm ci
cp .env.example .env
```

No arquivo `.env`, defina o e-mail e uma senha exclusiva de pelo menos 12 caracteres para o administrador. Inicie a API e o frontend juntos.

```bash
npm run dev
```

Abra [127.0.0.1:3000](http://127.0.0.1:3000) e entre com as credenciais do `.env`. Por padrão, a API fica em `127.0.0.1:4000` e é acessada pelo frontend na mesma origem. A base começa vazia.

## Uso diário

- Cadastre os produtos com preço, custo unitário, saldo inicial e estoque mínimo. Registre filamentos e outros insumos em gramas.
- Registre entradas e saídas no estoque para manter o histórico. As vendas baixam o saldo das peças e o cancelamento devolve as unidades. Registre o consumo de insumos por movimentação.
- Vincule a venda a um cliente para consultar seu histórico. Preço e custo são armazenados na venda para preservar o resultado após alterações no catálogo.
- Registre as despesas operacionais. O resultado do mês soma vendas concluídas e subtrai custo das peças vendidas e despesas registradas. Para evitar dupla contabilização, deixe fora das despesas operacionais os custos já incorporados às peças.
- Consulte as movimentações, os alertas de reposição e o resumo por mês. Exporte os lançamentos financeiros do período em CSV.

## Configuração e dados

| Variável | Uso |
| --- | --- |
| `MAGEA_ADMIN_EMAIL`, `MAGEA_ADMIN_PASSWORD` | Credenciais do administrador. |
| `MAGEA_DB_PATH` | Caminho do SQLite. O padrão é `apps/api/data/magea.sqlite`. Use um caminho absoluto para um volume externo. |
| `MAGEA_API_HOST`, `MAGEA_API_PORT` | Endereço interno do NestJS. O padrão é `127.0.0.1:4000`. |
| `API_UPSTREAM` | URL interna que o Next.js usa no proxy. O padrão é `http://127.0.0.1:4000`. |
| `PORT`, `MAGEA_WEB_HOST` | Porta e endereço do frontend. O padrão é `127.0.0.1:3000`. |
| `MAGEA_SECURE_COOKIE` | Em produção, mantenha o padrão seguro com HTTPS. Use `false` somente para um teste HTTP local. |

```bash
npm run test:qa
npm start
```

Para hospedagem, use uma instância da API com disco persistente para o SQLite e HTTPS no endereço do frontend. Conserve uma cópia de segurança consistente do banco com o mecanismo de backup do SQLite ou com a API parada. Mantenha os arquivos `.env` e do banco fora do Git.

O [roteiro de QA](docs/QA.md) inclui os dados fictícios, os resultados esperados e as verificações no navegador.
