# FlowMenu — Relatório de Limpeza e Simplificação (`FLOWMENU_CLEANUP_REPORT.md`)

**Data:** 2026-12-22

---

## 1. Ficheiros Eliminados (16)

Relatórios históricos/temporários obsoletos e ficheiros redundantes removidos sem afectar código funcional, testes ou migrations:

1. `REPOSITORY_CLEANUP_REPORT.md`
2. `STAGING_SAFETY_HARDENING_REPORT.md`
3. `PRISMA_MIGRATION_ASSESSMENT.md`
4. `PRISMA_7_MIGRATION_REPORT.md`
5. `FLOWMENU_RECOVERY_REPORT.md`
6. `FLOWMENU_PRISMA7_FILE_MANIFEST.md`
7. `FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`
8. `FLOWMENU_SECURITY_AUDIT.md`
9. `FLOWMENU_NEON_SETUP_REQUIRED.md`
10. `FLOWMENU_NEON_STAGING_REPORT.md`
11. `FLOWMENU_VERCEL_PREVIEW_REPORT.md`
12. `FLOWMENU_ARCHITECTURE_RISK_REPORT.md`
13. `FLOWMENU_GIT_REPORT.md`
14. `FLOWMENU_FINAL_STAGING_AUDIT.md`
15. `bun.lock` (projecto padronizado em `npm` + `package-lock.json`)
16. `docs/engineering-system/templates/.env.engineering.example` (template residual com `GEMINI_API_KEY`)

---

## 2. Ficheiros Simplificados / Actualizados

- `package.json` & `package-lock.json`:
  - `name` alterado de `"react-example"` para `"flowmenu"`.
  - `vercel-build` simplificado de `prisma generate && node scripts/vercel-db-sync.mjs && vite build` para `prisma generate && vite build`.
  - Adicionados `test:cleanup:plan` e `test:cleanup:execute`.
  - Adicionado `src/server/db/cleanupTestData.test.ts` à suite `npm test`.
  - Removidas dependências não utilizadas: `motion` e `autoprefixer`.
- `server.ts`:
  - Removidos `syncPrismaMigrations()`, `execFile`, `promisify` e `AUTO_DEV_MIGRATE` — o arranque do servidor deixou de executar migrations automaticamente.
- `src/server/config/env.ts` & `src/server/config/env.test.ts`:
  - Removido alias legado `VITE_GOOGLE_CLIENT_ID` (apenas `GOOGLE_CLIENT_ID`).
- `src/server/security/logger.ts` & `src/server/security/logger.test.ts`:
  - Removido alias legado `FLOWMENU_LOG_LEVEL` (apenas `LOG_LEVEL`).
- `.env.example`:
  - Removida `GEMINI_API_KEY` e variáveis duplicadas/de arranque automático.
  - Reorganizado em 3 grupos: Aplicação, Funcionalidades opcionais e Operações administrativas.
- `docs/architecture.md`:
  - Actualizado de Prisma `6.16.2` para Prisma `7.10.1` e documentado que migrations são exclusivamente manuais.
- `README.md`:
  - Simplificado e alinhado com Prisma `7.10.1`, configuração mínima da Vercel, migrations manuais e limpeza segura de dados de teste.

---

## 3. Novos Ficheiros Adicionados

- `scripts/cleanup-test-data.mjs`: script de identificação e limpeza de dados de teste em modo dry-run (`--plan`) por omissão, com confirmação explícita de backup (`--confirm-backup=yes`), nome da BD (`--confirm-target=<db>`), checksum de IDs (`--confirm-ids=<hash>`) e eliminação em transacção única por ordem FK (sem `TRUNCATE`).
- `src/server/db/cleanupTestData.test.ts`: testes unitários de identificação e bloqueio fail-closed.
- `FLOWMENU_AUDIT_REPORT.md` e `FLOWMENU_CLEANUP_REPORT.md`: relatórios da presente auditoria/limpeza (podem ser removidos da `main` pública após conclusão da sincronização).

---

## 4. Limpeza de Dados de Teste na Base de Dados

- **Executada?** Não — nenhuma eliminação foi feita na base de dados Neon actual.
- **Motivo:** a BD contém dados demo activos (`3` restaurantes demo, `4` contas demo, `32` produtos, `9` pedidos) e o procedimento `npm run test:cleanup:plan` / `npm run test:cleanup:execute` ficou preparado para uso explícito após backup/snapshot e conclusão dos testes reais.
- **Dry-run verificado:** `npm run test:cleanup:plan` devolveu `0` registos de teste (`checksum: 3dee84ce2178a4b4`). Com `--include-demo`, identificou exactamente os `3` estabelecimentos demo e `4` contas demo (`checksum: 904eff7244f16708`).
