import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Menu, QrCode, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { LazyQrScannerModal } from './LazyQrScannerModal.tsx';

const NAV_LINKS = [
  { href: '#cardapios', label: 'Cardápios' },
  { href: '#como-funciona', label: 'Como Funciona' },
  { href: '#planos', label: 'Planos' },
] as const;

export function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const { isAuthenticated, user, unreadNotificationsCount } = useAuth();

  const isRestaurantOrAdmin = Boolean(
    user && (user.globalRole === 'SUPER_ADMIN' || user.memberships.length > 0),
  );
  const ctaLabel = !isAuthenticated
    ? 'Começar grátis'
    : isRestaurantOrAdmin
      ? 'Abrir Painel'
      : 'Os Meus Pedidos';
  const ctaPath = !isAuthenticated
    ? '/entrar?modo=registar'
    : isRestaurantOrAdmin
      ? '/painel'
      : '/meus-pedidos';
  const alertsPath = isRestaurantOrAdmin ? '/painel?secao=orders' : '/meus-pedidos';

  return (
    <>
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#DDE4E0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <a
            href="#topo"
            className="text-lg font-bold tracking-tight text-[#0B3B2B] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#16A34A] rounded"
          >
            FlowMenu
          </a>

          <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-6">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-sm font-medium text-[#475850] hover:text-[#0B3B2B] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#16A34A] rounded"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>Ler QR Code</span>
            </button>

            {isAuthenticated && (
              <Link
                to={alertsPath}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>Alertas</span>
                {unreadNotificationsCount > 0 && (
                  <span className="font-mono font-bold tabular-nums text-[#16A34A]">
                    ({unreadNotificationsCount})
                  </span>
                )}
              </Link>
            )}

            <Link
              to={ctaPath}
              className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A34A]"
            >
              {ctaLabel}
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Fechar menu de navegação' : 'Abrir menu de navegação'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg text-[#0B3B2B] hover:bg-[#F4F6F5] transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[#DDE4E0] bg-white px-4 py-4 space-y-2">
            <nav aria-label="Navegação móvel" className="flex flex-col gap-1">
              {NAV_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="px-3 py-2.5 text-sm font-medium text-[#2A3B33] hover:bg-[#F4F6F5] rounded-lg transition-colors"
                >
                  {item.label}
                </a>
              ))}
            </nav>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setQrOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B3B2B] bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-[#16A34A]" />
              <span>Ler / Carregar QR Code</span>
            </button>
            {isAuthenticated && (
              <Link
                to={alertsPath}
                onClick={() => setMobileMenuOpen(false)}
                className="block w-full text-center px-4 py-2.5 text-sm font-semibold text-[#0B3B2B] bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg"
              >
                {isRestaurantOrAdmin ? 'Painel e Alertas' : 'Os Meus Pedidos'} ({unreadNotificationsCount} alertas)
              </Link>
            )}
            <Link
              to={ctaPath}
              onClick={() => setMobileMenuOpen(false)}
              className="block w-full text-center px-4 py-2.5 text-sm font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg transition-colors"
            >
              {ctaLabel}
            </Link>
          </div>
        )}
      </header>

      <LazyQrScannerModal open={qrOpen} onClose={() => setQrOpen(false)} />
    </>
  );
}
