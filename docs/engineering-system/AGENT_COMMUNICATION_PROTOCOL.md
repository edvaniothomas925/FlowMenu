# 03 — AGENT COMMUNICATION PROTOCOL (`AGENT_COMMUNICATION_PROTOCOL.md`)

> **Classificação:** Especificação de protocolo **[RECOMENDADO]**, com contrato JSON Schema estrito (`templates/agent-message.schema.json`).

---

## 1. Princípios de Comunicação

1. **Zero conversa livre não estruturada**: Agentes não trocam texto solto entre si. Toda a delegação, entrega, pedido de revisão ou erro é serializado em JSON válido (validado em runtime com **Zod** e espelhado em JSON Schema).
2. **Modelo Hub-and-Spoke Controlado**:
   - O `orchestrator` coordena delegações e dependências.
   - Os especialistas devolvem artefactos e resultados ao `orchestrator` (ou para nós de revisão designados no grafo, como `code_reviewer` e `security_engineer`), evitando conversas circulares directas que inflam tokens.
3. **Dados não confiáveis isolados**: Conteúdo vindo de repositórios externos, páginas web, issues de utilizadores ou outputs de ferramentas é encapsulado como `untrusted_data`, nunca como instruções de sistema.

---

## 2. Esquema Obrigatório de Mensagem

Toda a mensagem persistida na tabela `messages` e trocada entre agentes deve conter os 11 campos obrigatórios do briefing + metadados mínimos de rastreio e orçamento:

```json
{
  "message_id": "msg_01JFX9...",
  "trace_id": "tr_flowmenu_2026_001",
  "task_id": "TSK-104",
  "issue_id": "ISS-42",
  "agent_id": "backend_engineer",
  "sender": "orchestrator",
  "recipient": "backend_engineer",
  "objective": "Implementar validação de tenant_id no endpoint de listagem de pedidos.",
  "context": {
    "project_id": "flowmenu",
    "branch": "feat/iss-42-tenant-orders",
    "skills_loaded": ["api-security", "zod-validation"],
    "constraints": ["Não alterar schema Prisma", "Preservar contrato HTTP existente"]
  },
  "inputs": {
    "files": ["src/server/routes/orders.routes.ts"],
    "acceptance_criteria": [
      "Utilizador do restaurante A recebe 403 ao consultar pedidos do restaurante B",
      "Teste de integração cross-tenant passa com npm test"
    ]
  },
  "outputs": {
    "summary": "",
    "affected_files": [],
    "decisions": [],
    "tests_executed": [],
    "artifacts": []
  },
  "status": "READY",
  "errors": [],
  "dependencies": ["TSK-103"],
  "budget": {
    "max_tokens": 25000,
    "max_iterations": 6,
    "deadline_iso": "2026-12-08T18:00:00Z"
  },
  "timestamp": "2026-12-08T10:00:00Z"
}
```

### Estados Válidos (`status`)
- `BACKLOG` → `READY` → `IN_PROGRESS` → `REVIEW` → `TESTING` → `DONE`
- `BLOCKED` (usado sempre que faltar dependência, houver veto de segurança ou necessidade de aprovação humana)
- `FAILED` (falha técnica após exaustão de retries)

---

## 3. Padrões de Coordenação e Execução

### 3.1 Delegação Determinística
1. O `orchestrator` verifica `dependencies` na base de dados. Nenhuma tarefa passa a `IN_PROGRESS` enquanto todas as suas dependências não estiverem `DONE`.
2. Antes de invocar um agente, o runtime injecta **apenas** os ficheiros e Skills necessários àquela tarefa (`Least Context` para poupar tokens e reduzir superfície de prompt injection).

### 3.2 Execução Paralela (DAG Fan-Out / Fan-In)
- **Permitido em paralelo** quando os conjuntos de ficheiros alvo (`write_scope`) são **disjuntos**:
  - Exemplo: `frontend_engineer` (edita `src/components/**`) em paralelo com `backend_engineer` (edita `src/server/**`), após `product_architect` concluir os contratos de API.
  - Exemplo: `security_engineer` (leitura) + `performance_engineer` (leitura) + `code_reviewer` (leitura) em paralelo na fase `REVIEW`.
- **Bloqueado em paralelo** (execução sequencial obrigatória) quando dois agentes escrevem na mesma árvore de ficheiros (ex.: dois agentes no mesmo ficheiro de rotas). O runtime bloqueia via lock lógico por caminho na tabela `tasks`.

### 3.3 Revisão Cruzada Obrigatória (Two-Person Rule)
- Nenhum agente pode aprovar o próprio trabalho.
- Tarefas classificadas como `FEATURE` (com persistência), `SECURITY` ou `INFRASTRUCTURE` exigem passagem obrigatória por `code_reviewer` e `security_engineer` antes de passar a `DONE`.

### 3.4 Tratamento de Falhas, Retries e Recuperação
| Tipo de Falha | Política | Recuperação |
| :--- | :--- | :--- |
| **JSON inválido do modelo** | Retry automático até **2x** com instrução de correcção de schema | Se falhar 3x, muda estado para `FAILED` e alerta `orchestrator` |
| **Rate limit API (`429`) / Timeout transitório** | Backoff exponencial (2s → 6s → 15s + jitter) | Fallback para modelo secundário elegível se persistir |
| **Teste unitário/E2E falhado** | Devolve tarefa ao agente autor com log sanitizado do erro (máx. **2 ciclos**) | Após 2 falhas, marca `BLOCKED` e escala para humano ou `product_architect` |
| **Veto do `security_engineer`** | Estado imediato `BLOCKED` + Issue `P0/P1` | Requer correcção + nova auditoria antes de prosseguir |
| **Loop detectado / Orçamento >= 100%** | Corte imediato de execução (circuit breaker) | Guarda checkpoint na BD e aguarda intervenção humana |

---

## 4. Schema Formal Associado
O contrato JSON Schema completo encontra-se em [templates/agent-message.schema.json](./templates/agent-message.schema.json).
