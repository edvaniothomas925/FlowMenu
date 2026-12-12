import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  MessageCircle,
  PhoneCall,
  RotateCcw,
  Sparkles,
  Store,
} from 'lucide-react';
import { ApiError, fetchSystemHealth, postPublicDiagnosticLead } from '../services/api.ts';
import { COMMERCIAL_PLANS, formatKz } from '../shared/health.ts';
import type { PlanTierId } from '../shared/health.ts';

type Answers = {
  business?: string;
  channel?: string;
  volume?: string;
  menu?: string;
  challenges: string[];
};

const INITIAL_ANSWERS: Answers = { challenges: [] };
const STORAGE_KEY = 'flowmenu-commercial-diagnostic-v1';

const QUESTIONS = [
  {
    title: 'Que tipo de estabelecimento tens?',
    description: 'Vamos adaptar os exemplos à realidade do teu negócio.',
    key: 'business',
    options: [
      ['Restaurante', 'Restaurante'],
      ['Café ou pastelaria', 'Café / pastelaria'],
      ['Bar ou lounge', 'Bar / lounge'],
      ['Takeaway', 'Takeaway'],
      ['Pizzaria ou hamburgueria', 'Pizzaria / hamburgueria'],
      ['Outro', 'Outro estabelecimento'],
    ],
  },
  {
    title: 'Como recebes actualmente os pedidos?',
    description: 'Queremos perceber como funciona o atendimento hoje.',
    key: 'channel',
    options: [
      ['WhatsApp', 'Principalmente pelo WhatsApp'],
      ['Presencial', 'Presencialmente, no estabelecimento'],
      ['Telefone', 'Por chamadas telefónicas'],
      ['Sistema', 'Através de um sistema próprio'],
      ['Vários canais', 'Utilizo vários canais'],
    ],
  },
  {
    title: 'Quantos pedidos recebes aproximadamente por dia?',
    description: 'Uma estimativa é suficiente.',
    key: 'volume',
    options: [
      ['Menos de 10', 'Menos de 10 pedidos'],
      ['10 a 30', 'Entre 10 e 30 pedidos'],
      ['31 a 60', 'Entre 31 e 60 pedidos'],
      ['61 a 100', 'Entre 61 e 100 pedidos'],
      ['Mais de 100', 'Mais de 100 pedidos'],
      ['Ainda não sei', 'Ainda não tenho volume regular'],
    ],
  },
  {
    title: 'Como apresentas o menu aos teus clientes?',
    description: 'Escolhe a opção que melhor descreve a situação actual.',
    key: 'menu',
    options: [
      ['Link digital', 'Tenho um menu digital com link'],
      ['QR Code', 'Utilizo QR Code'],
      ['WhatsApp', 'Envio fotografias ou ficheiros pelo WhatsApp'],
      ['Menu físico', 'Utilizo apenas menu físico'],
      ['Sem menu', 'Ainda não tenho um menu organizado'],
    ],
  },
] as const;

const CHALLENGES = [
  ['pedidos', 'Organizar melhor os pedidos'],
  ['respostas', 'Reduzir perguntas repetitivas dos clientes'],
  ['menu', 'Apresentar melhor os produtos e preços'],
  ['cozinha', 'Acompanhar a preparação na cozinha ou balcão'],
  ['mesas', 'Gerir mesas e chamadas de atendimento'],
  ['promocoes', 'Divulgar promoções e ofertas'],
  ['fidelidade', 'Fidelizar clientes habituais'],
  ['financeiro', 'Acompanhar resultados e fecho diário'],
  ['equipa', 'Coordenar uma equipa maior'],
  ['nenhum', 'Quero apenas começar a digitalizar o meu negócio'],
] as const;

const DEMOS = [
  {
    plan: 'START',
    name: 'Café Baía da Marginal',
    type: 'Café e pastelaria',
    slug: 'cafe-baia-marginal',
    description: 'Um exemplo simples de menu digital para apresentar produtos e preços.',
    tone: 'bg-white border-[#DDE4E0]',
  },
  {
    plan: 'PRO',
    name: 'Kwanza Grill & Sabores',
    type: 'Restaurante',
    slug: 'kwanza-grill-sabores',
    description: 'Veja um menu com imagens, promoções e experiência de pedido pelo WhatsApp.',
    tone: 'bg-[#F0FDF4] border-[#BBF7D0]',
  },
  {
    plan: 'PREMIUM',
    name: 'Palácio do Mar — Ilha',
    type: 'Restaurante com serviço de mesa',
    slug: 'palacio-do-mar',
    description: 'Explore um exemplo de operação com menu mais completo e opções de serviço.',
    tone: 'bg-white border-[#DDE4E0]',
  },
] as const;

function recommendPlan(answers: Answers): PlanTierId {
  const highVolume = answers.volume === '61 a 100' || answers.volume === 'Mais de 100';
  const advancedNeeds = answers.challenges.some((item) =>
    ['cozinha', 'mesas', 'fidelidade', 'financeiro', 'equipa'].includes(item),
  );
  if (highVolume || advancedNeeds) return 'PREMIUM';

  const growingNeeds =
    answers.volume === '31 a 60' ||
    answers.channel === 'WhatsApp' ||
    answers.channel === 'Vários canais' ||
    answers.menu === 'WhatsApp' ||
    answers.menu === 'Menu físico' ||
    answers.menu === 'Sem menu' ||
    answers.challenges.some((item) => ['pedidos', 'respostas', 'promocoes'].includes(item));

  return growingNeeds ? 'PRO' : 'START';
}

function makeWhatsAppUrl(answers: Answers, plan: PlanTierId): string {
  const planName = COMMERCIAL_PLANS.find((item) => item.id === plan)?.name ?? 'Pro';
  const message = [
    'Olá! Fiz o diagnóstico no FlowMenu e gostaria de saber como começar.',
    `Estabelecimento: ${answers.business ?? 'Não indicado'}.`,
    `Pedidos: ${answers.channel ?? 'Não indicado'}.`,
    `Volume diário: ${answers.volume ?? 'Não indicado'}.`,
    `Menu actual: ${answers.menu ?? 'Não indicado'}.`,
    `Prioridades: ${answers.challenges.join(', ') || 'Não indicadas'}.`,
    `Plano recomendado: ${planName}.`,
  ].join('\n');
  return `https://wa.me/244962735965?text=${encodeURIComponent(message)}`;
}

export function ConversionExperience() {
  const [started, setStarted] = useState(false);
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Answers>(INITIAL_ANSWERS);
  const [showResult, setShowResult] = useState(false);

  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [city, setCity] = useState('Luanda');
  const [leadSending, setLeadSending] = useState(false);
  const [leadSent, setLeadSent] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);
  const persistedSignatureRef = useRef<string | null>(null);
  const dbReadyRef = useRef<boolean | null>(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as {
        started?: boolean;
        step?: number;
        answers?: Answers;
        showResult?: boolean;
      };
      if (parsed.answers) setAnswers({ ...INITIAL_ANSWERS, ...parsed.answers });
      if (typeof parsed.step === 'number') setStep(Math.min(Math.max(parsed.step, 0), 4));
      if (parsed.started) setStarted(true);
      if (parsed.showResult) setShowResult(true);
    } catch {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ started, step, answers, showResult }),
      );
    } catch {
      // The diagnostic remains usable when browser storage is unavailable.
    }
  }, [started, step, answers, showResult]);

  const recommendedPlan = useMemo(() => recommendPlan(answers), [answers]);
  const plan = COMMERCIAL_PLANS.find((item) => item.id === recommendedPlan) ?? COMMERCIAL_PLANS[1];
  const progress = showResult ? 100 : started ? Math.round(((step + 1) / 5) * 100) : 0;

  useEffect(() => {
    if (!showResult) return;
    let cancelled = false;
    const payload = {
      businessType: answers.business ?? 'Não indicado',
      orderChannel: answers.channel ?? 'Não indicado',
      dailyOrdersBucket: answers.volume ?? 'Não indicado',
      hasDigitalMenu: answers.menu ?? 'Não indicado',
      painPoints: answers.challenges,
      recommendedPlan,
      sourcePage: '/',
    };
    const signature = JSON.stringify(payload);
    if (persistedSignatureRef.current === signature) return;

    (async () => {
      try {
        if (dbReadyRef.current === null) {
          const health = await fetchSystemHealth();
          dbReadyRef.current = Boolean(health.database?.configured && health.database?.schemaReady);
        }
        if (cancelled || !dbReadyRef.current) return;
        persistedSignatureRef.current = signature;
        await postPublicDiagnosticLead(payload);
      } catch {
        // Non-blocking anonymous lead capture
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [showResult, answers, recommendedPlan]);

  function selectAnswer(key: 'business' | 'channel' | 'volume' | 'menu', value: string) {
    setAnswers((current) => ({ ...current, [key]: value }));
    setShowResult(false);
    setStep((current) => Math.min(current + 1, 4));
  }

  function toggleChallenge(value: string) {
    setAnswers((current) => ({
      ...current,
      challenges: current.challenges.includes(value)
        ? current.challenges.filter((item) => item !== value)
        : [...current.challenges.filter((item) => item !== 'nenhum' && value !== 'nenhum'), value],
    }));
  }

  function reset() {
    setStarted(false);
    setStep(0);
    setAnswers(INITIAL_ANSWERS);
    setShowResult(false);
    setLeadSent(false);
    setLeadError(null);
    persistedSignatureRef.current = null;
    window.sessionStorage.removeItem(STORAGE_KEY);
  }

  async function handleContactSubmit(event: FormEvent) {
    event.preventDefault();
    setLeadError(null);
    if (!contactName.trim() || !contactPhone.trim()) {
      setLeadError('Indique o seu nome e número de telefone ou WhatsApp.');
      return;
    }
    setLeadSending(true);
    try {
      if (dbReadyRef.current === null) {
        const health = await fetchSystemHealth();
        dbReadyRef.current = Boolean(health.database?.configured && health.database?.schemaReady);
      }
      if (!dbReadyRef.current) {
        setLeadError('O registo automático de pedidos ainda não está disponível neste ambiente. Utilize o botão do WhatsApp acima para falar directamente connosco.');
        return;
      }
      await postPublicDiagnosticLead({
        businessType: answers.business ?? 'Não indicado',
        orderChannel: answers.channel ?? 'Não indicado',
        dailyOrdersBucket: answers.volume ?? 'Não indicado',
        hasDigitalMenu: answers.menu ?? 'Não indicado',
        painPoints: answers.challenges,
        recommendedPlan,
        contactName: contactName.trim(),
        contactPhone: contactPhone.trim(),
        restaurantName: restaurantName.trim() || null,
        city: city.trim() || null,
        sourcePage: '/',
      });
      setLeadSent(true);
    } catch (err: unknown) {
      setLeadError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível registar o seu pedido de contacto agora.',
      );
    } finally {
      setLeadSending(false);
    }
  }

  const selectedChallenges = answers.challenges;
  const resultTitle =
    recommendedPlan === 'PREMIUM'
      ? 'A tua operação pode beneficiar de ferramentas mais completas.'
      : recommendedPlan === 'PRO'
        ? 'O teu negócio já pode ganhar organização e uma apresentação mais profissional.'
        : 'O melhor começo é ter o teu menu digital organizado e sempre disponível.';

  return (
    <section
      id="diagnostico"
      aria-labelledby="conversion-heading"
      className="bg-[#0B3B2B] lg:bg-[#F4F6F5] text-white"
    >
      <div className="max-w-6xl mx-auto px-0 lg:px-6 py-0 lg:py-12 xl:py-14">
        <div className="bg-[#0B3B2B] lg:rounded-3xl lg:border lg:border-[#195440] lg:shadow-xl px-4 sm:px-6 lg:px-10 xl:px-12 py-10 sm:py-14 lg:py-10 xl:py-12">
        {!started ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#39745D] bg-[#104E3A] px-3 py-1.5 text-xs font-semibold text-[#C8E5D8]">
                <Sparkles className="w-3.5 h-3.5" />
                Diagnóstico gratuito para o teu estabelecimento
              </div>
              <h2 id="conversion-heading" className="text-3xl sm:text-4xl lg:text-[2.75rem] xl:text-5xl font-extrabold tracking-tight leading-[1.08] [text-wrap:balance]">
                Descobre como simplificar a gestão dos pedidos do teu negócio.
              </h2>
              <p className="text-base sm:text-lg text-[#D1E3DC] leading-relaxed max-w-2xl">
                Responde a algumas perguntas rápidas. Vamos identificar o que pode ser melhorado,
                mostrar como o FlowMenu se adapta ao teu estabelecimento e indicar por onde começar.
              </p>
              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setStarted(true)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 py-3.5 text-sm font-bold text-white hover:bg-[#15803D] transition-colors"
                >
                  Descobrir o que posso melhorar
                  <ArrowRight className="w-4 h-4" />
                </button>
                <a
                  href="#planos"
                  className="inline-flex items-center justify-center rounded-xl border border-[#6B9582] px-5 py-3.5 text-sm font-semibold text-white hover:bg-[#104E3A] transition-colors"
                >
                  Prefiro ver os planos
                </a>
              </div>
              <p className="text-xs text-[#A9CEC0]">
                Gratuito · Sem compromisso · Não precisas de criar conta
              </p>
            </div>
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-[#39745D] bg-[#07291E] p-5 sm:p-6 shadow-xl">
                <div className="flex items-center gap-3 mb-5">
                  <div className="w-11 h-11 rounded-xl bg-[#145A40] flex items-center justify-center">
                    <Store className="w-5 h-5 text-[#86E0AF]" />
                  </div>
                  <div>
                    <p className="font-bold">Uma recomendação feita para o teu negócio</p>
                    <p className="text-xs text-[#A9CEC0]">Em cerca de 1 minuto</p>
                  </div>
                </div>
                <div className="space-y-3">
                  {['Conhecer o teu estabelecimento', 'Identificar dificuldades reais', 'Recomendar um plano adequado', 'Experimentar exemplos do sistema'].map((item, index) => (
                    <div key={item} className="flex items-center gap-3 rounded-xl bg-[#104332] px-3.5 py-3">
                      <span className="w-7 h-7 rounded-full bg-[#1B684A] text-xs font-bold flex items-center justify-center">{index + 1}</span>
                      <span className="text-sm text-[#E3F0EA]">{item}</span>
                      <CheckCircle2 className="w-4 h-4 text-[#86E0AF] ml-auto" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-w-4xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#A9CEC0]">Diagnóstico do estabelecimento</p>
                <p className="text-sm font-bold text-white">{showResult ? 'Resultado personalizado' : `Pergunta ${step + 1} de 5`}</p>
              </div>
              <button type="button" onClick={reset} className="inline-flex items-center gap-2 text-xs font-semibold text-[#C8E5D8] hover:text-white">
                <RotateCcw className="w-3.5 h-3.5" /> Recomeçar
              </button>
            </div>
            <div className="h-1.5 rounded-full bg-[#245640] overflow-hidden mb-8">
              <div className="h-full rounded-full bg-[#4ADE80] transition-all duration-300" style={{ width: `${progress}%` }} />
            </div>

            {!showResult && step < 4 && (
              <div className="rounded-2xl border border-[#39745D] bg-white text-[#0F1F18] p-5 sm:p-8">
                <p className="text-xs font-bold uppercase tracking-wider text-[#15803D] mb-2">Vamos começar</p>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{QUESTIONS[step].title}</h2>
                <p className="text-sm text-[#556960] mt-2 mb-6">{QUESTIONS[step].description}</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {QUESTIONS[step].options.map(([value, label]) => {
                    const key = QUESTIONS[step].key as 'business' | 'channel' | 'volume' | 'menu';
                    const selected = answers[key] === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => selectAnswer(key, value)}
                        aria-pressed={selected}
                        className={`min-h-[48px] flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left text-sm font-semibold transition-all active:scale-[0.99] cursor-pointer ${selected ? 'border-[#16A34A] bg-[#F0FDF4] text-[#0B3B2B]' : 'border-[#DDE4E0] bg-white hover:border-[#86B99B] hover:bg-[#F8FAF9]'}`}
                      >
                        <span>{label}</span>
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#16A34A]" />
                      </button>
                    );
                  })}
                </div>
                <div className="mt-6 flex items-center justify-between gap-3">
                  <button type="button" disabled={step === 0} onClick={() => setStep((current) => Math.max(0, current - 1))} className="min-h-[44px] px-2 -ml-2 inline-flex items-center gap-2 text-sm font-semibold text-[#556960] disabled:opacity-40 cursor-pointer">
                    <ArrowLeft className="w-4 h-4" /> Voltar
                  </button>
                  <a href="#planos" className="min-h-[44px] inline-flex items-center px-2 -mr-2 text-xs font-semibold text-[#556960] hover:text-[#0B3B2B]">Saltar diagnóstico</a>
                </div>
              </div>
            )}

            {!showResult && step === 4 && (
              <div className="rounded-2xl border border-[#39745D] bg-white text-[#0F1F18] p-5 sm:p-8">
                <p className="text-xs font-bold uppercase tracking-wider text-[#15803D] mb-2">Última pergunta</p>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">O que gostarias de melhorar primeiro?</h2>
                <p className="text-sm text-[#556960] mt-2 mb-6">Selecciona todas as situações que se aplicam ao teu negócio.</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {CHALLENGES.map(([value, label]) => {
                    const selected = selectedChallenges.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => toggleChallenge(value)}
                        aria-pressed={selected}
                        className={`min-h-[48px] flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-medium transition-all active:scale-[0.99] cursor-pointer ${selected ? 'border-[#16A34A] bg-[#F0FDF4] text-[#0B3B2B]' : 'border-[#DDE4E0] bg-white text-[#475850] hover:bg-[#F8FAF9]'}`}
                      >
                        <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${selected ? 'border-[#16A34A] bg-[#16A34A] text-white' : 'border-[#B8C5BE]'}`}>
                          {selected && <Check className="w-3.5 h-3.5" />}
                        </span>
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-6 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                  <button type="button" onClick={() => setStep(3)} className="min-h-[44px] inline-flex items-center justify-center sm:justify-start gap-2 text-sm font-semibold text-[#556960] cursor-pointer">
                    <ArrowLeft className="w-4 h-4" /> Voltar
                  </button>
                  <button
                    type="button"
                    disabled={selectedChallenges.length === 0}
                    onClick={() => setShowResult(true)}
                    className="min-h-[48px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B3B2B] px-5 py-3 text-sm font-bold text-white hover:bg-[#104E3A] disabled:opacity-40 cursor-pointer active:scale-[0.99]"
                  >
                    Ver a minha recomendação <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {showResult && (
              <div className="space-y-6">
                <div className="rounded-2xl bg-white text-[#0F1F18] p-5 sm:p-8">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#15803D] mb-3">
                    <CheckCircle2 className="w-4 h-4" /> Diagnóstico concluído
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{resultTitle}</h2>
                  <p className="mt-3 text-sm leading-relaxed text-[#556960]">
                    Com base nas tuas respostas, identificámos oportunidades para melhorar a apresentação do menu e a organização do atendimento. A recomendação abaixo considera o volume e as funcionalidades de que disseste precisar.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6">
                    {[
                      ['Estabelecimento', answers.business ?? 'Não indicado'],
                      ['Recepção de pedidos', answers.channel ?? 'Não indicado'],
                      ['Volume diário', answers.volume ?? 'Não indicado'],
                      ['Menu actual', answers.menu ?? 'Não indicado'],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-xl bg-[#F4F6F5] p-3.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#718078]">{label}</p>
                        <p className="mt-1 text-sm font-bold text-[#0F1F18]">{value}</p>
                      </div>
                    ))}
                  </div>
                  {selectedChallenges.length > 0 && (
                    <div className="mt-4">
                      <p className="text-xs font-bold text-[#0F1F18] mb-2">Prioridades indicadas</p>
                      <div className="flex flex-wrap gap-2">
                        {selectedChallenges.map((item) => (
                          <span key={item} className="rounded-full bg-[#E7F5EC] px-3 py-1.5 text-xs font-semibold text-[#166534]">
                            {CHALLENGES.find(([key]) => key === item)?.[1] ?? item}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-[#4D8B6A] bg-[#104E3A] p-5 sm:p-8">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
                    <div className="max-w-xl">
                      <div className="inline-flex items-center gap-2 rounded-full bg-[#1B684A] px-3 py-1.5 text-xs font-bold text-[#D1FAE5]">
                        <Sparkles className="w-3.5 h-3.5" /> Plano recomendado
                      </div>
                      <h3 className="mt-3 text-2xl sm:text-3xl font-extrabold">FlowMenu {plan.name}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-[#D1E3DC]">{plan.audience}</p>
                      <p className="mt-4 text-3xl font-extrabold tabular-nums">{formatKz(plan.monthlyFeeKz)}<span className="ml-1 text-xs font-medium text-[#A9CEC0]">/ mês</span></p>
                      <p className="mt-1 text-xs text-[#A9CEC0]">Autogestão sem custo de implantação · Sem comissão por pedido</p>
                    </div>
                    <div className="rounded-xl border border-[#39745D] bg-[#0B3B2B] p-4 sm:min-w-64">
                      <p className="text-xs font-bold uppercase tracking-wider text-[#A9CEC0] mb-3">Incluído neste plano</p>
                      <ul className="space-y-2.5">
                        {plan.features.slice(0, 5).map((feature) => (
                          <li key={feature} className="flex items-start gap-2 text-sm text-white">
                            <Check className="w-4 h-4 text-[#86E0AF] shrink-0 mt-0.5" />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3 mt-7">
                    <Link to="/entrar?modo=registar" className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#16A34A] px-5 py-3 text-sm font-bold text-white hover:bg-[#15803D]">
                      Começar com {plan.name} <ArrowRight className="w-4 h-4" />
                    </Link>
                    <a href={makeWhatsAppUrl(answers, recommendedPlan)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#83AD98] px-5 py-3 text-sm font-bold text-white hover:bg-[#195440]">
                      <MessageCircle className="w-4 h-4" /> Falar com a equipa
                    </a>
                    <a href="#planos" className="inline-flex items-center justify-center rounded-xl px-4 py-3 text-sm font-semibold text-[#D1E3DC] hover:text-white">
                      Comparar planos
                    </a>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-5 sm:p-7 text-[#0F1F18]">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#15803D]">Experimenta antes de decidir</p>
                      <h3 className="mt-1 text-xl sm:text-2xl font-extrabold">Explora exemplos de estabelecimentos</h3>
                    </div>
                    <button type="button" onClick={() => { setShowResult(false); setStep(0); }} className="text-xs font-semibold text-[#0B3B2B] hover:underline cursor-pointer">Alterar respostas</button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {DEMOS.map((demo) => {
                      const demoPlan = COMMERCIAL_PLANS.find((item) => item.id === demo.plan);
                      return (
                        <article key={demo.plan} className={`rounded-xl border p-4 ${demo.tone}`}>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-[#15803D]">Demonstração {demo.plan}</p>
                          <h4 className="mt-2 font-extrabold text-[#0F1F18]">{demo.name}</h4>
                          <p className="mt-1 text-xs text-[#556960]">{demo.type} · {demoPlan ? formatKz(demoPlan.monthlyFeeKz) + '/mês' : ''}</p>
                          <p className="mt-3 text-xs leading-relaxed text-[#475850]">{demo.description}</p>
                          <Link to={`/menu/${demo.slug}`} className="mt-4 inline-flex items-center gap-2 text-xs font-bold text-[#0B3B2B] hover:underline">
                            Explorar demonstração <ArrowRight className="w-3.5 h-3.5" />
                          </Link>
                        </article>
                      );
                    })}
                  </div>
                  <div className="mt-4 rounded-xl border border-[#DDE4E0] bg-[#F8FAF9] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold">Queres experimentar como cliente?</p>
                      <p className="text-xs text-[#556960] mt-1">Abre um menu demonstrativo e explora os produtos e a experiência de consulta.</p>
                    </div>
                    <Link to="/menu/cafe-baia-marginal" className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0B3B2B] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#104E3A] whitespace-nowrap">
                      Explorar como cliente <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-5 sm:p-7 text-[#0F1F18]">
                  <div className="flex items-start gap-3 mb-4">
                    <div className="w-10 h-10 rounded-xl bg-[#F0FDF4] text-[#0B3B2B] flex items-center justify-center shrink-0">
                      <PhoneCall className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-lg font-extrabold">Quer que a FlowBusiness entre em contacto?</h3>
                      <p className="text-xs text-[#556960] mt-0.5">
                        Deixe os seus dados opcionais para receber apoio personalizado na activação do plano {plan.name}.
                      </p>
                    </div>
                  </div>

                  {leadSent ? (
                    <div
                      role="status"
                      data-testid="diagnostic-lead-confirmed"
                      className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-xs font-semibold text-[#166534] flex items-center gap-2"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Pedido registado com sucesso. A nossa equipa comercial irá contactá-lo em breve.</span>
                    </div>
                  ) : (
                    <form onSubmit={(e) => void handleContactSubmit(e)} className="space-y-3">
                      {leadError && (
                        <div
                          role="alert"
                          className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
                        >
                          {leadError}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="Seu nome *"
                          aria-label="Seu nome"
                          className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                        />
                        <input
                          type="tel"
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="Telefone / WhatsApp * (ex.: +244 923 000 000)"
                          aria-label="Telefone ou WhatsApp"
                          className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                        />
                        <input
                          type="text"
                          value={restaurantName}
                          onChange={(e) => setRestaurantName(e.target.value)}
                          placeholder="Nome do estabelecimento (opcional)"
                          aria-label="Nome do estabelecimento"
                          className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                        />
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Cidade (ex.: Luanda)"
                          aria-label="Cidade"
                          className="w-full px-3.5 py-2.5 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={leadSending}
                        data-testid="diagnostic-lead-submit"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B3B2B] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#104E3A] disabled:opacity-60 cursor-pointer"
                      >
                        {leadSending ? 'A enviar pedido...' : 'Solicitar contacto da equipa'}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  )}
                </div>

                <div className="text-center">
                  <button type="button" onClick={reset} className="inline-flex items-center gap-2 text-sm font-semibold text-[#C8E5D8] hover:text-white cursor-pointer">
                    <RotateCcw className="w-4 h-4" /> Fazer diagnóstico novamente
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        </div>
      </div>
    </section>
  );
}
