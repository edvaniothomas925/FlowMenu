# Política de Segurança — FlowMenu

A segurança dos dados dos estabelecimentos, das contas de clientes e das operações comerciais é uma prioridade no desenvolvimento do **FlowMenu** (FlowBusiness).

---

## Reportar uma Vulnerabilidade

Se identificar uma possível falha de segurança ou exposição inadvertida neste repositório:

1. **Não publique detalhes exploráveis** em issues públicas, pull requests ou redes sociais.
2. Utilize o canal privado **Security Advisories** no repositório GitHub (`edvaniothomas925/FlowMenu` → separador **Security** → **Report a vulnerability**), caso esteja disponível, ou contacte directamente o mantenedor do repositório através de um canal privado da FlowBusiness.
3. Inclua na comunicação:
   - Descrição clara do comportamento observado e do componente afectado.
   - Impacto potencial (ex.: acesso cruzado entre tenants, fuga de dados, bypass de validação).
   - Passos mínimos para reprodução segura em ambiente controlado.

---

## Controlos de Segurança Implementados

O código-fonte actual implementa as seguintes camadas de protecção:

- **Palavras-passe e Sessões:** hashing com `node:crypto` `scrypt` e sal aleatório individual; sessões JWT HMAC com identificador único (`jti`), persistência em `UserSession` e revogação explícita via `RevokedToken`.
- **Protecção de Sessão no Browser:** cookies `HttpOnly`, `Secure`, `SameSite=None` e `Partitioned` em HTTPS, acompanhados por verificação CSRF double-submit em pedidos mutáveis autenticados por cookie.
- **Controlo de Acesso e Multi-Tenancy:** validação server-side obrigatória de papel global (`USER`, `SUPER_ADMIN`), associação `Membership` por restaurante (`ADMIN`, `STAFF`) e bloqueio de elevação de privilégios ou acesso cruzado entre estabelecimentos.
- **Integridade Transaccional:** uso de transacções PostgreSQL com `SELECT ... FOR UPDATE` para impedir ultrapassagem concorrente de quotas de planos e manipulação de pedidos.
- **Validação de Inputs e Anti-Abuso:** esquemas estritos com Zod v4 no frontend e backend, sanitização de URLs de imagem/redireccionamento e rate limiting distribuído apoiado por PostgreSQL (`RateLimitBucket`).
- **Protecção de Logs e Segredos:** redacção automática de credenciais, strings PostgreSQL, JWTs, e-mails, telefones e IBANs em `src/server/security/logger.ts`.

---

## Boas Práticas Operacionais para Maintainers e Deploy

- Nunca guarde ficheiros `.env`, chaves API, tokens OAuth, dumps de base de dados ou comprovativos reais no repositório Git.
- Em produção, mantenha `ENABLE_DEMO_ACCOUNTS="false"` e `ALLOW_DEV_ORIGINS="false"`.
- Utilize um `JWT_SECRET` exclusivo por ambiente com pelo menos 32 caracteres aleatórios.
- Separe rigorosamente as credenciais Neon entre branches de desenvolvimento/staging e a branch `production`.
- Caso alguma credencial tenha sido exposta em histórico anterior do Git, proceda à **rotação imediata** (Neon, `JWT_SECRET`, Cloudinary, Resend, Google OAuth) antes de tornar o repositório público.
