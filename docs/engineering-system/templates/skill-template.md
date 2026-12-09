---
name: "exemplo-skill-flowbusiness"
description: >
  Descrição curta e objectiva (1-2 frases) usada pelo Router para Progressive Disclosure.
  Explica exactamente quando esta Skill deve ser carregada.
version: "1.0.0"
owner: "FlowBusiness Engineering"
allowed_agents:
  - "backend_engineer"
required_tools: []
validation_status: "DRAFT"
sha256: "PREENCHER_NO_REGISTO_APOS_AUDITORIA"
---

# Nome da Skill

## 1. Objectivo e Âmbito
Descrever o procedimento técnico específico (sem instruções genéricas vagas).

## 2. Regras Obrigatórias
- Regra verificável 1
- Regra verificável 2

## 3. Restrições de Segurança (Checklist de Auditoria Obrigatória)
- [ ] Não lê nem transmite ficheiros `.env`, chaves API ou credenciais.
- [ ] Não contém URLs externos não listados nem downloads dinâmicos em runtime.
- [ ] Não instrui a ignorar validação Zod, testes, `Security Engineer` ou aprovação humana.
- [ ] Não executa comandos destrutivos nem escreve em bases de produção.
