'use client';

import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  MoreHorizontal,
  Pencil,
  Copy,
  Star,
  Link2,
  Download,
  CheckCheck,
  Trash2,
  Check,
  Loader2,
  Eye
} from 'lucide-react';
import {
  deleteBoard,
  duplicateBoard,
  clearCompletedBoardTasks,
  exportBoardTasksCsv,
  togglePinnedBoard
} from '@/lib/boardActions';

export interface BoardActionsMenuProps {
  board: {
    id: string;
    name: string;
    workspace_id?: string | null;
  };
  canEdit: boolean;
  canManageVisibility?: boolean;
  userId?: string | null;
  isPinned?: boolean;
  isCurrentBoard?: boolean;
  fallbackRedirectBoardId?: string | null;
  onStartRename?: () => void;
  onOpenVisibility?: () => void;
  variant?: 'sidebar' | 'header';
  className?: string;
}

export function BoardActionsMenu({
  board,
  canEdit,
  canManageVisibility = false,
  userId,
  isPinned = false,
  isCurrentBoard = false,
  fallbackRedirectBoardId = null,
  onStartRename,
  onOpenVisibility,
  variant = 'sidebar',
  className = ''
}: BoardActionsMenuProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [isOpen, setIsOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const openMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (isOpen) {
      setIsOpen(false);
      return;
    }

    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const menuWidth = 224;
      const estimatedMenuHeight = canEdit ? 310 : 180;

      let left = variant === 'sidebar' ? rect.right + 6 : rect.left;
      if (left + menuWidth > window.innerWidth - 12) {
        left = Math.max(12, rect.right - menuWidth);
      }

      let top = variant === 'sidebar' ? rect.top : rect.bottom + 6;
      if (top + estimatedMenuHeight > window.innerHeight - 12) {
        top = Math.max(12, rect.bottom - estimatedMenuHeight);
      }

      setMenuPos({ top, left });
      setIsOpen(true);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };

    const handleClose = () => setIsOpen(false);

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleClose);
    window.addEventListener('scroll', handleClose, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleClose);
      window.removeEventListener('scroll', handleClose, true);
    };
  }, [isOpen]);

  const handleRename = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsOpen(false);
    onStartRename?.();
  };

  const handleTogglePin = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!userId) return;
    togglePinnedBoard(userId, board.id);
    setIsOpen(false);
  };

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const url = `${window.location.origin}/boards/${board.id}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => {
        setCopiedLink(false);
        setIsOpen(false);
      }, 900);
    } catch {
      alert('Não foi possível copiar o link.');
      setIsOpen(false);
    }
  };

  const handleDuplicate = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busyAction) return;

    const copyTasks = confirm(
      `Duplicar o quadro "${board.name}"?\n\nOK = Copiar também as tarefas\nCancelar = Criar cópia em branco`
    );

    setBusyAction('duplicate');
    try {
      const newBoard = await duplicateBoard({
        boardId: board.id,
        boardName: board.name,
        workspaceId: board.workspace_id,
        includeTasks: copyTasks,
        queryClient
      });
      setIsOpen(false);
      router.push(`/boards/${newBoard.id}`);
    } catch (err: any) {
      alert(err?.message || 'Não foi possível duplicar o quadro.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busyAction) return;

    setBusyAction('export');
    try {
      const count = await exportBoardTasksCsv({
        boardId: board.id,
        boardName: board.name
      });
      setIsOpen(false);
      if (count === 0) {
        alert('CSV exportado (este quadro ainda não possui tarefas locais).');
      }
    } catch (err: any) {
      alert(err?.message || 'Erro ao exportar tarefas.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearCompleted = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busyAction) return;

    const confirmed = confirm(
      `Remover todas as tarefas concluídas ("Feito") do quadro "${board.name}"?\n\nEsta ação não pode ser desfeita.`
    );
    if (!confirmed) return;

    setBusyAction('clear');
    try {
      const removedCount = await clearCompletedBoardTasks({
        boardId: board.id,
        queryClient
      });
      setIsOpen(false);
      if (removedCount === 0) {
        alert('Não há tarefas concluídas para limpar neste quadro.');
      } else {
        alert(`${removedCount} tarefa(s) concluída(s) removida(s) com sucesso.`);
      }
    } catch (err: any) {
      alert(err?.message || 'Erro ao limpar tarefas concluídas.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busyAction) return;

    const confirmed = confirm(
      `Tem certeza que deseja remover o quadro "${board.name}"?\n\nTodas as tarefas deste quadro serão excluídas permanentemente.`
    );
    if (!confirmed) return;

    setBusyAction('delete');
    try {
      await deleteBoard({ boardId: board.id, queryClient });
      setIsOpen(false);
      if (isCurrentBoard) {
        if (fallbackRedirectBoardId && fallbackRedirectBoardId !== board.id) {
          router.push(`/boards/${fallbackRedirectBoardId}`);
        } else {
          router.push('/');
        }
      }
    } catch (err: any) {
      alert(err?.message || 'Não foi possível remover o quadro.');
    } finally {
      setBusyAction(null);
    }
  };

  const triggerClasses =
    variant === 'sidebar'
      ? `p-1 rounded-md transition-all cursor-pointer ${
          isOpen
            ? 'opacity-100 bg-slate-200/80 dark:bg-white/[0.12] text-slate-900 dark:text-white'
            : 'opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.08]'
        }`
      : `p-1.5 rounded-lg transition-all cursor-pointer shrink-0 ${
          isOpen
            ? 'bg-slate-200/80 dark:bg-white/[0.1] text-slate-900 dark:text-white'
            : 'text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06]'
        }`;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={openMenu}
        className={`${triggerClasses} ${className}`}
        title="Opções do quadro"
        aria-label="Opções do quadro"
      >
        <MoreHorizontal className={variant === 'sidebar' ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
      </button>

      {isOpen &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: menuPos.top, left: menuPos.left }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[9999] w-56 rounded-xl bg-white dark:bg-[#131929] border border-slate-200 dark:border-white/[0.1] shadow-2xl shadow-slate-900/15 dark:shadow-black/50 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 animate-in fade-in zoom-in-95 duration-100"
          >
            <div className="px-3 py-1.5 border-b border-slate-100 dark:border-white/[0.06] mb-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 truncate">
                {board.name}
              </p>
            </div>

            {canEdit && onStartRename && (
              <button
                type="button"
                onClick={handleRename}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-400" />
                <span>Editar nome</span>
              </button>
            )}

            {canManageVisibility && onOpenVisibility && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsOpen(false);
                  onOpenVisibility();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-indigo-500/15 text-blue-700 dark:text-indigo-300 font-semibold transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-indigo-400" />
                <span>Visibilidade / Acesso</span>
              </button>
            )}

            {userId && (
              <button
                type="button"
                onClick={handleTogglePin}
                className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    isPinned ? 'text-amber-500 fill-amber-400' : 'text-slate-400'
                  }`}
                />
                <span>{isPinned ? 'Desafixar do topo' : 'Fixar no topo'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyLink}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              {copiedLink ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Link2 className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span className={copiedLink ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                {copiedLink ? 'Link copiado!' : 'Copiar link do quadro'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleDuplicate}
              disabled={!!busyAction}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'duplicate' ? (
                <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>Duplicar quadro</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!!busyAction}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
            >
              {busyAction === 'export' ? (
                <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>Exportar tarefas (CSV)</span>
            </button>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={handleClearCompleted}
                  disabled={!!busyAction}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'clear' ? (
                    <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin" />
                  ) : (
                    <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>Limpar concluídas</span>
                </button>

                <div className="my-1 border-t border-slate-100 dark:border-white/[0.06]" />

                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={!!busyAction}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50 font-semibold"
                >
                  {busyAction === 'delete' ? (
                    <Loader2 className="w-3.5 h-3.5 text-rose-500 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  )}
                  <span>Remover quadro</span>
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
