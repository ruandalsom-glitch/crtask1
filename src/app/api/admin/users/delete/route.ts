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
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 240) : '';

    if (!targetUserId) {
      return NextResponse.json({ error: 'ID do colaborador não informado.' }, { status: 400 });
    }

    if (targetUserId === user.id) {
      return NextResponse.json(
        { error: 'Você não pode excluir a sua própria conta.' },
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
        { error: 'Apenas Administradores e Líderes de Setor podem remover contas.' },
        { status: 403 }
      );
    }

    if (callerRole === 'leader') {
      if (targetRole === 'admin' || targetRole === 'leader') {
        return NextResponse.json(
          { error: 'Líderes de setor só podem remover contas de colaboradores padrão.' },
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
          { error: 'Você só pode remover contas de colaboradores do seu setor.' },
          { status: 403 }
        );
      }
    }

    const { data: authTargetRes } = await adminClient.auth.admin.getUserById(targetUserId);
    const targetEmail = targetProfile?.email || authTargetRes?.user?.email || targetUserId;
    const actorEmail = callerProfile?.email || user.email || 'admin';

    // 1. Desvincula referências de FK antes de excluir o usuário no Auth (preserva quadros e tarefas históricas)
    await adminClient.from('boards').update({ created_by: null }).eq('created_by', targetUserId);
    await adminClient.from('workspace_members').delete().eq('user_id', targetUserId);
    await adminClient.from('profiles').delete().eq('id', targetUserId);

    // 2. Remove definitivamente o usuário do Supabase Auth
    const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetUserId);
    if (deleteError) {
      return NextResponse.json(
        { error: deleteError.message || 'Não foi possível excluir a conta no sistema de autenticação.' },
        { status: 500 }
      );
    }

    // 3. Registra no log de auditoria
    const actionText = reason
      ? `[CONTA:EXCLUIDA] ${targetEmail} | ${reason}`
      : `[CONTA:EXCLUIDA] ${targetEmail}`;

    await adminClient.from('activity_logs').insert([
      {
        task_id: null,
        user_email: actorEmail,
        action: actionText
      }
    ]);

    return NextResponse.json({
      success: true,
      deletedUserId: targetUserId,
      deletedEmail: targetEmail
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Erro interno ao excluir conta.' },
      { status: 500 }
    );
  }
}
