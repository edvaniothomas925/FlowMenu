import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OrderAlertBanner } from './components/OrderAlertBanner.tsx';
import { AuthProvider } from './context/AuthContext.tsx';

const HomePage = lazy(() =>
  import('./pages/HomePage.tsx').then((m) => ({ default: m.HomePage })),
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage.tsx').then((m) => ({ default: m.AuthPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })),
);
const CustomerOrdersPage = lazy(() =>
  import('./pages/CustomerOrdersPage.tsx').then((m) => ({ default: m.CustomerOrdersPage })),
);
const PublicMenuPage = lazy(() =>
  import('./pages/PublicMenuPage.tsx').then((m) => ({ default: m.PublicMenuPage })),
);

function RouteLoadingFallback() {
  return (
    <div className="min-h-screen bg-[#F4F6F5] flex items-center justify-center p-6">
      <div className="bg-white border border-[#DDE4E0] rounded-xl px-6 py-4 text-sm font-medium text-[#556960]">
        A carregar FlowMenu...
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<RouteLoadingFallback />}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/entrar" element={<AuthPage />} />
            <Route path="/registar" element={<Navigate to="/entrar?modo=registar" replace />} />
            <Route path="/painel" element={<DashboardPage />} />
            <Route path="/meus-pedidos" element={<CustomerOrdersPage />} />
            <Route path="/menu/:slug" element={<PublicMenuPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <OrderAlertBanner />
        <OfflineIndicator />
      </BrowserRouter>
    </AuthProvider>
  );
}

