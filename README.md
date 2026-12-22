# FlowMenu

**FlowMenu** é uma plataforma SaaS da **FlowBusiness** para criação, personalização, publicação e gestão de cardápios digitais, pedidos por QR Code e descoberta local de restaurantes em Angola.

---

## Índice

1. [Visão Geral](#visão-geral)
2. [O Problema que Resolve](#o-problema-que-resolve)
3. [A Solução](#a-solução)
4. [Funcionalidades Implementadas](#funcionalidades-implementadas)
5. [Público-Alvo](#público-alvo)
6. [Tecnologias Utilizadas](#tecnologias-utilizadas)
7. [Arquitectura Geral](#arquitectura-geral)
8. [Estrutura do Repositório](#estrutura-do-repositório)
9. [Pré-Requisitos](#pré-requisitos)
10. [Instalação](#instalação)
11. [Variáveis de Ambiente](#variáveis-de-ambiente)
12. [Base de Dados (Neon PostgreSQL)](#base-de-dados-neon-postgresql)
13. [Migrations Prisma](#migrations-prisma)
14. [Execução Local](#execução-local)
15. [Testes e Verificação](#testes-e-verificação)
16. [Build e Deployment na Vercel](#build-e-deployment-na-vercel)
17. [Segurança e Protecção de Dados](#segurança-e-protecção-de-dados)
18. [Estado Actual do Projecto](#estado-actual-do-projecto)
19. [Roadmap](#roadmap)
20. [Contribuição e Manutenção](#contribuição-e-manutenção)
21. [Licença](#licença)
22. [Créditos e Contacto](#créditos-e-contacto)

---

## Visão Geral

O **FlowMenu** permite que restaurantes, churrasqueiras, cafés, pastelarias, bares e cantinas publiquem o seu cardápio digital em Kwanzas (`AOA / Kz`), gerem QR Codes para mesas e balcão, recebam pedidos estruturados para WhatsApp e operem o atendimento em tempo real sem depender de ficheiros PDF pesados ou comissões por pedido.

---

## O Problema que Resolve

No mercado angolano, muitos estabelecimentos ainda enfrentam limitações recorrentes no atendimento e divulgação dos seus menus:

- **Menus em PDF estáticos:** difíceis de ler no telemóvel, lentos em redes móveis e complicados de actualizar quando mudam preços ou esgotam pratos.
- **Pedidos desorganizados por mensagem:** troca excessiva de mensagens no WhatsApp sem selecção clara de opções, quantidades, mesa ou taxa/morada de entrega.
- **Baixa visibilidade local:** clientes sem uma forma simples de descobrir restaurantes próximos, consultar horários de abertura ou aceder directamente ao menu.
- **Falta de controlo operacional acessível:** soluções internacionais com custos elevados em moeda estrangeira ou pouco adaptadas ao pagamento por Transferência (IBAN) e Multicaixa Express.

---

## A Solução

O FlowMenu reúne numa única aplicação web instalável (PWA):

- **Cardápio digital rápido e responsivo** acessível via link próprio (`/menu/:slug`) ou QR Code (`/menu/:slug?mesa=X`), com consulta offline dos cardápios já visitados.
- **Painel multi-restaurante e multi-equipa** para gerir categorias, produtos, opções, promoções, temas visuais, encomendas e definições comerciais.
- **Fluxos adaptados a Angola:** preços em Kwanzas (`Kz`), modelos de cardápio típicos angolanos em 1 clique, coordenadas Multicaixa Express e IBAN no cardápio, e gestão manual assistida de subscrições e renovações.
- **Escalabilidade comercial por planos (`Start`, `Pro` e `Premium`)** com controlo rigoroso de funcionalidades e quotas de estabelecimentos no servidor.

---

## Funcionalidades Implementadas

### Experiência Pública e do Cliente
- **Página Inicial e Diagnóstico Comercial (`/`):** apresentação da proposta de valor, comparador de planos em Kwanzas, leitor de QR Code integrado (câmara ou imagem da galeria) e formulário de diagnóstico comercial.
- **Descoberta de Restaurantes (`/explorar`):** pesquisa textual, filtro por cidade, categorias e proximidade por geolocalização (cálculo de distância e raio em km).
- **Cardápio Digital Público (`/menu/:slug`):**
  - Categorias e produtos com preço promocional, destaque e disponibilidade em tempo real.
  - Suporte a opções e adicionais configuráveis por produto (plano `Pro+`).
  - Modo Mesa (`?mesa=`) e modo Entrega/Levantamento com carrinho e resumo estruturado enviado para o WhatsApp (plano `Pro+`).
  - Exibição de coordenadas Multicaixa Express / IBAN configuradas pelo restaurante (plano `Pro+`).
  - Chamadas de mesa (chamar empregado ou pedir a conta) com acompanhamento de estado via SSE (plano `Premium`).
  - Cartão de fidelidade digital com carimbos por pedidos concluídos e resgate de recompensa (plano `Premium`).
- **Área do Cliente (`/meus-pedidos`):** histórico de pedidos, consulta de carimbos de fidelidade, gestão de restaurantes/pratos favoritos, moradas de entrega, avaliações e alertas em tempo real.
- **PWA e Acesso Offline:** manifesto web, service worker (`vite-plugin-pwa`) com cache de cardápios públicos já visitados e cofre offline encriptado com PIN local opcional para acesso de emergência a dados previamente sincronizados no painel.

### Painel de Gestão do Restaurante (`/painel`)
- **Gestão Multi-Estabelecimentos:** suporte a múltiplos estabelecimentos por conta respeitando as quotas por plano (`Start`: até 1, `Pro`: até 3, `Premium`: até 10), permitindo criar sempre o primeiro estabelecimento e bloqueando criações acima do limite no frontend e no backend.
- **Cardápio e Catálogo:** gestão de categorias, produtos, opções/adicionais, preços promocionais, imagens (Cloudinary ou URLs seguras) e importação de 4 modelos angolanos prontos em 1 clique (`Churrasqueira`, `Hamburgueria`, `Pastelaria`, `Bar & Lounge` no plano `Pro+`).
- **Personalização Visual:** selecção de cores de marca (`Pro+`) e personalização avançada de superfície, tipografia e capa (`Premium`).
- **Pedidos e Operação de Cozinha:**
  - Lista de pedidos e quadro **KDS (Cozinha / Balcão)** por colunas com alertas de atraso e impressão de **talão térmico 80mm/58mm** (`Premium`).
  - Resumo financeiro, fecho diário formatado para WhatsApp e gestão de chamadas de mesa (`Premium`).
- **Divulgação e QR Codes:** QR Code geral, QR Code por mesa (`Pro+`), folha A4 em lote para mesas 1–24 (`Premium`) e gerador de **Cartaz 9:16** para WhatsApp Status / Instagram (`Pro+`).
- **Equipa e Subscrição:** gestão de membros (`ADMIN` / `STAFF` conforme limite do plano), consulta do estado da subscrição (incluindo período experimental de 14 dias no Pro e período de tolerância), submissão de pedido de renovação com comprovativo e notificações em tempo real (SSE).

### Consola Super Admin (`/painel`, utilizadores `SUPER_ADMIN`)
- Visão geral de métricas da plataforma, gestão de utilizadores, patrocínio/estado de estabelecimentos, aprovação de pedidos de renovação, gestão manual de subscrições/pagamentos e consulta de registos de auditoria e leads comerciais.

---

## Público-Alvo

- **Restaurantes, churrasqueiras e take-aways** que precisam de receber pedidos organizados por WhatsApp e gerir cozinha/balcão.
- **Cafés, pastelarias, gelatarias e bares/lounges** que pretendem QR Codes de mesa elegantes e promoções actualizadas rapidamente.
- **Grupos ou proprietários multi-unidade** que gerem entre 1 e 10 estabelecimentos numa única conta.
- **Clientes finais** que procuram descobrir locais próximos ou consultar menus digitais de forma rápida no telemóvel.

---

## Tecnologias Utilizadas

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router 7, Lucide React, Motion, `qrcode`, `jsqr`, `vite-plugin-pwa`.
- **Backend:** Node.js, Express 4, TypeScript (`tsx` em desenvolvimento e testes), Zod v4, `compression`, `cors`.
- **Base de Dados e ORM:** PostgreSQL (Neon serverless/pooled via `@prisma/adapter-neon`) com Prisma ORM `7.10.1` (`prisma.config.ts` e cliente gerado em `src/generated/prisma`).
- **Integrações Opcionais Configuráveis:**
  - **Cloudinary:** assinatura server-side e upload de imagens de produtos, logótipos, capas e comprovativos.
  - **Google Identity (OAuth / ID Token):** autenticação com conta Google.
  - **Resend:** envio transaccional de e-mails de recuperação de palavra-passe.
- **Hosting / Deployment:** Vercel (`vercel.json`, serverless entrypoint em `api/index.ts` e build estático em `dist/`).

---

## Arquitectura Geral

A aplicação segue uma arquitectura modular full-stack em TypeScript:

1. **Cliente Web (SPA + PWA):** construído com React + Vite, consome a API REST `/api/*` via `src/services/api.ts` com protecção CSRF, renovação automática de sessão e cache offline controlada para rotas públicas.
2. **Camada API (Express):** definida em `src/server/app.ts` e exposta tanto pelo servidor Node local (`server.ts`) como pela função serverless da Vercel (`api/index.ts`). Inclui middleware de segurança HTTP, CORS estrito, rate limiting distribuído e rotas modulares em `src/server/routes/`.
3. **Camada Partilhada (`src/shared/`):** concentra regras de negócio puras e partilhadas entre cliente e servidor (validação Zod, quotas multi-restaurante, entitlements por plano, cálculo de ciclos, geolocalização e utilitários de pedidos).
4. **Persistência Multi-Tenant (Neon PostgreSQL + Prisma):** 28 modelos relacionais com isolamento por `restaurant_id`, controlo de acesso por papéis (`USER`, `SUPER_ADMIN`, `ADMIN`, `STAFF`) e transacções atómicas para operações críticas.

Para mais detalhes técnicos, consulte [`docs/architecture.md`](./docs/architecture.md).

---

## Estrutura do Repositório

```text
.
├── api/
│   └── index.ts                 # Entrypoint serverless Express para a Vercel
├── docs/
│   └── architecture.md          # Documentação detalhada da arquitectura
├── prisma/
│   ├── migrations/              # 9 migrations SQL formais + migration_lock.toml
│   └── schema.prisma            # Schema Prisma 7 (28 modelos e 12 enums)
├── prisma.config.ts             # Configuração oficial do Prisma 7 (schema, migrations e datasource)
├── public/                      # Ícones PWA e imagens de demonstração públicas
├── scripts/
│   └── vercel-db-sync.mjs       # Sincronização segura de migrations no build da Vercel
├── src/
│   ├── assets/                  # Recursos visuais incluídos no bundle
│   ├── components/              # Componentes reutilizáveis, painel e consola admin
│   ├── context/                 # Contexto de autenticação e sessão
│   ├── hooks/                   # Hooks React
│   ├── pages/                   # Páginas principais (Home, Explorar, Auth, Painel, Menu, Pedidos)
│   ├── server/                  # Backend Express: config, db, events (SSE), middleware, routes, security, services
│   ├── services/                # Cliente HTTP da API e serviços offline/PWA
│   ├── shared/                  # Regras puras, validações Zod e contratos partilhados + testes unitários
│   ├── types/                   # Definições de tipos TypeScript
│   ├── App.tsx                  # Roteamento React
│   ├── index.css                # Estilos globais Tailwind CSS v4
│   └── main.tsx                 # Ponto de entrada do frontend
├── .env.example                 # Modelo seguro de variáveis de ambiente
├── .gitignore                   # Regras de exclusão de ficheiros sensíveis e artefactos
├── CONTRIBUTING.md              # Guia de contribuição e boas práticas
├── index.html                   # Documento HTML raiz e metadados SEO/PWA
├── package.json                 # Scripts e dependências do projecto
├── SECURITY.md                  # Política de segurança e divulgação responsável
├── server.ts                    # Servidor HTTP Node.js (dev com Vite middleware / produção estática)
├── tsconfig.json                # Configuração TypeScript
├── vercel.json                  # Configuração de build, headers HTTP e rewrites da Vercel
└── vite.config.ts               # Configuração Vite, chunks e PWA Workbox
```

---

## Pré-Requisitos

- **Node.js:** v20 LTS ou superior (recomendado v22 LTS).
- **npm:** v10 ou superior.
- **Base de dados PostgreSQL:** instância [Neon](https://neon.tech/) (recomendado utilizar uma **branch dedicada de desenvolvimento/staging**, separada da branch `production`).
- **Contas opcionais (conforme necessidade):** Cloudinary (upload de imagens), Google Cloud OAuth Client ID (login com Google) e Resend (e-mails de recuperação de senha).

---

## Instalação

1. Clone o repositório:
   ```bash
   git clone https://github.com/edvaniothomas925/FlowMenu.git
   cd FlowMenu
   ```

2. Instale as dependências:
   ```bash
   npm install
   ```

   *(Nota: o script `postinstall` executa automaticamente `prisma generate`.)*

---

## Variáveis de Ambiente

Crie o ficheiro `.env` local a partir do modelo `.env.example`:

```bash
cp .env.example .env
```

Nunca faça commit do ficheiro `.env` nem partilhe credenciais reais.

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `NODE_ENV` | Sim | Ambiente de execução (`development`, `test` ou `production`). |
| `PORT` | Não | Porta do servidor local (por omissão: `3000`). |
| `LOG_LEVEL` | Não | Nível de logs estruturados (`silent`, `error`, `warn`, `info`, `debug`). |
| `APP_URL` | Sim (prod) | URL público principal da aplicação (usado para links e OAuth). |
| `CORS_ORIGIN` | Sim (prod) | Origens permitidas separadas por vírgula. |
| `DATABASE_URL` | Sim | String PostgreSQL Neon com pooler (`?sslmode=require`) para runtime. |
| `DIRECT_URL` | Sim | String PostgreSQL Neon directa (sem pooler) para migrations Prisma. |
| `JWT_SECRET` | Sim (prod) | Segredo HMAC (>= 32 caracteres aleatórios em produção). |
| `GOOGLE_CLIENT_ID` | Não | Client ID OAuth do Google para autenticação com Google. |
| `GOOGLE_OAUTH_REDIRECT_URI` | Não (Staging/Prod) | URI exacta do callback OAuth autorizado (ex.: `https://staging.dominio.ao/api/auth/google/callback`). |
| `ENABLE_DEMO_ACCOUNTS` | Não | Deve permanecer `"false"` em produção; `"true"` activa contas demo em desenvolvimento. |
| `ALLOW_DEV_ORIGINS` | Não | Deve permanecer `"false"` em produção e Preview/Staging; permite origens locais em desenvolvimento. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Não | Credenciais para upload assinado de imagens via Cloudinary. |
| `GEMINI_API_KEY` | Não | Variável reservada/opcional; nenhuma chamada Gemini está activa na interface actual. |
| `FLOWBUSINESS_PAYMENT_*`, `FLOWBUSINESS_MULTICAIXA_PHONE`, `FLOWBUSINESS_SUPPORT_WHATSAPP` | Não | Coordenadas de pagamento e suporte exibidas para renovações do piloto. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Não | Envio de e-mails de recuperação de palavra-passe via Resend. |
| `FLOWMENU_TARGET_ENV`, `ALLOW_EXPLICIT_DB_MIGRATE`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME`, `PRODUCTION_NEON_HOST` | Sim (migrations) | Controlos fail-closed de `scripts/vercel-db-sync.mjs` para garantir que migrações só correm explicitamente no host/base de dados autorizado. |

---

## Base de Dados (Neon PostgreSQL)

O FlowMenu utiliza duas strings de ligação recomendadas pela Neon:

1. **`DATABASE_URL`**: ligação com **connection pooler (PgBouncer)** para suportar funções serverless e múltiplas requisições concorrentes.
2. **`DIRECT_URL`**: ligação **directa (sem pooler)** exigida pelo Prisma Migrate para executar alterações de schema e locks com segurança.

> **Boas práticas obrigatórias:**
> - Utilize sempre `?sslmode=require` em ambas as URLs.
> - Utilize uma **branch Neon separada** (ex.: desenvolvimento ou staging) para testes locais e Preview Deployments. Nunca execute testes destrutivos ou seeds na branch `production`.

---

## Migrations Prisma

O schema completo encontra-se em `prisma/schema.prisma` (28 modelos) com **9 migrations formais** versionadas em `prisma/migrations/`.

1. Gerar o cliente Prisma:
   ```bash
   npm run db:generate
   ```

2. Aplicar todas as migrations pendentes de forma controlada e verificada (recomendado para Staging/Produção):
   ```bash
   npm run db:migrate:controlled
   ```
   Ou via CLI directo do Prisma após validar `DIRECT_URL` e `DATABASE_URL`:
   ```bash
   npm run db:migrate
   ```

3. Consultar o estado das migrations (apenas leitura):
   ```bash
   npx prisma migrate status
   ```

> **Nota sobre `npm run db:push`:** o comando `db:push` existe apenas para prototipagem rápida em ambientes locais descartáveis. Em staging e produção utilize exclusivamente `prisma migrate deploy` controlado (`npm run db:migrate:controlled`).

---

## Execução Local

### Modo Desenvolvimento (Express API + Vite Middleware)
```bash
npm run dev
```
A aplicação fica disponível por omissão em `http://localhost:3000`.

### Simulação de Produção Local
```bash
npm run build
npm run start
```

---

## Testes e Verificação

O projecto inclui testes unitários e de integração usando o runner nativo de testes do Node.js com `tsx`:

```bash
# Executar todas as suites de testes unitários e integração com mocks
npm test

# Executar suite de integração real contra Neon Staging (fail-closed)
npm run test:neon:staging

# Verificação estática de tipos TypeScript
npm run lint

# Build de produção do frontend e Service Worker PWA
npm run build
```

Os testes cobrem:
- Regras de negócio partilhadas (quotas de estabelecimentos, entitlements de planos, subscrições, validações Zod, cálculos de pedidos e opções, geolocalização, notificações).
- Segurança server-side (hashing `scrypt`, assinatura/verificação JWT, cookies de sessão, CORS, validação de tokens Google, rate limiting, redacção de logs).
- Isolamento multi-tenant, concorrência na criação de restaurantes, endpoints de integração e protecção contra acesso indevido (`hardening.test.ts` e `api.integration.test.ts`).

---

## Build e Deployment na Vercel

O ficheiro `vercel.json` define o pipeline de publicação na Vercel:

- **Build command:** `npm run vercel-build` (`prisma generate && node scripts/vercel-db-sync.mjs && vite build`).
- **Output directory:** `dist`.
- **Serverless API:** todas as rotas `/api/*` são encaminhadas para `api/index.ts`, com inclusão explícita de `prisma/**`, `src/generated/prisma/**` e o runtime PostgreSQL WASM do Prisma 7.
- **Protecção de Preview Deployments e Builds (Fail-Closed):** o script `scripts/vercel-db-sync.mjs` bloqueia **sempre** qualquer execução automática de `prisma migrate deploy` ou `prisma db push` em builds `preview` (`VERCEL_ENV=preview`) e não executa migrações automáticas por omissão. Migrações só avançam por execução explícita controlada (`npm run db:migrate:controlled` ou `ALLOW_EXPLICIT_DB_MIGRATE="true"` fora de Preview) após validar correspondência entre `DATABASE_URL`/`DIRECT_URL`, `EXPECTED_NEON_HOST`, `EXPECTED_DB_NAME` e protecção contra `PRODUCTION_NEON_HOST`.

Antes de publicar em Staging ou Produção na Vercel:
1. Configure todas as variáveis obrigatórias no painel da Vercel separando **Production** e **Preview/Staging**.
2. Em Staging, associe um domínio fixo em `APP_URL`, `CORS_ORIGIN` e `GOOGLE_OAUTH_REDIRECT_URI` e aponte `DATABASE_URL`/`DIRECT_URL` exclusivamente para uma branch Neon isolada.
3. Garanta `ENABLE_DEMO_ACCOUNTS="false"` e `ALLOW_DEV_ORIGINS="false"` em produção (e `ALLOW_DEV_ORIGINS="false"` também em Staging).
4. Garanta que `JWT_SECRET` tem elevada entropia (>= 32 caracteres).
5. Verifique `/api/health` e `/api/health/db` após o deploy.

---

## Segurança e Protecção de Dados

O FlowMenu implementa várias camadas de defesa em profundidade verificáveis no código:

- **Autenticação e Sessão:** palavras-passe com `scrypt` e sal único por utilizador (`src/server/security/password.ts`); tokens JWT assinados com HMAC e suporte a rotação/revogação persistida em base de dados (`UserSession` e `RevokedToken`).
- **Cookies e CSRF:** cookies `HttpOnly`, `SameSite=None`, `Secure` e `Partitioned` em HTTPS com protecção double-submit CSRF nas rotas mutáveis autenticadas por cookie.
- **Isolamento Multi-Tenant e Concorrência:** verificação de pertença ao restaurante via `Membership` / propriedade e locks transaccionais (`SELECT ... FOR UPDATE` no PostgreSQL) para evitar condições de corrida em quotas de planos e criação de pedidos.
- **Rate Limiting e Lockout:** limitadores distribuídos suportados por tabela PostgreSQL (`RateLimitBucket`) com fallback seguro em memória para ambientes locais/teste.
- **CORS e Cabeçalhos HTTP:** política estrita de origens permitidas e cabeçalhos de segurança configurados tanto no Express (`src/server/app.ts`) como na Vercel (`vercel.json`).
- **Sanitização de Logs:** redacção automática de credenciais, JWTs, IBANs, telefones, e-mails e strings PostgreSQL em `src/server/security/logger.ts`.

Para reportar falhas de segurança, consulte [`SECURITY.md`](./SECURITY.md).

---

## Estado Actual do Projecto

- **Estado técnico:** base aplicacional completa, migrada para **Prisma `7.10.1`** com `@prisma/adapter-neon` e verificada com testes unitários, compilação TypeScript sem erros e build de produção funcional.
- **Maturidade operacional:** em fase de preparação para lançamento controlado (**pré-produção**). A plataforma está estruturada para Vercel + Neon PostgreSQL, requerendo a validação final da suite real em Neon Staging (`npm run test:neon:staging`) e o aprovisionamento das variáveis finais antes da abertura comercial pública.

---

## Roadmap

- Validação final e contínua da suite real contra Neon Staging (`npm run test:neon:staging`) antes da promoção comercial.
- Evolução opcional de **chaves de idempotência e barramento SSE** para armazenamento distribuído (ex.: tabela dedicada ou pub/sub) caso a operação escale para múltiplas instâncias concorrentes.
- Expansão de integrações transaccionais de notificação e pagamentos conforme adopção do piloto em Angola.

---

## Contribuição e Manutenção

As directrizes de contribuição, padrão de commits/branches, regras de migrations e checklist de verificação encontram-se em [`CONTRIBUTING.md`](./CONTRIBUTING.md).

---

## Licença

Este repositório não possui, neste momento, uma licença open-source pública atribuída.  
Todos os direitos sobre a marca e o código-fonte pertencem à **FlowBusiness** até à definição formal de licenciamento no repositório.

---

## Créditos e Contacto

- **Organização:** FlowBusiness
- **Produto:** FlowMenu
- **Repositório oficial:** [github.com/edvaniothomas925/FlowMenu](https://github.com/edvaniothomas925/FlowMenu)
