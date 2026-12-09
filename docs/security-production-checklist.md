# Checklist de Segurança de Produção — Vaqen

Use este checklist antes de publicar ou depois de qualquer troca de ambiente.

## Vercel

- `BETTER_AUTH_URL` aponta para o domínio oficial HTTPS, exemplo `https://www.vaqen.work`.
- `DATABASE_URL` e `DIRECT_URL` estão apenas em Environment Variables da Vercel, nunca no Git.
- Configure um Upstash separado para homologação. Confirme `UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN` nos ambientes publicados. O preflight bloqueia builds Vercel incompletos. Em runtime de produção, as operações sensíveis retornam `503` com `Retry-After` durante falha ou timeout do limitador; consultas leves continuam disponíveis.
- `CRON_SECRET` tem pelo menos 32 caracteres aleatórios e não foi reutilizado em outro serviço.
- `NEXT_PUBLIC_VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` pertencem ao mesmo par VAPID se Web Push estiver ativo.
- `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` são do app Google OAuth de produção.
- OAuth Google possui redirect URI de produção: `https://www.vaqen.work/api/auth/callback/google`.
- Secrets antigos foram rotacionados se apareceram em print, log, chat ou commit.
- Variáveis de preview/staging não usam o banco de produção.
- Logs de produção não exibem tokens, URLs de banco, payload completo da Stripe ou senha de app Gmail.

## Neon Postgres

- Banco/branch de produção separado de development/staging.
- Backups/PITR ativos e restauração testada.
- Conexões usam SSL.
- Usuário de runtime do app não é owner/superuser.
- Usuário/URL de migration (`DIRECT_URL`) fica separado do usuário/URL de runtime (`DATABASE_URL`) quando possível.
- Credenciais foram rotacionadas após qualquer exposição em print/log/chat.
- Acesso ao painel Neon restrito a contas necessárias com 2FA.
- Tabelas de dados do usuário possuem `userId` e índices nos principais filtros por usuário.

## Verificações antes de deploy

```bash
pnpm security:secrets
node scripts/check-secrets.mjs --history
pnpm security:dependencies
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Em homologação com servidor rodando, banco dedicado e contas fictícias, valide:

```bash
pnpm test:e2e tests/e2e/auth-security.spec.ts
```

- Rode `pnpm security:preflight` com as variáveis do ambiente já carregadas, sem mostrar nem copiar valores para logs. É uma checagem de configuração, não de conectividade.
- Valide login por e-mail, Google e mobile (se habilitado), logout, revogação de outra sessão, empresa ativa/em consulta, upload/remoção de avatar, exportação e pagamento de teste. Use exclusivamente Stripe em modo teste e dados fictícios. Após revogar uma sessão de teste, confirme que o dispositivo correspondente precisou entrar novamente.
- Use `VAQEN_CSP_REPORT_ONLY=true` no build de homologação para conferir avisos do navegador em login, imagens e checkout. A política obrigatória atual não muda; não colete URLs de sessão nem habilite a candidata em produção sem revisar os avisos.
- Confirme que operações administrativas entre contas e empresas respeitam papéis, projeto restrito e empresa em consulta. A integração exige dois usuários sintéticos e banco dedicado; nunca rode o conjunto de integração com credenciais de produção.

## Aceite mínimo

- APIs privadas sem sessão retornam `401`.
- Escritas com `Origin` inválido retornam `403`.
- Rate limit retorna `429` quando Upstash está configurado.
- Frontend não acessa variáveis server-only.
- `/api/billing/status` não retorna IDs internos da Stripe.
- Webhook Stripe rejeita assinatura inválida.
- Cron rejeita chamada sem `CRON_SECRET` correto.
- Gestão de sessões não retorna credenciais, endereços IP nem sessões de outra conta. Os endpoints genéricos substituídos não estão disponíveis.
- A checagem de segredos inclui arquivos rastreados e novos não ignorados, mas não substitui revisão do histórico nem rotação de credenciais expostas.
- O CI bloqueia avisos altos e críticos de dependências de produção e desenvolvimento.

## Barreira de homologação para publicar

1. Crie o ambiente protegido `security-staging` no GitHub Actions, restrito a `main`, com aprovação de um mantenedor. Coloque os segredos **nesse ambiente**, não em variáveis do repositório nem em jobs de pull request. Configure `TEST_DATABASE_URL` (aplicação), `TEST_DIRECT_URL` (migração), `TEST_BETTER_AUTH_SECRET` e duas contas fictícias verificadas: `E2E_TEST_EMAIL`/`E2E_TEST_PASSWORD` e `E2E_TEST_MOBILE_EMAIL`/`E2E_TEST_MOBILE_PASSWORD`.
2. Use um projeto Neon dedicado com banco `vaqen_staging`, sem dados copiados de produção. As URLs devem apontar para o mesmo banco e exigir TLS. Defina `SECURITY_STAGING_DB_HOST` com o hostname direto do Neon. O papel de migração é dono do esquema/objetos; o papel de execução tem apenas conexão, uso do esquema e as operações necessárias nas tabelas/sequências do aplicativo, inclusive em objetos de novas migrações. O teste consulta os privilégios reais antes e depois das migrações e falha se a aplicação puder alterar o esquema ou for proprietária.
3. Defina `SECURITY_STAGING_HOST` como o hostname aprovado e `E2E_BASE_URL` como a origem HTTPS correspondente. Confira que a implantação aponta para o mesmo commit do CI, para esse Neon, para um Upstash separado e para Stripe em modo teste. Rode `pnpm security:preflight` nesse ambiente. O workflow não consegue deduzir as variáveis privadas da implantação Vercel só pelo hostname; essa revisão é obrigatória.
4. Antes de iniciar o CI em `main`, confira manualmente Web Push em Safari/iOS, Firefox e Chromium e a nova autenticação para exclusão por senha e por Google, sem reutilizar contas reais. Os testes de integração fazem migração e escrevem dados fictícios no banco dedicado. O Playwright roda a suíte de segurança autenticada no Chromium desktop e mobile com contas diferentes. Testes obrigatórios pulados ou instáveis bloqueiam a publicação.
5. Verifique MFA, recuperação e menor privilégio no GitHub, Vercel, Neon, Stripe, Upstash e provedor de DNS. Restaure um ponto anterior do banco de homologação para uma **nova branch isolada**. Confira os dados fictícios esperados, a janela de recuperação e o tempo até o serviço estar disponível. Nunca restaure sobre a branch ativa. Repita trimestralmente.

## Publicação somente pelo CI com aprovação

1. Antes de enviar a alteração para `main`, proteja a branch no GitHub, restrinja a alteração de workflows e desative **Auto-assign Custom Production Domains** na Vercel. Restrinja a promoção direta na Vercel a responsáveis por incidentes. O fluxo não consegue impedir um deploy externo que ignorar essas configurações.
2. Use projetos Vercel separados para homologação e produção, e mantenha o domínio de homologação restrito às revisões em teste. Configure as variáveis de repositório `RELEASE_STAGING_PROJECT`, `RELEASE_PRODUCTION_PROJECT`, `RELEASE_STAGING_HOST` e `RELEASE_PRODUCTION_HOST` (domínio canônico). Informe também os IDs de equipe `RELEASE_STAGING_VERCEL_TEAM` e `RELEASE_PRODUCTION_VERCEL_TEAM` quando houver. `SECURITY_STAGING_HOST` e `E2E_BASE_URL` devem usar o domínio exato configurado para homologação, acessível ao executor de CI.
3. Em `security-staging`, configure `STAGING_VERCEL_READ_TOKEN`, com acesso somente ao ambiente de homologação e o menor privilégio disponível. Em `security-production`, exija **Required reviewers**, **Prevent self-review** e **Protected branches only**, sem bypass administrativo. Somente nesse ambiente configure `PRODUCTION_VERCEL_PROMOTION_TOKEN`. Se o plano contratado não suporta aprovação obrigatória, mantenha a publicação bloqueada. Não guarde a credencial de migração ou tokens de publicação em previews ou repositório.
4. Prepare dois deployments Git do mesmo commit de `main`: um no projeto de homologação e um de produção `STAGED`, sem tráfego. Confirme que o domínio de produção ainda aponta para a revisão anterior. Para a versão candidata, preencha uma issue com o modelo abaixo; cada linha marcada exige uma referência sanitizada (teste, execução, registro ou chamado). O revisor deve verificar as referências e não receber dados pessoais nem credenciais.

```text
SHA: <SHA completo de main>
Homologação: <dpl_...>
Produção: <dpl_...>
- [x] mfa-e-acessos: <evidência e responsável>
- [x] isolamento-e-segredos: <projetos separados e papéis Neon verificados>
- [x] https-e-cabecalhos: <verificações de transporte, cache e CSP>
- [x] google-oauth: <login, reautenticação e recuperação em contas fictícias>
- [x] web-push: <resultado no Chromium, Firefox e Safari/iOS>
- [x] stripe-teste: <fluxo de teste e assinatura de webhook verificados>
- [x] restauracao-neon: <ponto restaurado, branch isolada e tempo observado>
- [x] alertas-e-incidentes: <entrega comprovada e responsável de plantão>
- [x] sem-bloqueadores: <parecer da matriz de autorização e auditoria>
```

5. Dispare uma nova execução manual do **CI** em `main` com os dois IDs e o número da issue. A etapa de homologação confere o vínculo do domínio com o candidato antes e depois dos testes. Em produção, um revisor independente deve aprovar com a frase exata indicada no resumo de homologação; ela vincula o SHA, os IDs e o conteúdo da issue. Se a issue mudar, se `main` avançar ou se houver erro, inicie uma nova execução; não use *rerun* para promover.
6. O CI registra o deployment anterior para rollback, promove apenas após confirmar a aprovação pela API do GitHub e verifica domínio, HTTPS, cabeçalhos e saúde pública. Não há migração de produção embutida: quando necessária, execute pelo processo já aprovado para banco, com compatibilidade com o rollback da aplicação comprovada antes. Não tente promover novamente sem investigar uma resposta ambígua da Vercel.

## Incidentes e parecer

- **Bloqueado** se falta uma verificação obrigatória, houver falha alta/crítica, segredo exposto sem rotação, teste pulado, ausência de aprovação válida ou infraestrutura sem isolamento. Registre pendências médias/baixas com impacto, responsável e data. Zero avisos no registro de dependências não certifica a aplicação inteira.
- Após promover, confirme que os alertas chegam ao responsável. Em caso de regressão, preserve evidências sem dados pessoais, pause novas liberações e confira o candidato de rollback registrado no CI. Primeiro confirme que o esquema é compatível; se for, use o rollback da Vercel para a última versão saudável. Não restaure o banco ativo automaticamente.
- Em suspeita de exposição, restrinja o acesso afetado, revogue ou rotacione a credencial pelo provedor, invalide sessões afetadas quando cabível e reabra os testes obrigatórios. Registre horário, decisão, responsável e evidência sanitizada.
- Estado local desta entrega: **bloqueado para publicação**. Lint (sem erros), typecheck, build, 121 testes locais e 10 verificações Playwright passaram em ambiente sintético. O gate rejeitou o relatório de integração com skips. Falta comprovar ambiente, MFA, restauração e alertas, além de executar os 16 testes de integração e os 4 cenários Playwright autenticados. A revisão semanal de dependências roda no CI sem segredos de produção.

## Monitoramento após homologação

- Use os logs do ambiente ou o coletor aprovado. O evento `security_event` possui campos fixos sem dados da requisição: `login_failed` (credenciais, bloqueio ou serviço), `company_request_failed`, `company_access_changed` e `session_revoked`. Falhas do limitador em produção emitem `rate_limit_unavailable`; os limites continuam valendo mesmo sem coletor. Emissão de login bloqueado é amostrada; use o total de respostas `429` para medir volume, quando disponível.
- No coletor, configure alertas agregados iniciais: falha do Redis em pelo menos três minutos de uma janela de cinco minutos; 20 falhas de credenciais em cinco minutos; 5 respostas `5xx` em rotas de login/empresas em cinco minutos. Encaminhe para um mantenedor, teste a entrega com sinais sintéticos em homologação e ajuste aos níveis normais de tráfego. Não envie corpos, dados de clientes, e-mails, cookies, tokens nem URLs completas com parâmetros ao coletor.
- A segunda etapa de conta é uma entrega separada: segundo fator opcional com app autenticador e códigos de recuperação de uso único, reautenticação para alterar ou desativar, revogação de outras sessões e limitação de tentativas. Não habilite até o fluxo de recuperação, login com senha, Google e cliente mobile passarem em homologação; o Google/mobile não podem receber uma sessão válida antes da confirmação quando o segundo fator for exigido.

## Auditoria local de dezembro de 2026

- **Push:** cadastro, consulta e atualização de inscrições são restritos à conta da sessão; o envio confirma o provedor mesmo para inscrições antigas. Inscrições incompatíveis não são usadas para envio. A confirmação de suporte do provedor por navegador continua pendente em homologação.
- **Contas e dados:** exclusão exige confirmação e autenticação nos últimos dez minutos. APIs não permitem cache compartilhado e a telemetria descarta dados das requisições e texto de exceções. As proteções foram exercitadas por testes locais; isolamento e exclusão com Postgres real ainda precisam de execução no ambiente dedicado.
- **Histórico:** a análise dos refs locais classifica, no workflow de CI, apenas os valores fictícios exatos e combinações conhecidas de credenciais em loopback como fixtures. O scanner não publica valores e não examina refs remotos ausentes do clone. Ele não substitui a inspeção dos painéis ou a rotação de uma credencial real exposta.
- **Dependências:** a auditoria do lockfile revisado retornou zero avisos conhecidos, tanto em produção quanto com desenvolvimento incluído. Isso não substitui monitoramento contínuo: repetir `pnpm audit --prod` e `pnpm audit` antes de publicar; não usar supressão de avisos para fazer o CI passar.
