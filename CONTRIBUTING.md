# Guia de Contribuição — FlowMenu

Obrigado pelo interesse em colaborar com o desenvolvimento e manutenção do **FlowMenu** (FlowBusiness).

---

## Fluxo de Trabalho

1. Crie uma branch dedicada a partir da branch base actualizada (ex.: `feat/nome-da-funcionalidade`, `fix/descricao-curta`, `chore/manutencao`).
2. Nunca trabalhe directamente sobre a branch `main` em alterações de risco ou experimentais.
3. Mantenha os commits pequenos, claros e focados num único objectivo.

---

## Regras de Ambiente e Base de Dados

- **Nunca execute testes ou alterações destrutivas contra a base de dados de produção.**
- Utilize uma branch isolada no **Neon PostgreSQL** para desenvolvimento e testes locais, configurada apenas no seu ficheiro `.env` local (ignorado pelo Git).
- Todas as alterações ao `prisma/schema.prisma` devem ser acompanhadas de uma migration formal em `prisma/migrations/`. Não utilize `prisma db push` em ambientes de staging ou produção.
- Nunca inclua credenciais, tokens, IDs privados de infra-estrutura ou dados pessoais reais em código, comentários, testes ou documentação.

---

## Padrões Técnicos

- **TypeScript:** mantenha tipagem estrita e compatível com `npm run lint` (`tsc --noEmit`).
- **Validação:** valide entradas públicas e payloads de API com Zod em `src/shared/validation.ts` ou nos respectivos routers.
- **Regras de Negócio Partilhadas:** coloque lógica pura reutilizável (quotas, planos, preços, formatação, validações) em `src/shared/` acompanhada de testes unitários (`*.test.ts`).
- **Segurança Server-Side:** nunca confie em validações apenas do frontend para limites de plano, permissões multi-tenant, preços ou estados de subscrição.
- **Estilo:** utilize classes Tailwind CSS consistentes com o design system actual da aplicação.

---

## Verificação Obrigatória Antes de Abrir Pull Request

Execute e confirme que todos os comandos concluem sem erros:

```bash
npm run lint
npm test
npm run build
```

Caso adicione um novo ficheiro de testes `*.test.ts`, assegure que o script `test` em `package.json` inclui o ficheiro ou que este é executado no pipeline de verificação.
