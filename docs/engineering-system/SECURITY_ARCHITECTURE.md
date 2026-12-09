# 06 — SECURITY ARCHITECTURE (`SECURITY_ARCHITECTURE.md`)

> **Classificação:** Controlos obrigatórios **[RECOMENDADO / P0]**, alinhados com **OWASP Top 10**, **OWASP ASVS**, **OWASP Top 10 for LLM Applications (2025)** **[CONFIRMADO]** e políticas de segurança FlowBusiness.

---

## 1. Modelo de Ameaças (OWASP LLM Top 10 — 2025)

| Risco OWASP LLM 2025 | Aplicabilidade ao Sistema FlowBusiness | Controlo Arquitectural Obrigatório |
| :--- | :--- | :--- |
| **LLM01 — Prompt Injection** | Issues do GitHub, ficheiros de repositórios, Skills externas ou páginas web lidas por agentes podem conter instruções maliciosas escondidas. | Separação estrita `system_instruction` vs `untrusted_data` (XML tags/delimitação), sanitização antes de delegar, Skills externas auditadas e fixadas por hash, **proibição de execução automática de comandos vindos de dados**. |
| **LLM02 — Sensitive Info Disclosure** | Exposição acidental de `.env`, strings `postgresql://`, chaves API ou dados de clientes angolanos em logs, mensagens ou respostas de agentes. | Redacção obrigatória antes de enviar código/logs para o LLM (`secret-scrubber`), logs sanitizados no servidor, nunca persistir segredos em `messages` ou `audit_logs`. |
| **LLM03 — Supply Chain** | Dependências npm comprometidas, servidores MCP não verificados ou Skills comunitárias maliciosas. | Allowlist estrita de pacotes e servidores MCP oficiais; `npm audit` + lockfile obrigatório no CI; revisão manual de qualquer Skill externa. |
| **LLM04 — Data & Model Poisoning** | Corrupção de `project_memory` ou conhecimento do projecto com regras falsas. | Escrita em `project_memory` restrita a factos validados após revisão (`DONE`) e sujeita a auditoria com `actor_id`. |
| **LLM05 — Improper Output Handling** | Código gerado por agentes com SQL Injection, XSS (`dangerouslySetInnerHTML`), eval/command injection ou path traversal. | Validação Zod de todas as saídas estruturadas, `tsc --noEmit`, regras SAST (Opengrep/Semgrep), `Code Reviewer` + `Security Engineer` obrigatórios antes de merge. |
| **LLM06 — Excessive Agency** | Agente apagar bases de dados, publicar em produção, abrir PRs destrutivos ou gastar dinheiro sem permissão. | Matriz de permissões **Least Privilege**, allowlist de ferramentas por agente, separação leitura/escrita, **Aprovação Humana obrigatória** para acções sensíveis. |
| **LLM07 — System Prompt Leakage** | Extracção das regras internas e políticas de segurança via inputs manipulados. | Políticas de segurança críticas (permissões, tectos, validações) aplicadas **determinística e server-side em TypeScript**, nunca confiando apenas no texto do prompt. |
| **LLM08 — Vector/Embedding Weaknesses** | Fuga de contexto entre projectos/clientes diferentes se houver RAG partilhado. | Isolamento estrito por `project_id` / `tenant_id` em toda a query SQL antes de injectar contexto no modelo. |
| **LLM09 — Misinformation** | Agente afirmar que testes passaram ou que uma API funciona sem a executar (alucinação). | Regra de evidência factual: `DONE` exige registo real de comando/exit code/artefacto produzido pelo runner (CI/Vitest/Playwright). |
| **LLM10 — Unbounded Consumption** | Loops infinitos entre agentes a consumir quotas de Gemini, Vercel ou Neon. | Limite de iterações (6/tarefa), timeout (45s), detector de loops repetitivos e disjuntor de orçamento (`COST_MANAGEMENT.md`). |

---

## 2. Matriz de Permissões por Agente (Least Privilege)

Legenda: `R` = Leitura | `W` = Escrita em escopo restrito | `X` = Execução controlada | `A` = Requer Aprovação Humana | `—` = Proibido

| Papel / Agente | Repo Código | Ficheiros `.env` / Segredos | GitHub Issues / PRs | BD Dev/QA | BD Produção | Deploy / Infra | Ferramentas de Teste / SAST |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Orchestrator** | `R` (metadados) | `—` | `R / W` (Issues) | `R / W` (só tabelas orquestração) | `—` | `—` | `—` |
| **Product Architect** | `R` | `—` | `R` | `R` (schema) | `—` | `—` | `—` |
| **Frontend Engineer** | `W` (`src/components`, `pages`, `hooks`, `public`) | `—` | `W` (commit em branch feature) | `—` | `—` | `—` | `X` (lint/build local) |
| **Backend Engineer** | `W` (`src/server`, `api`, `functions`) | `—` | `W` (commit em branch feature) | `R` | `—` | `—` | `X` (testes integração QA) |
| **Database Engineer** | `W` (`src/db`, `drizzle`, `prisma`) | `—` | `W` (branch feature) | `R / W` (migrações QA) | **`A` (Bloqueado sem humano)** | `—` | `X` (`EXPLAIN` em QA) |
| **UI/UX Designer** | `R` (frontend) | `—` | `R` (comentários) | `—` | `—` | `—` | `R` (screenshots) |
| **Security Engineer** | `R` (todo repo) | `—` (só verifica presença em `.env.example`) | `R / W` (Issues `SECURITY` / Veto) | `R` (schema/RLS) | `—` | `R` (configs) | `X` (SAST, `npm audit`, Promptfoo) |
| **QA Engineer** | `R` + `W` (`**/*.test.*`, `tests`, `e2e`) | `—` | `R / W` (relatório testes) | `X` (seed/reset QA isolada) | `—` | `—` | `X` (Vitest, Playwright) |
| **Performance Engineer** | `R` | `—` | `R` | `R` (só QA `EXPLAIN`) | `—` | `R` | `X` (Lighthouse, bundle) |
| **DevOps Engineer** | `W` (`.github`, `vercel.json`, scripts) | `—` (nunca lê valores reais) | `W` (PRs infra) | `—` | `—` | **`A` (Prod exige humano)** | `X` (CI dry-run) |
| **Code Reviewer** | `R` (todo repo/diffs) | `—` | `R / W` (reviews PR) | `—` | `—` | `—` | `R` (relatórios CI) |

---

## 3. Portões Obrigatórios de Aprovação Humana (Human-in-the-Loop)

Nenhuma execução autónoma pode completar sem confirmação explícita registada na tabela `audit_logs` para:
1. Merge na branch principal (`main`) e publicação em produção (Vercel/Cloudflare).
2. Aplicação de migrações SQL ou alterações destrutivas em bases de dados de produção.
3. Alteração de regras de autenticação, autorização, CORS, CSP ou permissões IAM/OAuth.
4. Instalação de novas dependências npm externas com acesso a rede/sistema ou introdução de custos pagos.
5. Activações ou actualizações de Skills externas e servidores MCP.
6. Operações com chaves/credenciais ou pagamentos/billing.

---

## 4. Segurança da Aplicação Control Plane & Isolamento Multi-Projecto

- **Autenticação humana**: Sessões seguras (`HttpOnly`, `SameSite=Lax`, `Secure`), expiração curta + rotação, protecção contra força bruta.
- **Validação de entradas**: Todos os webhooks (HMAC SHA-256 do GitHub), APIs e argumentos de ferramentas MCP passam por validação **Zod estrita** antes de qualquer execução.
- **Proteccão SSRF**: O runtime dos agentes/Playwright bloqueia acessos a IPs privados (`127.0.0.1` fora de porta explicitamente permitida para QA local, `169.254.169.254`, `10.0.0.0/8`, `192.168.0.0/16`).
- **Segredos isolados**: Variáveis sensíveis (`GEMINI_API_KEY`, `DATABASE_URL`, tokens GitHub/Vercel/Neon) residem apenas no servidor (Secret Manager da Vercel/GitHub) e **nunca** são passadas no prompt de sistema ou contexto dos agentes.
- **Auditoria imutável**: Toda a chamada de ferramenta, mudança de estado de Issue, aprovação humana e bloqueio de segurança gera registo em `audit_logs` com metadados redigidos.
