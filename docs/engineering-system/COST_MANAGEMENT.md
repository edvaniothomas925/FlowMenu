# 11 — COST MANAGEMENT (`COST_MANAGEMENT.md`)

> **Transparência Rigorosa:** Os valores de tabela base abaixo provêm da documentação oficial consultada (**[CONFIRMADO]** à data da investigação); os consumos mensais por projecto FlowBusiness são **[ESTIMATIVA]** de planeamento e devem ser aferidos após os primeiros 14 dias de uso piloto.

---

## 1. Preços e Limites Oficiais Verificados `[CONFIRMADO]`

| Serviço | Plano Gratuito (Free / Hobby) | Plano Pago Inicial | Regras / Armadilhas Críticas |
| :--- | :--- | :--- | :--- |
| **Google Gemini API** | `$0` — apenas modelos leves/elegíveis; RPM/TPM/RPD limitados dinamicamente no painel AI Studio. **Privacidade:** dados podem ser usados para treino. | **Pay-as-you-go**: <br>• `gemini-3.1-flash-lite`: ~$0,25–$0,30 input / $1,50–$2,50 output por 1M tokens<br>• Flash tier: ~$0,75 input / $3,75 output por 1M (com ajustes previstos para $1,50 / $7,50 em Jan/2027)<br>• `gemini-4-carbon`: **$4,00 input / $20,00 output por 1M tokens** (inclui *thinking tokens*); cache implícito $0,20/1M<br>• **Batch API**: **50% desconto** | **Gemini 4 (`neon`/`carbon`) e Agentes Geridos exigem Paid Tier.** Tokens de raciocínio (*thinking*) são cobrados como tokens de saída! |
| **Neon PostgreSQL** | `$0/mês` — 100 projectos, **1 GB storage/projecto**, **100 CU-hours/mês**, autoscaling até 2 CU, 10 branches, 5 GB egress. | Scale / Launch (pago por consumo quando exceder limites). | Ao atingir 100 CU-hours ou 5 GB egress no Free Tier, **a compute é suspensa até ao ciclo seguinte**. |
| **Vercel** | **Hobby (`$0`)** — 100 GB transfer, funções serverless. **Restrito estritamente a uso NÃO comercial.** | **Pro (`$20/mês/seat`)** — inclui $20 de crédito de uso + 1 TB egress + 10M edge requests. | **Produtos comerciais SaaS da FlowBusiness não podem correr em produção no Vercel Hobby** por termos contratuais; Hobby serve apenas para protótipos/lab não comerciais. |
| **Cloudflare Workers & Workers AI** | `$0/mês` — 100k req/dia (**10ms CPU/req**), **10.000 Neurons/dia** em Workers AI. | Workers Paid (`$5/mês` base + `$0,011 / 1.000 Neurons` extra). | 10ms de CPU no Free Tier falham com `Error 1102` em parsing/crypto pesado. |
| **GitHub Actions** | `$0` em repos públicos; **2.000 min/mês** grátis em repos privados (Linux runners). | $0,008/min Linux extra. | Runners Windows/macOS consomem multiplicadores 2x–10x mais depressa — **usar sempre `ubuntu-latest`**. |
| **Langfuse Cloud** | Hobby `$0/mês` (50.000 units/mês, 30 dias retenção). | Core `$29/mês` (100k units). | Self-hosting exige ClickHouse + Redis + Postgres (custo de VPS supera facilmente $29/mês). |
| **Promptfoo** | Core CLI MIT `$0` + até 10.000 probes cloud red-team/mês. | Enterprise customizado. | Execução em CI paga apenas os tokens do modelo testado. |

---

## 2. Cenários Financeiros para a FlowBusiness (Estimativa Mensal) `[ESTIMATIVA]`

> Referência cambial ilustrativa para orçamentação interna: valores primários em **USD** (faturação real das APIs). Converter localmente à taxa BNA/comercial do dia.

### Cenário A — Arranque Controlado / Piloto Interno (1–2 Produtos Activos, ~100 Issues/mês)
- **Vercel**: $0 (desenvolvimento/lab local ou já coberto pela conta Vercel Pro existente da empresa, $20/mês partilhado)
- **Neon PostgreSQL**: $0 (Free Tier, < 1 GB e < 100 CU-hours)
- **GitHub + Actions + Promptfoo + Opengrep + Playwright**: $0 (dentro dos 2.000 min/mês Linux)
- **Gemini API (Paid Tier com roteamento inteligente)**: **$10 – $25 / mês** *(estimativa assumindo 65% roteado para `3.1-flash-lite`/`4-hydrogen`, 30% `4-neon`, 5% `4-carbon` só em auditorias Security/Arquitectura + Context Caching)*.
- **Total Incremental Estimado**: **$10 – $45 / mês** (dependendo se a FlowBusiness já possui seat Vercel Pro).

### Cenário B — Escala Multi-Produto (5+ Produtos, ~400 Issues/mês)
- **Vercel Pro (1 seat equipa)**: $20 / mês
- **Neon (Launch/Scale se > 100 CU-h)**: ~$19 – $35 / mês
- **Gemini API (com Batch API para auditorias nocturnas)**: **$45 – $90 / mês**
- **Langfuse (opcional Core) ou OTel interno**: $0 (OTel interno) a $29 / mês
- **Total Estimado em Escala**: **$84 – $174 / mês** (amortizado pelos vários produtos SaaS FlowBusiness).

---

## 3. Regras de Ouro de Controlo Orçamental

1. **Orçamento Máximo por Tarefa**:
   - Tarefa Simples: tecto **$0,05**
   - Tarefa Intermédia: tecto **$0,35**
   - Auditoria/Arquitectura Complexa (`4-carbon`): tecto **$1,20** (requer justificação/aprovação acima disso)
2. **Orçamento Mensal por Projecto**: Configurável em `projects.monthly_budget_usd` (padrão inicial conservador: **$15/mês/projecto**).
3. **Alertas Progressivos**:
   - **50%**: Log informativo de consumo.
   - **80%**: Downgrade automático de `4-carbon` → `4-neon` e aviso ao administrador.
   - **100%**: Bloqueio rígido de novas execuções autónomas (apenas acções manuais aprovadas).
4. **Higiene de Tokens**: Nunca enviar `node_modules`, `dist`, imagens em base64 ou ficheiros inteiros não relacionados no contexto dos agentes; usar diffs curtos e Progressive Disclosure nas Skills.
