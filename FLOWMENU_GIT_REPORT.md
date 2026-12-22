# FlowMenu — Relatório de Controlo de Versões Git (`FLOWMENU_GIT_REPORT.md`)

**Data:** 2026-12-10  
**Repositório Oficial:** `https://github.com/edvaniothomas925/FlowMenu`  
**Branch Alvo Pretendida:** `feat/prisma-7-migration`  
**Estado Local:** **`BLOCKED` (Sem directório `.git` em `/app/applet`)**

---

## 1. Estado Real Verificado no Ambiente

- **Ferramenta `git`:** presente em `/usr/bin/git`.
- **Comando `git status` em `/app/applet`:**
  ```text
  fatal: not a git repository (or any of the parent directories): .git
  ```
- **GitHub CLI (`gh`) / Tokens (`GITHUB_TOKEN`, `GH_TOKEN`):** indisponíveis neste ambiente.
- **Factos Confirmados:**
  - Nenhuma branch Git foi criada localmente.
  - Nenhum commit, tag ou push foi executado ou fabricado.
  - A branch `main` remota permanece **intacta**.

---

## 2. Procedimento Manual Obrigatório na Máquina / Ambiente com Git

Execute os passos completos descritos em `FLOWMENU_PRISMA7_TRANSFER_GUIDE.md`, resumidos abaixo:

```bash
# 1. Clonar o repositório oficial e registar o commit de origem (Prisma 6)
git clone https://github.com/edvaniothomas925/FlowMenu.git flowmenu-repo
cd flowmenu-repo
git checkout main
git pull origin main
git log -1 --oneline

# 2. Criar a branch isolada obrigatória (NUNCA trabalhar directo na main)
git checkout -b feat/prisma-7-migration

# 3. Transferir ficheiros conforme FLOWMENU_PRISMA7_FILE_MANIFEST.md
#    (excluindo .env, node_modules, dist, dev-dist, bun.lock e docs/engineering-system)
```

Após confirmar `git status`, `npm ci`, `npx prisma validate`, `npm run lint`, `npm test`, `npm run build` e (com credenciais Staging) `npm run test:neon:staging`:

```bash
# 4. Verificar que nenhum segredo entrou em staged
git ls-files .env bun.lock docs/engineering-system

# 5. Commit e push na branch isolada
git add -A
git commit -m "feat: migrate FlowMenu to Prisma 7 and validate staging"
git push -u origin feat/prisma-7-migration
```

---

## 3. Regras de Segurança Git antes de Merge na `main`

1. Manter `main` protegida até aprovação integral do Preview da Vercel e `4/4 PASS` em `npm run test:neon:staging`.
2. Confirmar que `.env` e credenciais reais não constam em nenhum ficheiro do commit.
3. Antes de eventual exposição pública do repositório no GitHub, auditar o histórico antigo (`git log -p`) para garantir que nenhum segredo histórico foi commitado no passado.
