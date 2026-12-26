# Medir a navegação do Vaqen

Use builds de produção, com a mesma conta e volume de dados em homologação. Não use credenciais de produção. Configure `E2E_PERFORMANCE_EMAIL`, `E2E_PERFORMANCE_PASSWORD`, `PLAYWRIGHT_BASE_URL` e, se o endereço não for local, `SECURITY_STAGING_HOST`.

```sh
pnpm exec playwright test tests/e2e/navigation-performance.spec.ts --workers=1
pnpm exec playwright show-report
```

O teste verifica se consultas auxiliares respeitam o uso real das telas. A medição descarta a primeira volta e registra, por dispositivo e rota, o p75 de clique → primeiro feedback e de clique → conteúdo principal. Aumente `E2E_PERFORMANCE_SAMPLES` para até 20 quando for comparar versões.

Compare o anexo `navigation-timings` dos dois builds. Para medir uma versão anterior a esta instrumentação, aplique somente o atributo `data-vq-route-ready` (após os dados principais) nas quatro páginas medidas. Use a rota como valor; em Trabalho, coloque o atributo no elemento `.vq-work`. Não adicione os estados de navegação da versão nova na linha de base. Use a mesma região, conta, navegador e perfil de rede. Sem os dois conjuntos de amostras, não há como confirmar um ganho percentual.

Metas: p75 do feedback em navegação aquecida abaixo de 150 ms, pelo menos 25% de redução no tempo até conteúdo nas três rotas mais lentas da linha de base e nenhuma regressão acima de 10%.
