import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { PasswordRecoveryStatus, PrismaClient } from '../../generated/prisma/client.ts';
import { createAdminRouter } from './admin.routes.ts';
import { createAuthRouter } from './auth.routes.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { requireSuperAdmin } from '../middleware/auth.ts';
import { hashPassword, verifyPassword } from '../security/password.ts';
import {
  NEUTRAL_RECOVERY_REQUEST_MESSAGE,
  RECOVERY_PURPOSE,
  verifyRecoveryCodeHash,
} from '../security/passwordRecovery.ts';
import {
  approvePasswordRecovery,
  completePasswordRecovery,
  requestPasswordRecovery,
} from '../services/passwordRecoveryService.ts';

interface FakeUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  passwordHash: string | null;
  authProvider: string;
  globalRole: 'USER' | 'SUPER_ADMIN';
  isActive: boolean;
  sessionsRevokedAt: Date | null;
}

interface FakeRecoveryRow {
  id: string;
  userId: string;
  tokenHash: string | null;
  purpose: string;
  status: PasswordRecoveryStatus;
  attemptsCount: number;
  maxAttempts: number;
  requestIpHash: string | null;
  reviewedByUserId: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  issuedAt: Date | null;
  usedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface FakeSessionRow {
  id: string;
  userId: string;
  revokedAt: Date | null;
}

interface FakeAuditRow {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  restaurantId: string | null;
  metadata: unknown;
  createdAt: Date;
}

function createInMemoryPrisma() {
  const users = new Map<string, FakeUser>();
  const recoveries = new Map<string, FakeRecoveryRow>();
  const sessions = new Map<string, FakeSessionRow>();
  const auditLogs: FakeAuditRow[] = [];

  function matchesWhere(row: FakeRecoveryRow, where: Record<string, unknown> | undefined): boolean {
    if (!where) return true;
    for (const [key, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (key === 'id') {
        if (typeof cond === 'string' && row.id !== cond) return false;
        if (typeof cond === 'object' && cond !== null && 'not' in cond) {
          if (row.id === (cond as { not: string }).not) return false;
        }
      } else if (key === 'userId' && row.userId !== cond) {
        return false;
      } else if (key === 'purpose' && row.purpose !== cond) {
        return false;
      } else if (key === 'tokenHash' && row.tokenHash !== cond) {
        return false;
      } else if (key === 'usedAt' && row.usedAt !== cond) {
        return false;
      } else if (key === 'status') {
        if (typeof cond === 'string' && row.status !== cond) return false;
        if (typeof cond === 'object' && cond !== null && 'in' in cond) {
          if (!(cond as { in: string[] }).in.includes(row.status)) return false;
        }
      } else if (key === 'createdAt' && typeof cond === 'object' && cond !== null && 'gte' in cond) {
        if (row.createdAt < (cond as { gte: Date }).gte) return false;
      } else if (key === 'expiresAt' && typeof cond === 'object' && cond !== null && 'gt' in cond) {
        if (row.expiresAt <= (cond as { gt: Date }).gt) return false;
      } else if (
        key === 'attemptsCount' &&
        typeof cond === 'object' &&
        cond !== null &&
        'lt' in cond
      ) {
        if (row.attemptsCount >= (cond as { lt: number }).lt) return false;
      }
    }
    return true;
  }

  function hydrateRecovery(row: FakeRecoveryRow) {
    const user = users.get(row.userId)!;
    return {
      ...row,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        isActive: user.isActive,
      },
    };
  }

  const client: Record<string, unknown> = {
    user: {
      findUnique: async (args: { where: { id?: string; email?: string } }) => {
        if (args.where.id) return users.get(args.where.id) ?? null;
        if (args.where.email) {
          const target = args.where.email.toLowerCase();
          return [...users.values()].find((u) => u.email === target) ?? null;
        }
        return null;
      },
      update: async (args: { where: { id: string }; data: Partial<FakeUser> }) => {
        const user = users.get(args.where.id);
        if (!user) throw new Error('User not found');
        Object.assign(user, args.data);
        return user;
      },
    },
    passwordResetToken: {
      create: async (args: { data: Partial<FakeRecoveryRow> & { userId: string; expiresAt: Date } }) => {
        const now = new Date();
        const row: FakeRecoveryRow = {
          id: randomUUID(),
          userId: args.data.userId,
          tokenHash: args.data.tokenHash ?? null,
          purpose: args.data.purpose ?? RECOVERY_PURPOSE,
          status: args.data.status ?? 'PENDING',
          attemptsCount: args.data.attemptsCount ?? 0,
          maxAttempts: args.data.maxAttempts ?? 5,
          requestIpHash: args.data.requestIpHash ?? null,
          reviewedByUserId: args.data.reviewedByUserId ?? null,
          reviewedAt: args.data.reviewedAt ?? null,
          rejectionReason: args.data.rejectionReason ?? null,
          issuedAt: args.data.issuedAt ?? null,
          usedAt: args.data.usedAt ?? null,
          expiresAt: args.data.expiresAt,
          createdAt: args.data.createdAt ?? now,
          updatedAt: args.data.updatedAt ?? now,
        };
        recoveries.set(row.id, row);
        return { ...row };
      },
      count: async (args?: { where?: Record<string, unknown> }) =>
        [...recoveries.values()].filter((r) => matchesWhere(r, args?.where)).length,
      findUnique: async (args: { where: { id: string } }) => {
        const row = recoveries.get(args.where.id);
        return row ? hydrateRecovery(row) : null;
      },
      findFirst: async (args: { where?: Record<string, unknown> }) => {
        const matches = [...recoveries.values()]
          .filter((r) => matchesWhere(r, args.where))
          .sort((a, b) => (b.issuedAt?.getTime() ?? 0) - (a.issuedAt?.getTime() ?? 0));
        return matches[0] ? hydrateRecovery(matches[0]) : null;
      },
      findMany: async (args?: { where?: Record<string, unknown> }) =>
        [...recoveries.values()]
          .filter((r) => matchesWhere(r, args?.where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((row) => {
            const h = hydrateRecovery(row);
            return {
              id: h.id,
              status: h.status,
              purpose: h.purpose,
              attemptsCount: h.attemptsCount,
              maxAttempts: h.maxAttempts,
              expiresAt: h.expiresAt,
              issuedAt: h.issuedAt,
              reviewedAt: h.reviewedAt,
              reviewedByUserId: h.reviewedByUserId,
              rejectionReason: h.rejectionReason,
              usedAt: h.usedAt,
              createdAt: h.createdAt,
              updatedAt: h.updatedAt,
              user: h.user,
            };
          }),
      update: async (args: { where: { id: string }; data: Partial<FakeRecoveryRow> }) => {
        const row = recoveries.get(args.where.id);
        if (!row) throw new Error('Recovery not found');
        Object.assign(row, args.data, { updatedAt: new Date() });
        return { ...row };
      },
      updateMany: async (args: {
        where?: Record<string, unknown>;
        data: Partial<FakeRecoveryRow>;
      }) => {
        let count = 0;
        for (const row of recoveries.values()) {
          if (matchesWhere(row, args.where)) {
            Object.assign(row, args.data, { updatedAt: new Date() });
            count += 1;
          }
        }
        return { count };
      },
    },
    userSession: {
      updateMany: async (args: {
        where: { userId: string; revokedAt: null };
        data: { revokedAt: Date };
      }) => {
        let count = 0;
        for (const session of sessions.values()) {
          if (session.userId === args.where.userId && session.revokedAt === null) {
            session.revokedAt = args.data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async (args: { data: Omit<FakeAuditRow, 'id' | 'createdAt'> }) => {
        const row: FakeAuditRow = {
          id: randomUUID(),
          createdAt: new Date(),
          ...args.data,
        };
        auditLogs.push(row);
        return row;
      },
    },
  };
  client.$transaction = async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => fn(client);

  return {
    prisma: client as unknown as PrismaClient,
    users,
    recoveries,
    sessions,
    auditLogs,
  };
}

const TEST_SECRET = 'flowmenu-test-recovery-secret-at-least-32-chars';
const passThrough: RequestHandler = (_req, _res, next) => next();

async function withTestRouters(
  prisma: PrismaClient,
  run: (baseUrl: string) => Promise<void>,
) {
  const app = express();
  app.use(express.json());

  const testAuthMiddleware: RequestHandler = (req: Request, res: Response, next: NextFunction) => {
    const roleHeader = req.header('x-test-role');
    if (!roleHeader) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    (req as AuthenticatedRequest).auth = {
      userId: req.header('x-test-user-id') ?? 'admin-1',
      name: 'Teste',
      email: req.header('x-test-email') ?? 'admin@flowbusiness.ao',
      phone: null,
      globalRole: roleHeader === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'USER',
      tokenJti: 'jti-test',
      tokenExp: Math.floor(Date.now() / 1000) + 3600,
      memberships: [],
    };
    next();
  };

  app.use(
    '/api/auth',
    createAuthRouter({
      getPrisma: () => prisma,
      requireDb: passThrough,
      forgotLimiter: passThrough,
      resetLimiter: passThrough,
      getRecoverySecret: async () => TEST_SECRET,
    }),
  );
  app.use(
    '/api/admin',
    createAdminRouter({
      getPrisma: () => prisma,
      authMiddleware: testAuthMiddleware,
      superAdminMiddleware: requireSuperAdmin,
      getRecoverySecret: async () => TEST_SECRET,
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  }
}

test('Fluxo completo HTTP de recuperação autorizada pelo Super Admin cobre os 15 requisitos de segurança', async () => {
  const db = createInMemoryPrisma();
  const initialHash = await hashPassword('SenhaAntiga123!');

  const alice: FakeUser = {
    id: randomUUID(),
    name: 'Alice Restaurante',
    email: 'alice@restaurante.ao',
    phone: '+244923000111',
    passwordHash: initialHash,
    authProvider: 'LOCAL',
    globalRole: 'USER',
    isActive: true,
    sessionsRevokedAt: null,
  };
  const bob: FakeUser = {
    id: randomUUID(),
    name: 'Bob Restaurante',
    email: 'bob@restaurante.ao',
    phone: '+244923000222',
    passwordHash: await hashPassword('SenhaBob123!'),
    authProvider: 'LOCAL',
    globalRole: 'USER',
    isActive: true,
    sessionsRevokedAt: null,
  };
  const superAdmin: FakeUser = {
    id: randomUUID(),
    name: 'Super Admin',
    email: 'super@flowbusiness.ao',
    phone: '+244923000999',
    passwordHash: await hashPassword('AdminForte123!'),
    authProvider: 'LOCAL',
    globalRole: 'SUPER_ADMIN',
    isActive: true,
    sessionsRevokedAt: null,
  };
  db.users.set(alice.id, alice);
  db.users.set(bob.id, bob);
  db.users.set(superAdmin.id, superAdmin);

  const activeSession: FakeSessionRow = { id: randomUUID(), userId: alice.id, revokedAt: null };
  db.sessions.set(activeSession.id, activeSession);

  await withTestRouters(db.prisma, async (baseUrl) => {
    const adminHeaders = {
      'Content-Type': 'application/json',
      'x-test-role': 'SUPER_ADMIN',
      'x-test-user-id': superAdmin.id,
      'x-test-email': superAdmin.email,
    };

    // (1) Pedido do utilizador existente -> PENDING com mensagem neutra
    const reqAlice = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: alice.email }),
    });
    assert.equal(reqAlice.status, 200);
    const reqAliceBody = (await reqAlice.json()) as { requested: boolean; message: string };
    assert.equal(reqAliceBody.requested, true);
    assert.equal(reqAliceBody.message, NEUTRAL_RECOVERY_REQUEST_MESSAGE);
    assert.equal(db.recoveries.size, 1);

    // (2) Email inexistente devolve exactamente a mesma resposta neutra sem criar registo
    const reqUnknown = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'naoexiste@exemplo.ao' }),
    });
    assert.equal(reqUnknown.status, 200);
    const reqUnknownBody = (await reqUnknown.json()) as { requested: boolean; message: string };
    assert.deepEqual(reqUnknownBody, reqAliceBody);
    assert.equal(db.recoveries.size, 1);

    // (4) Utilizador não-Super-Admin bloqueado com 403
    const nonAdminList = await fetch(`${baseUrl}/api/admin/password-recovery`, {
      headers: { 'x-test-role': 'USER', 'x-test-user-id': alice.id },
    });
    assert.equal(nonAdminList.status, 403);

    const [firstReq] = [...db.recoveries.values()];
    assert.equal(firstReq.status, 'PENDING');
    assert.equal(firstReq.tokenHash, null);

    // (3) Super Admin lista pedidos e NÃO recebe tokenHash/código
    const adminListRes = await fetch(`${baseUrl}/api/admin/password-recovery?status=PENDING`, {
      headers: adminHeaders,
    });
    assert.equal(adminListRes.status, 200);
    const adminListBody = (await adminListRes.json()) as {
      requests: Array<Record<string, unknown>>;
    };
    assert.equal(adminListBody.requests.length, 1);
    assert.equal('tokenHash' in adminListBody.requests[0], false);
    assert.equal('recoveryCode' in adminListBody.requests[0], false);

    // Exige confirmação explícita de identidade antes de aprovar
    const approveWithoutConfirm = await fetch(
      `${baseUrl}/api/admin/password-recovery/${firstReq.id}/approve`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ identityConfirmed: false }),
      },
    );
    assert.equal(approveWithoutConfirm.status, 400);

    // (3 & 5) Super Admin aprova e recebe código de 8 dígitos UMA única vez
    const approveRes = await fetch(
      `${baseUrl}/api/admin/password-recovery/${firstReq.id}/approve`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ identityConfirmed: true }),
      },
    );
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.headers.get('cache-control'), 'no-store');
    const approveBody = (await approveRes.json()) as {
      recoveryCode: string;
      status: string;
      expiresAt: string;
    };
    assert.match(approveBody.recoveryCode, /^\d{8}$/);
    assert.equal(approveBody.status, 'APPROVED');
    const firstCode = approveBody.recoveryCode;

    // (15) Código em texto simples não existe na BD, no GET admin nem nos audit logs
    const storedAfterApprove = db.recoveries.get(firstReq.id)!;
    assert.notEqual(storedAfterApprove.tokenHash, firstCode);
    assert.equal(JSON.stringify(storedAfterApprove).includes(firstCode), false);
    assert.equal(JSON.stringify(db.auditLogs).includes(firstCode), false);

    const adminListApproved = await fetch(`${baseUrl}/api/admin/password-recovery?status=APPROVED`, {
      headers: adminHeaders,
    });
    assert.equal((await adminListApproved.text()).includes(firstCode), false);

    // (12) Código não é válido para outra finalidade
    assert.equal(
      verifyRecoveryCodeHash({
        code: firstCode,
        userId: alice.id,
        purpose: 'LOGIN_TOKEN',
        secret: TEST_SECRET,
        storedHash: storedAfterApprove.tokenHash,
      }),
      false,
    );

    // (11) Utilizar o código noutra conta (Bob) falha
    const crossAccountRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: bob.email, code: firstCode, password: 'NovaPassword123!' }),
    });
    assert.equal(crossAccountRes.status, 400);

    // (10) Emitir novo código invalida o anterior
    const reApproveRes = await fetch(
      `${baseUrl}/api/admin/password-recovery/${firstReq.id}/approve`,
      {
        method: 'POST',
        headers: adminHeaders,
        body: JSON.stringify({ identityConfirmed: true }),
      },
    );
    assert.equal(reApproveRes.status, 200);
    const secondCode = ((await reApproveRes.json()) as { recoveryCode: string }).recoveryCode;

    if (secondCode !== firstCode) {
      const oldCodeAttempt = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: alice.email, code: firstCode, password: 'NovaPassword123!' }),
      });
      assert.equal(oldCodeAttempt.status, 400);
      // Repor tentativas para testar sucesso com secondCode
      db.recoveries.get(firstReq.id)!.attemptsCount = 0;
    }

    // (5, 13, 14) Redefinição válida com secondCode actualiza password e revoga sessões
    const resetOkRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: alice.email,
        code: secondCode,
        password: 'NovaPasswordForte123!',
      }),
    });
    assert.equal(resetOkRes.status, 200);
    assert.equal(await verifyPassword('NovaPasswordForte123!', alice.passwordHash!), true);
    assert.equal(await verifyPassword('SenhaAntiga123!', alice.passwordHash!), false);
    assert.ok(alice.sessionsRevokedAt instanceof Date);
    assert.ok(activeSession.revokedAt instanceof Date);
    assert.equal(db.recoveries.get(firstReq.id)!.status, 'USED');
    assert.equal(db.recoveries.get(firstReq.id)!.tokenHash, null);

    // (7) Reutilização do mesmo código é bloqueada (replay)
    const replayRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: alice.email,
        code: secondCode,
        password: 'OutraPassword123!',
      }),
    });
    assert.equal(replayRes.status, 400);

    // (3) Rejeição de pedido pelo Super Admin
    const bobReq = await requestPasswordRecovery(db.prisma, {
      email: bob.email,
      now: new Date('2026-12-23T10:00:00.000Z'),
    });
    assert.equal(bobReq.created, true);
    const bobRow = [...db.recoveries.values()].find((r) => r.userId === bob.id)!;
    const rejectRes = await fetch(`${baseUrl}/api/admin/password-recovery/${bobRow.id}/reject`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ reason: 'Contacto telefónico não atendido' }),
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(db.recoveries.get(bobRow.id)!.status, 'REJECTED');
    assert.equal(
      db.recoveries.get(bobRow.id)!.rejectionReason,
      'Contacto telefónico não atendido',
    );
  });
});

test('Throttling (60s/3h), expiração (10 min) e bloqueio após 5 tentativas inválidas', async () => {
  const db = createInMemoryPrisma();
  const user: FakeUser = {
    id: randomUUID(),
    name: 'Carlos',
    email: 'carlos@restaurante.ao',
    phone: null,
    passwordHash: await hashPassword('Inicial123!'),
    authProvider: 'LOCAL',
    globalRole: 'USER',
    isActive: true,
    sessionsRevokedAt: null,
  };
  db.users.set(user.id, user);

  const t0 = new Date('2026-12-23T12:00:00.000Z');
  // (9) 1º pedido permitido, pedido 20s depois bloqueado silenciosamente
  const r1 = await requestPasswordRecovery(db.prisma, { email: user.email, now: t0 });
  assert.equal(r1.created, true);
  // Ajustar createdAt do fake para simular relógio controlado
  const row1 = [...db.recoveries.values()][0];
  row1.createdAt = t0;

  const rCooldown = await requestPasswordRecovery(db.prisma, {
    email: user.email,
    now: new Date(t0.getTime() + 20 * 1000),
  });
  assert.equal(rCooldown.throttled, true);
  assert.equal(rCooldown.message, NEUTRAL_RECOVERY_REQUEST_MESSAGE);

  const r2 = await requestPasswordRecovery(db.prisma, {
    email: user.email,
    now: new Date(t0.getTime() + 5 * 60 * 1000),
  });
  assert.equal(r2.created, true);
  const row2 = [...db.recoveries.values()].find((r) => r.id !== row1.id)!;
  row2.createdAt = new Date(t0.getTime() + 5 * 60 * 1000);

  const r3 = await requestPasswordRecovery(db.prisma, {
    email: user.email,
    now: new Date(t0.getTime() + 10 * 60 * 1000),
  });
  assert.equal(r3.created, true);
  const row3 = [...db.recoveries.values()].find((r) => r.id !== row1.id && r.id !== row2.id)!;
  row3.createdAt = new Date(t0.getTime() + 10 * 60 * 1000);

  const rHourly = await requestPasswordRecovery(db.prisma, {
    email: user.email,
    now: new Date(t0.getTime() + 15 * 60 * 1000),
  });
  assert.equal(rHourly.throttled, true);

  // (6) Código expirado (>10 min) é rejeitado e marcado EXPIRED
  const issued = await approvePasswordRecovery(db.prisma, {
    requestId: row3.id,
    adminUserId: 'admin-1',
    adminEmail: 'super@flowbusiness.ao',
    secret: TEST_SECRET,
    now: t0,
  });
  assert.ok('ok' in issued);
  const expiredAttempt = await completePasswordRecovery(db.prisma, {
    email: user.email,
    code: issued.recoveryCode,
    password: 'NovaPassword123!',
    secret: TEST_SECRET,
    now: new Date(t0.getTime() + 11 * 60 * 1000),
  });
  assert.deepEqual(expiredAttempt, { error: 'EXPIRED_CODE' });
  assert.equal(db.recoveries.get(row3.id)!.status, 'EXPIRED');

  // (8) >5 tentativas inválidas invalidam o código mesmo que a 6ª esteja correcta
  const row4 = await requestPasswordRecovery(db.prisma, {
    email: user.email,
    now: new Date(t0.getTime() + 2 * 60 * 60 * 1000),
  });
  assert.equal(row4.created, true);
  const freshRow = [...db.recoveries.values()].find((r) => r.status === 'PENDING')!;
  const issued2 = await approvePasswordRecovery(db.prisma, {
    requestId: freshRow.id,
    adminUserId: 'admin-1',
    adminEmail: 'super@flowbusiness.ao',
    secret: TEST_SECRET,
    now: new Date(t0.getTime() + 2 * 60 * 60 * 1000),
  });
  assert.ok('ok' in issued2);

  const wrongCode = issued2.recoveryCode === '00000000' ? '99999999' : '00000000';
  for (let i = 0; i < 5; i += 1) {
    const attempt = await completePasswordRecovery(db.prisma, {
      email: user.email,
      code: wrongCode,
      password: 'NovaPassword123!',
      secret: TEST_SECRET,
      now: new Date(t0.getTime() + 2 * 60 * 60 * 1000 + 30 * 1000),
    });
    assert.deepEqual(attempt, { error: 'INVALID_CODE' });
  }
  assert.equal(db.recoveries.get(freshRow.id)!.status, 'INVALIDATED');
  assert.equal(db.recoveries.get(freshRow.id)!.attemptsCount, 5);
  assert.equal(db.recoveries.get(freshRow.id)!.tokenHash, null);

  const afterLockout = await completePasswordRecovery(db.prisma, {
    email: user.email,
    code: issued2.recoveryCode,
    password: 'NovaPassword123!',
    secret: TEST_SECRET,
    now: new Date(t0.getTime() + 2 * 60 * 60 * 1000 + 60 * 1000),
  });
  assert.deepEqual(afterLockout, { error: 'INVALID_OR_EXPIRED_CODE' });
});
