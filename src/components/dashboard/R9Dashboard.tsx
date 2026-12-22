import type { PlannerSection as SecaoDoPlanejamento } from '../../planner/components/planner/shared';
import React, { Suspense, lazy, useState, useEffect, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useSales } from '../../context/SalesContext';
import { ChevronLeft, Shield, User, LogOut, PanelLeft, Plus, TrendingUp, Users, Tag, BarChart3, FileSpreadsheet, CalendarCheck, Trophy, Target, ClipboardList, ChevronDown, CalendarDays, CheckSquare, MessageSquareText, Scale, ListChecks, Wrench, Sparkles, Presentation, FolderArchive, FileChartColumn, Calculator, CalendarRange, GraduationCap, Flag, Gauge, Settings, CalendarClock, PhoneCall, Upload, UserX } from 'lucide-react';
import { HomeDashboard } from './HomeDashboard';
import { getTodayBrDate, getSaleDateBr } from '../../lib/salesMapper';
import { ErrorBoundary } from '../common/ErrorBoundary';

// Telas carregadas só quando abertas: o primeiro acesso ao site fica mais leve
// (Excel, Planejamento e Comparador não entram no carregamento inicial).
const UsersProfilesTable = lazy(() => import('../admin/UsersProfilesTable').then(m => ({ default: m.UsersProfilesTable })));
const PerformancePage = lazy(() => import('../performance/PerformancePage').then(m => ({ default: m.PerformancePage })));
const GoalManagementPage = lazy(() => import('../admin/GoalManagementPage').then(m => ({ default: m.GoalManagementPage })));
const GoalImportPage = lazy(() => import('../admin/GoalImportPage').then(m => ({ default: m.GoalImportPage })));
const CoordenacaoCursosPage = lazy(() => import('../admin/CoordenacaoCursosPage').then(m => ({ default: m.CoordenacaoCursosPage })));
const ConfigBasesPage = lazy(() => import('../base/ConfigBasesPage').then(m => ({ default: m.ConfigBasesPage })));
const LimitesPage = lazy(() => import('../admin/LimitesPage').then(m => ({ default: m.LimitesPage })));
const PrioridadesTarefasPage = lazy(() => import('../admin/PrioridadesTarefasPage').then(m => ({ default: m.PrioridadesTarefasPage })));
const AcademicPeriodsPage = lazy(() => import('../admin/AcademicPeriodsPage').then(m => ({ default: m.AcademicPeriodsPage })));
const MessageRepository = lazy(() => import('../messages/MessageRepository').then(m => ({ default: m.MessageRepository })));
const LiveTeamLeaderboard = lazy(() => import('../ranking/LiveTeamLeaderboard').then(m => ({ default: m.LiveTeamLeaderboard })));
const SalesSpreadsheetTable = lazy(() => import('../sales/SalesSpreadsheetTable').then(m => ({ default: m.SalesSpreadsheetTable })));
const PaymentPromisesPage = lazy(() => import('../sales/PaymentPromisesPage').then(m => ({ default: m.PaymentPromisesPage })));
const DailyClosingView = lazy(() => import('../sales/DailyClosingView').then(m => ({ default: m.DailyClosingView })));
const Planner = lazy(() => import('../../planner/components/Planner'));
const PriceComparatorPage = lazy(() => import('../prices/PriceComparatorPage').then(m => ({ default: m.PriceComparatorPage })));
const RelatorioSemanalPage = lazy(() => import('../tools/relatorioSemanal/RelatorioSemanalPage').then(m => ({ default: m.RelatorioSemanalPage })));
const BomDiaGeneratorPage = lazy(() => import('../tools/BomDiaGeneratorPage').then(m => ({ default: m.BomDiaGeneratorPage })));
const DesempenhoCursosPage = lazy(() => import('../tools/coordenacao/DesempenhoCursosPage').then(m => ({ default: m.DesempenhoCursosPage })));
const NewSaleModal = lazy(() => import('../sales/NewSaleModal').then(m => ({ default: m.NewSaleModal })));
const CoursePriceLookupPage = lazy(() => import('../prices/consulta/CoursePriceLookupPage').then(m => ({ default: m.CoursePriceLookupPage })));
const BaseDoDiaPage = lazy(() => import('../base/BaseDoDiaPage').then(m => ({ default: m.BaseDoDiaPage })));
const DesistenciasPage = lazy(() => import('../base/DesistenciasPage').then(m => ({ default: m.DesistenciasPage })));
const AtualizarBasePage = lazy(() => import('../base/AtualizarBasePage').then(m => ({ default: m.AtualizarBasePage })));
const PlanilhasPorCursoPage = lazy(() => import('../tools/coordenacao/PlanilhasPorCursoPage').then(m => ({ default: m.PlanilhasPorCursoPage })));

const TabLoading = () => (
  <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-400">
    <span className="w-4 h-4 rounded-full border-2 border-slate-300 border-t-[#0052cc] animate-spin" />
    Carregando...
  </div>
);

/** Abas do painel (o que aparece na área principal). */
type DashboardTab =
  | 'home'
  | 'canvas'
  | 'fechamento_diario'
  | 'promessas_pagamento'
  | 'base'
  | 'base_desistencias'
  | 'base_atualizar'
  | 'resumo'
  | 'rank_semanal'
  | 'planner'
  | 'planner_summary'
  | 'comparador_precos'
  | 'ferramentas_consulta_precos'
  | 'mensagens'
  | 'ferramentas_bom_dia'
  | 'ferramentas_relatorio_semanal'
  | 'ferramentas_coord_desempenho'
  | 'ferramentas_coord_planilhas'
  | 'equipe'
  | 'metas'
  | 'metas_importacao'
  | 'periodos'
  | 'coordenacao_cursos'
  | 'prioridades_tarefas'
  | 'bases_config'
  | 'limites';

/** Seções do Planejamento que têm endereço próprio (o Balanço é a aba planner_summary). */
type PlannerSection = Exclude<SecaoDoPlanejamento, 'summary'>;

const readDashboardRoute = (pathname = window.location.pathname): { tab: DashboardTab; plannerSection: PlannerSection } => {
  const normalizedPath = pathname.replace(/\/+$/, '') || '/';
  const routes: Record<string, { tab: DashboardTab; plannerSection: PlannerSection }> = {
    '/': { tab: 'home', plannerSection: 'calendar' },
    '/vendas': { tab: 'canvas', plannerSection: 'calendar' },
    '/vendas/fechamento-diario': { tab: 'fechamento_diario', plannerSection: 'calendar' },
    '/vendas/promessas-pagamento': { tab: 'promessas_pagamento', plannerSection: 'calendar' },
    '/base': { tab: 'base', plannerSection: 'calendar' },
    '/base/desistencias': { tab: 'base_desistencias', plannerSection: 'calendar' },
    '/base/atualizar': { tab: 'base_atualizar', plannerSection: 'calendar' },
    '/rotina/calendario': { tab: 'planner', plannerSection: 'calendar' },
    '/rotina/fila': { tab: 'planner', plannerSection: 'queue' },
    '/rotina/minhas-tarefas': { tab: 'planner', plannerSection: 'my_tasks' },
    '/rotina/semana': { tab: 'planner', plannerSection: 'tasks' },
    '/rotina/balanco': { tab: 'planner_summary', plannerSection: 'calendar' },
    '/resultados/desempenho': { tab: 'resumo', plannerSection: 'calendar' },
    '/resultados/ranking': { tab: 'rank_semanal', plannerSection: 'calendar' },
    '/ferramentas/comparador-precos': { tab: 'comparador_precos', plannerSection: 'calendar' },
    '/ferramentas/consulta-precos': { tab: 'ferramentas_consulta_precos', plannerSection: 'calendar' },
    '/ferramentas/mensagens': { tab: 'mensagens', plannerSection: 'calendar' },
    '/ferramentas/bom-dia': { tab: 'ferramentas_bom_dia', plannerSection: 'calendar' },
    '/ferramentas/relatorio-semanal': { tab: 'ferramentas_relatorio_semanal', plannerSection: 'calendar' },
    '/ferramentas/coordenacao/desempenho': { tab: 'ferramentas_coord_desempenho', plannerSection: 'calendar' },
    '/ferramentas/coordenacao/planilhas': { tab: 'ferramentas_coord_planilhas', plannerSection: 'calendar' },
    '/configuracoes/equipe': { tab: 'equipe', plannerSection: 'calendar' },
    '/gestao/equipe': { tab: 'equipe', plannerSection: 'calendar' },
    '/gestao/metas': { tab: 'metas', plannerSection: 'calendar' },
    '/gestao/importar-metas': { tab: 'metas_importacao', plannerSection: 'calendar' },
    '/configuracoes/periodos': { tab: 'periodos', plannerSection: 'calendar' },
    '/configuracoes/cursos-coordenacao': { tab: 'coordenacao_cursos', plannerSection: 'calendar' },
    '/configuracoes/prioridades-tarefas': { tab: 'prioridades_tarefas', plannerSection: 'calendar' },
    '/configuracoes/bases': { tab: 'bases_config', plannerSection: 'calendar' },
    '/configuracoes/limites': { tab: 'limites', plannerSection: 'calendar' },
    '/configuracoes/tags': { tab: 'planner', plannerSection: 'tags' },
    // Endereços antigos (antes da seção Configurações) continuam abrindo a tela.
    '/gestao/periodos': { tab: 'periodos', plannerSection: 'calendar' },
    '/gestao/cursos-coordenacao': { tab: 'coordenacao_cursos', plannerSection: 'calendar' },
    '/gestao/prioridades-tarefas': { tab: 'prioridades_tarefas', plannerSection: 'calendar' },
    '/gestao/limites': { tab: 'limites', plannerSection: 'calendar' },
    '/gestao/tags': { tab: 'planner', plannerSection: 'tags' },
  };
  return routes[normalizedPath] ?? { tab: 'home', plannerSection: 'calendar' };
};

/** Telas da seção Configurações (só admin). Gerenciar Tags também fica lá (planner + tags). */
const CONFIG_TABS: DashboardTab[] = ['equipe', 'periodos', 'coordenacao_cursos', 'prioridades_tarefas', 'bases_config', 'limites'];
const isConfigScreen = (tab: DashboardTab, plannerSection: PlannerSection) =>
  CONFIG_TABS.includes(tab) || (tab === 'planner' && plannerSection === 'tags');
/** Telas da seção Gestão de Metas (só admin). */
const GESTAO_TABS: DashboardTab[] = ['metas', 'metas_importacao'];
/** Telas do menu Base (Atualizar base é só admin). */
const BASE_TABS: DashboardTab[] = ['base', 'base_desistencias', 'base_atualizar'];

const dashboardPath = (tab: DashboardTab, plannerSection: PlannerSection) => {
  if (tab === 'planner_summary') return '/rotina/balanco';
  if (tab === 'planner') {
    if (plannerSection === 'tags') return '/configuracoes/tags';
    return {
      calendar: '/rotina/calendario',
      queue: '/rotina/fila',
      my_tasks: '/rotina/minhas-tarefas',
      tasks: '/rotina/semana',
    }[plannerSection];
  }
  const paths: Record<Exclude<DashboardTab, 'planner' | 'planner_summary'>, string> = {
    home: '/',
    canvas: '/vendas',
    fechamento_diario: '/vendas/fechamento-diario',
    promessas_pagamento: '/vendas/promessas-pagamento',
    base: '/base',
    base_desistencias: '/base/desistencias',
    base_atualizar: '/base/atualizar',
    resumo: '/resultados/desempenho',
    rank_semanal: '/resultados/ranking',
    comparador_precos: '/ferramentas/comparador-precos',
    ferramentas_consulta_precos: '/ferramentas/consulta-precos',
    mensagens: '/ferramentas/mensagens',
    ferramentas_bom_dia: '/ferramentas/bom-dia',
    ferramentas_relatorio_semanal: '/ferramentas/relatorio-semanal',
    ferramentas_coord_desempenho: '/ferramentas/coordenacao/desempenho',
    ferramentas_coord_planilhas: '/ferramentas/coordenacao/planilhas',
    equipe: '/configuracoes/equipe',
    metas: '/gestao/metas',
    metas_importacao: '/gestao/importar-metas',
    periodos: '/configuracoes/periodos',
    coordenacao_cursos: '/configuracoes/cursos-coordenacao',
    prioridades_tarefas: '/configuracoes/prioridades-tarefas',
    bases_config: '/configuracoes/bases',
    limites: '/configuracoes/limites',
  };
  return paths[tab];
};

/** Tela de celular (menu lateral começa recolhido). */
const isPhoneWidth = () => typeof window !== 'undefined' && window.innerWidth < 768;

export const R9Dashboard: React.FC = () => {
  const { currentUser, signOut, pendingProfiles } = useAuth();
  const { sales } = useSales();

  // Papel de quem está logado
  const isActualAdmin = currentUser?.role === 'admin';

  // Navigation & View States
  const [viewRole, setViewRole] = useState<'admin' | 'membro'>(
    currentUser?.role === 'admin' ? 'admin' : 'membro'
  );
  /** Admin vendo como admin: libera Gestão de Metas, Configurações e os botões de gerenciar. */
  const isAdminView = isActualAdmin && viewRole === 'admin';
  const [activeTab, setActiveTab] = useState<DashboardTab>(() => readDashboardRoute().tab);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => isPhoneWidth());
  const [isPlannerMenuOpen, setIsPlannerMenuOpen] = useState(() => readDashboardRoute().tab === 'planner' || readDashboardRoute().tab === 'planner_summary');
  const [isSalesMenuOpen, setIsSalesMenuOpen] = useState(() => window.location.pathname.startsWith('/vendas/'));
  const [isBaseMenuOpen, setIsBaseMenuOpen] = useState(() => BASE_TABS.includes(readDashboardRoute().tab));
  const [isPerformanceMenuOpen, setIsPerformanceMenuOpen] = useState(() => window.location.pathname.startsWith('/resultados/'));
  const [isAdminMenuOpen, setIsAdminMenuOpen] = useState(() => GESTAO_TABS.includes(readDashboardRoute().tab));
  const [isConfigMenuOpen, setIsConfigMenuOpen] = useState(() => isConfigScreen(readDashboardRoute().tab, readDashboardRoute().plannerSection));
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(() => window.location.pathname.startsWith('/ferramentas/'));
  const [plannerSection, setPlannerSection] = useState<PlannerSection>(() => readDashboardRoute().plannerSection);
  const [showNewSaleModal, setShowNewSaleModal] = useState(false);

  // Mantém o modo de visão alinhado quando o usuário muda
  useEffect(() => {
    if (currentUser?.role !== 'admin') {
      setViewRole('membro');
    } else {
      setViewRole('admin');
    }
  }, [currentUser?.role]);

  // No celular o menu aberto cobre a tela: recolhe depois de escolher uma tela.
  useEffect(() => {
    if (isPhoneWidth()) setIsSidebarCollapsed(true);
  }, [activeTab, plannerSection]);

  useEffect(() => {
    const path = dashboardPath(activeTab, plannerSection);
    if (window.location.pathname !== path) window.history.pushState(null, '', path);
  }, [activeTab, plannerSection]);

  useEffect(() => {
    if (activeTab === 'canvas' || activeTab === 'fechamento_diario' || activeTab === 'promessas_pagamento') setIsSalesMenuOpen(true);
    if (activeTab === 'planner' || activeTab === 'planner_summary') setIsPlannerMenuOpen(true);
    if (BASE_TABS.includes(activeTab)) setIsBaseMenuOpen(true);
    if (activeTab === 'resumo' || activeTab === 'rank_semanal') setIsPerformanceMenuOpen(true);
    if (activeTab.startsWith('ferramentas_') || activeTab === 'comparador_precos' || activeTab === 'mensagens') setIsToolsMenuOpen(true);
    if (isAdminView && GESTAO_TABS.includes(activeTab)) setIsAdminMenuOpen(true);
    if (isAdminView && isConfigScreen(activeTab, plannerSection)) setIsConfigMenuOpen(true);
  }, [activeTab, plannerSection, isActualAdmin, viewRole]);

  useEffect(() => {
    const handlePopState = () => {
      const route = readDashboardRoute();
      setActiveTab(route.tab);
      setPlannerSection(route.plannerSection);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Proteção: quem não é admin (ou está no modo consultor) não vê o Gerenciar Equipe
  useEffect(() => {
    if (!isAdminView && (GESTAO_TABS.includes(activeTab) || activeTab === 'base_atualizar' || isConfigScreen(activeTab, plannerSection))) {
      setActiveTab('home');
      setPlannerSection('calendar');
    }
  }, [isActualAdmin, viewRole, activeTab, plannerSection]);

  const isPlannerArea = activeTab === 'planner' || activeTab === 'planner_summary';

  const openPlannerSection = (section: 'calendar' | 'queue' | 'my_tasks' | 'tasks' | 'tags') => {
    setPlannerSection(section);
    setActiveTab('planner');
    setIsPlannerMenuOpen(true);
  };

  const openPlannerSummary = () => {
    setActiveTab('planner_summary');
    setIsPlannerMenuOpen(true);
  };

  const handlePlannerSectionChange = useCallback((section: 'calendar' | 'queue' | 'my_tasks' | 'tasks' | 'tags' | 'summary') => {
    if (section === 'summary') {
      setActiveTab('planner_summary');
      setIsPlannerMenuOpen(true);
      return;
    }
    setPlannerSection(section);
    setActiveTab('planner');
    setIsPlannerMenuOpen(true);
  }, []);

  // Computed today's sales count (Boletos do Dia) - Estritamente pela Data da Venda de HOJE
  const todayFormatted = getTodayBrDate();
  const boletosDoDiaCount = sales.filter(s => {
    const saleDate = getSaleDateBr(s);
    return saleDate === todayFormatted;
  }).length;

  // Nome e iniciais exibidos no menu
  const userName = currentUser?.name || currentUser?.email?.split('@')[0] || 'daniel.marques';
  const userInitials = userName
    .split(/[\s._]+/)
    .map(p => p[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'DA';

  const userRoleText = currentUser?.role === 'admin' ? 'Administrator' : 'Vendedor';

  return (
    <div className="h-screen overflow-hidden bg-[#F8F9FA] flex flex-col font-sans text-slate-800 selection:bg-[#00478f] selection:text-white">
      
      {/* 2. BODY LAYOUT: SIDEBAR + MAIN CANVAS */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        
        {/* LEFT SIDEBAR */}
        <aside className={`r9-sidebar ${isSidebarCollapsed ? 'w-16 overflow-hidden' : 'w-64'} h-full min-h-0 bg-[#0f1b2d] border-r border-[#24334b] flex flex-col transition-all duration-200 z-20 shrink-0 select-none`}>
          
          <div className="flex-1 min-h-0 p-3 space-y-4 overflow-y-auto overflow-x-hidden">
            {!isSidebarCollapsed ? (
              <div className="px-2 pt-2 pb-1 flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-500 flex items-center justify-center shadow-lg shadow-blue-950/30 shrink-0">
                  <span className="text-white font-black text-lg font-['Space_Grotesk']">R9</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-white font-black tracking-tight text-lg font-['Space_Grotesk']">R9 HUB</div>
                  <div className="text-[10px] text-slate-400 font-semibold tracking-wider">OPERAÇÃO COMERCIAL</div>
                </div>
              </div>
            ) : (
              <div className="flex justify-center pt-2 pb-1">
                <button
                  id="sidebar-toggle-btn"
                  onClick={() => setIsSidebarCollapsed(false)}
                  className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
                  title="Expandir menu lateral"
                  aria-label="Expandir menu lateral"
                >
                  <PanelLeft className="w-5 h-5" />
                </button>
              </div>
            )}
            
            {/* Perfil de quem está logado */}
            {!isSidebarCollapsed ? (
              <div className="flex items-center justify-between p-1">
                <div className="flex items-center gap-2.5 overflow-hidden">
                  <div className="w-9 h-9 rounded-full bg-[#00478f] text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                    {userInitials}
                  </div>
                  <div className="truncate">
                    <p className="text-xs font-bold text-white truncate">
                      {userName}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate">
                      {userRoleText} • R9 Hub
                    </p>
                  </div>
                </div>
                <button
                  id="sidebar-toggle-btn"
                  onClick={() => setIsSidebarCollapsed(true)}
                  className="text-slate-400 hover:text-white p-1 rounded-md transition-colors cursor-pointer"
                  title="Recolher menu lateral"
                  aria-label="Recolher menu lateral"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex justify-center py-2">
                <div className="w-9 h-9 rounded-full bg-[#00478f] text-white font-bold text-xs flex items-center justify-center shadow-xs">
                  {userInitials}
                </div>
              </div>
            )}

            {/* Botão Lançar Venda */}
            <div className={isSidebarCollapsed ? 'flex justify-center' : ''}>
              <button
                id="btn-lancar-venda"
                onClick={() => setShowNewSaleModal(true)}
                title="Lançar venda"
                aria-label="Lançar venda"
                className={`${isSidebarCollapsed ? 'w-10 h-10 px-0 py-0' : 'w-full py-2.5 px-3'} bg-[#0052cc] hover:bg-[#00478f] active:scale-[0.99] text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer`}
              >
                <Plus className="w-4 h-4 shrink-0" />
                {!isSidebarCollapsed && <span>Lançar Venda</span>}
              </button>
            </div>

            {/* Início */}
            <button
              id="nav-inicio"
              onClick={() => setActiveTab('home')}
              title="Início"
              aria-label="Início"
              className={`${isSidebarCollapsed ? 'w-10 h-10 justify-center px-0 py-0' : 'w-full gap-2.5 px-3 py-2.5'} flex items-center rounded-xl text-sm transition-colors cursor-pointer ${
                activeTab === 'home'
                  ? 'bg-blue-500 text-white font-bold shadow-lg shadow-blue-900/30'
                  : 'text-slate-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              {!isSidebarCollapsed && <span>Início</span>}
            </button>

            {isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button onClick={() => setActiveTab('canvas')} title="Vendas" aria-label="Vendas" className="w-full h-10 flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"><FileSpreadsheet className="w-4 h-4" /></button>
                <button onClick={() => setActiveTab('base')} title="Base do dia" aria-label="Base do dia" className={`w-full h-10 flex items-center justify-center rounded-xl cursor-pointer ${BASE_TABS.includes(activeTab) ? 'bg-blue-500 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}><PhoneCall className="w-4 h-4" /></button>
                <button onClick={() => openPlannerSection('calendar')} title="Minha Rotina" aria-label="Minha Rotina" className="w-full h-10 flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"><ClipboardList className="w-4 h-4" /></button>
                <button onClick={() => setActiveTab('resumo')} title="Resultados" aria-label="Resultados" className="w-full h-10 flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"><TrendingUp className="w-4 h-4" /></button>
                <button onClick={() => setActiveTab('ferramentas_consulta_precos')} title="Consulta de Preços" aria-label="Consulta de Preços" className={`w-full h-10 flex items-center justify-center rounded-xl cursor-pointer ${activeTab === 'ferramentas_consulta_precos' ? 'bg-blue-500 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}><Calculator className="w-4 h-4" /></button>
                <button onClick={() => setActiveTab('ferramentas_bom_dia')} title="Ferramentas" aria-label="Ferramentas" className="w-full h-10 flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"><Wrench className="w-4 h-4" /></button>
                {isAdminView && <button onClick={() => setActiveTab('metas')} title="Gestão de Metas" aria-label="Gestão de Metas" className="w-full h-10 flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"><Shield className="w-4 h-4" /></button>}
                {isAdminView && <button onClick={() => setActiveTab('periodos')} title="Configurações" aria-label="Configurações" className={`w-full h-10 flex items-center justify-center rounded-xl cursor-pointer ${isConfigScreen(activeTab, plannerSection) ? 'bg-blue-500 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}><Settings className="w-4 h-4" /></button>}
              </div>
            )}

            {/* Vendas */}
            {!isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-vendas-operacao"
                  onClick={() => setIsSalesMenuOpen((open) => !open)}
                  aria-expanded={isSalesMenuOpen}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'canvas' || activeTab === 'fechamento_diario' || activeTab === 'promessas_pagamento'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-300" />
                    <span>Vendas</span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isSalesMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {isSalesMenuOpen && <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                <button
                  id="nav-planilha-vendas"
                  onClick={() => setActiveTab('canvas')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'canvas'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Vendas</span>
                  </div>
                  <span className="text-[11px] font-bold text-slate-400">{sales.length}</span>
                </button>

                <button
                  id="nav-fechamento-diario"
                  onClick={() => setActiveTab('fechamento_diario')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'fechamento_diario'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <CalendarCheck className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Fechamento Diário</span>
                  </div>
                  <span className="text-[11px] font-bold text-indigo-600">{boletosDoDiaCount}</span>
                </button>

                <button
                  id="nav-promessas-pagamento"
                  onClick={() => setActiveTab('promessas_pagamento')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'promessas_pagamento'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-3.5 h-3.5 text-amber-500" />
                    <span>Promessas de Pagamento</span>
                  </div>
                </button>

                </div>}
              </div>
            )}

            {/* Base de contatos */}
            {!isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-base-section"
                  onClick={() => setIsBaseMenuOpen((open) => !open)}
                  aria-expanded={isBaseMenuOpen}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    BASE_TABS.includes(activeTab)
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <PhoneCall className="w-3.5 h-3.5 text-blue-300" />
                    <span>Base</span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isBaseMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isBaseMenuOpen && <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                  <button id="nav-base-dia" onClick={() => setActiveTab('base')} className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'base' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                    <PhoneCall className="w-3.5 h-3.5 text-emerald-400" /><span>Base do dia</span>
                  </button>
                  <button id="nav-base-desistencias" onClick={() => setActiveTab('base_desistencias')} className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'base_desistencias' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                    <UserX className="w-3.5 h-3.5 text-rose-300" /><span>Desistências</span>
                  </button>
                  {isAdminView && (
                    <button id="nav-base-atualizar" onClick={() => setActiveTab('base_atualizar')} className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'base_atualizar' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                      <Upload className="w-3.5 h-3.5 text-amber-300" /><span>Atualizar base</span>
                    </button>
                  )}
                </div>}
              </div>
            )}

            {/* Minha Rotina */}
            {!isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-minha-rotina"
                  onClick={() => {
                    if (activeTab !== 'planner' && activeTab !== 'planner_summary') {
                      setActiveTab('planner');
                      setPlannerSection('calendar');
                      setIsPlannerMenuOpen(true);
                    } else {
                      setIsPlannerMenuOpen((open) => !open);
                    }
                  }}
                  aria-expanded={isPlannerMenuOpen && isPlannerArea}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    isPlannerArea
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <ClipboardList className="w-3.5 h-3.5 text-blue-300" />
                    <span>Minha Rotina</span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isPlannerMenuOpen && isPlannerArea ? 'rotate-180' : ''}`} />
                </button>

                {isPlannerMenuOpen && isPlannerArea && (
                  <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                    <button id="nav-planner-calendar" onClick={() => openPlannerSection('calendar')} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'planner' && plannerSection === 'calendar' ? 'bg-[#0052cc] text-white font-semibold shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                      <CalendarDays className="w-3.5 h-3.5" /><span>Calendário</span>
                    </button>
                    <button id="nav-planner-my-tasks" onClick={() => openPlannerSection('my_tasks')} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'planner' && plannerSection === 'my_tasks' ? 'bg-[#0052cc] text-white font-semibold shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                      <CheckSquare className="w-3.5 h-3.5" /><span>Minhas tarefas</span>
                    </button>
                    <button id="nav-planner-tasks" onClick={() => openPlannerSection('tasks')} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'planner' && plannerSection === 'tasks' ? 'bg-[#0052cc] text-white font-semibold shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                      <ListChecks className="w-3.5 h-3.5" /><span>Rotina da semana</span>
                    </button>
                    <button id="nav-planner-summary" onClick={openPlannerSummary} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'planner_summary' ? 'bg-[#0052cc] text-white font-semibold shadow-sm' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                      <CalendarCheck className="w-3.5 h-3.5" /><span>Balanço da semana</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Resultados */}
            {!isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-resultados-section"
                  onClick={() => setIsPerformanceMenuOpen((open) => !open)}
                  aria-expanded={isPerformanceMenuOpen}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'resumo' || activeTab === 'rank_semanal'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <TrendingUp className="w-3.5 h-3.5 text-blue-300" />
                    <span>Resultados</span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isPerformanceMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isPerformanceMenuOpen && <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                <button
                  id="nav-desempenho"
                  onClick={() => setActiveTab('resumo')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'resumo'
                      ? 'bg-blue-500/15 text-blue-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <BarChart3 className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Desempenho</span>
                </button>
                <button
                  id="nav-ranking"
                  onClick={() => setActiveTab('rank_semanal')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'rank_semanal'
                      ? 'bg-blue-500/15 text-blue-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5 text-amber-400" />
                  <span>Ranking</span>
                </button>
                </div>}
              </div>
            )}

            {/* Section: Ferramentas */}
            {!isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-ferramentas-section"
                  onClick={() => setIsToolsMenuOpen((open) => !open)}
                  aria-expanded={isToolsMenuOpen}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab.startsWith('ferramentas_') || activeTab === 'comparador_precos' || activeTab === 'mensagens'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Wrench className="w-3.5 h-3.5 text-blue-300" />
                    <span>Ferramentas</span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isToolsMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isToolsMenuOpen && <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                <button id="nav-consulta-precos" onClick={() => setActiveTab('ferramentas_consulta_precos')} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'ferramentas_consulta_precos' ? 'bg-blue-500/15 text-blue-300 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                  <Calculator className="w-3.5 h-3.5 text-emerald-300" /><span>Consulta de Preços</span>
                </button>
                <button id="nav-comparador-precos" onClick={() => setActiveTab('comparador_precos')} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'comparador_precos' ? 'bg-blue-500/15 text-blue-300 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                  <Scale className="w-3.5 h-3.5 text-blue-300" /><span>Comparador de preços</span>
                </button>
                <button id="nav-mensagens" onClick={() => setActiveTab('mensagens')} className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'mensagens' ? 'bg-blue-500/15 text-blue-300 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}>
                  <MessageSquareText className="w-3.5 h-3.5 text-blue-300" /><span>Repositório de Mensagens</span>
                </button>
                <button
                  id="nav-ferramentas-bom-dia"
                  onClick={() => setActiveTab('ferramentas_bom_dia')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'ferramentas_bom_dia'
                      ? 'bg-blue-500/15 text-blue-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span className="whitespace-nowrap">Bom Dia Captação</span>
                </button>
                <button
                  id="nav-ferramentas-relatorio-semanal"
                  onClick={() => setActiveTab('ferramentas_relatorio_semanal')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'ferramentas_relatorio_semanal'
                      ? 'bg-blue-500/15 text-blue-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <FileChartColumn className="w-3.5 h-3.5 text-amber-300" />
                  <span className="whitespace-nowrap">Relatório Semanal</span>
                </button>
                <button
                  id="nav-ferramentas-coord-desempenho"
                  onClick={() => setActiveTab('ferramentas_coord_desempenho')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'ferramentas_coord_desempenho'
                      ? 'bg-blue-500/15 text-blue-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Presentation className="w-3.5 h-3.5 text-teal-300" />
                  <span className="whitespace-nowrap">Coordenação - Desempenho</span>
                </button>
                <button
                  id="nav-ferramentas-coord-planilhas"
                  onClick={() => setActiveTab('ferramentas_coord_planilhas')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'ferramentas_coord_planilhas'
                      ? 'bg-blue-500/15 text-blue-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <FolderArchive className="w-3.5 h-3.5 text-teal-300" />
                  <span className="whitespace-nowrap">Coordenação - Planilhas</span>
                </button>
                </div>}
              </div>
            )}

            {isAdminView && !isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-administracao-section"
                  onClick={() => setIsAdminMenuOpen((open) => !open)}
                  aria-expanded={isAdminMenuOpen}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    GESTAO_TABS.includes(activeTab)
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Shield className="w-3.5 h-3.5 text-blue-300" />
                    <span>Gestão de Metas</span>
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isAdminMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isAdminMenuOpen && <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                <button
                  id="nav-gerenciar-metas"
                  onClick={() => setActiveTab('metas')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'metas'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Target className="w-3.5 h-3.5 text-blue-600" />
                    <span className="whitespace-nowrap">Gerenciar Metas</span>
                  </div>
                </button>

                <button
                  id="nav-importar-metas"
                  onClick={() => setActiveTab('metas_importacao')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'metas_importacao'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="whitespace-nowrap">Importar Metas</span>
                  </div>
                </button>


                </div>}
              </div>
            )}

            {isAdminView && !isSidebarCollapsed && (
              <div className="space-y-1 pt-2">
                <button
                  id="nav-configuracoes-section"
                  onClick={() => setIsConfigMenuOpen((open) => !open)}
                  aria-expanded={isConfigMenuOpen}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                    isConfigScreen(activeTab, plannerSection)
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="w-3.5 h-3.5 text-slate-300" />
                    <span>Configurações</span>
                    {pendingProfiles.length > 0 && (
                      <span className="text-[10px] font-bold text-amber-950 bg-amber-400 rounded-full px-1.5 min-w-[18px] text-center" title="Cadastros aguardando autorização">
                        {pendingProfiles.length}
                      </span>
                    )}
                  </span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isConfigMenuOpen ? 'rotate-180' : ''}`} />
                </button>
                {isConfigMenuOpen && <div className="ml-3 pl-2 border-l border-slate-700/80 space-y-1 py-1">
                <button
                  id="nav-gerenciar-equipe"
                  onClick={() => setActiveTab('equipe')}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                    activeTab === 'equipe'
                      ? 'bg-blue-500/15 text-blue-200 font-semibold'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Users className="w-3.5 h-3.5 text-blue-600" />
                    <span className="whitespace-nowrap">Gerenciar Equipe</span>
                  </div>
                  {pendingProfiles.length > 0 && (
                    <span className="text-[10px] font-bold text-amber-950 bg-amber-400 px-1.5 py-0.5 rounded" title="Cadastros aguardando autorização">
                      {pendingProfiles.length} pendente{pendingProfiles.length > 1 ? 's' : ''}
                    </span>
                  )}
                </button>

                <button
                  id="nav-periodos-academicos"
                  onClick={() => setActiveTab('periodos')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'periodos' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                >
                  <CalendarRange className="w-3.5 h-3.5 text-sky-300" />
                  <span className="whitespace-nowrap">Períodos Acadêmicos</span>
                </button>

                <button
                  id="nav-cursos-coordenacao"
                  onClick={() => setActiveTab('coordenacao_cursos')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'coordenacao_cursos' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                >
                  <GraduationCap className="w-3.5 h-3.5 text-teal-300" />
                  <span className="whitespace-nowrap">Cursos da Coordenação</span>
                </button>

                <button
                  id="nav-prioridades-tarefas"
                  onClick={() => setActiveTab('prioridades_tarefas')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'prioridades_tarefas' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                >
                  <Flag className="w-3.5 h-3.5 text-rose-300" />
                  <span className="whitespace-nowrap">Prioridades das Tarefas</span>
                </button>

                <button
                  id="nav-bases-contato"
                  onClick={() => setActiveTab('bases_config')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'bases_config' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                >
                  <PhoneCall className="w-3.5 h-3.5 text-emerald-300" />
                  <span className="whitespace-nowrap">Bases de Contato</span>
                </button>

                <button
                  id="nav-limites"
                  onClick={() => setActiveTab('limites')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'limites' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                >
                  <Gauge className="w-3.5 h-3.5 text-amber-300" />
                  <span className="whitespace-nowrap">Limites e Alertas</span>
                </button>

                <button
                  id="nav-gerenciar-tags"
                  onClick={() => openPlannerSection('tags')}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${activeTab === 'planner' && plannerSection === 'tags' ? 'bg-blue-500/15 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}
                >
                  <Tag className="w-3.5 h-3.5 text-blue-300" />
                  <span className="whitespace-nowrap">Gerenciar Tags</span>
                </button>
                </div>}
              </div>
            )}

          </div>

          {/* Controles fixos no rodapé do menu lateral */}
          <div className="shrink-0 p-3 border-t border-[#24334b] bg-[#0f1b2d] space-y-2.5">
            {isActualAdmin && (
              <div className={isSidebarCollapsed ? 'flex flex-col items-center gap-1.5' : 'space-y-1.5'}>
                {!isSidebarCollapsed && (
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1">
                    VISUALIZAÇÃO
                  </p>
                )}
                <div className={isSidebarCollapsed
                  ? 'flex flex-col gap-1.5'
                  : 'flex w-full rounded-lg bg-[#162338] p-1 border border-[#26364d] text-xs'}>
                  <button
                    id="view-mode-admin-btn"
                    onClick={() => setViewRole('admin')}
                    title="Visualizar como administrador"
                    aria-label="Visualizar como administrador"
                    aria-pressed={viewRole === 'admin'}
                    className={`${isSidebarCollapsed ? 'w-10 h-9 justify-center' : 'flex-1 justify-center px-2 py-2'} flex items-center gap-1.5 rounded-md font-medium transition-all cursor-pointer ${
                      viewRole === 'admin'
                        ? 'bg-[#0052cc] text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    {!isSidebarCollapsed && <span>Admin</span>}
                  </button>
                  <button
                    id="view-mode-member-btn"
                    onClick={() => setViewRole('membro')}
                    title="Visualizar como membro"
                    aria-label="Visualizar como membro"
                    aria-pressed={viewRole === 'membro'}
                    className={`${isSidebarCollapsed ? 'w-10 h-9 justify-center' : 'flex-1 justify-center px-2 py-2'} flex items-center gap-1.5 rounded-md font-medium transition-all cursor-pointer ${
                      viewRole === 'membro'
                        ? 'bg-[#0052cc] text-white shadow-sm'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <User className="w-3.5 h-3.5 shrink-0" />
                    {!isSidebarCollapsed && <span>Membro</span>}
                  </button>
                </div>
              </div>
            )}

            <button
              id="logout-btn"
              onClick={() => signOut()}
              className={`w-full flex items-center ${isSidebarCollapsed ? 'justify-center' : 'gap-2.5'} px-3 py-2.5 text-xs font-semibold text-slate-300 hover:text-red-200 hover:bg-red-500/10 rounded-xl transition-colors cursor-pointer`}
              title="Sair da conta"
              aria-label="Sair da conta"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              {!isSidebarCollapsed && <span>Sair da conta</span>}
            </button>
          </div>

        </aside>

        {/* MAIN WORKSPACE CANVAS */}
        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto bg-[#f6f8fc]">
          <div className="w-full max-w-[1680px] mx-auto p-4 sm:p-6 lg:p-7 min-h-full">
           <ErrorBoundary key={activeTab}>
           <Suspense fallback={<TabLoading />}>
            
            {/* Planner integrado — compartilha a sessão autenticada do R9 Hub */}
            {(activeTab === 'planner' || activeTab === 'planner_summary') && currentUser && (
              <div className="animate-in fade-in duration-200 -m-1 sm:-m-2">
                <Planner
                  user={{
                    id: currentUser.id,
                    email: currentUser.email,
                    user_metadata: { full_name: currentUser.name, nome: currentUser.name },
                  }}
                  viewRole={viewRole}

                  section={activeTab === 'planner_summary' ? 'summary' : plannerSection}
                  onSectionChange={handlePlannerSectionChange}
                />
              </div>
            )}

            {/* Home dashboard */}
            {activeTab === 'home' && (
              <HomeDashboard
                onOpenNewSaleModal={() => setShowNewSaleModal(true)}
                onOpenPerformance={() => setActiveTab('resumo')}
                onOpenRanking={() => setActiveTab('rank_semanal')}
              />
            )}

            {/* Tela escolhida no menu lateral */}
            {activeTab === 'canvas' && (
              <div className="space-y-4 animate-in fade-in duration-200">
                <div>
                  <h2 className="text-lg font-bold text-gray-900 font-['Space_Grotesk']">Vendas</h2>
                  <p className="text-xs text-gray-500 mt-0.5">Consulte, filtre, corrija e exporte as vendas da equipe.</p>
                </div>
                <SalesSpreadsheetTable
                  initialPeriod="all"
                  onOpenNewSaleModal={() => setShowNewSaleModal(true)}
                />
              </div>
            )}

            {activeTab === 'resumo' && (
              <PerformancePage onOpenNewSaleModal={() => setShowNewSaleModal(true)} />
            )}

            {activeTab === 'fechamento_diario' && (
              <DailyClosingView 
                onOpenNewSaleModal={() => setShowNewSaleModal(true)}
              />
            )}

            {activeTab === 'promessas_pagamento' && <PaymentPromisesPage />}

            {activeTab === 'base' && <BaseDoDiaPage />}
            {activeTab === 'base_desistencias' && <DesistenciasPage canManage={isAdminView} />}
            {activeTab === 'base_atualizar' && isAdminView && <AtualizarBasePage onAbrirBase={() => setActiveTab('base')} onConfigurar={() => setActiveTab('bases_config')} />}

            {activeTab === 'rank_semanal' && (
              <div className="space-y-6 animate-in fade-in duration-200">
                <LiveTeamLeaderboard period="semanal" />
              </div>
            )}



            {activeTab === 'metas_importacao' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <GoalImportPage onBackToPlanner={() => setActiveTab('canvas')} />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">A importação de metas é restrita exclusivamente a administradores.</p>
                    <button onClick={() => setActiveTab('home')} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer">Voltar ao Início</button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'periodos' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <AcademicPeriodsPage />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">O cadastro de períodos acadêmicos é restrito a administradores.</p>
                    <button onClick={() => setActiveTab('home')} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer">Voltar ao Início</button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'bases_config' && isAdminView && <ConfigBasesPage />}

            {activeTab === 'limites' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <LimitesPage />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">Os limites e alertas são restritos a administradores.</p>
                    <button onClick={() => setActiveTab('home')} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer">Voltar ao Início</button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'prioridades_tarefas' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <PrioridadesTarefasPage />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">O cadastro de prioridades das tarefas é restrito a administradores.</p>
                    <button onClick={() => setActiveTab('home')} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer">Voltar ao Início</button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'coordenacao_cursos' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <CoordenacaoCursosPage />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">O cadastro de cursos da Coordenação é restrito a administradores.</p>
                    <button onClick={() => setActiveTab('home')} className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer">Voltar ao Início</button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'mensagens' && <MessageRepository />}

            {activeTab === 'comparador_precos' && (
              <PriceComparatorPage canManage={isAdminView} />
            )}

            {activeTab === 'ferramentas_consulta_precos' && (
              <CoursePriceLookupPage canManage={isAdminView} />
            )}

            {activeTab === 'ferramentas_bom_dia' && <BomDiaGeneratorPage />}
            {activeTab === 'ferramentas_relatorio_semanal' && <RelatorioSemanalPage />}
            {activeTab === 'ferramentas_coord_desempenho' && <DesempenhoCursosPage />}
            {activeTab === 'ferramentas_coord_planilhas' && <PlanilhasPorCursoPage />}

            {activeTab === 'equipe' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <UsersProfilesTable />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">
                      A aba de administração e gerenciamento de equipe é restrita exclusivamente a administradores.
                    </p>
                    <button
                      onClick={() => setActiveTab('canvas')}
                      className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
                    >
                      Voltar ao Painel
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'metas' && (
              <div className="animate-in fade-in duration-200">
                {isAdminView ? (
                  <GoalManagementPage onBackToPlanner={() => setActiveTab('canvas')} />
                ) : (
                  <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto my-12 space-y-4">
                    <div className="w-14 h-14 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                      <Shield className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">Acesso Restrito a Administradores</h3>
                    <p className="text-xs text-slate-500">
                      A aba de gerenciamento de metas é restrita exclusivamente a administradores.
                    </p>
                    <button
                      onClick={() => setActiveTab('canvas')}
                      className="px-4 py-2 bg-[#0052cc] hover:bg-[#00478f] text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
                    >
                      Voltar ao Painel
                    </button>
                  </div>
                )}
              </div>
            )}

           </Suspense>
           </ErrorBoundary>
          </div>

        </main>

      </div>

      {/* 3. MODAL: + NOVA VENDA _ */}
      {/* Só carrega o formulário quando ele é aberto pela primeira vez (ele já recomeça vazio a cada abertura). */}
      {showNewSaleModal && (
        <Suspense fallback={null}>
          <NewSaleModal isOpen onClose={() => setShowNewSaleModal(false)} />
        </Suspense>
      )}

    </div>
  );
};

export default R9Dashboard;
