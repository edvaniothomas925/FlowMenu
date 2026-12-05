import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Check,
  MessageCircle,
  QrCode,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react';
import heroDiningImg from '../assets/images/hero_angola_dining_1795343852614.jpg';
import featureTableQrImg from '../assets/images/feature_table_qr_1795343852599.jpg';
import featureKitchenTabletImg from '../assets/images/feature_kitchen_tablet_1795343852395.jpg';
import { Navbar } from '../components/Navbar.tsx';
import { ConversionExperience } from '../components/ConversionExperience.tsx';
import { LazyQrScannerModal } from '../components/LazyQrScannerModal.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { prewarmOfflineImages } from '../services/offlineMediaCache.ts';
import {
  BILLING_CYCLES,
  COMMERCIAL_PLANS,
  FREE_TRIAL_DAYS,
  formatKz,
} from '../shared/health.ts';

export function HomePage() {
  const { isAuthenticated, user } = useAuth();
  const [qrOpen, setQrOpen] = useState(false);

  useEffect(() => {
    void prewarmOfflineImages([heroDiningImg, featureTableQrImg, featureKitchenTabletImg]);
  }, []);

  const isRestaurantOrAdmin = Boolean(
    user && (user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0),
  );

  return (
    <div id="topo" className="min-h-screen flex flex-col bg-[#F4F6F5] text-[#0F1F18]">
      <Navbar />

      <main className="flex-1">
        <section className="bg-[#0B3B2B] text-white border-b border-[#07291E]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold uppercase tracking-wider text-[#A9CEC0]">
                <span>FlowBusiness</span>
                <span aria-hidden="true">·</span>
                <span>Angola</span>
                <span aria-hidden="true">·</span>
                <span>Para restaurantes, cafés, pastelarias e cantinas</span>
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] [text-wrap:balance]">
                O cardápio do seu restaurante, sempre actualizado e pronto para partilhar.
              </h1>

              <p className="text-base sm:text-lg text-[#D1E3DC] leading-relaxed max-w-xl">
                Crie um menu digital com QR Code e link próprio. Apresente pratos e preços, actualize o cardápio em segundos e, no plano Pro, receba pedidos directamente no WhatsApp — sem comissão por pedido.
              </p>

              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    to="/entrar?modo=registar"
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <span>Experimentar Pro por 14 dias</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>

                  <a
                    href="https://wa.me/244962735965?text=Ol%C3%A1%21%20Gostaria%20de%20conhecer%20melhor%20o%20FlowMenu%20para%20o%20meu%20estabelecimento."
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white bg-[#15803D] hover:bg-[#166534] rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Falar pelo WhatsApp</span>
                  </a>

                  <a
                    href="#planos"
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-[#0B3B2B] bg-white hover:bg-[#EFF3F1] rounded-xl transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Ver planos e preços</span>
                  </a>
                </div>

                <p className="text-xs text-[#A9CEC0]">
                  {isAuthenticated ? (
                    <Link
                      to={isRestaurantOrAdmin ? '/painel' : '/meus-pedidos'}
                      className="font-semibold text-white hover:underline underline-offset-4"
                    >
                      {isRestaurantOrAdmin
                        ? 'Já tem conta? Abrir painel →'
                        : 'Já tem conta? Ver os meus pedidos →'}
                    </Link>
                  ) : (
                    <>
                      Já tem conta?{' '}
                      <Link
                        to="/entrar"
                        className="font-semibold text-white hover:underline underline-offset-4"
                      >
                        Entrar →
                      </Link>
                    </>
                  )}
                  <span className="block mt-2 text-[#A9CEC0]">
                    Sem comissão por pedido · Autogestão sem custo de implantação
                  </span>
                </p>
              </div>

              <div className="pt-5 border-t border-[#195440] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="space-y-0.5">
                  <p className="font-bold text-white">A partir de 3 000 Kz/mês</p>
                  <p className="text-[#A9CEC0]">Sem comissão por pedido</p>
                </div>
                <div className="space-y-0.5">
                  <p className="font-bold text-white">14 dias para testar o Pro</p>
                  <p className="text-[#A9CEC0]">Experimente antes de escolher o plano</p>
                </div>
                <div className="space-y-0.5">
                  <p className="font-bold text-white">Autogestão sem custo inicial</p>
                  <p className="text-[#A9CEC0]">Implantação própria: 0 Kz</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-[#195440] bg-[#07291E] shadow-2xl">
                <div className="aspect-[16/10] w-full bg-[#07291E] overflow-hidden">
                  <img
                    src={heroDiningImg}
                    alt="Cliente a ler cardápio digital por QR Code numa mesa de restaurante em Luanda"
                    decoding="async"
                    fetchPriority="high"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="px-5 py-3.5 border-t border-[#195440] flex flex-wrap items-center justify-between gap-2 text-xs text-[#D1E3DC]">
                  <span className="font-semibold text-white">
                    Na mesa, ao balcão ou ao domicílio
                  </span>
                  <span className="text-[#A9CEC0]">
                    Cardápios actualizados em segundos
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-20">
          <section
            id="como-funciona"
            aria-labelledby="heading-how-it-works"
            className="scroll-mt-24 space-y-8"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#16A34A]">
                  Como Funciona
                </p>
                <h2
                  id="heading-how-it-works"
                  className="text-2xl sm:text-3xl font-extrabold text-[#0F1F18] tracking-tight"
                >
                  Do primeiro cardápio ao pedido, sem complicar
                </h2>
              </div>
              <p className="text-sm text-[#475850] max-w-md">
                Comece com o essencial e acrescente ferramentas à medida que o seu estabelecimento cresce.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <article className="bg-white border border-[#DDE4E0] rounded-2xl overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="aspect-[4/3] w-full bg-[#E7ECEA] overflow-hidden">
                    <img
                      src={featureTableQrImg}
                      alt="Cartão de mesa com QR Code FlowMenu ao lado de pratos e bebida"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-6 sm:p-7 space-y-4">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#16A34A]">
                      <QrCode className="w-4 h-4" />                      <span>Para Clientes</span>
                    </div>
                    <h3 className="text-xl font-extrabold text-[#0F1F18]">
                      Uma conta para vários restaurantes — ou pedido rápido sem registo
                    </h3>
                    <ul className="space-y-2.5 text-sm text-[#475850]">
                      <li className="flex items-start gap-2.5">
                        <QrCode className="w-4 h-4 text-[#0B3B2B] shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-[#0F1F18]">Leia ou carregue o QR Code:</strong> use a câmara ou uma fotografia da galeria em qualquer estabelecimento.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <Bell className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-[#0F1F18]">Com conta FlowMenu:</strong> receba alertas quando o pedido é confirmado, está a ser preparado ou fica pronto.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <ShoppingBag className="w-4 h-4 text-[#0B3B2B] shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-[#0F1F18]">Sem conta obrigatória:</strong> peça em segundos directamente para o WhatsApp do restaurante.
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>

                <div className="px-6 sm:px-7 pb-6 flex flex-wrap gap-2.5">
                  <Link
                    to="/explorar"
                    className="px-4 py-2.5 text-xs font-bold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-xl transition-colors"
                  >
                    Explorar Cardápios
                  </Link>
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="px-4 py-2.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-xl cursor-pointer transition-colors"
                  >
                    Ler QR Code Agora
                  </button>
                  <Link
                    to="/entrar?modo=registar&tipo=cliente"
                    className="px-4 py-2.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-xl transition-colors"
                  >
                    Criar Conta de Cliente
                  </Link>
                </div>
              </article>

              <article className="bg-white border border-[#DDE4E0] rounded-2xl overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="aspect-[4/3] w-full bg-[#E7ECEA] overflow-hidden">
                    <img
                      src={featureKitchenTabletImg}
                      alt="Gestora de restaurante angolano a acompanhar pedidos digitais num tablet"
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-6 sm:p-7 space-y-4">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B3B2B]">
                      <Store className="w-4 h-4" />
                      <span>Para Restaurantes, Pastelarias e Cantinas</span>
                    </div>
                    <h3 className="text-xl font-extrabold text-[#0F1F18]">
                      Cardápio próprio, divulgação local e gestão simples da equipa
                    </h3>
                    <ul className="space-y-2.5 text-sm text-[#475850]">
                      <li className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-[#0F1F18]">Autogestão ou Chave-na-Mão:</strong> configure sozinho no painel ou deixe a equipa FlowBusiness preparar tudo por si.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-[#0F1F18]">Divulgação automática:</strong> apareça por bairro, cidade e GPS com taxa de entrega e tempo de preparação.
                        </span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <Check className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                        <span>
                          <strong className="text-[#0F1F18]">Controlo em tempo real:</strong> pause pedidos nas horas de ponta, marque pratos esgotados e imprima QR Codes de mesa.
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>

                <div className="px-6 sm:px-7 pb-6 flex flex-wrap gap-2.5">
                  <Link
                    to="/entrar?modo=registar"
                    className="px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors"
                  >
                    Registar Restaurante
                  </Link>
                  <Link
                    to="/entrar"
                    className="px-4 py-2.5 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-xl transition-colors"
                  >
                    Aceder ao Painel
                  </Link>
                </div>
              </article>
            </div>
          </section>
        </div>

        <ConversionExperience />

        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-20">
          <section
            id="planos"
            aria-labelledby="heading-plans"
            className="scroll-mt-24 space-y-8"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#16A34A]">
                  Planos Comerciais em Angola
                </p>
                <h2
                  id="heading-plans"
                  className="text-2xl sm:text-3xl font-extrabold text-[#0F1F18] tracking-tight"
                >
                  Escolha o plano certo para o seu estabelecimento
                </h2>
              </div>
              <p className="text-sm text-[#475850] max-w-md">
                Experimente o Pro durante {FREE_TRIAL_DAYS} dias. Depois, escolha entre autogestão ou configuração assistida pela FlowBusiness.
              </p>
            </div>

            {/* Dual Onboarding Comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white border border-[#BBF7D0] rounded-2xl p-6 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-[#0B3B2B]">
                    Autogestão — Comece Hoje
                  </p>
                  <span className="font-mono text-xs font-bold text-[#15803D]">
                    0 Kz implantação · {FREE_TRIAL_DAYS} dias grátis (Pro)
                  </span>
                </div>
                <p className="text-xs text-[#475850] leading-relaxed">
                  Novos estabelecimentos começam com {FREE_TRIAL_DAYS} dias grátis no plano Pro: fotos, promoções, QR Codes por mesa e pedidos no WhatsApp sem custo inicial.
                </p>
              </div>

              <div className="bg-white border border-[#DDE4E0] rounded-2xl p-6 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-extrabold text-[#0F1F18]">
                    Chave-na-Mão FlowBusiness
                  </p>
                  <span className="font-mono text-xs font-bold text-[#0B3B2B]">
                    15 000 – 50 000 Kz única vez
                  </span>
                </div>
                <p className="text-xs text-[#475850] leading-relaxed">
                  Prefere não configurar nada? A nossa equipa cadastra todo o seu cardápio, personaliza as cores da marca, ajusta a localização GPS e entrega o painel pronto.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
              {COMMERCIAL_PLANS.map((plan) => {
                const isFeatured = plan.id === 'PRO';
                return (
                  <article
                    key={plan.id}
                    className={`rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6 transition-shadow ${
                      isFeatured
                        ? 'bg-[#0B3B2B] text-white border border-[#0B3B2B] shadow-lg'
                        : 'bg-white text-[#0F1F18] border border-[#DDE4E0]'
                    }`}
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xl font-extrabold">Plano {plan.name}</h3>
                        {isFeatured && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#4ADE80]">
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Mais Procurado</span>
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-sm leading-relaxed ${
                          isFeatured ? 'text-[#D1E3DC]' : 'text-[#556960]'
                        }`}
                      >
                        {plan.audience}
                      </p>

                      <div
                        className={`pt-4 border-t space-y-1 ${
                          isFeatured ? 'border-[#195440]' : 'border-[#E9EEEC]'
                        }`}
                      >
                        <p className="text-3xl font-extrabold tracking-tight tabular-nums">
                          {formatKz(plan.monthlyFeeKz)}
                          <span
                            className={`text-xs font-medium ml-1.5 ${
                              isFeatured ? 'text-[#A9CEC0]' : 'text-[#556960]'                            }`}
                          >
                            / mês
                          </span>
                        </p>
                        <p
                          className={`text-xs tabular-nums ${
                            isFeatured ? 'text-[#A9CEC0]' : 'text-[#556960]'
                          }`}
                        >
                          0 Kz em autogestão ({FREE_TRIAL_DAYS}d grátis) · {formatKz(plan.setupFeeKz)} chave-na-mão
                        </p>
                      </div>

                      <ul className="space-y-2.5 text-sm pt-2">
                        {plan.features.map((feat) => (
                          <li key={feat} className="flex items-start gap-2.5">
                            <Check
                              className={`w-4 h-4 shrink-0 mt-0.5 ${
                                isFeatured ? 'text-[#4ADE80]' : 'text-[#16A34A]'
                              }`}
                            />
                            <span className={isFeatured ? 'text-[#EFF5F2]' : 'text-[#2A3B33]'}>
                              {feat}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <Link
                      to="/entrar?modo=registar"
                      className={`w-full py-3 px-4 rounded-xl text-sm font-bold text-center transition-colors ${
                        isFeatured
                          ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                          : 'bg-[#F4F6F5] hover:bg-[#E7ECEA] text-[#0B3B2B] border border-[#DDE4E0]'
                      }`}
                    >
                      Criar conta e escolher plano
                    </Link>
                  </article>
                );
              })}
            </div>

            {/* Multi-month discount cycles */}
            <div className="bg-white border border-[#DDE4E0] rounded-2xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              {BILLING_CYCLES.map((cycle) => (
                <div key={cycle.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0F1F18]">{cycle.shortLabel}</span>
                    {cycle.badgeText && (
                      <span className="font-mono font-bold text-[#15803D]">
                        {cycle.badgeText}
                      </span>
                    )}
                  </div>
                  <p className="text-[#556960]">{cycle.label}</p>
                </div>
              ))}
            </div>

            <p className="text-xs text-[#556960] text-center">
              Activação e renovação por Transferência Bancária ou Multicaixa Express com envio directo de comprovativo no painel.
            </p>
          </section>

          <section className="bg-[#0B3B2B] text-white rounded-2xl p-8 sm:p-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#4ADE80]">
                FlowMenu por FlowBusiness
              </p>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                Coloque o cardápio do seu estabelecimento online.
              </h2>
              <p className="text-sm text-[#D1E3DC]">
                Crie a sua conta, experimente o plano Pro durante {FREE_TRIAL_DAYS} dias e veja como o FlowMenu se adapta à sua operação.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                to="/entrar?modo=registar"
                className="px-5 py-3 text-sm font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors whitespace-nowrap"
              >
                Começar teste grátis
              </Link>
              <a
                href="https://wa.me/244962735965?text=Ol%C3%A1%21%20Quero%20uma%20demonstra%C3%A7%C3%A3o%20do%20FlowMenu%20e%20informa%C3%A7%C3%B5es%20sobre%20a%20configura%C3%A7%C3%A3o%20assistida."
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 text-sm font-bold text-white border border-[#4ADE80] hover:bg-[#104E3A] rounded-xl transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                Falar com a FlowBusiness
              </a>
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="px-5 py-3 text-sm font-bold text-[#0B3B2B] bg-white hover:bg-[#EFF3F1] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                Ler QR Code
              </button>
            </div>
          </section>
        </div>
      </main>

      <footer className="bg-white border-t border-[#DDE4E0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#556960]">
          <div className="flex items-center gap-2">
            <span className="font-bold text-[#0B3B2B] text-sm">FlowMenu</span>
            <span aria-hidden="true">·</span>
            <span>Um produto FlowBusiness para restauração em Angola</span>
          </div>
          <nav aria-label="Links do rodapé" className="flex flex-wrap items-center gap-5 font-medium">
            <Link to="/explorar" className="hover:text-[#0B3B2B]">
              Explorar Cardápios
            </Link>
            <Link to="/#como-funciona" className="hover:text-[#0B3B2B]">
              Como Funciona
            </Link>
            <Link to="/#diagnostico" className="hover:text-[#0B3B2B]">
              Diagnóstico
            </Link>
            <Link to="/#planos" className="hover:text-[#0B3B2B]">
              Planos
            </Link>
            <Link to="/entrar" className="text-[#0B3B2B] font-semibold hover:underline">
              Entrar
            </Link>
          </nav>
        </div>
      </footer>

      <LazyQrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </div>
  );
}