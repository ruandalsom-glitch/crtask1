'use client';

import { useState, use, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { BoardTableView } from '@/components/board/BoardTableView';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, getFastUser } from '@/lib/supabaseClient';
import { useRouter } from 'next/navigation';
import { canUserAccessBoard, canUserEditBoard, isBoardOwnedByUser } from '@/lib/privacy';
import { renameBoard } from '@/lib/boardActions';
import {
  Table2,
  Columns3,
  CalendarDays,
  ListChecks,
  Users,
  Grid3x3,
  Search,
  Lock,
  Globe,
  LayoutGrid,
  Check,
  X
} from 'lucide-react';
import { BoardActionsMenu } from '@/components/board/BoardActionsMenu';
import { BoardVisibilityModal, getBoardVisibilityBadgeMeta } from '@/components/board/BoardVisibilityModal';
import { getPinnedBoardIds, subscribePinnedBoards } from '@/lib/boardActions';

const TabLoadingSkeleton = () => (
  <div className="flex h-full w-full items-center justify-center bg-slate-50 dark:bg-[#0b0e17] p-8">
    <div className="flex flex-col items-center">
      <div className="w-8 h-8 border-3 border-blue-500/30 border-t-blue-600 dark:border-indigo-500/30 dark:border-t-indigo-500 rounded-full animate-spin mb-3"></div>
      <p className="text-slate-500 dark:text-slate-400 text-xs font-medium">Carregando visualização...</p>
    </div>
  </div>
);

const BoardKanbanView = dynamic(
  () => import('@/components/board/BoardKanbanView').then(m => m.BoardKanbanView),
  { loading: () => <TabLoadingSkeleton /> }
);
const BoardCalendarView = dynamic(
  () => import('@/components/board/BoardCalendarView').then(m => m.BoardCalendarView),
  { loading: () => <TabLoadingSkeleton /> }
);
const BoardRoutineView = dynamic(
  () => import('@/components/board/BoardRoutineView').then(m => m.BoardRoutineView),
  { loading: () => <TabLoadingSkeleton /> }
);
const BoardShiftView = dynamic(
  () => import('@/components/board/BoardShiftView').then(m => m.BoardShiftView),
  { loading: () => <TabLoadingSkeleton /> }
);
const BoardMonthlyRosterView = dynamic(
  () => import('@/components/board/BoardMonthlyRosterView').then(m => m.BoardMonthlyRosterView),
  { loading: () => <TabLoadingSkeleton /> }
);

type TabType = 'tabela' | 'kanban' | 'calendario' | 'rotina' | 'escala' | 'turnos';

export default function BoardPage({ params }: { params: Promise<{ boardId: string }> }) {
  const { boardId } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'turnos' || tabParam === 'minha-escala') return 'turnos';
      if (tabParam === 'escala') return 'escala';
      if (tabParam === 'rotina') return 'rotina';
      if (tabParam === 'calendario') return 'calendario';
      if (tabParam === 'kanban') return 'kanban';
    }
    return 'tabela';
  });
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);
  const [isVisibilityModalOpen, setIsVisibilityModalOpen] = useState(false);

  useEffect(() => {
    const handleTabSwitch = (e: any) => {
      const tabParam = e.detail?.tab;
      if (tabParam === 'turnos' || tabParam === 'minha-escala') {
        setActiveTab('turnos');
      } else if (tabParam === 'escala') {
        setActiveTab('escala');
      } else if (tabParam === 'rotina') {
        setActiveTab('rotina');
      } else if (tabParam === 'calendario') {
        setActiveTab('calendario');
      } else if (tabParam === 'kanban') {
        setActiveTab('kanban');
      } else if (tabParam === 'tabela') {
        setActiveTab('tabela');
      }
    };

    const syncFromUrl = () => {
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const tabParam = searchParams.get('tab');
        if (tabParam) {
          handleTabSwitch({ detail: { tab: tabParam } });
        }
      }
    };

    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('crtask_tab_switch', handleTabSwitch);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('crtask_tab_switch', handleTabSwitch);
    };
  }, []);

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(null, '', url.toString());
      window.dispatchEvent(new CustomEvent('crtask_tab_switch', { detail: { tab } }));
    }
  };

  const { data: accessCheck, isLoading } = useQuery({
    queryKey: ['board_access_check', boardId],
    queryFn: async () => {
      const user = await getFastUser();
      if (!user) return { allowed: false, reason: 'unauthenticated', userRole: 'user' };

      const [boardRes, profiles, workspacesRes] = await Promise.all([
        supabase.from('boards').select('*').eq('id', boardId).single(),
        queryClient.fetchQuery({
          queryKey: ['all_profiles'],
          queryFn: async () => {
            const { data } = await supabase.from('profiles').select('id, email, avatar_url, role, receive_emails').order('email');
            return data || [];
          },
          staleTime: 5 * 60 * 1000
        }),
        queryClient.fetchQuery({
          queryKey: ['all_workspaces_meta'],
          queryFn: async () => {
            const { data } = await supabase.from('workspaces').select('*').order('created_at');
            return data || [];
          },
          staleTime: 5 * 60 * 1000
        })
      ]);

      const board = boardRes.data;
      if (!board) return { allowed: false, reason: 'not_found', userRole: 'user' };

      queryClient.setQueryData(['board_info', boardId], {
        id: board.id,
        name: board.name,
        workspace_id: board.workspace_id,
        created_by: board.created_by
      });
      queryClient.setQueryData(['board_workspace_roster', boardId], { workspace_id: board.workspace_id, name: board.name });
      queryClient.setQueryData(['board_workspace_shift', boardId], { workspace_id: board.workspace_id, name: board.name });

      const workspace = (workspacesRes || []).find((w: any) => w.id === board.workspace_id);
      const visibilityMode = workspace?.visibility_mode || 'own_only';
      const profile = (profiles || []).find((p: any) => p.id === user.id || p.email === user.email);
      const userRole = profile?.role || 'user';

      let visibleTabs: string[] = ['tabela', 'kanban', 'calendario', 'rotina', 'escala', 'turnos'];
      if (workspace?.visible_tabs) {
        if (Array.isArray(workspace.visible_tabs) && workspace.visible_tabs.length > 0) {
          visibleTabs = workspace.visible_tabs;
        } else if (typeof workspace.visible_tabs === 'string') {
          try {
            const parsed = JSON.parse(workspace.visible_tabs);
            if (Array.isArray(parsed) && parsed.length > 0) {
              visibleTabs = parsed;
            }
          } catch {}
        }
      }

      const allowed = canUserAccessBoard({
        board,
        user: { id: user.id, email: user.email || '' },
        userRole,
        visibilityMode,
        profiles
      });

      // Perfis operacionais (exclui o email administrativo ruan.dalsom@crexpresstransportessp.com.br
      // para priorizar sempre a conta operacional/líder ruan.dalsom@masterdeliveryexpress.com.br)
      const operationalProfiles = (profiles || []).filter((p: any) =>
        p.email !== 'ruan.dalsom@crexpresstransportessp.com.br'
      );

      const creatorProfile =
        operationalProfiles.find((p: any) => p.id === board.created_by || p.email === board.created_by) ||
        (board.name ? operationalProfiles.find((p: any) =>
          p.email && p.email.toLowerCase().startsWith(board.name.toLowerCase())
        ) : null) ||
        (profiles || []).find((p: any) => p.id === board.created_by || p.email === board.created_by) ||
        null;

      if (allowed) {
        const canEdit = canUserEditBoard({
          board,
          user: { id: user.id, email: user.email || '' },
          userRole,
          visibilityMode,
          profiles
        });

        return { allowed: true, canEdit, board, workspace, userRole, visibleTabs, creatorProfile, currentUserId: user.id, redirectBoardId: null };
      }

      const { data: sectorBoards } = await supabase
        .from('boards')
        .select('id, name, created_by, workspace_id');

      const candidates = [
        ...(sectorBoards || []).filter(b => b.workspace_id === board.workspace_id),
        ...(sectorBoards || []).filter(b => b.workspace_id !== board.workspace_id)
      ];

      const ownBoard = candidates.find(b =>
        isBoardOwnedByUser(
          { name: b.name, created_by: b.created_by },
          { id: user.id, email: user.email || '' }
        )
      );

      return {
        allowed: false,
        canEdit: false,
        reason: 'private_board',
        board,
        workspace,
        userRole,
        redirectBoardId: ownBoard?.id || null
      };
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000
  });

  useEffect(() => {
    if (accessCheck?.allowed === false) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      if (accessCheck.redirectBoardId && accessCheck.redirectBoardId !== boardId) {
        router.replace(`/boards/${accessCheck.redirectBoardId}${search}`);
      } else {
        const timer = setTimeout(() => router.replace('/'), 1800);
        return () => clearTimeout(timer);
      }
    }
  }, [accessCheck, boardId, router]);

  const boardName = accessCheck?.board?.name || 'Quadro';
  const creatorProfile = accessCheck?.creatorProfile;
  const currentUserId = accessCheck?.currentUserId || null;
  const isAdminOrLeader = accessCheck?.userRole === 'admin' || accessCheck?.userRole === 'leader';
  const isReadOnly = accessCheck?.canEdit === false;
  const visibleTabs: string[] = accessCheck?.visibleTabs || ['tabela', 'kanban', 'calendario', 'rotina', 'escala', 'turnos'];
  const visibilityMeta = getBoardVisibilityBadgeMeta(accessCheck?.board);

  const [pinnedBoardIds, setPinnedBoardIds] = useState<string[]>([]);
  useEffect(() => {
    const syncPinned = () => setPinnedBoardIds(getPinnedBoardIds(currentUserId));
    syncPinned();
    return subscribePinnedBoards(syncPinned);
  }, [currentUserId]);

  const handleStartRename = () => {
    if (isReadOnly) return;
    setDraftName(boardName);
    setIsEditingName(true);
  };

  const handleCancelRename = () => {
    setIsEditingName(false);
    setDraftName('');
  };

  const handleConfirmRename = async () => {
    const trimmed = draftName.trim();
    if (!trimmed || trimmed === boardName.trim()) {
      handleCancelRename();
      return;
    }
    if (isSavingName) return;

    setIsSavingName(true);
    try {
      await renameBoard({
        boardId,
        currentName: boardName,
        newName: trimmed,
        queryClient
      });
      setIsEditingName(false);
      setDraftName('');
    } catch (err: any) {
      alert(err?.message || 'Não foi possível renomear o quadro.');
    } finally {
      setIsSavingName(false);
    }
  };

  if (isLoading || (accessCheck?.allowed === false && accessCheck?.redirectBoardId && accessCheck.redirectBoardId !== boardId)) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-50 dark:bg-[#0b0e17]">
        <div className="flex flex-col items-center">
          <div className="w-8 h-8 border-3 border-blue-500/30 border-t-blue-600 dark:border-indigo-500/30 dark:border-t-indigo-500 rounded-full animate-spin mb-3"></div>
          <p className="text-slate-500 dark:text-slate-400 text-sm font-medium">Abrindo quadro...</p>
        </div>
      </div>
    );
  }

  if (accessCheck?.allowed === false) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-50 dark:bg-[#0b0e17] p-6">
        <div className="p-8 bg-white dark:bg-[#131929] rounded-2xl shadow-xl border border-slate-200 dark:border-white/[0.08] max-w-md text-center">
          <div className="w-12 h-12 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 flex items-center justify-center mx-auto mb-4 font-bold text-xl">
            🔒
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Acesso Restrito ao Setor</h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed mb-6">
            Você não possui permissão para visualizar este quadro conforme a política de privacidade configurada no seu setor. Redirecionando...
          </p>
          <button 
            onClick={() => router.push('/')}
            className="px-5 py-2.5 bg-blue-600 dark:bg-indigo-600 hover:bg-blue-700 dark:hover:bg-indigo-500 text-white font-medium text-sm rounded-xl transition-colors shadow-md cursor-pointer"
          >
            Ir para Meu Setor
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-white dark:bg-[#0b0e17] overflow-hidden">
      {/* Banner de Modo de Leitura */}
      {isReadOnly && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200 dark:border-amber-500/20 px-8 py-2 flex items-center justify-between text-xs font-semibold text-amber-900 dark:text-amber-300 shrink-0">
          <div className="flex items-center gap-2">
            <span>👁️</span>
            <span><strong>Modo de Leitura:</strong> Visualizando o quadro de um colega. Alterações restritas a líderes e ao proprietário.</span>
          </div>
          <span className="px-2 py-0.5 bg-amber-100 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-500/30 rounded-full text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:text-amber-300">
            Apenas Leitura
          </span>
        </div>
      )}

      {/* HEADER DO QUADRO (HARMONIZADO COM TEMA CLARO E ESCURO) */}
      <div className="flex flex-col border-b border-slate-200 dark:border-white/[0.06] px-6 md:px-8 pt-5 pb-0 gap-4 bg-white dark:bg-[#0e1322] z-20 shrink-0 relative">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Esquerda: Foto de Perfil do Criador do Quadro + Nome + Badge */}
          <div className="flex items-center gap-3.5 min-w-0">
            {creatorProfile?.avatar_url ? (
              <div className="w-11 h-11 rounded-2xl p-0.5 bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-600 shadow-md shadow-blue-500/20 shrink-0 overflow-hidden">
                <img src={creatorProfile.avatar_url} alt={boardName} className="w-full h-full object-cover rounded-[14px]" />
              </div>
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-purple-600 text-white flex items-center justify-center text-sm font-black shadow-md shadow-blue-500/20 shrink-0">
                {boardName.slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap group/board-title">
                {isEditingName ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      autoFocus
                      value={draftName}
                      disabled={isSavingName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleConfirmRename();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          handleCancelRename();
                        }
                      }}
                      onFocus={(e) => e.currentTarget.select()}
                      onBlur={handleConfirmRename}
                      className="text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-800 border border-blue-500 rounded-xl px-3 py-1 outline-none min-w-[200px] max-w-[360px]"
                      placeholder="Nome do quadro..."
                    />
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleConfirmRename}
                      disabled={isSavingName}
                      className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer shrink-0"
                      title="Salvar nome"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleCancelRename}
                      disabled={isSavingName}
                      className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                      title="Cancelar"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h1
                      onDoubleClick={handleStartRename}
                      className={`text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight truncate ${
                        !isReadOnly ? 'cursor-text' : ''
                      }`}
                      title={!isReadOnly ? 'Clique duas vezes para renomear ou use o menu de opções' : undefined}
                    >
                      {boardName}
                    </h1>
                    <BoardActionsMenu
                      board={{
                        id: boardId,
                        name: boardName,
                        workspace_id: accessCheck?.board?.workspace_id
                      }}
                      canEdit={!isReadOnly}
                      canManageVisibility={isAdminOrLeader}
                      userId={currentUserId}
                      isPinned={pinnedBoardIds.includes(boardId)}
                      isCurrentBoard={true}
                      onStartRename={!isReadOnly ? handleStartRename : undefined}
                      onOpenVisibility={isAdminOrLeader ? () => setIsVisibilityModalOpen(true) : undefined}
                      variant="header"
                    />
                  </div>
                )}

                {/* Badge / Botão de Visibilidade (interativo apenas para Líderes de Setor e Admins) */}
                {isAdminOrLeader ? (
                  <button
                    type="button"
                    onClick={() => setIsVisibilityModalOpen(true)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-all cursor-pointer shrink-0 ${
                      visibilityMeta.tone === 'emerald'
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/25'
                        : visibilityMeta.tone === 'blue'
                        ? 'bg-blue-50 dark:bg-indigo-500/15 text-blue-700 dark:text-indigo-300 border-blue-200 dark:border-indigo-500/30 hover:bg-blue-100 dark:hover:bg-indigo-500/25'
                        : visibilityMeta.tone === 'amber'
                        ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 hover:bg-amber-100 dark:hover:bg-amber-500/25'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/[0.1] hover:bg-slate-200/80 dark:hover:bg-white/[0.12]'
                    }`}
                    title="Configurar quem pode visualizar este quadro"
                  >
                    {visibilityMeta.scope === 'all' ? (
                      <Globe className="w-3 h-3" />
                    ) : visibilityMeta.scope === 'specific' ? (
                      <Users className="w-3 h-3" />
                    ) : (
                      <Lock className="w-3 h-3" />
                    )}
                    <span>{visibilityMeta.label}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/[0.1] shrink-0">
                    <Lock className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                    <span>{visibilityMeta.scope === 'default' ? 'Acesso restrito ao setor' : visibilityMeta.label}</span>
                  </span>
                )}

                {isReadOnly && (
                  <span className="text-[10px] uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-700 shrink-0">
                    Apenas Leitura
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5 truncate">
                Gerencie tarefas, prazos, prioridades e acompanhamento da equipe
              </p>
            </div>
          </div>

          {/* Direita: Busca Integrada + Selo Tempo Real */}
          <div className="flex items-center gap-3 shrink-0">
            <div
              onClick={() => {
                const term = prompt('Pesquisar no quadro:');
                if (term) router.push(`/?search=${encodeURIComponent(term)}`);
              }}
              className="flex items-center gap-2.5 px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.04] hover:bg-slate-200/70 dark:hover:bg-white/[0.08] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer shadow-xs text-xs font-medium"
            >
              <Search className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden sm:inline">Buscar...</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.2 text-[10px] font-mono font-bold bg-white dark:bg-white/[0.06] border border-slate-200 dark:border-white/[0.1] rounded text-slate-500 dark:text-slate-400">
                Ctrl + K
              </kbd>
            </div>

            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 shrink-0">
              <span className="relative flex w-2 h-2">
                <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping"></span>
                <span className="relative inline-flex w-2 h-2 rounded-full bg-emerald-500"></span>
              </span>
              Tempo Real
            </span>
          </div>
        </div>

        {/* ABAS DO QUADRO (INTERATIVAS E RESPONSIVAS A TEMA CLARO E ESCURO) */}
        <div className="flex gap-1 overflow-x-auto -mb-px scrollbar-none pt-2">
          {([
            { id: 'tabela', label: 'Quadro principal', icon: Table2 },
            { id: 'kanban', label: 'Kanban', icon: Columns3 },
            { id: 'calendario', label: 'Calendário', icon: CalendarDays },
            { id: 'rotina', label: 'Rotinas Diárias', icon: ListChecks },
            {
              id: 'escala',
              label: accessCheck?.userRole === 'admin' || accessCheck?.userRole === 'leader' ? 'Escala' : 'Minha Escala',
              icon: Users
            },
            { id: 'turnos', label: 'Quadro de turnos', icon: Grid3x3 }
          ] as { id: TabType; label: string; icon: typeof Table2 }[])
            .filter(tab => visibleTabs.includes(tab.id))
            .map(tab => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleTabChange(tab.id)}
                  className={`group relative px-4 pt-2 pb-2.5 text-xs whitespace-nowrap flex items-center gap-2 cursor-pointer transition-all border-b-2 ${
                    isActive
                      ? 'border-blue-600 dark:border-indigo-500 text-blue-700 dark:text-white font-bold bg-blue-50/60 dark:bg-indigo-500/10 rounded-t-xl'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100/50 dark:hover:bg-white/[0.02] font-semibold'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 transition-colors ${
                      isActive ? 'text-blue-600 dark:text-indigo-400' : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-600 dark:group-hover:text-slate-300'
                    }`}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            })}
        </div>
      </div>

      {/* CONTEÚDO PRINCIPAL DO QUADRO */}
      <div className="flex-1 overflow-auto bg-slate-50 dark:bg-[#0b0e17]">
        {activeTab === 'tabela' ? (
          <BoardTableView boardId={boardId} isReadOnly={isReadOnly} />
        ) : activeTab === 'kanban' ? (
          <BoardKanbanView boardId={boardId} isReadOnly={isReadOnly} />
        ) : activeTab === 'rotina' ? (
          <BoardRoutineView boardId={boardId} isReadOnly={isReadOnly} />
        ) : activeTab === 'escala' ? (
          <BoardShiftView 
            boardId={boardId} 
            isReadOnly={isReadOnly} 
            onSwitchToTurnos={() => setActiveTab('turnos')} 
          />
        ) : activeTab === 'turnos' ? (
          <BoardMonthlyRosterView boardId={boardId} isReadOnly={isReadOnly} />
        ) : (
          <BoardCalendarView boardId={boardId} isReadOnly={isReadOnly} />
        )}
      </div>

      {/* Modal de Controle de Visibilidade do Quadro (apenas Líder de Setor e Admin) */}
      {isAdminOrLeader && (
        <BoardVisibilityModal
          board={accessCheck?.board || null}
          isOpen={isVisibilityModalOpen}
          onClose={() => setIsVisibilityModalOpen(false)}
        />
      )}
    </div>
  );
}
