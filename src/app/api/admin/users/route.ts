import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function GET(req: Request) {
  try {
    if (!supabaseServiceKey) {
      return NextResponse.json(
        { error: 'SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.' },
        { status: 500 }
      );
    }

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

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const { data: callerProfile } = await adminClient
      .from('profiles')
      .select('id, email, role')
      .eq('id', user.id)
      .maybeSingle();

    const callerRole = callerProfile?.role || 'user';
    if (callerRole !== 'admin' && callerRole !== 'leader') {
      return NextResponse.json(
        { error: 'Acesso negado. Apenas Administradores e Líderes de Setor podem consultar contas.' },
        { status: 403 }
      );
    }

    const [authUsersRes, profilesRes, membersRes, logsRes] = await Promise.all([
      adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 }),
      adminClient.from('profiles').select('id, email, role, avatar_url, receive_emails').order('email'),
      adminClient.from('workspace_members').select('user_id, workspace_id'),
      adminClient
        .from('activity_logs')
        .select('id, user_email, action, created_at')
        .is('task_id', null)
        .like('action', '[CONTA:%')
        .order('created_at', { ascending: false })
        .limit(100)
    ]);

    if (authUsersRes.error) {
      return NextResponse.json(
        { error: authUsersRes.error.message || 'Erro ao consultar usuários.' },
        { status: 500 }
      );
    }

    const authById = new Map<string, any>();
    for (const u of authUsersRes.data?.users || []) {
      authById.set(u.id, u);
    }

    const workspacesByUser = new Map<string, string[]>();
    for (const m of membersRes.data || []) {
      const list = workspacesByUser.get(m.user_id) || [];
      list.push(m.workspace_id);
      workspacesByUser.set(m.user_id, list);
    }

    const callerWorkspaces = new Set(workspacesByUser.get(user.id) || []);
    const now = Date.now();

    const users = (profilesRes.data || [])
      .filter((p: any) => {
        if (callerRole === 'admin') return true;
        // Líder vê colaboradores pertencentes aos seus setores
        const userWs = workspacesByUser.get(p.id) || [];
        return userWs.some(wsId => callerWorkspaces.has(wsId));
      })
      .map((p: any) => {
        const authUser = authById.get(p.id);
        const bannedUntil = authUser?.banned_until || null;
        const isDeactivated = Boolean(bannedUntil && new Date(bannedUntil).getTime() > now);

        return {
          id: p.id,
          email: p.email || authUser?.email || '',
          role: p.role || 'user',
          avatar_url: p.avatar_url || null,
          receive_emails: p.receive_emails ?? true,
          workspace_ids: workspacesByUser.get(p.id) || [],
          is_deactivated: isDeactivated,
          banned_until: bannedUntil,
          last_sign_in_at: authUser?.last_sign_in_at || null,
          created_at: authUser?.created_at || null
        };
      });

    const logs = (logsRes.data || []).map((row: any) => {
      const raw = String(row.action || '');
      const match = raw.match(/^\[CONTA:([A-Z]+)\]\s*([^|]+?)(?:\s*\|\s*(.*))?$/);
      return {
        id: row.id,
        actor_email: row.user_email || 'Sistema',
        action_type: match?.[1] || 'ALTERADA',
        target_email: match?.[2]?.trim() || raw,
        reason: match?.[3]?.trim() || '',
        created_at: row.created_at
      };
    });

    return NextResponse.json({
      success: true,
      currentUserId: user.id,
      callerRole,
      users,
      logs
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro interno ao listar contas.' },
      { status: 500 }
    );
  }
}
