'use client';

import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, UserX, RotateCcw, AlertTriangle, Loader2 } from 'lucide-react';

export type AccountActionType = 'deactivate' | 'reactivate' | 'delete';

export interface AccountActionTarget {
  id: string;
  email: string;
  avatar_url?: string | null;
  role?: string | null;
}

interface AccountActionModalProps {
  isOpen: boolean;
  action: AccountActionType | null;
  user: AccountActionTarget | null;
  isLoading?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}

const QUICK_REASONS: Record<AccountActionType, string[]> = {
  delete: ['Desligamento', 'Conta duplicada', 'Conta de teste', 'Encerramento de contrato'],
  deactivate: ['Afastamento / Férias', 'Desligamento', 'Troca de setor', 'Suspensão temporária'],
  reactivate: ['Retorno de férias', 'Retorno ao setor', 'Reintegração']
};

export function AccountActionModal({
  isOpen,
  action,
  user,
  isLoading = false,
  onClose,
  onConfirm
}: AccountActionModalProps) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (isOpen) {
      setReason('');
    }
  }, [isOpen, action, user?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [isOpen, isLoading, onClose]);

  if (!isOpen || !action || !user || typeof document === 'undefined') return null;

  const isDelete = action === 'delete';
  const isDeactivate = action === 'deactivate';
  const isReactivate = action === 'reactivate';

  const displayName = (user.email || 'Colaborador').split('@')[0].replace(/\./g, ' ');
  const quickReasons = QUICK_REASONS[action];

  return createPortal(
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4 animate-in fade-in duration-150"
      onClick={() => !isLoading && onClose()}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#131929] border border-slate-200 dark:border-white/[0.1] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
      >
        {/* Header colorido conforme o tipo de ação */}
        <div
          className={`px-6 py-4 border-b flex items-center justify-between gap-3 ${
            isDelete
              ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/70 dark:border-rose-500/20'
              : isDeactivate
              ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200/70 dark:border-amber-500/20'
              : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200/70 dark:border-emerald-500/20'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                isDelete
                  ? 'bg-rose-600 text-white'
                  : isDeactivate
                  ? 'bg-amber-500 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {isDelete ? (
                <Trash2 className="w-5 h-5" />
              ) : isDeactivate ? (
                <UserX className="w-5 h-5" />
              ) : (
                <RotateCcw className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                {isDelete
                  ? 'Remover conta definitivamente'
                  : isDeactivate
                  ? 'Desativar conta do colaborador'
                  : 'Reativar conta do colaborador'}
              </h3>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                {isDelete
                  ? 'Ação permanente • Registrada no Log'
                  : isDeactivate
                  ? 'Bloqueio reversível • Registrada no Log'
                  : 'Restaura o login imediatamente'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isLoading}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isLoading) onConfirm(reason.trim());
          }}
          className="p-6 space-y-4"
        >
          {/* Card do colaborador */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/[0.08]">
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={displayName}
                className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center font-extrabold text-sm uppercase shrink-0">
                {displayName.slice(0, 2)}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white capitalize truncate">
                {displayName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </p>
            </div>
          </div>

          {/* Aviso explicativo */}
          <div
            className={`flex items-start gap-2.5 p-3 rounded-xl text-xs leading-relaxed border ${
              isDelete
                ? 'bg-rose-50/70 dark:bg-rose-500/10 border-rose-200/80 dark:border-rose-500/25 text-rose-800 dark:text-rose-200'
                : isDeactivate
                ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200/80 dark:border-amber-500/25 text-amber-900 dark:text-amber-200'
                : 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200/80 dark:border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 opacity-80" />
            <p>
              {isDelete ? (
                <>
                  A conta será <strong>excluída permanentemente</strong> do sistema e desaparecerá de todas as listas, ficando registrada apenas no <strong>Log de Auditoria</strong>. Tarefas históricas são preservadas.
                </>
              ) : isDeactivate ? (
                <>
                  O colaborador perderá o acesso ao CR Task imediatamente e deixará de receber e-mails. Você poderá reativar esta conta depois na aba <strong>Desativados</strong>.
                </>
              ) : (
                <>
                  O colaborador voltará a conseguir fazer login normalmente no CR Task com o mesmo e-mail e senha.
                </>
              )}
            </p>
          </div>

          {/* Campo de motivo + sugestões rápidas */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Motivo para o Log <span className="font-normal text-slate-400">(opcional)</span>
            </label>

            <div className="flex flex-wrap gap-1.5">
              {quickReasons.map((chip) => {
                const isSelected = reason === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setReason(isSelected ? '' : chip)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 dark:bg-indigo-600 text-white border-blue-600 dark:border-indigo-500 shadow-xs'
                        : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/[0.08] hover:bg-slate-200/70 dark:hover:bg-white/[0.1]'
                    }`}
                  >
                    {chip}
                  </button>
                );
              })}
            </div>

            <input
              type="text"
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={240}
              placeholder="Ou digite um motivo personalizado..."
              className="w-full px-3.5 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-white/[0.12] bg-slate-50 dark:bg-[#0b0e17] text-slate-900 dark:text-white outline-none focus:border-blue-500 dark:focus:border-indigo-500 transition-colors"
            />
          </div>

          {/* Rodapé com botões */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>

            <button
              type="submit"
              disabled={isLoading}
              className={`px-5 py-2 rounded-xl text-xs font-bold text-white shadow-sm transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2 ${
                isDelete
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : isDeactivate
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {isLoading
                  ? 'Processando...'
                  : isDelete
                  ? 'Confirmar Remoção'
                  : isDeactivate
                  ? 'Confirmar Desativação'
                  : 'Confirmar Reativação'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
