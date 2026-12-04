export type VisibilityMode = 'own_only' | 'all_except_leaders' | 'all_vs_all';
export type BoardVisibilityScope = 'default' | 'all' | 'specific' | 'private';

export interface BoardPrivacyMeta {
  name?: string | null;
  created_by?: string | null;
  visibility_scope?: BoardVisibilityScope | string | null;
  allowed_user_ids?: string[] | string | null;
  allow_shared_edit?: boolean | null;
}

export function parseAllowedUserIds(raw?: string[] | string | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
      }
    } catch {}
  }
  return [];
}

export function normalizeStr(str?: string | null): string {
  if (!str) return '';
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

export function parseAssigneeEmails(assigneeEmailField?: string | null): string[] {
  if (!assigneeEmailField) return [];
  return assigneeEmailField
    .split(',')
    .map(e => e.trim())
    .filter(Boolean);
}

export function hasAssigneeEmail(
  assigneeEmailField?: string | null,
  targetEmail?: string | null
): boolean {
  if (!assigneeEmailField || !targetEmail) return false;
  const target = targetEmail.trim().toLowerCase();
  if (!target) return false;
  return parseAssigneeEmails(assigneeEmailField).some(
    email => email.toLowerCase() === target
  );
}

export function isPersonalBoardOfUser(
  boardName?: string | null,
  userEmail?: string | null
): boolean {
  if (!boardName || !userEmail) return false;

  // A conta de administração pura não deve herdar quadros operacionais por nome
  if (userEmail === 'ruan.dalsom@crexpresstransportessp.com.br') {
    return false;
  }

  const normBoardName = normalizeStr(boardName);
  if (!normBoardName) return false;

  const localPart = normalizeStr(userEmail.split('@')[0]);
  if (!localPart) return false;

  const nameParts = localPart.split(/[._-]+/).filter(Boolean);
  const firstName = nameParts[0] || '';
  const fullLocalName = nameParts.join(' ');

  // Mapeamento para variações/apelidos conhecidos (ex: Estefany <-> Teffy / Tefy, Fabiano <-> Fabi)
  const isTeffyMatch =
    (localPart.includes('estefany') || localPart.includes('teffy')) &&
    (normBoardName.includes('estefany') || normBoardName.includes('teffy') || normBoardName.includes('tefy'));

  if (isTeffyMatch) return true;

  const isFabianoMatch =
    localPart.includes('fabiano') && normBoardName === 'fabi';

  if (isFabianoMatch) return true;

  if (
    normBoardName === firstName ||
    normBoardName === fullLocalName ||
    normBoardName === localPart
  ) {
    return true;
  }

  // Suporta e-mails com inicial do nome do meio colada ao primeiro nome (ex: ricardoc.angelo -> Ricardo)
  if (
    normBoardName.length >= 5 &&
    firstName.length === normBoardName.length + 1 &&
    firstName.startsWith(normBoardName)
  ) {
    return true;
  }

  const boardWords = normBoardName.split(/[^a-z0-9]+/).filter(Boolean);
  return firstName.length >= 3 && boardWords.includes(firstName);
}

export function isBoardOwnedByUser(
  board?: { name?: string | null; created_by?: string | null } | null,
  user?: { id?: string | null; email?: string | null } | null
): boolean {
  if (!board || !user) return false;

  // 1. Se o quadro possui created_by preenchido e é igual ao ID do usuário atual
  if (board.created_by && user.id && board.created_by === user.id) {
    return true;
  }

  // 2. Verificação estrita baseada em nome/apelido do colaborador (evita colisão de prefixos como Fabi vs Fabíola)
  if (user.email) {
    return isPersonalBoardOfUser(board.name, user.email);
  }

  return false;
}

export function isBoardOwnedByAnyLeaderOrAdmin(
  board: { name?: string | null; created_by?: string | null },
  profiles: { id?: string | null; email: string; role?: string | null }[]
): boolean {
  return profiles.some(p =>
    (p.role === 'leader' || p.role === 'admin') && isBoardOwnedByUser(board, p)
  );
}

export function canUserAccessBoard(options: {
  board: BoardPrivacyMeta;
  user: { id?: string | null; email?: string | null };
  userRole?: 'admin' | 'leader' | 'user' | string | null;
  visibilityMode?: VisibilityMode | string | null;
  profiles: { id?: string | null; email: string; role?: string | null }[];
}): boolean {
  const { board, user, userRole, visibilityMode = 'own_only', profiles } = options;

  // 1. Admin e Líder possuem acesso total a todos os quadros do setor
  if (userRole === 'admin' || userRole === 'leader') {
    return true;
  }

  // 2. Se for o próprio quadro do usuário comum (por created_by ou por nome/apelido)
  if (isBoardOwnedByUser(board, user)) {
    return true;
  }

  // 3. Regra explícita definida no próprio quadro pelo Líder/Admin (sobrepõe a regra geral do setor)
  const scope = (board.visibility_scope || 'default') as BoardVisibilityScope;
  if (scope === 'all') {
    return true;
  }
  if (scope === 'specific') {
    if (!user.id) return false;
    const allowedIds = parseAllowedUserIds(board.allowed_user_ids);
    return allowedIds.includes(user.id);
  }
  if (scope === 'private') {
    return false;
  }

  const activeMode = visibilityMode || 'own_only';

  // 4. Ver todos x todos (Modo 'all_vs_all')
  if (activeMode === 'all_vs_all') {
    return true;
  }

  // 5. Modo 'all_except_leaders' (Todos veem todos, menos quadros dos Líderes/Admins)
  if (activeMode === 'all_except_leaders') {
    const isLeaderBoard = isBoardOwnedByAnyLeaderOrAdmin(board, profiles);
    return !isLeaderBoard;
  }

  // 6. Modo 'own_only' (Padrão: Apenas o próprio quadro)
  return false;
}

export function canUserEditBoard(options: {
  board: BoardPrivacyMeta;
  user: { id?: string | null; email?: string | null };
  userRole?: 'admin' | 'leader' | 'user' | string | null;
  visibilityMode?: VisibilityMode | string | null;
  profiles: { id?: string | null; email: string; role?: string | null }[];
}): boolean {
  const { board, user, userRole } = options;

  if (userRole === 'admin' || userRole === 'leader') {
    return true;
  }

  if (isBoardOwnedByUser(board, user)) {
    return true;
  }

  if (board.allow_shared_edit && canUserAccessBoard(options)) {
    return true;
  }

  return false;
}
