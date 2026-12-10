import React, { useCallback } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SalesProvider } from './context/SalesContext';
import { AuthPage } from './components/auth/AuthPage';
import { PendingApprovalPage } from './components/auth/PendingApprovalPage';
import { ResetPasswordPage } from './components/auth/ResetPasswordPage';
import { hasApprovedAccess } from './types';
import { R9Dashboard } from './components/dashboard/R9Dashboard';
import { useIdleTimeout } from './hooks/useIdleTimeout';
import { useLimites } from './hooks/useLimites';
import { LocalSyncEngine } from './lib/localCache';

const MainLayout: React.FC = () => {
  const { currentUser, loading, signOut, isPasswordRecovery } = useAuth();

  // Limites do site (Configurações → Limites e Alertas); lidos do banco depois do login.
  const limites = useLimites(Boolean(currentUser));

  // Callback de encerramento por inatividade (padrão 3 horas)
  const handleIdleLogout = useCallback(async () => {
    try {
      // 1. Limpeza de estado local
      localStorage.setItem('r9_session_expired_idle', 'true');
      localStorage.removeItem('r9_last_user_activity');
      LocalSyncEngine.setCurrentUser(null);

      // Encerramento oficial no Supabase Auth
      await signOut();
    } catch (error) {
      console.error('❌ [Idle Timeout] Erro ao deslogar por inatividade:', error);
    } finally {
      // 3. Forçar redirecionamento limpo estritamente para a raiz do aplicativo (/)
      window.location.href = '/';
    }
  }, [signOut]);

  // Bloqueio por inatividade ativo durante toda a sessão autenticada do usuário
  useIdleTimeout({
    enabled: Boolean(currentUser),
    timeoutMs: limites.logoutHoras * 60 * 60 * 1000,
    onIdle: handleIdleLogout,
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9FA] flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 rounded-2xl bg-[#00478f] text-white flex items-center justify-center font-black text-lg shadow-md animate-pulse">
          R9
        </div>
        <p className="text-xs font-semibold text-gray-500 mt-3 font-['Space_Grotesk']">
          Carregando ambiente R9 Hub...
        </p>
      </div>
    );
  }

  // Veio pelo link do e-mail de "Esqueci minha senha"
  if (isPasswordRecovery) {
    return <ResetPasswordPage />;
  }

  // Se não autenticado, exibe a tela de login/cadastro
  if (!currentUser) {
    return <AuthPage />;
  }

  // Logado, mas ainda não autorizado por um admin (os dados também ficam bloqueados no banco)
  if (!hasApprovedAccess(currentUser)) {
    return <PendingApprovalPage />;
  }

  // Exibe a tela principal do sistema R9
  return <R9Dashboard />;
};

export default function App() {
  return (
    <AuthProvider>
      <SalesProvider>
        <MainLayout />
      </SalesProvider>
    </AuthProvider>
  );
}
