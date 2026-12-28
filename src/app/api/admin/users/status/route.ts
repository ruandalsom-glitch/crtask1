import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

export async function POST(req: Request) {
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

    const body = await req.json();
    const targetUserId = typeof body?.userId === 'string' ? body.userId.trim() : '';
    const deactivate = Boolean(body?.deactivate);
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 240) : '';

    if (!targetUserId) {
      return NextResponse.json({ error: 'ID do colaborador não informado.' }, { status: 400 });
    }

    if (targetUserId === user.id) {
      return NextResponse.json(
        { error: 'Você não pode desativar a sua própria conta.' },
        { status: 400 }
      );
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const [{ data: callerProfile }, { data: targetProfile }] = await Promise.all([
      adminClient.from('profiles').select('id, email, role').eq('id', user.id).maybeSingle(),
      adminClient.from('profiles').select('id, email, role').eq('id', targetUserId).maybeSingle()
    ]);

    const callerRole = callerProfile?.role || 'user';
    const targetRole = targetProfile?.role || 'user';

    if (callerRole !== 'admin' && callerRole !== 'leader') {
      return NextResponse.json(
        { error: 'Apenas Administradores e Líderes de Setor podem desativar ou reativar contas.' },
        { status: 403 }
      );
    }

    if (callerRole === 'leader') {
      if (targetRole === 'admin' || targetRole === 'leader') {
        return NextResponse.json(
          { error: 'Líderes de setor só podem desativar/reativar contas de colaboradores padrão.' },
          { status: 403 }
        );
      }

      const [{ data: callerWs }, { data: targetWs }] = await Promise.all([
        adminClient.from('workspace_members').select('workspace_id').eq('user_id', user.id),
        adminClient.from('workspace_members').select('workspace_id').eq('user_id', targetUserId)
      ]);

      const callerWsSet = new Set((callerWs || []).map(w => w.workspace_id));
      const sharesSector = (targetWs || []).some(w => callerWsSet.has(w.workspace_id));
      if (!sharesSector) {
        return NextResponse.json(
          { error: 'Você só pode gerenciar contas de colaboradores do seu setor.' },
          { status: 403 }
        );
      }
    }

    // Aplica ou remove banimento no Supabase Auth (preserva todo histórico de tarefas e quadros)
    const { data: updatedAuth, error: banError } = await adminClient.auth.admin.updateUserById(
      targetUserId,
      {
        ban_duration: deactivate ? '876000h' : 'none'
      }
    );

    if (banError) {
      return NextResponse.json(
        { error: banError.message || 'Não foi possível alterar o status da conta.' },
        { status: 500 }
      );
    }

    // Ao desativar, pausa notificações por e-mail para o ex-colaborador
    if (deactivate) {
      await adminClient
        .from('profiles')
        .update({ receive_emails: false })
        .eq('id', targetUserId);
    }

    const bannedUntil = updatedAuth?.user?.banned_until || null;
    const isDeactivated = Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now());

    // Registra log de auditoria em activity_logs
    const targetEmail = targetProfile?.email || updatedAuth?.user?.email || targetUserId;
    const actorEmail = callerProfile?.email || user.email || 'admin';
    const actionTag = isDeactivated ? 'DESATIVADA' : 'REATIVADA';
    const actionText = reason
      ? `[CONTA:${actionTag}] ${targetEmail} | ${reason}`
      : `[CONTA:${actionTag}] ${targetEmail}`;

    await adminClient.from('activity_logs').insert([
      {
        task_id: null,
        user_email: actorEmail,
        action: actionText
      }
    ]);

    return NextResponse.json({
      success: true,
      userId: targetUserId,
      is_deactivated: isDeactivated,
      banned_until: bannedUntil
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro interno ao atualizar status da conta.' },
      { status: 500 }
    );
  }
}
