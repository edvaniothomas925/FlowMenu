# Modelos Oficiais de Issues — FlowBusiness Engineering

Fluxo padrão: `BACKLOG → READY → IN_PROGRESS → REVIEW → TESTING → DONE` *(ou `BLOCKED` com justificativa explícita)*.

---

## Campos Obrigatórios de Toda a Issue

- **ID / Categoria**: `FEATURE` | `BUG` | `SECURITY` | `PERFORMANCE` | `REFACTOR` | `DOCUMENTATION` | `INFRASTRUCTURE`
- **Prioridade**: `P0` (Crítico) | `P1` (Alto) | `P2` (Médio) | `P3` (Baixo)
- **Projecto**: (`flowmenu`, `flowtailor`, `flowsell`, etc.)
- **Responsável (Agente Principal)**:
- **Dependências**:
- **Critérios de Aceitação** (verificáveis e objectivos):
- **Plano de Implementação**:
- **Plano de Testes**:
- **Estado**:

---

## 1. Template `FEATURE`
- **Objectivo de Negócio (Angola/FlowBusiness)**:
- **Impacto Multi-Tenant / Permissões**:
- **Regras de Negócio Server-Side**:
- **Critérios de Aceitação**:
  - [ ] Validação Zod + isolamento `tenant_id` no servidor
  - [ ] Interface responsiva (mobile 390px + desktop 1440px)
  - [ ] Testes unitários + integração + E2E executados

## 2. Template `BUG`
- **Comportamento Observado**:
- **Comportamento Esperado**:
- **Passos de Reprodução**:
- **Causa Raiz Confirmada**:
- **Teste de Regressão Adicionado**:

## 3. Template `SECURITY`
- **Classificação OWASP / Gravidade (`P0`–`P3`)**:
- **Superfície Afectada** (sem colar segredos ou tokens reais):
- **Impacto Multi-Tenant / Dados**:
- **Correcção Recomendada**:
- **Validação Obrigatória**: Requer `APPROVE` explícito do `security_engineer` + SAST verde.

## 4. Template `PERFORMANCE`
- **Métrica Base Medida (Antes)**: (ex.: LCP, bundle KB, tempo query SQL, p95 API)
- **Gargalo Identificado**:
- **Meta Alvo (Depois)**:
- **Validação Medida Pós-Alteração**:

## 5. Template `REFACTOR`
- **Dívida Técnica / Duplicação Alvo**:
- **Fronteiras Preservadas** (zero alteração de contrato público/preços/UX sem pedido):
- **Suite de Regressão Executada**:

## 6. Template `DOCUMENTATION`
- **Documento(s) / Contrato(s) Actualizados**:
- **Factos Confirmados vs Recomendações**:

## 7. Template `INFRASTRUCTURE`
- **Ambiente Alvo**: (`development` | `qa` | `staging` | `production`)
- **Impacto de Custo Estimado**:
- **Plano de Rollback**:
- **Aprovação Humana Necessária?**: `[ ] Sim (Obrigatório em Produção/Credenciais)`
