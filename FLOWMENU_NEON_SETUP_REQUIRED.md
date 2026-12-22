# FlowMenu — Configuração Obrigatória do Neon Staging (`FLOWMENU_NEON_SETUP_REQUIRED.md`)

**Estado Actual:** **`BLOCKED`** — Testes reais e verificação de migrações contra **Neon Staging** não podem ser executados neste ambiente sem confirmação explícita da identidade da base de dados de destino.

> **Regra de Segurança Fail-Closed:** O ficheiro `.env` local contém apenas `DATABASE_URL` e `DIRECT_URL`, sem metadados que comprovem se esse endpoint pertence à branch de **Staging** ou de **Produção**. Por prevenção absoluta contra escrita ou mutação em Produção, nenhuma operação de escrita, `migrate deploy`, `db push` ou `test:neon:staging` será executada até que todas as variáveis abaixo estejam configuradas e validadas.

---

## 1. Variáveis Obrigatórias em Falta

Para desbloquear `npm run test:neon:staging` e o comando controlado `npm run db:migrate:controlled`, configure no shell (ou ficheiro `.env.staging` local fora do Git):

| Variável | Obrigatória | Valor Esperado / Função |
| --- | --- | --- |
| `FLOWMENU_TARGET_ENV` | **Sim** | `staging` *(bloqueia qualquer valor distinto)* |
| `RUN_NEON_STAGING_TESTS` | **Sim** | `true` *(activa a suite real `prisma7.neon.integration.test.ts`)* |
| `DATABASE_URL` | **Sim** | Connection string **pooled** (`-pooler`) da branch **Staging** com `?sslmode=require` |
| `DIRECT_URL` | **Sim** | Connection string **directa** (sem `-pooler`) da branch **Staging** com `?sslmode=require` |
| `EXPECTED_NEON_HOST` | **Sim** | Host exacto (ou Endpoint ID `ep-...`) do endpoint da branch **Staging** |
| `EXPECTED_DB_NAME` | **Sim** | Nome exacto da base de dados PostgreSQL dentro da branch **Staging** |
| `PRODUCTION_NEON_HOST` | **Sim** | Host (ou Endpoint ID `ep-...`) da branch **Produção** — usado para **bloqueio cruzado anti-produção** |

### Variáveis Recomendadas (Validação via API Neon — Dupla Confirmação)
| Variável | Obrigatória | Função |
| --- | --- | --- |
| `NEON_API_KEY` | Recomendada | Token pessoal/serviço da Neon Console (`https://console.neon.tech`) |
| `NEON_PROJECT_ID` | Recomendada | ID do projecto Neon do FlowMenu |
| `EXPECTED_NEON_BRANCH_NAME` | Recomendada | Nome confirmado da branch Staging *(referência histórica: `flowmenu-estabelecimentos-planos` — **confirmar na consola se ainda existe e não é `default`**)* |
| `EXPECTED_NEON_BRANCH_ID` | Recomendada | ID confirmado da branch Staging *(referência histórica: `br-nameless-sound-beicn4h7` — **confirmar antes de usar**)* |

---

## 2. Onde Obter Cada Valor na Consola Neon

1. Aceder a **Neon Console** → seleccionar o projecto do **FlowMenu**.
2. Abrir **Branches**:
   - Confirmar qual é a branch **principal / default** (`production`) — **nunca usar esta branch como destino de Staging**.
   - Localizar a branch isolada de Staging (confirmar se `flowmenu-estabelecimentos-planos` / `br-nameless-sound-beicn4h7` continua activa como branch não-`default`, ou criar/seleccionar a branch de Staging dedicada).
3. Abrir **Connection Details** da branch **Staging**:
   - Copiar a string **Pooled connection** para `DATABASE_URL` (garantir `?sslmode=require`).
   - Copiar a string **Direct connection** para `DIRECT_URL` (garantir `?sslmode=require`).
   - Extrair o hostname sem `-pooler` para `EXPECTED_NEON_HOST` e o nome da base de dados após `/` para `EXPECTED_DB_NAME`.
4. Abrir **Connection Details** da branch **Production**:
   - Copiar **apenas o hostname ou Endpoint ID (`ep-...`)** — nunca a password — para `PRODUCTION_NEON_HOST` (serve exclusivamente como bloqueio negativo).
5. *(Opcional recomendado)* Em **Project Settings** e **Account Settings → API Keys**, obter `NEON_PROJECT_ID` e `NEON_API_KEY`.

---

## 3. Comandos Exactos Após Configurar as Variáveis

### Passo 1 — Verificar estado das migrations (somente leitura)
```bash
npx prisma migrate status
```
*(Se existirem migrations pendentes exclusivamente na branch Staging confirmada, executar primeiro `FLOWMENU_TARGET_ENV=staging npm run db:migrate:controlled`.)*

### Passo 2 — Executar a suite real de integração Prisma 7 + Neon Staging
```bash
RUN_NEON_STAGING_TESTS="true" \
FLOWMENU_TARGET_ENV="staging" \
EXPECTED_NEON_HOST="<staging-direct-host-ou-ep-id>" \
EXPECTED_DB_NAME="<staging-db-name>" \
PRODUCTION_NEON_HOST="<production-host-ou-ep-id>" \
NEON_API_KEY="<neon-api-key>" \
NEON_PROJECT_ID="<neon-project-id>" \
EXPECTED_NEON_BRANCH_NAME="<staging-branch-name>" \
EXPECTED_NEON_BRANCH_ID="<staging-branch-id>" \
DATABASE_URL="<staging-pooled-url>?sslmode=require" \
DIRECT_URL="<staging-direct-url>?sslmode=require" \
npm run test:neon:staging
```

### Critério Obrigatório de Desbloqueio
O resultado **tem** de apresentar:
- **`4 / 4 PASS`**, **`0 FAIL`**, **`0 SKIP`**.
- Registo de evidência em `FLOWMENU_NEON_STAGING_REPORT.md` confirmando a execução real.
