import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Compass, QrCode } from 'lucide-react';
import { Navbar } from '../components/Navbar.tsx';
import { PublicCatalogSection } from '../components/PublicCatalogSection.tsx';
import { LazyQrScannerModal } from '../components/LazyQrScannerModal.tsx';

export function ExplorePage() {
  const [qrOpen, setQrOpen] = useState(false);

  return (
    <div id="topo" className="min-h-screen flex flex-col bg-[#F4F6F5] text-[#0F1F18]">
      <Navbar />

      <section className="bg-[#0B3B2B] text-white border-b border-[#07291E]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A9CEC0] hover:text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white rounded"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar à página inicial</span>
            </Link>

            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#A9CEC0]">
              <Compass className="w-3.5 h-3.5 text-[#4ADE80]" />
              <span>Descoberta e Proximidade · Angola</span>
            </span>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight leading-[1.12] [text-wrap:balance]">
                Explorar Cardápios em Angola
              </h1>
              <p className="text-sm sm:text-base text-[#D1E3DC] leading-relaxed">
                Encontre restaurantes, pastelarias, cafés ou takeaway perto de si por GPS, cidade ou bairro e peça directamente — com alertas na sua conta ou de forma rápida sem registo.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-xl transition-colors whitespace-nowrap cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span>Ler / Carregar QR Code</span>
              </button>
              <Link
                to="/entrar?modo=registar"
                className="inline-flex items-center justify-center px-4 py-2.5 text-xs font-semibold text-white bg-[#104E3A] hover:bg-[#145A40] border border-[#2D6E56] rounded-xl transition-colors whitespace-nowrap"
              >
                Divulgar o meu restaurante
              </Link>
            </div>
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <PublicCatalogSection onOpenQrScanner={() => setQrOpen(true)} hideHeading />
      </main>

      <footer className="bg-white border-t border-[#DDE4E0]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#556960]">
          <div className="flex items-center gap-2">
            <Link to="/" className="font-bold text-[#0B3B2B] text-sm hover:underline">
              FlowMenu
            </Link>
            <span aria-hidden="true">·</span>
            <span>Directório público de cardápios digitais em Angola</span>
          </div>
          <nav aria-label="Links do rodapé" className="flex flex-wrap items-center gap-5 font-medium">
            <Link to="/" className="hover:text-[#0B3B2B]">
              Página Inicial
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
