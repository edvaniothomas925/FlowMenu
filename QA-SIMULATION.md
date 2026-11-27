# FlowMenu — ambiente de simulação de clientes

Esta branch é dedicada a testes de aceitação, segurança e demonstração comercial do FlowMenu.

## Regras
- O deployment desta branch é Preview, protegido por Vercel SSO.
- A base de dados associada é exclusiva de QA e começa vazia.
- DATABASE_URL e DIRECT_URL são variáveis específicas desta branch; ambas apontam para a base QA.
- JWT_SECRET é exclusivo desta branch.
- Google OAuth, Cloudinary, dados reais de pagamento e WhatsApp foram desactivados no Preview.
- Não introduzir dados pessoais reais.
- Não promover esta branch para produção.
- Não executar testes de escrita em domínios de produção.

## Perfis de teste
P01 — Dono do restaurante  
P02 — Funcionário  
P03 — Cliente final  
P04 — Cliente distraído  
P05 — Utilizador adversarial controlado  
P06 — Cliente com ligação instável

## Critérios
Aprovar apenas após validar autenticação, isolamento multi-tenant, criação e publicação de cardápio, carrinho, encomenda simulada, WhatsApp sem envio real, permissões, erros, responsividade e cache/offline.

Consulte o plano de testes no workspace FlowBusiness-AI-Team, em quality-tests/vercel-client-sim.
