import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import type { BoardVisibilityScope } from '@/lib/privacy';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const VALID_SCOPES: BoardVisibilityScope[] = ['default', 'all', 'specific', 'private'];

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Sessão não autenticada.' }, { status: 401 });
    }

    const token = authHeader.replace('Bearer ', '').trim();
    const authClient = createClient(supabaseUrl, supabaseAnonKey);
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);

    if (authError || !user) {
      return NextResponse.json({ error: 'Sessão inválida ou expirada.' }, { status: 401 });
    }

    const body = await req.json();
    const boardId = typeof body?.boardId === 'string' ? body.boardId.trim() : '';
    const visibilityScope = body?.visibilityScope as BoardVisibilityScope;
    const allowedUserIds: string[] = Array.isArray(body?.allowedUserIds)
      ? Array.from(new Set(body.allowedUserIds.filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)))
      : [];
    const allowSharedEdit = Boolean(body?.allowSharedEdit);

    if (!boardId) {
      return NextResponse.json({ error: 'ID do quadro não informado.' }, { status: 400 });
    }

    if (!VALID_SCOPES.includes(visibilityScope)) {
      return NextResponse.json({ error: 'Modo de visibilidade inválido.' }, { status: 400 });
    }

    const dbClient = supabaseServiceKey
      ? createClient(supabaseUrl, supabaseServiceKey)
      : createClient(supabaseUrl, supabaseAnonKey, {
          global: { headers: { Authorization: `Bearer ${token}` } }
        });

    const [{ data: board, error: boardError }, { data: profile }] = await Promise.all([
      dbClient
        .from('boards')
        .select('id, name, workspace_id, created_by')
        .eq('id', boardId)
        .single(),
      dbClient
        .from('profiles')
        .select('id, email, role')
        .eq('id', user.id)
        .maybeSingle()
    ]);

    if (boardError || !board) {
      return NextResponse.json({ error: 'Quadro não encontrado.' }, { status: 404 });
    }

    const userRole = profile?.role || 'user';
    let hasPermission = userRole === 'admin';

    if (!hasPermission && userRole === 'leader') {
      const { data: memberWorkspaces } = await dbClient
        .from('workspace_members')
        .select('workspace_id')
        .eq('user_id', user.id);

      const allowedWorkspaces = new Set((memberWorkspaces || []).map(m => m.workspace_id));
      if (board.workspace_id && allowedWorkspaces.has(board.workspace_id)) {
        hasPermission = true;
      }
    }

    if (!hasPermission) {
      return NextResponse.json(
        { error: 'Apenas Líderes de Setor e Administradores podem alterar a visibilidade dos quadros.' },
        { status: 403 }
      );
    }

    const finalAllowedIds = visibilityScope === 'specific' ? allowedUserIds : [];
    const finalAllowEdit = (visibilityScope === 'all' || visibilityScope === 'specific') ? allowSharedEdit : false;

    const { data: updatedBoard, error: updateError } = await dbClient
      .from('boards')
      .update({
        visibility_scope: visibilityScope,
        allowed_user_ids: finalAllowedIds,
        allow_shared_edit: finalAllowEdit
      })
      .eq('id', boardId)
      .select('*')
      .single();

    if (updateError) {
      const msg = updateError.message || '';
      if (msg.includes('visibility_scope') || msg.includes('allowed_user_ids') || msg.includes('allow_shared_edit')) {
        return NextResponse.json(
          {
            error:
              'As colunas de visibilidade por quadro ainda não foram criadas no Supabase. Execute o arquivo migration_board_visibility.sql no SQL Editor do Supabase.'
          },
          { status: 500 }
        );
      }
      return NextResponse.json(
        { error: msg || 'Não foi possível atualizar a visibilidade do quadro.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, board: updatedBoard });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro interno ao atualizar visibilidade do quadro.' },
      { status: 500 }
    );
  }
}
