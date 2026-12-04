import { QueryClient } from '@tanstack/react-query';
import { supabase, getFastUser } from './supabaseClient';
import { isPersonalBoardOfUser, hasAssigneeEmail, normalizeStr, type BoardVisibilityScope } from './privacy';

/**
 * Busca todas as tarefas pertencentes ao quadro atual + tarefas criadas em outros quadros
 * (ex: quadro de um Líder) que foram compartilhadas/atribuídas ao dono deste quadro na coluna Responsável.
 */
export async function fetchBoardTasksWithShared(
  boardId: string,
  queryClient: QueryClient
): Promise<any[]> {
  // 1. Busca tarefas locais do quadro + metadados em paralelo (usando cache quando disponível)
  const cachedAccess: any = queryClient.getQueryData(['board_access_check', boardId]);
  const cachedBoardInfo: any = queryClient.getQueryData(['board_info', boardId]);
  const cachedProfiles: any[] | undefined = queryClient.getQueryData(['all_profiles']);

  const [localRes, boardMeta, profiles, currentUser] = await Promise.all([
    supabase
      .from('tasks')
      .select('*, task_updates(id)')
      .eq('board_id', boardId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true }),
    cachedAccess?.board
      ? Promise.resolve(cachedAccess.board)
      : cachedBoardInfo?.name && cachedBoardInfo?.created_by !== undefined
      ? Promise.resolve(cachedBoardInfo)
      : supabase
          .from('boards')
          .select('id, name, workspace_id, created_by')
          .eq('id', boardId)
          .maybeSingle()
          .then(r => r.data),
    cachedProfiles
      ? Promise.resolve(cachedProfiles)
      : queryClient.fetchQuery({
          queryKey: ['all_profiles'],
          queryFn: async () => {
            const { data } = await supabase
              .from('profiles')
              .select('id, email, avatar_url, role, receive_emails')
              .order('email');
            return data || [];
          },
          staleTime: 5 * 60 * 1000
        }),
    getFastUser()
  ]);

  if (localRes.error) throw localRes.error;
  const localTasks = localRes.data || [];

  if (!boardMeta?.name) {
    return localTasks;
  }

  const normName = normalizeStr(boardMeta.name);
  const isGeneralBoard =
    normName.includes('projeto') ||
    normName.includes('panorama') ||
    normName.includes('geral');

  if (isGeneralBoard) {
    return localTasks;
  }

  // 2. Identifica o(s) e-mail(s) do colaborador dono deste quadro (apenas quadros pessoais pelo nome,
  // evitando puxar tarefas atribuídas ao criador em quadros novos/temáticos)
  const ownerEmailSet = new Set<string>();

  for (const profile of profiles || []) {
    if (!profile?.email) continue;
    if (isPersonalBoardOfUser(boardMeta.name, profile.email)) {
      const effectiveEmail =
        profile.email === 'ruan.dalsom@crexpresstransportessp.com.br'
          ? 'ruan.dalsom@masterdeliveryexpress.com.br'
          : profile.email;
      ownerEmailSet.add(effectiveEmail.trim().toLowerCase());
    }
  }

  if (currentUser?.email && isPersonalBoardOfUser(boardMeta.name, currentUser.email)) {
    const effectiveEmail =
      currentUser.email === 'ruan.dalsom@crexpresstransportessp.com.br'
        ? 'ruan.dalsom@masterdeliveryexpress.com.br'
        : currentUser.email;
    ownerEmailSet.add(effectiveEmail.trim().toLowerCase());
  }

  const ownerEmails = Array.from(ownerEmailSet);
  if (ownerEmails.length === 0) {
    return localTasks;
  }

  // 3. Busca tarefas em outros quadros onde o dono deste quadro foi marcado como Responsável
  const orFilter = ownerEmails.map(email => `assignee_email.ilike.%${email}%`).join(',');

  const { data: extData, error: extError } = await supabase
    .from('tasks')
    .select('*, task_updates(id), boards:board_id(id, name, workspace_id)')
    .neq('board_id', boardId)
    .or(orFilter)
    .order('created_at', { ascending: false });

  if (extError || !extData || extData.length === 0) {
    return localTasks;
  }

  const localIds = new Set(localTasks.map((t: any) => t.id));

  const sharedTasks = extData
    .filter((t: any) => {
      if (localIds.has(t.id)) return false;
      if (t.is_routine || t.task_type === 'Rotina') return false;
      return ownerEmails.some(ownerEmail => hasAssigneeEmail(t.assignee_email, ownerEmail));
    })
    .map((t: any) => {
      const boardObj = Array.isArray(t.boards) ? t.boards[0] : t.boards;
      return {
        ...t,
        is_external: true,
        external_board_name: boardObj?.name || 'Compartilhada',
        external_board_id: boardObj?.id || t.board_id
      };
    });

  return [...localTasks, ...sharedTasks];
}

export interface RenameBoardInput {
  boardId: string;
  currentName?: string | null;
  newName: string;
  queryClient: QueryClient;
}

/**
 * Renomeia um quadro via API autenticada e atualiza os caches locais da aplicação.
 */
export async function renameBoard({
  boardId,
  currentName,
  newName,
  queryClient
}: RenameBoardInput): Promise<{ id: string; name: string; created_by?: string | null; workspace_id?: string | null }> {
  const trimmedName = newName.trim();
  if (!trimmedName) {
    throw new Error('O nome do quadro não pode ficar vazio.');
  }

  if (trimmedName === (currentName || '').trim()) {
    return { id: boardId, name: trimmedName };
  }

  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Sessão expirada. Faça login novamente para renomear o quadro.');
  }

  const response = await fetch('/api/boards/rename', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`
    },
    body: JSON.stringify({ boardId, newName: trimmedName })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result?.error || 'Não foi possível renomear o quadro.');
  }

  const updatedBoard = result?.board || { id: boardId, name: trimmedName };

  // Atualização otimista imediata dos caches principais
  queryClient.setQueriesData({ queryKey: ['sidebar_boards'] }, (old: any) => {
    if (!Array.isArray(old)) return old;
    return old.map((b: any) => (b.id === boardId ? { ...b, name: updatedBoard.name, created_by: updatedBoard.created_by ?? b.created_by } : b));
  });

  queryClient.setQueryData(['board_access_check', boardId], (old: any) => {
    if (!old?.board) return old;
    return {
      ...old,
      board: {
        ...old.board,
        name: updatedBoard.name,
        created_by: updatedBoard.created_by ?? old.board.created_by
      }
    };
  });

  queryClient.setQueryData(['board_info', boardId], (old: any) => {
    if (!old) return old;
    return { ...old, name: updatedBoard.name };
  });

  // Invalidação em segundo plano para garantir sincronia completa entre todas as abas
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['sidebar_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['board_access_check', boardId] }),
    queryClient.invalidateQueries({ queryKey: ['board_info', boardId] }),
    queryClient.invalidateQueries({ queryKey: ['board_workspace_roster', boardId] }),
    queryClient.invalidateQueries({ queryKey: ['board_workspace_shift', boardId] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_tasks'] }),
    queryClient.invalidateQueries({ queryKey: ['admin_boards_management'] }),
    queryClient.invalidateQueries({ queryKey: ['admin_all_tasks'] }),
    queryClient.invalidateQueries({ queryKey: ['my_work_clean'] })
  ]);

  return updatedBoard;
}

export async function updateBoardVisibility({
  boardId,
  visibilityScope,
  allowedUserIds,
  allowSharedEdit,
  queryClient
}: {
  boardId: string;
  visibilityScope: BoardVisibilityScope;
  allowedUserIds: string[];
  allowSharedEdit: boolean;
  queryClient: QueryClient;
}): Promise<any> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Sessão expirada. Faça login novamente para alterar a visibilidade.');
  }

  const response = await fetch('/api/boards/visibility', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`
    },
    body: JSON.stringify({
      boardId,
      visibilityScope,
      allowedUserIds,
      allowSharedEdit
    })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result?.error || 'Não foi possível salvar a visibilidade do quadro.');
  }

  const updatedBoard = result?.board;

  queryClient.setQueriesData({ queryKey: ['sidebar_boards'] }, (old: any) => {
    if (!Array.isArray(old)) return old;
    return old.map((b: any) =>
      b.id === boardId
        ? {
            ...b,
            visibility_scope: updatedBoard?.visibility_scope ?? visibilityScope,
            allowed_user_ids: updatedBoard?.allowed_user_ids ?? allowedUserIds,
            allow_shared_edit: updatedBoard?.allow_shared_edit ?? allowSharedEdit
          }
        : b
    );
  });

  queryClient.setQueryData(['board_access_check', boardId], (old: any) => {
    if (!old?.board) return old;
    return {
      ...old,
      board: {
        ...old.board,
        visibility_scope: updatedBoard?.visibility_scope ?? visibilityScope,
        allowed_user_ids: updatedBoard?.allowed_user_ids ?? allowedUserIds,
        allow_shared_edit: updatedBoard?.allow_shared_edit ?? allowSharedEdit
      }
    };
  });

  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['sidebar_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['board_access_check', boardId] }),
    queryClient.invalidateQueries({ queryKey: ['admin_boards_management'] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_boards'] })
  ]);

  return updatedBoard;
}

export async function deleteBoard({
  boardId,
  queryClient
}: {
  boardId: string;
  queryClient: QueryClient;
}): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    throw new Error('Sessão expirada. Faça login novamente para remover o quadro.');
  }

  const response = await fetch('/api/boards/delete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`
    },
    body: JSON.stringify({ boardId })
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(result?.error || 'Não foi possível remover o quadro.');
  }

  queryClient.setQueriesData({ queryKey: ['sidebar_boards'] }, (old: any) => {
    if (!Array.isArray(old)) return old;
    return old.filter((b: any) => b.id !== boardId);
  });

  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['sidebar_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_tasks'] }),
    queryClient.invalidateQueries({ queryKey: ['admin_boards_management'] }),
    queryClient.invalidateQueries({ queryKey: ['admin_all_tasks'] }),
    queryClient.invalidateQueries({ queryKey: ['my_work_clean'] })
  ]);
}

export async function duplicateBoard({
  boardId,
  boardName,
  workspaceId,
  includeTasks = true,
  queryClient
}: {
  boardId: string;
  boardName: string;
  workspaceId?: string | null;
  includeTasks?: boolean;
  queryClient: QueryClient;
}): Promise<{ id: string; name: string; workspace_id?: string | null }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }

  let resolvedWorkspaceId = workspaceId || null;
  if (!resolvedWorkspaceId) {
    const { data: sourceBoard } = await supabase
      .from('boards')
      .select('workspace_id')
      .eq('id', boardId)
      .maybeSingle();
    resolvedWorkspaceId = sourceBoard?.workspace_id || null;
  }

  if (!resolvedWorkspaceId) {
    throw new Error('Não foi possível identificar o setor deste quadro.');
  }

  const copyName = `${boardName.trim()} (Cópia)`;
  let insertResult = await supabase
    .from('boards')
    .insert([{ name: copyName, workspace_id: resolvedWorkspaceId, created_by: user.id }])
    .select('id, name, workspace_id, created_by')
    .single();

  if (insertResult.error && insertResult.error.message?.includes('created_by')) {
    insertResult = await supabase
      .from('boards')
      .insert([{ name: copyName, workspace_id: resolvedWorkspaceId }])
      .select('id, name, workspace_id')
      .single();
  }

  if (insertResult.error || !insertResult.data) {
    throw new Error(insertResult.error?.message || 'Não foi possível duplicar o quadro.');
  }

  const newBoard = insertResult.data;

  if (includeTasks) {
    const { data: sourceTasks } = await supabase
      .from('tasks')
      .select('*')
      .eq('board_id', boardId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });

    if (sourceTasks && sourceTasks.length > 0) {
      const clonedTasks = sourceTasks.map((t: any) => {
        const { id, created_at, updated_at, ...rest } = t;
        return {
          ...rest,
          board_id: newBoard.id
        };
      });
      await supabase.from('tasks').insert(clonedTasks);
    }
  }

  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['sidebar_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_boards'] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_tasks'] }),
    queryClient.invalidateQueries({ queryKey: ['admin_boards_management'] })
  ]);

  return newBoard;
}

export async function clearCompletedBoardTasks({
  boardId,
  queryClient
}: {
  boardId: string;
  queryClient: QueryClient;
}): Promise<number> {
  const { data: localTasks, error: fetchError } = await supabase
    .from('tasks')
    .select('id, status')
    .eq('board_id', boardId);

  if (fetchError) throw fetchError;

  const completedIds = (localTasks || [])
    .filter((t: any) => {
      const norm = normalizeStr(t.status);
      return norm === 'feito' || norm === 'concluido' || norm === 'concluida' || norm === 'done';
    })
    .map((t: any) => t.id);

  if (completedIds.length === 0) {
    return 0;
  }

  const { error: deleteError } = await supabase
    .from('tasks')
    .delete()
    .in('id', completedIds);

  if (deleteError) throw deleteError;

  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['tasks', boardId] }),
    queryClient.invalidateQueries({ queryKey: ['workspace_overview_tasks'] }),
    queryClient.invalidateQueries({ queryKey: ['my_work_clean'] })
  ]);

  return completedIds.length;
}

export async function exportBoardTasksCsv({
  boardId,
  boardName
}: {
  boardId: string;
  boardName: string;
}): Promise<number> {
  const { data: tasks, error } = await supabase
    .from('tasks')
    .select('title, group_name, status, priority, assignee_email, due_date, task_type, effort, created_at')
    .eq('board_id', boardId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) throw error;
  const rows = tasks || [];

  const escapeCsv = (val: any) => {
    const str = String(val ?? '').replace(/\r?\n/g, ' ');
    return `"${str.replace(/"/g, '""')}"`;
  };

  const headers = ['Título', 'Grupo', 'Status', 'Prioridade', 'Responsável', 'Prazo', 'Tipo', 'Esforço', 'Criado em'];
  const csvLines = [
    headers.map(escapeCsv).join(';'),
    ...rows.map((t: any) =>
      [
        t.title,
        t.group_name,
        t.status,
        t.priority,
        t.assignee_email,
        t.due_date ? String(t.due_date).slice(0, 10) : '',
        t.task_type,
        t.effort,
        t.created_at ? new Date(t.created_at).toLocaleDateString('pt-BR') : ''
      ]
        .map(escapeCsv)
        .join(';')
    )
  ];

  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (boardName || 'quadro')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .toLowerCase();
  link.href = url;
  link.download = `${safeName}_tarefas.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return rows.length;
}

const PINNED_BOARDS_EVENT = 'crtask_pinned_boards_change';

export function getPinnedBoardIds(userId?: string | null): string[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = localStorage.getItem(`crtask_pinned_boards_${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function togglePinnedBoard(userId: string, boardId: string): boolean {
  if (typeof window === 'undefined' || !userId) return false;
  const current = getPinnedBoardIds(userId);
  const exists = current.includes(boardId);
  const next = exists ? current.filter(id => id !== boardId) : [boardId, ...current];
  localStorage.setItem(`crtask_pinned_boards_${userId}`, JSON.stringify(next));
  window.dispatchEvent(new Event(PINNED_BOARDS_EVENT));
  return !exists;
}

export function subscribePinnedBoards(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(PINNED_BOARDS_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(PINNED_BOARDS_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}
