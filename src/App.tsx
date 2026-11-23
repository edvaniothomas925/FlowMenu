import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { OrderAlertBanner } from './components/OrderAlertBanner.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { CustomerOrdersPage } from './pages/CustomerOrdersPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { PublicMenuPage } from './pages/PublicMenuPage.tsx';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/entrar" element={<AuthPage />} />
          <Route path="/registar" element={<Navigate to="/entrar?modo=registar" replace />} />
          <Route path="/painel" element={<DashboardPage />} />
          <Route path="/meus-pedidos" element={<CustomerOrdersPage />} />
          <Route path="/menu/:slug" element={<PublicMenuPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <OrderAlertBanner />
        <OfflineIndicator />
      </BrowserRouter>
    </AuthProvider>
  );
}
