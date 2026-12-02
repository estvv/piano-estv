import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { AuthProvider, useAuth } from './app/auth';
import { GuestImport } from './app/GuestImport';
import { Layout } from './app/Layout';
import { PianoMenu } from './app/PianoMenu';
import { AccountPage } from './pages/AccountPage';
import { AdminPage } from './pages/AdminPage';
import { LoginPage } from './pages/LoginPage';
import { SettingsPage } from './pages/SettingsPage';
import { PianoPage } from './piano/Practice';

// The piano is open to guests (their pieces stay in their browser); the
// account pages need a session.
function Private({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return null;
  if (!user) return <Navigate to="/connexion" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

// Once it is known whether pieces come from the account or this browser.
function Ready({ children }: { children: React.ReactNode }) {
  const { loading } = useAuth();
  return loading ? null : <>{children}</>;
}

function Piano() {
  return (
    <div className="fixed inset-0 bg-page">
      <PianoMenu />
      <PianoPage />
      <GuestImport />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="connexion" element={<LoginPage />} />
          <Route index element={<Ready><Piano /></Ready>} />
          <Route element={<Ready><Layout /></Ready>}>
            <Route path="reglages" element={<SettingsPage />} />
            <Route path="compte" element={<Private><AccountPage /></Private>} />
            <Route path="admin" element={<Private><AdminPage /></Private>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
