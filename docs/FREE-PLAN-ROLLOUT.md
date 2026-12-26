# Acompanhamento do Gratuito sem cotas

Antes de publicar, anote a data da mudança e capture a referência das coortes anteriores. Compare coortes equivalentes após completar as janelas de observação:

- **Retorno D7 e D30:** percentual de contas novas com atividade registrada em pelo menos um dia nas janelas de dias 6–8 e 27–33 após o cadastro. Use a mesma definição antes e depois. Atividade registrada não mede retornos exclusivamente de leitura.
- **Uso de Hoje e Trabalho:** compare visualizações dessas rotas separadamente no Analytics; para repetição por conta, utilize apenas indicadores de atividade autenticada disponíveis. Não interprete total de visitas como número de usuários recorrentes.
- **Pro:** compare testes iniciados e assinaturas pagas separadamente com dados Stripe confirmados, não com cliques no CTA.
- **Operação:** acompanhe crescimento de registros, volume de requisições e erros 429. Preserve as proteções técnicas; não reintroduza uma cota comercial em resposta a tráfego que ainda não foi investigado.

Não há migração nova. A tabela de uso diário anterior fica preservada para histórico, sem novos incrementos. A validação com Postgres deve usar um banco de homologação, com os testes de integração habilitados para criar e limpar contas de teste.
