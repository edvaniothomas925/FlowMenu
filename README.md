# FlowMenu — Plataforma de Cardápios Digitais (FlowBusiness)

Fundação técnica (Fase 1) da plataforma FlowMenu para criação, personalização, publicação e gestão de cardápios digitais para restaurantes em Angola.

## Stack da Fase 1

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide React
- **Backend**: Node.js, Express, TypeScript, Zod, CORS
- **Base de dados**: PostgreSQL (Neon) + Prisma ORM (`prisma/schema.prisma`)

## Configuração Inicial

1. Copie o ficheiro de exemplo para `.env`:
   ```bash
   cp .env.example .env
   ```
2. Defina `DATABASE_URL` no `.env` (ou no painel **Secrets** do ambiente) com a string de ligação do Neon PostgreSQL (`?sslmode=require`).
3. Gere o cliente Prisma e aplique os 12 modelos multi-tenant:
   ```bash
   npm run db:generate
   npm run db:push
   ```

## Execução e Verificação

- **Desenvolvimento full-stack (Express + Vite)**: `npm run dev`
- **Produção**: `npm run build && npm run start`
- **Verificação de tipos**: `npm run lint`
- **Testes unitários**: `npm run test`

## Endpoints Disponíveis na Fase 1

- `GET /api/health` — Estado geral da API Express, runtime Node e sonda PostgreSQL via Prisma.
- `GET /api/health/db` — Sonda dedicada à ligação PostgreSQL e contagem das 12 tabelas no schema `public`.
- `GET /api/meta/architecture` — Metadados de arquitectura, modelos e planos comerciais em Kz.
