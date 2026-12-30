# FlowMenu

Plataforma SaaS multi-tenant de cardápios digitais, pedidos via WhatsApp, gestão de cozinha (KDS), QR Codes por mesa e fidelidade para restaurantes em Angola — desenvolvida pela **FlowBusiness**.

## Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, PWA (Workbox)
- **Backend:** Node.js, Express 4, Zod 4, JWT + sessões persistentes (`UserSession` / `RevokedToken`), cookies `HttpOnly` + CSRF
- **Base de dados:** PostgreSQL (Neon) gerido por **Prisma ORM `7.10.1`** (`@prisma/adapter-neon` e `@prisma/adapter-pg`, `28` modelos, `13` enums, `10` migrations SQL)
- **Hosting:** Vercel (`api/index.ts` serverless + `dist/` estático)

## Estrutura Principal

- `src/pages/`, `src/components/`, `src/context/`, `src/hooks/`: interface web, cardápio público, área de cliente, painel do estabelecimento e consola Super Admin.
- `src/shared/`: regras de negócio puras partilhadas (planos, quotas, subscrições, validações Zod, pedidos, opções, geo e templates angolanos).
- `src/server/`: API REST modular, middlewares de autenticação/autorização/plano, rate limiting PostgreSQL, logger com redacção de segredos e streams SSE.
- `prisma/`: `schema.prisma` e `migrations/` (gerido via `prisma.config.ts`).
- `scripts/vercel-db-sync.mjs`: CLI manual e fail-closed para aplicação controlada de migrations (`npm run db:migrate:controlled`).
- `scripts/cleanup-test-data.mjs`: CLI seguro em modo dry-run por omissão para identificar e limpar apenas dados de teste confirmados por checksum e IDs.

## Instalação e Execução Local

```bash
npm install
cp .env.example .env
# Preencha DATABASE_URL, DIRECT_URL, JWT_SECRET e APP_URL no ficheiro .env
npm run db:generate
npm run dev
```

A aplicação fica disponível em `http://localhost:3000`.

## Variáveis de Ambiente

As variáveis estão organizadas em 3 grupos no `.env.example`:

### A. Aplicação (essencial na Vercel)

| Variável | Descrição |
| --- | --- |
| `DATABASE_URL` | Ligação PostgreSQL Neon com pooler (`sslmode=require`) usada em runtime |
| `DIRECT_URL` | Ligação PostgreSQL Neon directa (`sslmode=require`) usada por migrations |
| `JWT_SECRET` | Segredo aleatório com pelo menos 32 caracteres (obrigatório em produção) |
| `APP_URL` | URL pública oficial da aplicação (base para CORS e OAuth) |
| `LOG_LEVEL` | Nível de logs (`silent`, `error`, `warn`, `info`, `debug`; omissão: `warn`) |

### B. Funcionalidades opcionais

- `CORS_ORIGIN`: origens extra separadas por vírgula (por omissão deriva de `APP_URL`).
- `GOOGLE_CLIENT_ID`, `GOOGLE_OAUTH_REDIRECT_URI`: login com Google.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: upload de imagens.
- `FLOWBUSINESS_PAYMENT_BANK`, `FLOWBUSINESS_PAYMENT_IBAN`, `FLOWBUSINESS_PAYMENT_HOLDER`, `FLOWBUSINESS_MULTICAIXA_PHONE`, `FLOWBUSINESS_SUPPORT_WHATSAPP`: coordenadas de pagamento apresentadas aos restaurantes.
- `ENABLE_DEMO_ACCOUNTS`, `ALLOW_DEV_ORIGINS`: apenas desenvolvimento/demonstração (manter `false` em produção).

> Nota: a recuperação de acesso não utiliza Resend, SMTP nem qualquer serviço externo de envio de emails; é autorizada manualmente pelo Super Admin da FlowBusiness através de código temporário de 8 dígitos (válido por 10 minutos).

### C. Operações administrativas (apenas CLI manual)

Usadas somente ao correr `npm run db:migrate:controlled` fora da Vercel:

- `FLOWMENU_TARGET_ENV` (`development` | `staging` | `production`)
- `EXPECTED_NEON_HOST`
- `EXPECTED_DB_NAME`
- `PRODUCTION_NEON_HOST`

## Migrations (Sempre Manuais)

As migrations **não correm automaticamente** no arranque do servidor (`server.ts`) nem durante builds da Vercel (`npm run vercel-build` executa apenas `prisma generate && vite build`).

Para aplicar migrations de forma controlada:

```bash
FLOWMENU_TARGET_ENV=production \
EXPECTED_NEON_HOST="<host-ou-endpoint-neon>" \
EXPECTED_DB_NAME="<nome-da-bd>" \
npm run db:migrate:controlled
```

Para verificar o estado sem alterar dados:

```bash
npx prisma migrate status
```

## Limpeza Segura de Dados de Teste

Utilize slugs com prefixo `test-flowmenu-` / `teste-flowmenu-` ou contas `@teste.flowmenu.ao` durante testes reais.

1. Pré-visualizar (dry-run, sem apagar nada):

```bash
npm run test:cleanup:plan
# Para incluir também contas/estabelecimentos de demonstração:
npm run test:cleanup:plan -- --include-demo
# Ou slugs/emails específicos:
npm run test:cleanup:plan -- --slugs=meu-teste --emails=qa@exemplo.ao
```

2. Executar apenas após confirmar backup/snapshot e o checksum exibido no plano:

```bash
npm run test:cleanup:execute -- \
  --confirm-backup=yes \
  --confirm-target=<db_name> \
  --confirm-ids=<checksum_do_plan>
```

O script nunca usa `TRUNCATE`, nunca apaga por datas e remove apenas os IDs explicitamente identificados numa transacção única.

## Testes e Verificação

```bash
npx prisma validate
npm run lint
npm test
npm run build
```

## Deployment na Vercel

- **Build command:** `npm run vercel-build` (`prisma generate && vite build`)
- **Output directory:** `dist`
- **Configuração mínima na Vercel:** Grupo A (`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, `APP_URL`, `LOG_LEVEL`) + apenas as integrações opcionais activas do Grupo B.
- **Produção:** defina `ENABLE_DEMO_ACCOUNTS="false"` e `ALLOW_DEV_ORIGINS="false"`.

## Documentação Complementar

- `docs/architecture.md` — resumo da arquitectura multi-tenant e fluxos de segurança.
- `SECURITY.md` — política de segurança e reporte de vulnerabilidades.
- `CONTRIBUTING.md` — normas de contribuição e validação.
