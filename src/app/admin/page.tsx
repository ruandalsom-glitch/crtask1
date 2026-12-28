'use client';

import { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabaseClient';
import { renameBoard } from '@/lib/boardActions';
import { ShieldAlert, ShieldCheck, BarChart3, Users, Building2, UserPlus, Trash2, Eye, Lock, Globe, UserCheck, Settings2, Check, LayoutGrid, Headset, LayoutDashboard, Pencil, X, Search, UserX, RotateCcw, History } from 'lucide-react';
import Link from 'next/link';
import { SlaManagementModal } from '@/components/board/SlaManagementModal';
import { SectorOverviewDashboard } from '@/components/board/SectorOverviewDashboard';
import { BoardVisibilityModal, getBoardVisibilityBadgeMeta, type BoardVisibilityTarget } from '@/components/board/BoardVisibilityModal';
import { AccountActionModal, type AccountActionType, type AccountActionTarget } from '@/components/admin/AccountActionModal';

const AVAILABLE_MENU_TABS = [
  {
    id: 'tabela',
    label: 'Quadro principal',
    description: 'Tabela de tarefas com colunas personalizáveis, grupos, status e responsáveis.'
  },
  {
    id: 'kanban',
    label: 'Kanban',
    description: 'Visualização ágil em colunas e cartões arrastáveis organizados por status.'
  },
  {
    id: 'calendario',
    label: 'Calendário',
    description: 'Visualização cronológica com prazos de entrega e agendamento de plantões SLA.'
  },
  {
    id: 'rotina',
    label: 'Rotinas Diárias',
    description: 'Checklist de rotinas diárias com controle por dia da semana e histórico.'
  },
  {
    id: 'escala',
    label: 'Escala',
    sublabel: '(ou Minha Escala)',
    description: 'Planejamento e visualização diária da escala operacional e operadores.'
  },
  {
    id: 'turnos',
    label: 'Quadro de turnos',
    description: 'Escala mensal oficial (Roster) com visualização e download de escala.'
  }
];

export default function AdminPage() {
  const queryClient = useQueryClient();
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [selectedWorkspace, setSelectedWorkspace] = useState<string>('');
  const [selectedUser, setSelectedUser] = useState<string>('');
  const [selectedTabs, setSelectedTabs] = useState<string[]>(['tabela', 'kanban', 'calendario', 'rotina', 'escala', 'turnos']);
  const [isSlaManagementOpen, setIsSlaManagementOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<'visao_geral' | 'configuracoes'>('visao_geral');
  const [editingAdminBoardId, setEditingAdminBoardId] = useState<string | null>(null);
  const [editingAdminBoardName, setEditingAdminBoardName] = useState('');
  const [visibilityModalBoard, setVisibilityModalBoard] = useState<BoardVisibilityTarget | null>(null);
  const [accountSearch, setAccountSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState<'active' | 'deactivated' | 'all' | 'logs'>('active');
  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);
  const [accountActionModal, setAccountActionModal] = useState<{
    action: AccountActionType;
    user: AccountActionTarget;
  } | null>(null);
  const [adminToast, setAdminToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setAdminToast({ type, message });
    setTimeout(() => {
      setAdminToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const [userRole, setUserRole] = useState<'admin' | 'leader' | 'user' | null>(null);
  const [leaderWorkspaceIds, setLeaderWorkspaceIds] = useState<string[]>([]);

  useEffect(() => {
    checkPermissions();
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'configuracoes' || tabParam === 'config') {
        setAdminTab('configuracoes');
      } else if (tabParam === 'visao_geral' || tabParam === 'visao' || tabParam === 'overview') {
        setAdminTab('visao_geral');
      }
    }
  }, []);

  const handleSwitchAdminTab = (tab: 'visao_geral' | 'configuracoes') => {
    setAdminTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState({}, '', url.toString());
    }
  };

  const checkPermissions = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      window.location.href = '/login';
      return;
    }

    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
    const role = profile?.role;

    if (role === 'admin') {
      setUserRole('admin');
    } else if (role === 'leader') {
      setUserRole('leader');
      // Buscar o setor atrelado a este líder
      const { data: memberWorkspaces } = await supabase
        .from('workspace_members')
        .select('workspace_id')
        .eq('user_id', user.id);
      
      const wsIds = memberWorkspaces?.map(m => m.workspace_id) || [];
      setLeaderWorkspaceIds(wsIds);
      if (wsIds.length > 0) {
        setSelectedWorkspace(wsIds[0]);
      }
    } else {
      setUserRole('user');
    }
  };

  const isAdmin = userRole === 'admin';
  const isLeader = userRole === 'leader';
  const hasAccess = isAdmin || isLeader;

  // 1. Puxar Workspaces (Todos se for Admin, apenas os próprios se for Líder)
  const { data: workspaces } = useQuery({
    queryKey: ['admin_workspaces', userRole],
    queryFn: async () => {
      const { data, error } = await supabase.from('workspaces').select('*').order('created_at');
      if (error) throw error;
      if (userRole === 'leader') {
        const { data: { user } } = await supabase.auth.getUser();
        const { data: members } = await supabase.from('workspace_members').select('workspace_id').eq('user_id', user?.id);
        const allowedIds = new Set(members?.map(m => m.workspace_id) || []);
        return (data || []).filter(w => allowedIds.has(w.id));
      }
      return data || [];
    },
    enabled: hasAccess
  });

  useEffect(() => {
    if (workspaces && workspaces.length > 0 && (!selectedWorkspace || !workspaces.find(w => w.id === selectedWorkspace))) {
      setSelectedWorkspace(workspaces[0].id);
    }
  }, [workspaces, selectedWorkspace]);

  // 1.5 Puxar Workspace selecionado com suporte a modo de visibilidade
  const { data: currentWorkspace } = useQuery({
    queryKey: ['admin_current_workspace', selectedWorkspace],
    queryFn: async () => {
      if (!selectedWorkspace) return null;
      const { data } = await supabase.from('workspaces').select('*').eq('id', selectedWorkspace).single();
      return data;
    },
    enabled: !!selectedWorkspace && hasAccess
  });

  useEffect(() => {
    if (currentWorkspace) {
      let tabs: string[] = ['tabela', 'kanban', 'calendario', 'rotina', 'escala', 'turnos'];
      if (currentWorkspace.visible_tabs && Array.isArray(currentWorkspace.visible_tabs) && currentWorkspace.visible_tabs.length > 0) {
        tabs = currentWorkspace.visible_tabs;
      } else if (typeof window !== 'undefined') {
        const local = localStorage.getItem(`crtask_workspace_tabs_${currentWorkspace.id}`);
        if (local) {
          try {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed) && parsed.length > 0) tabs = parsed;
          } catch {}
        }
      }
      setSelectedTabs(tabs);
    }
  }, [currentWorkspace]);

  // 2. Puxar todos os Perfis (Usuários)
  const { data: profiles } = useQuery({
    queryKey: ['admin_profiles'],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').order('email');
      if (error) throw error;
      return data || [];
    },
    enabled: hasAccess
  });

  // 2.2 Puxar Contas com Status Real do Supabase Auth (Ativa / Desativada + Último Acesso)
  const { data: managedUsersData, isLoading: isLoadingManagedUsers } = useQuery({
    queryKey: ['admin_managed_users'],
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return { currentUserId: null, users: [] };
      const res = await fetch('/api/admin/users', {
        headers: { Authorization: `Bearer ${session.access_token}` }
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Erro ao carregar contas.');
      return json;
    },
    enabled: hasAccess
  });

  const toggleUserStatusMutation = useMutation({
    mutationFn: async ({ userId, deactivate, reason }: { userId: string; deactivate: boolean; reason?: string }) => {
      setTogglingUserId(userId);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Sessão expirada. Faça login novamente.');
      const res = await fetch('/api/admin/users/status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ userId, deactivate, reason })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Não foi possível alterar o status da conta.');
      return json;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['admin_managed_users'] });
      queryClient.invalidateQueries({ queryKey: ['admin_profiles'] });
      queryClient.invalidateQueries({ queryKey: ['all_profiles'] });
      setAccountActionModal(null);
      showToast(
        'success',
        data.is_deactivated
          ? 'Conta desativada com sucesso e registrada no Log!'
          : 'Conta reativada com sucesso e registrada no Log!'
      );
    },
    onError: (err: any) => {
      showToast('error', err?.message || 'Erro ao alterar status da conta.');
    },
    onSettled: () => {
      setTogglingUserId(null);
    }
  });

  const deleteUserMutation = useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason?: string }) => {
      setTogglingUserId(userId);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Sessão expirada. Faça login novamente.');
      const res = await fetch('/api/admin/users/delete', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({ userId, reason })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Não foi possível remover a conta.');
      return json;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['admin_managed_users'] });
      queryClient.invalidateQueries({ queryKey: ['admin_profiles'] });
      queryClient.invalidateQueries({ queryKey: ['all_profiles'] });
      queryClient.invalidateQueries({ queryKey: ['admin_workspace_members'] });
      setAccountActionModal(null);
      showToast('success', `Conta "${data.deletedEmail}" removida definitivamente e registrada no Log!`);
    },
    onError: (err: any) => {
      showToast('error', err?.message || 'Erro ao remover conta.');
    },
    onSettled: () => {
      setTogglingUserId(null);
    }
  });

  // 2.5 Puxar Membros dos Setores
  const { data: workspaceMembers } = useQuery({
    queryKey: ['admin_workspace_members'],
    queryFn: async () => {
      const { data, error } = await supabase.from('workspace_members').select('*');
      if (error) throw error;
      return data || [];
    },
    enabled: hasAccess
  });

  // 2.8 Puxar Quadros do Setor para Gerenciamento (Renomear e Exclusão)
  const { data: adminBoards } = useQuery({
    queryKey: ['admin_boards_management', selectedWorkspace],
    queryFn: async () => {
      if (!selectedWorkspace) return [];
      const { data, error } = await supabase
        .from('boards')
        .select('*')
        .eq('workspace_id', selectedWorkspace)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data || [];
    },
    enabled: !!selectedWorkspace && hasAccess
  });

  const renameBoardMutation = useMutation({
    mutationFn: async ({ board, newName }: { board: any; newName: string }) => {
      return await renameBoard({
        boardId: board.id,
        currentName: board.name,
        newName,
        queryClient
      });
    },
    onSuccess: () => {
      setEditingAdminBoardId(null);
      setEditingAdminBoardName('');
    },
    onError: (err: any) => {
      alert('Erro ao renomear quadro: ' + (err?.message || 'Erro desconhecido.'));
    }
  });

  const deleteBoardMutation = useMutation({
    mutationFn: async (boardId: string) => {
      if (!isAdmin) throw new Error("Apenas administradores podem excluir quadros.");
      const { error } = await supabase.from('boards').delete().eq('id', boardId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_boards_management', selectedWorkspace] });
      queryClient.invalidateQueries({ queryKey: ['sidebar_boards'] });
      alert('Quadro excluído com sucesso pelo Administrador!');
    },
    onError: (err: any) => {
      alert('Erro ao excluir quadro: ' + err.message);
    }
  });

  // 3. Criar novo Workspace (Setor - Apenas Admin)
  const createWorkspace = useMutation({
    mutationFn: async (name: string) => {
      if (!isAdmin) throw new Error("Apenas administradores podem criar setores.");
      const { error } = await supabase.from('workspaces').insert([{ name }]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_workspaces'] });
      setNewWorkspaceName('');
    },
    onError: (err: any) => {
      alert('Erro ao criar setor: ' + err.message);
    }
  });

  // 4. Atualizar Modo de Privacidade do Setor
  const updateVisibilityMode = useMutation({
    mutationFn: async (mode: string) => {
      if (!selectedWorkspace) return;
      const { error } = await supabase
        .from('workspaces')
        .update({ visibility_mode: mode })
        .eq('id', selectedWorkspace);

      if (error) {
        if (error.message?.includes('visibility_mode') || error.code === '42703' || error.code === 'PGRST204') {
          throw new Error('A coluna visibility_mode ainda não foi criada no banco de dados. Execute a instrução "migration_workspace_visibility.sql" no Supabase SQL Editor.');
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['admin_current_workspace'] });
      queryClient.invalidateQueries({ queryKey: ['sidebar_boards'] });
      queryClient.invalidateQueries({ queryKey: ['board_access_check'] });
      alert('Configuração de privacidade dos quadros atualizada com sucesso!');
    },
    onError: (err: any) => {
      alert('Erro ao atualizar privacidade: ' + err.message);
    }
  });

  // 4.5 Atualizar Opções do Menu (Abas Visíveis) do Setor
  const updateWorkspaceTabs = useMutation({
    mutationFn: async (tabs: string[]) => {
      if (!selectedWorkspace) return;
      if (tabs.length === 0) {
        throw new Error("Selecione pelo menos uma opção de menu para o setor.");
      }

      // Salva no localStorage como backup instantâneo
      if (typeof window !== 'undefined') {
        localStorage.setItem(`crtask_workspace_tabs_${selectedWorkspace}`, JSON.stringify(tabs));
      }

      const { error } = await supabase
        .from('workspaces')
        .update({ visible_tabs: tabs })
        .eq('id', selectedWorkspace);

      if (error) {
        if (error.message?.includes('visible_tabs') || error.code === '42703' || error.code === 'PGRST204') {
          alert(
            'Configuração de abas salva localmente com sucesso!\n\n' +
            'Para que todos os computadores e colaboradores sincronizem essa configuração pelo banco de dados, execute no Supabase SQL Editor:\n\n' +
            'ALTER TABLE public.workspaces ADD COLUMN IF NOT EXISTS visible_tabs JSONB DEFAULT \'["tabela", "kanban", "calendario", "rotina", "escala", "turnos"]\'::jsonb;'
          );
          return;
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_workspaces'] });
      queryClient.invalidateQueries({ queryKey: ['admin_current_workspace'] });
      queryClient.invalidateQueries({ queryKey: ['all_workspaces_meta'] });
      queryClient.invalidateQueries({ queryKey: ['board_access_check'] });
      alert(`Opções do menu do setor "${selectedWorkspaceName}" atualizadas com sucesso!`);
    },
    onError: (err: any) => {
      alert('Erro ao atualizar opções de menu: ' + err.message);
    }
  });

  const handleToggleTab = (tabId: string) => {
    setSelectedTabs(prev => {
      if (prev.includes(tabId)) {
        if (prev.length <= 1) {
          alert("Pelo menos uma opção do menu deve permanecer ativa.");
          return prev;
        }
        return prev.filter(t => t !== tabId);
      } else {
        return [...prev, tabId];
      }
    });
  };

  // 5. Adicionar/Alocar Usuário ao Workspace
  const addMember = useMutation({
    mutationFn: async () => {
      if (!selectedWorkspace || !selectedUser) return;
      
      const targetUser = profiles?.find((p: any) => p.id === selectedUser);
      // Se não for admin, garante exclusividade de 1 setor
      if (targetUser?.role !== 'admin') {
        await supabase.from('workspace_members').delete().eq('user_id', selectedUser);
      }
      
      const { error } = await supabase.from('workspace_members').insert([
        { workspace_id: selectedWorkspace, user_id: selectedUser, role: 'Membro' }
      ]);
      if (error) throw error;
    },
    onSuccess: () => {
      alert('Usuário alocado ao setor com sucesso!');
      queryClient.invalidateQueries({ queryKey: ['admin_workspace_members'] });
      setSelectedUser('');
    },
    onError: (err: any) => {
      alert('Erro ao alocar usuário no setor: ' + err.message);
    }
  });

  // 5.5 Remover Usuário do Workspace
  const removeMember = useMutation({
    mutationFn: async ({ workspace_id, user_id }: { workspace_id: string, user_id: string }) => {
      const { error } = await supabase.from('workspace_members').delete().match({ workspace_id, user_id });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_workspace_members'] });
    }
  });

  // 6. Mudar permissão de usuário (Apenas Admin)
  const toggleRole = useMutation({
    mutationFn: async ({ userId, newRole }: { userId: string, newRole: string }) => {
      if (!isAdmin) throw new Error("Apenas administradores podem alterar funções de usuários.");
      const { error } = await supabase.from('profiles').update({ role: newRole }).eq('id', userId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin_profiles'] });
    }
  });

  if (userRole === null) return <div className="p-10 text-center text-slate-500 font-medium">Verificando permissões...</div>;

  if (!hasAccess) {
    return (
      <div className="p-10 flex flex-col items-center justify-center h-full w-full bg-slate-50">
        <ShieldAlert className="w-20 h-20 text-red-500 mb-4" />
        <h1 className="text-2xl font-bold text-slate-800">Acesso Negado</h1>
        <p className="text-slate-500 mt-2">Você precisa ter função de Líder de Setor ou Administrador para acessar esta página.</p>
        <Link href="/" className="mt-6 bg-blue-600 text-white px-6 py-2 rounded-lg font-medium hover:bg-blue-700 transition-colors">Voltar ao Início</Link>
      </div>
    );
  }

  const selectedWorkspaceName = workspaces?.find(w => w.id === selectedWorkspace)?.name || 'Seu Setor';
  const activeVisibilityMode = currentWorkspace?.visibility_mode || 'own_only';

  return (
    <div className="w-full h-full overflow-y-auto bg-slate-50 dark:bg-[#0b0e17] text-slate-900 dark:text-slate-100 p-6 md:p-10">
      <div className="max-w-6xl mx-auto pb-16">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <ShieldCheck className="w-8 h-8 text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h1 className="text-2xl md:text-3xl font-black text-slate-800 dark:text-white">
                {isAdmin ? 'Painel de Administração Global' : `Gestão do Setor: ${selectedWorkspaceName}`}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isAdmin ? 'Acompanhe a visão geral de cada setor, configure privacidade, gerencie membros e defina permissões.' : 'Acompanhe o desempenho do setor, aloque membros e configure regras de privacidade dos quadros.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start md:self-auto">
            {/* Seletor rápido de Setor para Administrador no topo */}
            {isAdmin && workspaces && workspaces.length > 0 && (
              <div className="flex items-center gap-2 bg-white dark:bg-[#131929] border border-slate-200 dark:border-white/[0.08] px-3.5 py-2 rounded-xl shadow-xs">
                <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Setor:</span>
                <select
                  value={selectedWorkspace}
                  onChange={(e) => setSelectedWorkspace(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-800 dark:text-white outline-none cursor-pointer"
                >
                  {workspaces.map((w: any) => (
                    <option key={w.id} value={w.id} className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <Link 
              href="/admin/reports" 
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl font-bold flex items-center gap-2 transition-colors shadow-sm text-xs shrink-0"
            >
              <BarChart3 className="w-4 h-4" />
              Relatórios e Insights
            </Link>
          </div>
        </div>

        {/* Abas Principais: Visão Geral do Setor & Configurações */}
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-white/[0.08] mb-6">
          <button
            type="button"
            onClick={() => handleSwitchAdminTab('visao_geral')}
            className={`flex items-center gap-2 px-5 py-3 font-bold text-sm border-b-2 transition-all cursor-pointer ${
              adminTab === 'visao_geral'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-950/30 rounded-t-xl'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" />
            <span>Visão Geral do Setor</span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300">
              {selectedWorkspaceName}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchAdminTab('configuracoes')}
            className={`flex items-center gap-2 px-5 py-3 font-bold text-sm border-b-2 transition-all cursor-pointer ${
              adminTab === 'configuracoes'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-blue-50/50 dark:bg-blue-950/30 rounded-t-xl'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Settings2 className="w-4 h-4" />
            <span>Configurações e Membros</span>
          </button>
        </div>

        {adminTab === 'visao_geral' ? (
          <SectorOverviewDashboard
            workspaceId={selectedWorkspace}
            workspaceName={selectedWorkspaceName}
            userRole={userRole}
            onNavigateToConfig={() => handleSwitchAdminTab('configuracoes')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          
          {/* Bloco 1: Criar Setor (Apenas Admin) */}
          {isAdmin && (
            <div className="bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] flex flex-col justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-800 dark:text-white mb-1 flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  1. Criar Novo Setor
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Adicione um novo setor/workspace à organização.</p>
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    placeholder="Ex: Comercial, Operacional"
                    value={newWorkspaceName}
                    onChange={(e) => setNewWorkspaceName(e.target.value)}
                    className="flex-1 px-4 py-2 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-lg outline-none focus:border-blue-500 text-sm"
                  />
                  <button 
                    onClick={() => createWorkspace.mutate(newWorkspaceName)}
                    disabled={!newWorkspaceName || createWorkspace.isPending}
                    className="bg-blue-600 text-white px-4 py-2 rounded-lg font-medium text-sm hover:bg-blue-700 disabled:opacity-50 cursor-pointer transition-colors"
                  >
                    Criar
                  </button>
                </div>
              </div>

              <div className="mt-6">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Setores Existentes:</h3>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-48 overflow-y-auto">
                  {workspaces?.map((w: any) => (
                    <li key={w.id} className="p-3 text-sm text-slate-700 dark:text-slate-200 font-medium flex items-center justify-between">
                      <span>{w.name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Bloco 2: Alocar Usuário no Setor (Admin + Líder de Setor) */}
          <div className={`bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] ${!isAdmin ? 'md:col-span-2' : ''}`}>
            <h2 className="text-lg font-bold text-slate-800 dark:text-white mb-1 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-green-600 dark:text-green-400" />
              {isAdmin ? '2. Alocar Usuário no Setor' : 'Alocar Usuário no Seu Setor'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              Selecione o usuário cadastrado para vincular diretamente ao setor correspondente.
            </p>
            
            <div className="flex flex-col gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Setor Alvo</label>
                {isAdmin ? (
                  <select 
                    value={selectedWorkspace}
                    onChange={(e) => setSelectedWorkspace(e.target.value)}
                    className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl outline-none text-sm focus:border-blue-500"
                  >
                    <option value="">-- Escolha um setor --</option>
                    {workspaces?.map((w: any) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                ) : (
                  <div className="w-full px-4 py-2.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 rounded-xl text-sm font-bold text-slate-700 dark:text-slate-200">
                    {selectedWorkspaceName}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">Selecione o Usuário</label>
                <select 
                  value={selectedUser}
                  onChange={(e) => setSelectedUser(e.target.value)}
                  className="w-full px-4 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl outline-none text-sm focus:border-blue-500"
                >
                  <option value="">-- Escolha um usuário --</option>
                  {profiles?.map((p: any) => (
                    <option key={p.id} value={p.id}>{p.email} ({p.role === 'admin' ? 'Admin' : p.role === 'leader' ? 'Líder' : 'Membro'})</option>
                  ))}
                </select>
              </div>

              <button 
                onClick={() => addMember.mutate()}
                disabled={!selectedWorkspace || !selectedUser || addMember.isPending}
                className="mt-2 bg-emerald-600 text-white px-4 py-3 rounded-xl font-bold text-sm hover:bg-emerald-700 disabled:opacity-50 cursor-pointer transition-colors shadow-xs"
              >
                Definir Setor deste Usuário
              </button>
            </div>

            {selectedWorkspace && (
              <div className="mt-6 border-t border-slate-100 dark:border-slate-800 pt-4">
                <h3 className="text-xs font-bold text-slate-400 dark:text-slate-400 uppercase tracking-wider mb-2">
                  Membros alocados em "{selectedWorkspaceName}":
                </h3>
                <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-48 overflow-y-auto">
                  {workspaceMembers?.filter((m: any) => m.workspace_id === selectedWorkspace).map((m: any) => {
                    const profile = profiles?.find((p: any) => p.id === m.user_id);
                    return (
                      <li key={m.user_id} className="p-3 text-sm text-slate-700 dark:text-slate-200 flex justify-between items-center hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">{profile?.email || 'Usuário desconhecido'}</span>
                          {profile?.role === 'leader' && <span className="text-[10px] bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 font-bold px-2 py-0.5 rounded-full border border-purple-200 dark:border-purple-800">Líder</span>}
                          {profile?.role === 'admin' && <span className="text-[10px] bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 font-bold px-2 py-0.5 rounded-full border border-blue-200 dark:border-blue-800">Admin</span>}
                        </div>
                        <button 
                          onClick={() => {
                            if(confirm(`Remover "${profile?.email}" do setor "${selectedWorkspaceName}"?`)) {
                              removeMember.mutate({ workspace_id: selectedWorkspace, user_id: m.user_id });
                            }
                          }}
                          className="text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/50 p-1.5 rounded-lg transition-colors cursor-pointer text-xs font-semibold flex items-center gap-1"
                          title="Remover Acesso"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remover
                        </button>
                      </li>
                    );
                  })}
                  {workspaceMembers?.filter((m: any) => m.workspace_id === selectedWorkspace).length === 0 && (
                    <li className="p-3 text-sm text-slate-400 italic">Nenhum usuário alocado neste setor ainda.</li>
                  )}
                </ul>
              </div>
            )}
          </div>

          {/* Bloco 3: Regras de Privacidade e Visibilidade de Quadros no Setor */}
          {selectedWorkspace && (
            <div className="bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] md:col-span-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-2">
                <h2 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
                  <Eye className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                  Privacidade dos Quadros no Setor: "{selectedWorkspaceName}"
                </h2>
                <span className="text-xs px-3 py-1 rounded-full font-bold bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 self-start md:self-auto">
                  Configuração de Visibilidade
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-6">
                Defina como os membros comuns (`user`) enxergam os quadros dos colegas e dos líderes neste setor.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Opção 1: own_only */}
                <div 
                  onClick={() => updateVisibilityMode.mutate('own_only')}
                  className={`p-5 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                    activeVisibilityMode === 'own_only'
                      ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40 shadow-xs ring-2 ring-blue-600/20'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="p-2.5 bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 rounded-xl"><Lock className="w-5 h-5" /></span>
                      {activeVisibilityMode === 'own_only' && (
                        <span className="text-[10px] font-extrabold bg-blue-600 text-white px-2.5 py-0.5 rounded-full">ATIVO</span>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm mb-1.5">Apenas Próprio Quadro</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Cada usuário comum acessa estritamente seu próprio quadro. Líderes continuam visualizando todos os quadros.
                    </p>
                  </div>
                </div>

                {/* Opção 2: all_except_leaders */}
                <div 
                  onClick={() => updateVisibilityMode.mutate('all_except_leaders')}
                  className={`p-5 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                    activeVisibilityMode === 'all_except_leaders'
                      ? 'border-purple-600 bg-purple-50/60 dark:bg-purple-950/40 shadow-xs ring-2 ring-purple-600/20'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="p-2.5 bg-purple-100 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 rounded-xl"><UserCheck className="w-5 h-5" /></span>
                      {activeVisibilityMode === 'all_except_leaders' && (
                        <span className="text-[10px] font-extrabold bg-purple-600 text-white px-2.5 py-0.5 rounded-full">ATIVO</span>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm mb-1.5">Todos Menos Líderes</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Usuários enxergam os quadros de todos os colegas do setor, <strong>exceto os quadros pertencentes aos Líderes</strong>.
                    </p>
                  </div>
                </div>

                {/* Opção 3: all_vs_all */}
                <div 
                  onClick={() => updateVisibilityMode.mutate('all_vs_all')}
                  className={`p-5 rounded-2xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                    activeVisibilityMode === 'all_vs_all'
                      ? 'border-emerald-600 bg-emerald-50/60 dark:bg-emerald-950/40 shadow-xs ring-2 ring-emerald-600/20'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 bg-white dark:bg-slate-900/60'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="p-2.5 bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 rounded-xl"><Globe className="w-5 h-5" /></span>
                      {activeVisibilityMode === 'all_vs_all' && (
                        <span className="text-[10px] font-extrabold bg-emerald-600 text-white px-2.5 py-0.5 rounded-full">ATIVO</span>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm mb-1.5">Todos x Todos</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Visibilidade total no setor. Todos os usuários enxergam e navegam entre os quadros de todos os membros.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bloco: Opções do Menu e Abas dos Quadros no Setor */}
          {selectedWorkspace && (
            <div className="bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] md:col-span-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                    <LayoutGrid className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-slate-800 dark:text-white">
                      Opções do Menu e Abas dos Quadros: "{selectedWorkspaceName}"
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Escolha exatamente quais opções e abas de navegação estarão visíveis nos quadros deste setor.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start md:self-auto">
                  <button
                    type="button"
                    onClick={() => setSelectedTabs(['tabela', 'kanban', 'calendario', 'rotina', 'escala', 'turnos'])}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    Marcar Todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedTabs(['tabela', 'kanban', 'calendario'])}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                  >
                    Apenas Padrão (3)
                  </button>
                </div>
              </div>

              {/* Grid com os 6 cards de abas */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 my-5">
                {AVAILABLE_MENU_TABS.map(tab => {
                  const isChecked = selectedTabs.includes(tab.id);
                  return (
                    <div
                      key={tab.id}
                      onClick={() => handleToggleTab(tab.id)}
                      className={`p-4 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                        isChecked 
                          ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/40 shadow-xs' 
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-600 opacity-75'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-1.5">
                            {tab.label}
                            {tab.sublabel && <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">{tab.sublabel}</span>}
                          </span>
                          <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                            isChecked 
                              ? 'bg-blue-600 text-white' 
                              : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                          }`}>
                            {isChecked ? 'VISÍVEL' : 'OCULTO'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          {tab.description}
                        </p>
                      </div>
                      <div className="mt-3 pt-2.5 border-t border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between text-xs font-medium">
                        <span className={isChecked ? 'text-blue-700 dark:text-blue-400 font-semibold' : 'text-slate-400 dark:text-slate-500'}>
                          {isChecked ? 'Ativo no setor' : 'Inativo no setor'}
                        </span>
                        <div className={`w-4 h-4 rounded flex items-center justify-center border transition-colors ${
                          isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                        }`}>
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {selectedTabs.length} de {AVAILABLE_MENU_TABS.length} opções habilitadas para {selectedWorkspaceName}.
                </span>
                <button
                  type="button"
                  disabled={updateWorkspaceTabs.isPending || selectedTabs.length === 0}
                  onClick={() => updateWorkspaceTabs.mutate(selectedTabs)}
                  className="w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-xl transition-colors shadow-sm disabled:opacity-50 cursor-pointer flex items-center justify-center gap-2"
                >
                  {updateWorkspaceTabs.isPending ? 'Salvando...' : 'Salvar Opções de Menu deste Setor'}
                </button>
              </div>
            </div>
          )}

          {/* Bloco 3.8: Gerenciamento de Quadros do Setor (Renomear e Excluir) */}
          {hasAccess && selectedWorkspace && (
            <div className="bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] md:col-span-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
                <h2 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
                  <LayoutGrid className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  <span>Gerenciamento de Quadros: "{selectedWorkspaceName}"</span>
                </h2>
                <span className="text-xs px-3 py-1 rounded-full font-bold bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 self-start sm:self-auto">
                  {isAdmin ? 'Administração Completa' : 'Gestão de Quadros do Setor'}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
                Configure a visibilidade de cada quadro (para todos ou colaboradores específicos), renomeie quadros existentes{isAdmin ? ' ou exclua quadros obsoletos/de teste com segurança' : '.'}
              </p>

              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                {adminBoards && adminBoards.length > 0 ? (
                  adminBoards.map((b: any) => {
                    const creator = profiles?.find((p: any) => p.id === b.created_by || p.email === b.created_by);
                    const isEditingThis = editingAdminBoardId === b.id;

                    return (
                      <div key={b.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs shrink-0">
                            <LayoutGrid className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            {isEditingThis ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const trimmed = editingAdminBoardName.trim();
                                  if (!trimmed || trimmed === (b.name || '').trim()) {
                                    setEditingAdminBoardId(null);
                                    setEditingAdminBoardName('');
                                    return;
                                  }
                                  renameBoardMutation.mutate({ board: b, newName: trimmed });
                                }}
                                className="flex items-center gap-2 max-w-md"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingAdminBoardName}
                                  disabled={renameBoardMutation.isPending}
                                  onChange={(e) => setEditingAdminBoardName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingAdminBoardId(null);
                                      setEditingAdminBoardName('');
                                    }
                                  }}
                                  onFocus={(e) => e.currentTarget.select()}
                                  className="flex-1 px-2.5 py-1 text-sm font-bold bg-white dark:bg-slate-900 border border-blue-500 rounded-lg text-slate-900 dark:text-white outline-none"
                                  placeholder="Novo nome do quadro..."
                                />
                                <button
                                  type="submit"
                                  disabled={renameBoardMutation.isPending}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 shrink-0"
                                  title="Salvar novo nome"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Salvar</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingAdminBoardId(null);
                                    setEditingAdminBoardName('');
                                  }}
                                  disabled={renameBoardMutation.isPending}
                                  className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
                                  title="Cancelar"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            ) : (
                              <>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-sm font-bold text-slate-800 dark:text-white truncate">
                                    {b.name}
                                  </span>
                                  {(() => {
                                    const vis = getBoardVisibilityBadgeMeta(b);
                                    const pillClass =
                                      vis.tone === 'emerald'
                                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                                        : vis.tone === 'blue'
                                        ? 'bg-blue-50 dark:bg-indigo-500/15 text-blue-700 dark:text-indigo-300 border-blue-200 dark:border-indigo-500/30'
                                        : vis.tone === 'amber'
                                        ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700';
                                    return (
                                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${pillClass}`}>
                                        {vis.shortLabel}
                                      </span>
                                    );
                                  })()}
                                </div>
                                <span className="text-xs text-slate-400 dark:text-slate-400 truncate block">
                                  Criado por: {creator?.email || 'Sistema'}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {!isEditingThis && (
                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto flex-wrap">
                            <button
                              type="button"
                              onClick={() => setVisibilityModalBoard(b)}
                              className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                              title="Escolher quem pode ver este quadro"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Visibilidade</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingAdminBoardId(b.id);
                                setEditingAdminBoardName(b.name || '');
                              }}
                              className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                              title="Renomear quadro"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>Renomear</span>
                            </button>

                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (confirm(`ATENÇÃO ADMINISTRADOR:\n\nTem certeza absoluta que deseja excluir o quadro "${b.name}"?\nTodas as tarefas deste quadro serão excluídas permanentemente.`)) {
                                    deleteBoardMutation.mutate(b.id);
                                  }
                                }}
                                disabled={deleteBoardMutation.isPending}
                                className="px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0"
                                title="Excluir quadro definitivamente"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Excluir Quadro</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <div className="p-6 text-center text-xs text-slate-400 italic">
                    Nenhum quadro encontrado neste setor.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Bloco 4: Controle de Contas (Desativar/Reativar) e Funções Globais */}
          {hasAccess && (
            <div className="bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] md:col-span-2">
              {(() => {
                const allAccounts: any[] = managedUsersData?.users || (profiles || []).map((p: any) => ({
                  ...p,
                  is_deactivated: false,
                  last_sign_in_at: null
                }));
                const accountLogs: any[] = managedUsersData?.logs || [];
                const currentAuthUserId = managedUsersData?.currentUserId || null;
                const activeCount = allAccounts.filter(u => !u.is_deactivated).length;
                const deactivatedCount = allAccounts.filter(u => u.is_deactivated).length;
                const q = accountSearch.trim().toLowerCase();
                const filteredAccounts = allAccounts.filter((u) => {
                  if (accountFilter === 'active' && u.is_deactivated) return false;
                  if (accountFilter === 'deactivated' && !u.is_deactivated) return false;
                  if (q && !(u.email || '').toLowerCase().includes(q)) return false;
                  return true;
                });
                const filteredLogs = accountLogs.filter((l) => {
                  if (!q) return true;
                  return (
                    (l.target_email || '').toLowerCase().includes(q) ||
                    (l.actor_email || '').toLowerCase().includes(q) ||
                    (l.reason || '').toLowerCase().includes(q)
                  );
                });

                return (
                  <>
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-2">
                      <div>
                        <h2 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
                          <Users className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
                          <span>{isAdmin ? '4. Controle de Contas, Funções e Permissões' : 'Gestão de Contas de Colaboradores'}</span>
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {isAdmin
                            ? 'Remova ou desative contas de colaboradores, acompanhe o histórico de ações e gerencie funções globais.'
                            : 'Remova ou desative contas de colaboradores do seu setor e acompanhe o log de movimentações.'}
                        </p>
                      </div>

                      <div className="flex items-center flex-wrap gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl border border-slate-200 dark:border-slate-700 self-start md:self-auto">
                        <button
                          type="button"
                          onClick={() => setAccountFilter('active')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            accountFilter === 'active'
                              ? 'bg-emerald-600 text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          Ativos ({activeCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountFilter('deactivated')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            accountFilter === 'deactivated'
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          Desativados ({deactivatedCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountFilter('all')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                            accountFilter === 'all'
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          Todos ({allAccounts.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountFilter('logs')}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1 ${
                            accountFilter === 'logs'
                              ? 'bg-indigo-600 text-white shadow-xs'
                              : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
                          }`}
                        >
                          <History className="w-3.5 h-3.5" />
                          <span>Log ({accountLogs.length})</span>
                        </button>
                      </div>
                    </div>

                    <div className="relative mb-4 max-w-md">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={accountSearch}
                        onChange={(e) => setAccountSearch(e.target.value)}
                        placeholder={accountFilter === 'logs' ? 'Filtrar log por e-mail ou motivo...' : 'Buscar colaborador por e-mail...'}
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f172a] text-slate-800 dark:text-white outline-none focus:border-blue-500"
                      />
                    </div>

                    {accountFilter === 'logs' ? (
                      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredLogs.length === 0 ? (
                          <div className="py-8 text-center text-xs text-slate-400 italic">
                            Nenhum registro de desativação, reativação ou remoção de conta encontrado.
                          </div>
                        ) : (
                          filteredLogs.map((log: any) => {
                            const isDeleted = log.action_type === 'EXCLUIDA';
                            const isDeact = log.action_type === 'DESATIVADA';
                            return (
                              <div key={log.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                                <div className="flex items-start gap-3 min-w-0">
                                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border shrink-0 mt-0.5 ${
                                    isDeleted
                                      ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/30'
                                      : isDeact
                                      ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                                      : 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                                  }`}>
                                    {isDeleted ? 'Removida' : isDeact ? 'Desativada' : 'Reativada'}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-bold text-slate-800 dark:text-white truncate">
                                      Conta: <span className="text-blue-700 dark:text-indigo-300">{log.target_email}</span>
                                    </p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                      Por <strong>{log.actor_email}</strong>
                                      {log.reason && <> • Motivo: <span className="italic text-slate-600 dark:text-slate-300">&ldquo;{log.reason}&rdquo;</span></>}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[11px] font-medium text-slate-400 whitespace-nowrap self-end sm:self-center">
                                  {log.created_at
                                    ? new Date(log.created_at).toLocaleString('pt-BR', {
                                        day: '2-digit',
                                        month: '2-digit',
                                        year: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit'
                                      })
                                    : '-'}
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 text-xs uppercase tracking-wider">
                            <th className="pb-3 font-semibold">Colaborador</th>
                            <th className="pb-3 font-semibold">Status</th>
                            {isAdmin && <th className="pb-3 font-semibold">Função Atribuída</th>}
                            <th className="pb-3 font-semibold">Último Acesso</th>
                            <th className="pb-3 font-semibold text-right">Ações na Conta</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                          {isLoadingManagedUsers ? (
                            <tr>
                              <td colSpan={isAdmin ? 5 : 4} className="py-8 text-center text-xs text-slate-400">
                                Carregando contas de colaboradores...
                              </td>
                            </tr>
                          ) : filteredAccounts.length === 0 ? (
                            <tr>
                              <td colSpan={isAdmin ? 5 : 4} className="py-8 text-center text-xs text-slate-400 italic">
                                Nenhum colaborador encontrado com este filtro.
                              </td>
                            </tr>
                          ) : (
                            filteredAccounts.map((p: any) => {
                              const isSelf = currentAuthUserId && p.id === currentAuthUserId;
                              const isDeactivated = Boolean(p.is_deactivated);
                              const canToggleThisUser =
                                !isSelf &&
                                (isAdmin || (p.role !== 'admin' && p.role !== 'leader'));
                              const isBusy =
                                togglingUserId === p.id &&
                                (toggleUserStatusMutation.isPending || deleteUserMutation.isPending);

                              return (
                                <tr
                                  key={p.id}
                                  className={`transition-colors ${
                                    isDeactivated
                                      ? 'bg-amber-50/40 dark:bg-amber-950/15 hover:bg-amber-50/70 dark:hover:bg-amber-950/25'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                  }`}
                                >
                                  <td className="py-3 pr-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      {p.avatar_url ? (
                                        <img
                                          src={p.avatar_url}
                                          alt={p.email}
                                          className={`w-7 h-7 rounded-full object-cover shrink-0 ${isDeactivated ? 'grayscale opacity-60' : ''}`}
                                        />
                                      ) : (
                                        <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold uppercase shrink-0 ${
                                          isDeactivated
                                            ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300'
                                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                                        }`}>
                                          {(p.email || 'U').slice(0, 2)}
                                        </div>
                                      )}
                                      <div className="min-w-0">
                                        <span className={`font-medium block truncate ${
                                          isDeactivated ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-800 dark:text-slate-200'
                                        }`}>
                                          {p.email}
                                        </span>
                                        {isSelf && (
                                          <span className="text-[10px] font-bold text-blue-600 dark:text-indigo-400">
                                            (Sua conta)
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </td>

                                  <td className="py-3 pr-3">
                                    {isDeactivated ? (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                        Desativada
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        Ativa
                                      </span>
                                    )}
                                  </td>

                                  {isAdmin && (
                                    <td className="py-3 pr-3">
                                      <select
                                        value={p.role || 'user'}
                                        onChange={(e) => toggleRole.mutate({ userId: p.id, newRole: e.target.value })}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold outline-none cursor-pointer border transition-colors ${p.role === 'admin' ? 'bg-blue-50 dark:bg-blue-950/70 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300' : p.role === 'leader' ? 'bg-purple-50 dark:bg-purple-950/70 border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300' : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                                      >
                                        <option value="user" className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200">Usuário Padrão</option>
                                        <option value="leader" className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200">Líder de Setor</option>
                                        <option value="admin" className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200">Administrador Global</option>
                                      </select>
                                    </td>
                                  )}

                                  <td className="py-3 pr-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    {p.last_sign_in_at
                                      ? new Date(p.last_sign_in_at).toLocaleString('pt-BR', {
                                          day: '2-digit',
                                          month: '2-digit',
                                          year: 'numeric',
                                          hour: '2-digit',
                                          minute: '2-digit'
                                        })
                                      : 'Nunca acessou'}
                                  </td>

                                  <td className="py-3 text-right">
                                    {canToggleThisUser ? (
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        {isDeactivated ? (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              setAccountActionModal({
                                                action: 'reactivate',
                                                user: { id: p.id, email: p.email, avatar_url: p.avatar_url, role: p.role }
                                              })
                                            }
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                          >
                                            <RotateCcw className="w-3.5 h-3.5" />
                                            <span>Reativar</span>
                                          </button>
                                        ) : (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() =>
                                              setAccountActionModal({
                                                action: 'deactivate',
                                                user: { id: p.id, email: p.email, avatar_url: p.avatar_url, role: p.role }
                                              })
                                            }
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                            title="Pausar acesso (pode reativar depois)"
                                          >
                                            <UserX className="w-3.5 h-3.5" />
                                            <span>Desativar</span>
                                          </button>
                                        )}

                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() =>
                                            setAccountActionModal({
                                              action: 'delete',
                                              user: { id: p.id, email: p.email, avatar_url: p.avatar_url, role: p.role }
                                            })
                                          }
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 hover:bg-rose-100 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                                          title="Remover conta definitivamente do sistema"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                          <span>Remover</span>
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[11px] text-slate-400 italic">
                                        {isSelf ? 'Conta atual' : 'Protegido'}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                    )}
                  </>
                );
              })()}
            </div>
          )}

          {/* Bloco Gestão de Escalas SLA de Atendimento */}
          {hasAccess && (
            <div className="bg-white dark:bg-[#131929] p-6 rounded-2xl shadow-sm border border-slate-200 dark:border-white/[0.08] md:col-span-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-800 dark:text-white mb-1 flex items-center gap-2">
                    <Headset className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                    Gestão de Escalas SLA de Atendimento
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Verifique os colaboradores escalados, altere plantonistas e horários ou retire escalas de atendimento SLA.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSlaManagementOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs flex items-center gap-2 transition-all shadow-sm cursor-pointer shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Abrir Painel Escalas SLA</span>
                </button>
              </div>
            </div>
          )}

        </div>
      )}
      </div>

      {/* Modal de Gestão Administrativa de Escalas SLA */}
      <SlaManagementModal
        isOpen={isSlaManagementOpen}
        onClose={() => setIsSlaManagementOpen(false)}
        workspaceId={selectedWorkspace || leaderWorkspaceIds[0]}
      />

      {/* Modal de Controle de Visibilidade por Quadro (Líder de Setor e Admin) */}
      <BoardVisibilityModal
        board={visibilityModalBoard}
        isOpen={!!visibilityModalBoard}
        onClose={() => setVisibilityModalBoard(null)}
      />

      {/* Modal Integrado de Desativar / Reativar / Remover Conta */}
      <AccountActionModal
        isOpen={!!accountActionModal}
        action={accountActionModal?.action || null}
        user={accountActionModal?.user || null}
        isLoading={toggleUserStatusMutation.isPending || deleteUserMutation.isPending}
        onClose={() => setAccountActionModal(null)}
        onConfirm={(reason) => {
          if (!accountActionModal) return;
          if (accountActionModal.action === 'delete') {
            deleteUserMutation.mutate({ userId: accountActionModal.user.id, reason });
          } else {
            toggleUserStatusMutation.mutate({
              userId: accountActionModal.user.id,
              deactivate: accountActionModal.action === 'deactivate',
              reason
            });
          }
        }}
      />

      {/* Toast Integrado de Feedback */}
      {adminToast && (
        <div
          className={`fixed bottom-5 right-5 z-[10001] max-w-sm px-4 py-3 rounded-2xl shadow-2xl border flex items-center gap-3 text-xs font-bold animate-in fade-in slide-in-from-bottom-3 duration-200 ${
            adminToast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          <span className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center shrink-0">
            {adminToast.type === 'success' ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : <X className="w-3.5 h-3.5 stroke-[3]" />}
          </span>
          <span className="flex-1 leading-snug">{adminToast.message}</span>
          <button
            type="button"
            onClick={() => setAdminToast(null)}
            className="p-1 rounded-lg hover:bg-white/15 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
