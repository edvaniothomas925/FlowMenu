# FlowMenu — Guia Seguro de Transferência para Git (`FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`)

Este guia descreve o procedimento exacto para aplicar as alterações de **Prisma `7.10.1`** e **Staging Hardening** deste workspace num clone real de `https://github.com/edvaniothomas925/FlowMenu`, **sem tocar na branch `main`** e **sem expor `.env` ou segredos**.

---

## 1. Preparar o Repositório Real e Isolar a Branch

Num terminal com acesso ao repositório remoto `edvaniothomas925/FlowMenu`:

```bash
git clone https://github.com/edvaniothomas925/FlowMenu.git flowmenu-repo
cd flowmenu-repo

# Confirmar que está na branch base funcional (Prisma 6.16.2) e registar commit de origem
git status
git checkout main
git pull origin main
git log -1 --oneline > /tmp/prisma6_origin_commit.txt
cat /tmp/prisma6_origin_commit.txt

# Criar e mudar para a branch isolada obrigatória
git checkout -b feat/prisma-7-migration
```

> **Regra Crítica:** Nunca execute `git commit` ou `git push` directamente em `main` nesta fase.

---

## 2. Transferir os Ficheiros do Workspace de Migração

Assumindo que `SRC_WORKSPACE=/caminho/para/workspace/applet`:

```bash
# Copiar tudo excepto .git, .env, node_modules, dist, dev-dist, bun.lock e docs/engineering-system
rsync -av --delete \
  --exclude='.git/' \
  --exclude='.env' \
  --exclude='.env.*' \
  --exclude='node_modules/' \
  --exclude='dist/' \
  --exclude='dev-dist/' \
  --exclude='.vercel/' \
  --exclude='.aistudio/' \
  --exclude='bun.lock' \
  --exclude='docs/engineering-system/' \
  "$SRC_WORKSPACE/" ./
```

*(Se preferir não apagar ficheiros extras presentes no clone antes de rever, remova `--delete` e inspeccione `git status` manualmente antes de prosseguir.)*

---

## 3. Revalidar Integridade, Limpeza e Ausência de Segredos

```bash
# 1. Confirmar que não existem ficheiros privados ou bloqueados em staging
git status --short
git diff --check

# 2. Garantir que .env nunca entra no índice
git ls-files .env bun.lock docs/engineering-system

# 3. Instalar dependências reproduzíveis com lockfile npm
npm ci

# 4. Validar Prisma 7, tipos, testes unitários e build
npx prisma validate
npx prisma generate
npm run lint
npm test
npm run build
```

Critérios esperados antes do commit:
- `git ls-files .env bun.lock docs/engineering-system` retorna vazio.
- `npx prisma validate` e `npx prisma generate` concluem sem erro (`7.10.1`).
- `npm run lint`: `0` erros.
- `npm test`: `171/171` aprovados (`0` falhas, `0` ignorados).
- `npm run build`: concluído sem erros.

---

## 4. Executar Testes Reais em Neon Staging (Antes do Merge)

Antes de considerar a branch pronta para Staging/Preview, configure exclusivamente as variáveis da **branch Neon de Staging** (nunca `production`) e execute `npm run test:neon:staging` conforme descrito em `FLOWMENU_NEON_SETUP_REQUIRED.md`, garantindo **`4/4 PASS`** (`0 SKIP`, `0 FAIL`).

---

## 5. Commit na Branch Isolada e Push

```bash
git add -A
git status

# Rever que apenas ficheiros autorizados estão em staged
git commit -m "feat: migrate FlowMenu to Prisma 7 and validate staging"
git push -u origin feat/prisma-7-migration
```

Após o push, abrir Pull Request de `feat/prisma-7-migration` para avaliação de Staging/Preview na Vercel — mantendo `main` intacta até validação integral em Preview + Neon Staging.
