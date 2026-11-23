import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Grid, Printer } from 'lucide-react';
import QRCode from 'qrcode';
import { Link } from 'react-router-dom';
import type { PlanTierId } from '../../shared/health.ts';
import type { PlanEntitlements } from '../../shared/planFeatures.ts';
import type { RestaurantSummary } from '../../types/auth.ts';
import type { MenuRecord } from '../../types/menu.ts';
import { PlanUpgradeNotice } from './PlanUpgradeNotice.tsx';

interface QrCodePanelProps {
  restaurant: RestaurantSummary;
  menu: MenuRecord | null;
  entitlements: PlanEntitlements;
  onNavigateOverview: () => void;
  onRequestUpgrade: (targetPlan: PlanTierId) => void;
}

interface TableSheetCard {
  tableNumber: number;
  label: string;
  url: string;
  dataUrl: string;
}

export function QrCodePanel({
  restaurant,
  menu,
  entitlements,
  onNavigateOverview,
  onRequestUpgrade,
}: QrCodePanelProps) {
  const [tableInput, setTableInput] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const [sheetCountInput, setSheetCountInput] = useState('6');
  const [sheetCards, setSheetCards] = useState<TableSheetCard[]>([]);
  const [generatingSheet, setGeneratingSheet] = useState(false);

  const cleanTable = entitlements.tableQrIndividual ? tableInput.trim().slice(0, 30) : '';
  const publicPath = cleanTable
    ? `/menu/${restaurant.slug}?mesa=${encodeURIComponent(cleanTable)}`
    : `/menu/${restaurant.slug}`;
  const publicUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${publicPath}` : publicPath;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(publicUrl, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0B3B2B',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [publicUrl]);

  async function handleCopyLink(): Promise<void> {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  async function handleGenerateTableSheet(): Promise<void> {
    const parsedCount = Math.max(1, Math.min(24, Number.parseInt(sheetCountInput, 10) || 6));
    setGeneratingSheet(true);
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const cards: TableSheetCard[] = await Promise.all(
        Array.from({ length: parsedCount }, async (_, idx) => {
          const tableNumber = idx + 1;
          const label = String(tableNumber).padStart(2, '0');
          const url = `${origin}/menu/${restaurant.slug}?mesa=${encodeURIComponent(label)}`;
          const dataUrl = await QRCode.toDataURL(url, {
            width: 320,
            margin: 1,
            errorCorrectionLevel: 'M',
            color: { dark: '#0B3B2B', light: '#FFFFFF' },
          });
          return { tableNumber, label, url, dataUrl };
        }),
      );
      setSheetCards(cards);
    } finally {
      setGeneratingSheet(false);
    }
  }

  const downloadFilename = cleanTable
    ? `qrcode-${restaurant.slug}-mesa-${cleanTable.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`
    : `qrcode-${restaurant.slug}.png`;

  return (
    <section className="space-y-6">
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#0F1F18]">QR Code Inteligente por Mesa</h2>
          <p className="text-xs text-[#556960]">
            Identifique cada mesa para que os pedidos cheguem com o número da mesa e botão de chamar empregado.
          </p>
        </div>

        <Link
          to={publicPath}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg whitespace-nowrap shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Abrir Cardápio</span>
        </Link>
      </div>

      {menu && !menu.isPublished && (
        <div className="print:hidden bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[#92400E]">
          <span>
            O cardápio encontra-se actualmente <strong>Oculto</strong>. Publique-o na Visão Geral para que os clientes possam aceder ao ler o QR Code.
          </span>
          <button
            type="button"
            onClick={onNavigateOverview}
            className="px-3.5 py-1.5 text-xs font-semibold bg-white border border-[#F59E0B] text-[#92400E] rounded-lg whitespace-nowrap cursor-pointer"
          >
            Ir para Visão Geral
          </button>
        </div>
      )}

      {sheetCards.length === 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-[#DDE4E0] rounded-xl p-6 text-center space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#16A34A]">
                {cleanTable ? `Cardápio · Mesa ${cleanTable}` : 'Cardápio Digital'}
              </p>
              <h3 className="text-lg font-bold text-[#0F1F18]">{restaurant.name}</h3>
            </div>

            <div className="mx-auto w-56 h-56 rounded-xl border border-[#DDE4E0] bg-white p-3 flex items-center justify-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code do cardápio de ${restaurant.name}`}
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="text-xs text-[#556960]">A gerar QR Code...</span>
              )}
            </div>

            <p className="text-xs text-[#475850]">
              Aponte a câmara do telemóvel para ver os pratos, chamar o empregado ou pedir a conta.
            </p>
            <p className="text-[11px] font-mono text-[#556960] break-all">{publicUrl}</p>
          </div>

          <div className="print:hidden lg:col-span-7 bg-white border border-[#DDE4E0] rounded-xl p-6 space-y-5">
            {entitlements.tableQrIndividual ? (
              <div className="space-y-1.5">
                <label htmlFor="qr-table-input" className="block text-xs font-semibold text-[#2A3B33]">
                  Número ou zona da mesa (opcional · ex.: 04, Esplanada 2)
                </label>
                <input
                  id="qr-table-input"
                  type="text"
                  maxLength={30}
                  value={tableInput}
                  onChange={(e) => setTableInput(e.target.value)}
                  placeholder="Deixe vazio para QR Code geral do balcão/redes"
                  className="w-full px-3.5 py-2 text-sm border border-[#DDE4E0] rounded-lg focus:outline-2 focus:outline-[#16A34A]"
                />
              </div>
            ) : (
              <PlanUpgradeNotice
                compact
                feature="tableQrIndividual"
                currentPlan={entitlements.plan}
                onUpgrade={onRequestUpgrade}
              />
            )}

            <div className="space-y-1.5">
              <label htmlFor="public-menu-url" className="block text-xs font-semibold text-[#2A3B33]">
                Endereço público gerado
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="public-menu-url"
                  type="text"
                  readOnly
                  value={publicUrl}
                  className="flex-1 px-3.5 py-2 text-xs font-mono bg-[#F4F6F5] border border-[#DDE4E0] rounded-lg text-[#0F1F18]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      <span className="text-[#16A34A]">Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copiar Ligação</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-[#E9EEEC] flex flex-wrap gap-3">
              {qrDataUrl && (
                <a
                  href={qrDataUrl}
                  download={downloadFilename}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Descarregar PNG</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0B3B2B] bg-[#F4F6F5] hover:bg-[#E7ECEA] border border-[#DDE4E0] rounded-lg transition-colors cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Cartão</span>
              </button>
            </div>

            {entitlements.tableQrBatch ? (
              <div className="pt-4 border-t border-[#E9EEEC] space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-[#0F1F18] flex items-center gap-1.5">
                    <Grid className="w-4 h-4 text-[#16A34A]" />
                    <span>Gerar Folha de Mesas em Lote (Impressão)</span>
                  </h3>
                  <p className="text-xs text-[#556960]">
                    Crie de uma só vez os QR Codes numerados (Mesa 01 até N) prontos a imprimir e recortar.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label htmlFor="sheet-count" className="text-xs font-semibold text-[#2A3B33]">
                    Quantidade de mesas:
                  </label>
                  <input
                    id="sheet-count"
                    type="number"
                    min={1}
                    max={24}
                    value={sheetCountInput}
                    onChange={(e) => setSheetCountInput(e.target.value)}
                    className="w-20 px-3 py-1.5 text-sm font-mono border border-[#DDE4E0] rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={generatingSheet}
                    onClick={() => void handleGenerateTableSheet()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B3B2B] hover:bg-[#104E3A] rounded-lg cursor-pointer disabled:opacity-60"
                  >
                    <Grid className="w-3.5 h-3.5" />
                    <span>{generatingSheet ? 'A gerar...' : 'Gerar Folha de Mesas'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-4 border-t border-[#E9EEEC]">
                <PlanUpgradeNotice
                  compact
                  feature="tableQrBatch"
                  currentPlan={entitlements.plan}
                  onUpgrade={onRequestUpgrade}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {sheetCards.length > 0 && (
        <div className="space-y-4">
          <div className="print:hidden bg-white border border-[#DDE4E0] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F1F18]">
                Folha pronta com {sheetCards.length} mesas numeradas
              </h3>
              <p className="text-xs text-[#556960]">
                Clique em Imprimir para gerar o PDF ou enviar directamente para a impressora.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSheetCards([])}
                className="px-3.5 py-2 text-xs font-semibold text-[#2A3B33] bg-[#F4F6F5] hover:bg-[#E7ECEA] rounded-lg cursor-pointer"
              >
                Voltar ao QR Individual
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-[#16A34A] hover:bg-[#15803D] rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Folha ({sheetCards.length} Mesas)</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 print:grid-cols-3">
            {sheetCards.map((card) => (
              <div
                key={card.tableNumber}
                className="bg-white border border-[#DDE4E0] rounded-xl p-4 text-center space-y-2 break-inside-avoid"
              >
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#16A34A]">
                  {restaurant.name}
                </p>
                <p className="text-base font-extrabold text-[#0F1F18]">Mesa {card.label}</p>
                <div className="mx-auto w-36 h-36 bg-white p-1.5 border border-[#E9EEEC] rounded-lg">
                  <img
                    src={card.dataUrl}
                    alt={`QR Code Mesa ${card.label}`}
                    className="w-full h-full object-contain"
                  />
                </div>
                <p className="text-[11px] text-[#475850]">
                  Peça, chame o empregado ou peça a conta pelo telemóvel
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
