import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyDatabaseTargetIdentity } from '../../../scripts/vercel-db-sync.mjs';
import { disconnectPrismaClient, getPrismaClient } from '../db/prisma.ts';
import { hashPassword, verifyPassword } from '../security/password.ts';
import {
  approvePasswordRecovery,
  completePasswordRecovery,
  requestPasswordRecovery,
} from './passwordRecoveryService.ts';

interface GateState {
  checked: boolean;
  ready: boolean;
  reason: string;
}

const gate: GateState = {
  checked: false,
  ready: false,
  reason: 'Teste Neon de recuperação ainda não inicializado.',
};

const TEST_RECOVERY_SECRET =
  'flowmenu-neon-integration-only-secret-not-for-production-2026';
const runToken = `recovery_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
const createdUserIds: string[] = [];
let adminUser: { id: string; email: string } | null = null;

async function ensureStagingGate(): Promise<GateState> {
  if (gate.checked) return gate;
  gate.checked = true;

  if ((process.env.NODE_ENV || '').trim().toLowerCase() !== 'test') {
    gate.reason = 'Bloqueado: NODE_ENV deve ser exactamente "test".';
    return gate;
  }
  if ((process.env.RUN_NEON_STAGING_TESTS || '').trim().toLowerCase() !== 'true') {
    gate.reason = 'Teste real desactivado. Defina RUN_NEON_STAGING_TESTS=true para o activar.';
    return gate;
  }
  if ((process.env.FLOWMENU_TARGET_ENV || '').trim().toLowerCase() !== 'staging') {
    gate.reason = 'Bloqueio fail-closed: FLOWMENU_TARGET_ENV deve ser "staging".';
    return gate;
  }
  if (
    (process.env.VERCEL_ENV || '').trim().toLowerCase() === 'production' ||
    process.env.VERCEL === '1'
  ) {
    gate.reason = 'Bloqueio fail-closed: testes de escrita não podem correr em Vercel/Production.';
    return gate;
  }

  const required = [
    'DATABASE_URL',
    'DIRECT_URL',
    'PRODUCTION_NEON_HOST',
    'EXPECTED_NEON_HOST',
    'EXPECTED_DB_NAME',
    'NEON_API_KEY',
    'NEON_PROJECT_ID',
    'EXPECTED_NEON_BRANCH_ID',
  ];
  const missing = required.filter((name) => !(process.env[name] || '').trim());
  if (missing.length > 0) {
    gate.reason = `Bloqueio fail-closed: faltam variáveis de identidade/ligação: ${missing.join(', ')}.`;
    return gate;
  }

  try {
    const verification = await verifyDatabaseTargetIdentity(process.env);
    if (
      !verification.verified ||
      verification.targetEnv !== 'staging' ||
      verification.neonApiVerified !== true
    ) {
      gate.reason =
        'Bloqueio fail-closed: endpoint, base de dados e branch Neon temporária não foram confirmados pela API.';
      return gate;
    }
    gate.ready = true;
    gate.reason = 'Branch Neon temporária confirmada por endpoint, base de dados e API Neon.';
    return gate;
  } catch (error: unknown) {
    gate.reason =
      error instanceof Error
        ? `Bloqueio fail-closed: ${error.message}`
        : 'Bloqueio fail-closed ao confirmar a identidade da branch Neon.';
    return gate;
  }
}

async function requireStaging(t: { skip: (message?: string) => void }): Promise<boolean> {
  const state = await ensureStagingGate();
  if (!state.ready) {
    t.skip(state.reason);
    return false;
  }
  return true;
}

async function getAdmin(prisma: ReturnType<typeof getPrismaClient>) {
  if (adminUser) return adminUser;
  const created = await prisma.user.create({
    data: {
      name: `FlowMenu Neon Recovery Admin ${runToken}`,
      email: `${runToken}_admin@flowmenu.test`,
      globalRole: 'SUPER_ADMIN',
    },
    select: { id: true, email: true },
  });
  createdUserIds.push(created.id);
  adminUser = created;
  return created;
}

async function createTargetUser(
  prisma: ReturnType<typeof getPrismaClient>,
  suffix: string,
) {
  const created = await prisma.user.create({
    data: {
      name: `FlowMenu Neon Recovery ${suffix} ${runToken}`,
      email: `${runToken}_${suffix}@flowmenu.test`,
      passwordHash: await hashPassword('SenhaAntigaNeon123!'),
      globalRole: 'USER',
    },
    select: { id: true, email: true, passwordHash: true },
  });
  createdUserIds.push(created.id);
  return created;
}

async function createPendingRequest(
  prisma: ReturnType<typeof getPrismaClient>,
  email: string,
) {
  const result = await requestPasswordRecovery(prisma, {
    email,
    clientIp: '192.0.2.25',
  });
  assert.equal(result.created, true, 'o pedido sintético deve ser criado');
  const record = await prisma.passwordResetToken.findFirst({
    where: { purpose: 'PASSWORD_RECOVERY', user: { email } },
    orderBy: { createdAt: 'desc' },
  });
  assert.ok(record, 'o pedido PENDING deve existir na branch temporária');
  return record;
}

test.after(async () => {
  if (!gate.ready || createdUserIds.length === 0) {
    await disconnectPrismaClient();
    return;
  }

  try {
    const prisma = getPrismaClient();
    await prisma.$transaction(async (tx) => {
      await tx.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      await tx.userSession.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await tx.passwordResetToken.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await tx.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    });
  } finally {
    await disconnectPrismaClient();
  }
});

test('Neon real: 12 pedidos concorrentes respeitam o bloqueio/cooldown por utilizador', async (t) => {
  if (!(await requireStaging(t))) return;
  const prisma = getPrismaClient();
  const user = await createTargetUser(prisma, 'request-race');

  const results = await Promise.all(
    Array.from({ length: 12 }, () =>
      requestPasswordRecovery(prisma, {
        email: user.email,
        clientIp: '192.0.2.25',
      }),
    ),
  );

  assert.equal(results.filter((item) => item.created).length, 1);
  assert.equal(results.filter((item) => item.throttled).length, 11);
  const rows = await prisma.passwordResetToken.findMany({
    where: { userId: user.id, purpose: 'PASSWORD_RECOVERY' },
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, 'PENDING');
  assert.equal(
    await prisma.auditLog.count({
      where: { actorUserId: user.id, action: 'PASSWORD_RECOVERY_REQUESTED' },
    }),
    1,
  );
});

test('Neon real: pedido PENDING expirado não pode ser aprovado', async (t) => {
  if (!(await requireStaging(t))) return;
  const prisma = getPrismaClient();
  const admin = await getAdmin(prisma);
  const user = await createTargetUser(prisma, 'expired-pending');
  const pending = await createPendingRequest(prisma, user.email);

  await prisma.passwordResetToken.update({
    where: { id: pending.id },
    data: { expiresAt: new Date(Date.now() - 60_000) },
  });

  const result = await approvePasswordRecovery(prisma, {
    requestId: pending.id,
    adminUserId: admin.id,
    adminEmail: admin.email,
    secret: TEST_RECOVERY_SECRET,
  });

  assert.deepEqual(result, { error: 'INVALID_STATUS' });
  const stored = await prisma.passwordResetToken.findUniqueOrThrow({
    where: { id: pending.id },
  });
  assert.equal(stored.status, 'EXPIRED');
  assert.equal(stored.tokenHash, null);
  assert.equal(
    await prisma.auditLog.count({
      where: {
        actorUserId: admin.id,
        entityId: pending.id,
        action: 'PASSWORD_RECOVERY_REQUEST_EXPIRED',
      },
    }),
    1,
  );
});

test('Neon real: concurrent approvals for different requests of one account are serialized', async (t) => {
  if (!(await requireStaging(t))) return;
  const prisma = getPrismaClient();
  const admin = await getAdmin(prisma);
  const user = await createTargetUser(prisma, 'distinct-approval-race');
  const first = await createPendingRequest(prisma, user.email);
  const second = await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: null,
      purpose: 'PASSWORD_RECOVERY',
      status: 'PENDING',
      attemptsCount: 0,
      maxAttempts: 5,
      requestIpHash: null,
      createdAt: new Date(Date.now() + 1),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    },
  });

  const outcomes = await Promise.all([
    approvePasswordRecovery(prisma, {
      requestId: first.id,
      adminUserId: admin.id,
      adminEmail: admin.email,
      secret: TEST_RECOVERY_SECRET,
    }),
    approvePasswordRecovery(prisma, {
      requestId: second.id,
      adminUserId: admin.id,
      adminEmail: admin.email,
      secret: TEST_RECOVERY_SECRET,
    }),
  ]);

  assert.equal(outcomes.filter((item) => 'ok' in item).length, 1);
  assert.equal(
    outcomes.filter(
      (item) => 'error' in item && (item.error === 'INVALID_STATUS' || item.error === 'CONFLICT'),
    ).length,
    1,
  );

  const stored = await prisma.passwordResetToken.findMany({
    where: { userId: user.id, purpose: 'PASSWORD_RECOVERY' },
    orderBy: { createdAt: 'asc' },
  });
  assert.equal(stored.length, 2);
  assert.equal(stored.filter((item) => item.status === 'APPROVED').length, 1);
  assert.equal(stored.filter((item) => item.status === 'INVALIDATED').length, 1);
  assert.equal(stored.filter((item) => item.tokenHash !== null).length, 1);
});

test('Neon real: tentativas de código inválido concorrentes incrementam atomicamente até ao limite', async (t) => {
  if (!(await requireStaging(t))) return;
  const prisma = getPrismaClient();
  const admin = await getAdmin(prisma);
  const user = await createTargetUser(prisma, 'invalid-attempt-race');
  const pending = await createPendingRequest(prisma, user.email);
  const approval = await approvePasswordRecovery(prisma, {
    requestId: pending.id,
    adminUserId: admin.id,
    adminEmail: admin.email,
    secret: TEST_RECOVERY_SECRET,
  });
  assert.equal('ok' in approval, true);
  if (!('ok' in approval)) return;

  const wrongCode = approval.recoveryCode === '00000000' ? '00000001' : '00000000';
  await Promise.all(
    Array.from({ length: 12 }, () =>
      completePasswordRecovery(prisma, {
        email: user.email,
        code: wrongCode,
        password: 'SenhaTentativaInvalida123!',
        secret: TEST_RECOVERY_SECRET,
      }),
    ),
  );

  const stored = await prisma.passwordResetToken.findUniqueOrThrow({
    where: { id: pending.id },
  });
  assert.equal(stored.attemptsCount, 5);
  assert.equal(stored.status, 'INVALIDATED');
  assert.equal(stored.tokenHash, null);
  assert.equal(
    await prisma.auditLog.count({
      where: {
        actorUserId: user.id,
        entityId: pending.id,
        action: 'PASSWORD_RECOVERY_INVALID_CODE',
      },
    }),
    5,
  );
});

test('Neon real: resgate concorrente tem um único vencedor, altera senha, revoga sessões e bloqueia replay', async (t) => {
  if (!(await requireStaging(t))) return;
  const prisma = getPrismaClient();
  const admin = await getAdmin(prisma);
  const user = await createTargetUser(prisma, 'successful-redemption');
  const pending = await createPendingRequest(prisma, user.email);
  const approval = await approvePasswordRecovery(prisma, {
    requestId: pending.id,
    adminUserId: admin.id,
    adminEmail: admin.email,
    secret: TEST_RECOVERY_SECRET,
  });
  assert.equal('ok' in approval, true);
  if (!('ok' in approval)) return;

  const sessionTokenHash = crypto
    .createHash('sha256')
    .update(`${runToken}:session:${user.id}`)
    .digest('hex');
  await prisma.userSession.create({
    data: {
      userId: user.id,
      tokenHash: sessionTokenHash,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  const passwords = ['NovaSenhaNeonA123!', 'NovaSenhaNeonB123!'];
  const outcomes = await Promise.all(
    passwords.map((password) =>
      completePasswordRecovery(prisma, {
        email: user.email,
        code: approval.recoveryCode,
        password,
        secret: TEST_RECOVERY_SECRET,
      }),
    ),
  );
  assert.equal(outcomes.filter((item) => 'ok' in item).length, 1);

  const storedUser = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
  });
  assert.ok(storedUser.sessionsRevokedAt instanceof Date);
  const matches = await Promise.all(
    passwords.map((password) =>
      verifyPassword(password, storedUser.passwordHash ?? ''),
    ),
  );
  assert.equal(matches.filter(Boolean).length, 1);

  const storedRequest = await prisma.passwordResetToken.findUniqueOrThrow({
    where: { id: pending.id },
  });
  assert.equal(storedRequest.status, 'USED');
  assert.equal(storedRequest.tokenHash, null);
  assert.ok(storedRequest.usedAt instanceof Date);

  const storedSession = await prisma.userSession.findUniqueOrThrow({
    where: { tokenHash: sessionTokenHash },
  });
  assert.ok(storedSession.revokedAt instanceof Date);

  const replay = await completePasswordRecovery(prisma, {
    email: user.email,
    code: approval.recoveryCode,
    password: 'SenhaReplayNeon123!',
    secret: TEST_RECOVERY_SECRET,
  });
  assert.equal('ok' in replay, false);
});
