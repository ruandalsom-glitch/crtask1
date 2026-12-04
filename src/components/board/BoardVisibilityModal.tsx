'use client';

import { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  X,
  Globe,
  Users,
  Lock,
  Shield,
  Check,
  Search,
  Loader2,
  PencilLine
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import {
  parseAllowedUserIds,
  type BoardVisibilityScope
} from '@/lib/privacy';
import { updateBoardVisibility } from '@/lib/boardActions';

export interface BoardVisibilityTarget {
  id: string;
  name: string;
  workspace_id?: string | null;
  visibility_scope?: BoardVisibilityScope | string | null;
  allowed_user_ids?: string[] | string | null;
  allow_shared_edit?: boolean | null;
}

export function getBoardVisibilityBadgeMeta(board?: BoardVisibilityTarget | null) {
  const scope = (board?.visibility_scope || 'default') as BoardVisibilityScope;
  const allowedCount = parseAllowedUserIds(board?.allowed_user_ids).length;

  if (scope === 'all') {
    return {
      scope,
      label: 'Visível para todos',
      shortLabel: 'Todos do setor',
      tone: 'emerald' as const
    };
  }
  if (scope === 'specific') {
    return {
      scope,
      label:
        allowedCount === 0
          ? 'Colaboradores específicos (0)'
          : allowedCount === 1
          ? '1 colaborador autorizado'
          : `${allowedCount} colaboradores autorizados`,
      shortLabel: `${allowedCount} colaborador${allowedCount === 1 ? '' : 'es'}`,
      tone: 'blue' as const
    };
  }
  if (scope === 'private') {
    return {
      scope,
      label: 'Privado (dono e líderes)',
      shortLabel: 'Privado',
      tone: 'amber' as const
    };
  }
  return {
    scope: 'default' as BoardVisibilityScope,
    label: 'Padrão do setor',
    shortLabel: 'Padrão do setor',
    tone: 'slate' as const
  };
}

interface BoardVisibilityModalProps {
  board: BoardVisibilityTarget | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (updatedBoard: any) => void;
}

const SCOPE_OPTIONS: {
  id: BoardVisibilityScope;
  title: string;
  description: string;
  icon: typeof Shield;
}[] = [
  {
    id: 'default',
    title: 'Padrão do setor',
    description: 'Segue a regra geral de privacidade configurada no setor.',
    icon: Shield
  },
  {
    id: 'all',
    title: 'Visível para todos do setor',
    description: 'Todos os colaboradores deste setor poderão visualizar este quadro.',
    icon: Globe
  },
  {
    id: 'specific',
    title: 'Colaboradores específicos',
    description: 'Escolha exatamente quais colaboradores podem ver este quadro (além do dono e líderes).',
    icon: Users
  },
  {
    id: 'private',
    title: 'Privado (apenas dono e líderes)',
    description: 'Oculto para os demais colaboradores, mesmo em setores abertos.',
    icon: Lock
  }
];

export function BoardVisibilityModal({
  board,
  isOpen,
  onClose,
  onSaved
}: BoardVisibilityModalProps) {
  const queryClient = useQueryClient();

  const [scope, setScope] = useState<BoardVisibilityScope>('default');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [allowSharedEdit, setAllowSharedEdit] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && board) {
      const initialScope = (board.visibility_scope || 'default') as BoardVisibilityScope;
      setScope(
        ['default', 'all', 'specific', 'private'].includes(initialScope)
          ? initialScope
          : 'default'
      );
      setSelectedUserIds(parseAllowedUserIds(board.allowed_user_ids));
      setAllowSharedEdit(Boolean(board.allow_shared_edit));
      setSearchTerm('');
      setErrorMsg(null);
    }
  }, [isOpen, board]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, isSaving, onClose]);

  const workspaceId = board?.workspace_id || null;

  const { data: sectorMembers = [], isLoading: isLoadingMembers } = useQuery({
    queryKey: ['board_visibility_members', workspaceId],
    queryFn: async () => {
      const [{ data: allProfiles }, membersRes] = await Promise.all([
        supabase.from('profiles').select('id, email, avatar_url, role').order('email'),
        workspaceId
          ? supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId)
          : Promise.resolve({ data: null })
      ]);

      const profiles = (allProfiles || []).filter(
        (p: any) => p.email !== 'ruan.dalsom@crexpresstransportessp.com.br'
      );

      if (membersRes.data && membersRes.data.length > 0) {
        const memberIdSet = new Set(membersRes.data.map((m: any) => m.user_id));
        const filtered = profiles.filter((p: any) => memberIdSet.has(p.id));
        if (filtered.length > 0) return filtered;
      }

      return profiles;
    },
    enabled: isOpen && !!board,
    staleTime: 60 * 1000
  });

  const selectableCollaborators = useMemo(() => {
    return (sectorMembers || []).filter((p: any) => p.role !== 'admin' && p.role !== 'leader');
  }, [sectorMembers]);

  const filteredCollaborators = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return selectableCollaborators;
    return selectableCollaborators.filter((p: any) =>
      (p.email || '').toLowerCase().includes(q)
    );
  }, [selectableCollaborators, searchTerm]);

  const toggleUser = (userId: string) => {
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSave = async () => {
    if (!board || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const updated = await updateBoardVisibility({
        boardId: board.id,
        visibilityScope: scope,
        allowedUserIds: scope === 'specific' ? selectedUserIds : [],
        allowSharedEdit: scope === 'all' || scope === 'specific' ? allowSharedEdit : false,
        queryClient
      });
      onSaved?.(updated);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro ao salvar visibilidade do quadro.');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen || !board || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={() => !isSaving && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#131929] border border-slate-200 dark:border-white/[0.1] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-600 dark:text-indigo-400 shrink-0" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                Visibilidade do Quadro
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Quadro: <strong className="text-slate-700 dark:text-slate-200">{board.name}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4">
          <div className="space-y-2">
            {SCOPE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const isSelected = scope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setScope(opt.id)}
                  className={`w-full text-left p-3.5 rounded-xl border-2 transition-all cursor-pointer flex items-start gap-3 ${
                    isSelected
                      ? 'border-blue-600 dark:border-indigo-500 bg-blue-50/50 dark:bg-indigo-500/10'
                      : 'border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.16] bg-white dark:bg-white/[0.02]'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                      isSelected
                        ? 'bg-blue-600 dark:bg-indigo-600 text-white'
                        : 'bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {opt.title}
                      </span>
                      <div
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'border-blue-600 dark:border-indigo-400 bg-blue-600 dark:bg-indigo-500'
                            : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {opt.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Lista de colaboradores quando scope === 'specific' */}
          {scope === 'specific' && (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50/60 dark:bg-white/[0.02] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  Quem pode visualizar ({selectedUserIds.length} selecionado{selectedUserIds.length === 1 ? '' : 's'})
                </span>
                <div className="flex items-center gap-2 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setSelectedUserIds(selectableCollaborators.map((p: any) => p.id))}
                    className="text-blue-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    Todos
                  </button>
                  <span className="text-slate-300 dark:text-slate-600">•</span>
                  <button
                    type="button"
                    onClick={() => setSelectedUserIds([])}
                    className="text-slate-500 hover:text-slate-800 dark:hover:text-white hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar colaborador por e-mail..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-white/[0.1] bg-white dark:bg-[#0b0e17] text-slate-800 dark:text-white outline-none focus:border-blue-500"
                />
              </div>

              {isLoadingMembers ? (
                <div className="py-6 flex items-center justify-center text-xs text-slate-400 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Carregando colaboradores do setor...</span>
                </div>
              ) : filteredCollaborators.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-400">
                  Nenhum colaborador encontrado neste setor.
                </p>
              ) : (
                <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
                  {filteredCollaborators.map((member: any) => {
                    const checked = selectedUserIds.includes(member.id);
                    const displayName = (member.email || '').split('@')[0].replace(/\./g, ' ');
                    return (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => toggleUser(member.id)}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          checked
                            ? 'bg-blue-50 dark:bg-indigo-500/20 border border-blue-200 dark:border-indigo-500/40'
                            : 'hover:bg-slate-100 dark:hover:bg-white/[0.05] border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {member.avatar_url ? (
                            <img
                              src={member.avatar_url}
                              alt={displayName}
                              className="w-7 h-7 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center text-[11px] font-bold uppercase shrink-0">
                              {displayName.slice(0, 2)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-800 dark:text-white capitalize truncate">
                              {displayName}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {member.email}
                            </p>
                          </div>
                        </div>
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            checked
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-400">
                Líderes do setor, administradores e o proprietário do quadro sempre mantêm acesso automático.
              </p>
            </div>
          )}

          {/* Opção de permitir edição quando compartilhado */}
          {(scope === 'all' || scope === 'specific') && (
            <button
              type="button"
              onClick={() => setAllowSharedEdit(!allowSharedEdit)}
              className="w-full flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] hover:bg-slate-100/70 dark:hover:bg-white/[0.05] transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <PencilLine className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-800 dark:text-white">
                    Permitir edição pelos colaboradores autorizados
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {allowSharedEdit
                      ? 'Quem tiver acesso poderá criar e editar tarefas neste quadro.'
                      : 'Desativado: colaboradores convidados verão em modo apenas leitura.'}
                  </p>
                </div>
              </div>
              <div
                className={`w-9 h-5 rounded-full transition-colors p-0.5 shrink-0 ${
                  allowSharedEdit ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white shadow transition-transform ${
                    allowSharedEdit ? 'translate-x-4' : 'translate-x-0'
                  }`}
                />
              </div>
            </button>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs font-medium text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 dark:bg-indigo-600 dark:hover:bg-indigo-500 text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-2"
          >
            {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{isSaving ? 'Salvando...' : 'Salvar Visibilidade'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
