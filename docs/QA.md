# Roteiro de QA do MAGEA CRM

Use Node.js 22.13 ou superior, instale as dependências com `npm ci` e execute `npm run test:qa`. O comando roda os testes da API e do frontend, gera o build de produção e verifica a integração Next.js → NestJS → SQLite em uma base temporária.

## Preparação do teste no navegador

Use uma instância de teste com clientes e credenciais fictícios. Configure o ambiente, escolha um caminho novo e absoluto para `MAGEA_DB_PATH` e inicie o CRM com `npm run dev`. Para executar em paralelo com outra instância, configure `PORT`, `MAGEA_API_PORT` e a porta correspondente em `API_UPSTREAM`. Abra a URL impressa pelo Next.js.

| Área | Dados para o teste |
| --- | --- |
| Cliente | Cliente QA, `cliente@example.com`, (79) 99999-1234 |
| Dragão QA | SKU QA-001, preço R$ 49,90, custo R$ 17,20, saldo 8, mínimo 2 |
| Chaveiro QA | SKU QA-002, preço R$ 8,50, custo R$ 2,50, saldo 3, mínimo 2 |
| PLA QA | Lilás, saldo 300 g, mínimo 100 g |
| Despesa | Embalagem operacional QA, categoria Embalagem, R$ 8,15 |

## Cenários e resultados esperados

- [ ] **Acesso.** Na base nova, verifique os estados vazios. Tente entrar com senha incorreta e depois com a correta. O erro deve ser legível e o painel deve abrir só após o login. Recarregue para verificar a sessão. Ao sair, recarregue de novo e confirme que o login é exigido.
- [ ] **Clientes.** Cadastre o cliente fictício, busque pelo nome e pelo telefone sem máscara e edite o nome. A ficha deve mostrar os dados novos. Após a venda, abra o histórico e confira itens, valor e status.
- [ ] **Produtos.** Cadastre e localize os dois SKUs. Tente cadastrar um SKU repetido. Edite nome, preço, custo ou mínimo e confira que o saldo existente permanece. Filtre por reposição e verifique os itens que atingirem ou ficarem abaixo do mínimo.
- [ ] **Filamentos e movimentações.** Cadastre o PLA. Tente retirar 301 g e confirme o erro sem baixa. Retire 220 g e confira saldo de 80 g, alerta de reposição e quantidade com sinal no histórico. Teste uma entrada e uma saída de produto, compensando as duas para manter os saldos da tabela. Verifique busca por motivo e filtro de período.
- [ ] **Despesas.** Registre a embalagem no mês da venda. Valide a categoria e o valor na lista, busque pela descrição e confira o filtro de período. Exercite a rejeição de valor zero e a aceitação de descrição com 200 caracteres em uma base descartável.
- [ ] **Venda com dois itens.** Registre dois dragões e um chaveiro para o cliente QA. Confira o total de R$ 108,30, o custo de R$ 36,90 e os novos saldos de 6 dragões e 2 chaveiros. Simule uma venda acima do saldo e confirme que nenhum item é baixado.
- [ ] **Financeiro e CSV.** No mês da venda, confirme receita de R$ 108,30, custo de R$ 36,90, despesa de R$ 8,15 e resultado de R$ 63,25. Um mês sem lançamentos deve ficar zerado. Exporte o CSV e confira o nome do arquivo, os acentos e os valores. Edite o preço ou o custo do produto e confira que o histórico da venda preserva os valores originais.
- [ ] **Cancelamento.** Abra a venda, avance até a confirmação e conclua. A venda deve aparecer como cancelada no histórico, os saldos devem voltar a 8 e 3 e o resultado do mês deve mostrar −R$ 8,15. Repetir o cancelamento pela API deve devolver o mesmo status sem nova entrada.
- [ ] **Persistência e falhas.** Recarregue e depois reinicie o CRM no mesmo SQLite. Os registros devem permanecer. No teste de integração, verifique que o proxy devolve erro legível sem cache quando a API cai e volta a atender quando ela reinicia.
- [ ] **Teclado e celular.** Em uma janela de 390 px, confira menu, formulário e leitura da tabela com rolagem horizontal dentro da tabela. Abra um diálogo pelo teclado, use Tab e Escape e confirme que os controles permanecem acessíveis.

## Segunda bateria de regressão

| Caso | Como reproduzir | Resultado esperado |
| --- | --- | --- |
| Avisos ao trocar de sessão | Salve um cliente, saia antes de fechar o aviso e entre novamente. | O painel abre sem a mensagem da sessão anterior. |
| Sessão revogada em outra aba | Abra a edição do cliente na primeira aba, saia pela segunda e tente salvar pela primeira. | A primeira aba volta ao login. A edição não chega ao cadastro. |
| Preço com milhar | Cole `1.234,56` no preço de um produto e registre a venda. | Valor de R$ 1.234,56 preservado no cadastro e na venda. |
| Busca com DDI | Cadastre um número com DDD e busque pelo mesmo número com `+55`. | O cliente aparece. A busca também continua funcionando com o número salvo. |
| Nome histórico da venda | Registre uma venda vinculada e renomeie o cliente. Busque a venda pelo nome atual e pelo anterior. | Ambas as buscas encontram a venda, que mantém o nome registrado na data da operação. |
| Texto inválido | Envie um cadastro pela API com o caractere NUL no nome ou SKU. | Resposta 400. Nenhum registro truncado aparece no estoque ou histórico. |
| Estorno interrompido | Execute o teste de domínio que simula falha na segunda devolução. Repita o estorno após retirar a falha simulada. | A primeira tentativa reverte todas as alterações. A segunda devolve cada item uma vez. |
| Limites de saldo e total | Execute os casos de domínio com estoque e valores perto do limite de inteiros seguros do JavaScript. | Uma operação fora do limite falha antes de modificar qualquer saldo ou valor histórico. |
| Contrato do proxy | Execute os testes de integração com HEAD, JSON inválido, JSON UTF-16 e corpos no limite de 100 KiB e acima dele. | HEAD respeita a autenticação e volta sem corpo. JSON válido mantém a codificação. Um corpo acima do limite recebe 413. |
| Reenvio após falha | Execute a integração que envia uma despesa com a API indisponível e repete o envio após a recuperação. | O primeiro envio recebe erro de disponibilidade. Após a recuperação, existe um único lançamento. |

## Simulação de um dia de vendas

Use uma base vazia. Cadastre o Porta-canetas Dragão (SKU `MGE-DRAGAO`, preço R$ 54,90, custo R$ 18,30, saldo 3, mínimo 2) e o Kit Chaveiros (SKU `MGE-KIT`, preço R$ 32,50, custo R$ 10,25, saldo 5, mínimo 2). Cadastre dois filamentos chamados PLA Fosco, um preto com 650 g e um branco com 450 g, ambos com mínimo de 300 g.

1. Lance o consumo de 400 g de PLA preto. Registre dois porta-canetas e um kit para um cliente fictício. Registre uma venda avulsa de dois kits a R$ 29,00 cada.
2. Abra a venda da última unidade do porta-canetas em duas abas. Conclua em uma aba e tente registrar na outra. A segunda tentativa deve ser recusada, o formulário deve mostrar saldo zero e as observações digitadas devem permanecer. Cancele a venda da última unidade para conferir o estorno.
3. Registre R$ 12,80 de embalagens e R$ 18,40 de frete. Dê entrada em 1.000 g de PLA preto e em quatro porta-canetas finalizados. Busque as movimentações por `Preto` e por `MGE-DRAGAO`. A cor e o SKU registrados em novos movimentos devem permanecer mesmo após editar o cadastro. Em movimentos antigos sem essa informação, a interface identifica a variante como informação do cadastro atual.
4. Confira os saldos finais de 5 porta-canetas, 2 kits, 1.250 g de PLA preto e 450 g de PLA branco. A reposição deve alertar apenas para o kit. Na base isolada, o total do mês representa o expediente simulado. Confira R$ 200,30 de receita, R$ 67,35 de custo, R$ 31,20 de despesas e R$ 101,75 de resultado. O CSV deve conter duas vendas concluídas e duas despesas.

## Registrar um defeito

Informe o commit, navegador, tamanho da janela, dados fictícios usados, passos para reproduzir e a diferença entre o resultado esperado e o observado. Se houver correção, repita o cenário e execute `npm run test:qa` antes de liberar.
