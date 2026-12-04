-- =========================================================================
-- CR TASK — CONTROLE DE VISIBILIDADE POR QUADRO (LÍDER DE SETOR E ADMIN)
-- Execute este script no SQL Editor do Supabase.
-- =========================================================================

ALTER TABLE public.boards
  ADD COLUMN IF NOT EXISTS visibility_scope TEXT NOT NULL DEFAULT 'default',
  ADD COLUMN IF NOT EXISTS allowed_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS allow_shared_edit BOOLEAN NOT NULL DEFAULT false;

DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'boards_visibility_scope_check'
  ) THEN
    ALTER TABLE public.boards
      ADD CONSTRAINT boards_visibility_scope_check
      CHECK (visibility_scope IN ('default', 'all', 'specific', 'private'));
  END IF;
END
$do$;
