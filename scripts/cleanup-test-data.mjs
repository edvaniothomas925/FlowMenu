import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const TEST_SLUG_PREFIXES = ['test-flowmenu-', 'teste-flowmenu-'];
export const TEST_EMAIL_DOMAIN = '@teste.flowmenu.ao';

export const DEMO_SLUGS = [
  'cafe-baia-marginal',
  'kwanza-grill-sabores',
  'palacio-do-mar',
];

export const DEMO_EMAILS = [
  'demo.cafebaia@flowmenu.ao',
  'demo.kwanzagrill@flowmenu.ao',
  'demo.palaciodomar@flowmenu.ao',
  'demo.cliente@flowmenu.ao',
];

export function parseCsvArg(argv, flag) {
  const prefix = `${flag}=`;
  const found = argv.find((arg) => arg.startsWith(prefix));
  if (!found) return [];
  return Array.from(
    new Set(
      found
        .slice(prefix.length)
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean),
    ),
  );
}

export function getArgValue(argv, flag) {
  const prefix = `${flag}=`;
  const found = argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

export function isTestRestaurantSlug(slug, extraSlugs = [], includeDemo = false) {
  const normalized = String(slug ?? '').trim().toLowerCase();
  if (!normalized) return false;
  if (extraSlugs.includes(normalized)) return true;
  if (TEST_SLUG_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return true;
  if (includeDemo && DEMO_SLUGS.includes(normalized)) return true;
  return false;
}

export function isTestUserEmail(email, extraEmails = [], includeDemo = false) {
  const normalized = String(email ?? '').trim().toLowerCase();
  if (!normalized) return false;
  if (extraEmails.includes(normalized)) return true;
  if (normalized.endsWith(TEST_EMAIL_DOMAIN)) return true;
  if (includeDemo && DEMO_EMAILS.includes(normalized)) return true;
  return false;
}

export function computePlanChecksum(restaurantIds, userIds) {
  const payload = JSON.stringify({
    restaurantIds: [...restaurantIds].sort(),
    userIds: [...userIds].sort(),
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export function validateExecuteConfirmations({
  argv,
  dbName,
  restaurantIds,
  userIds,
}) {
  if (restaurantIds.length === 0 && userIds.length === 0) {
    return {
      ok: false,
      reason: 'Nenhum estabelecimento ou conta de teste corresponde aos critérios.',
    };
  }

  const backupConfirmed = getArgValue(argv, '--confirm-backup').toLowerCase() === 'yes';
  if (!backupConfirmed) {
    return {
      ok: false,
      reason: 'Confirme primeiro o backup/snapshot com --confirm-backup=yes.',
    };
  }

  const targetConfirmed = getArgValue(argv, '--confirm-target');
  if (!dbName || targetConfirmed !== dbName) {
    return {
      ok: false,
      reason: `Confirme a base de dados alvo exacta com --confirm-target=${dbName || '<db_name>'}.`,
    };
  }

  const expectedChecksum = computePlanChecksum(restaurantIds, userIds);
  const checksumArg = getArgValue(argv, '--confirm-ids').toLowerCase();
  if (checksumArg !== expectedChecksum) {
    return {
      ok: false,
      reason: `Checksum dos IDs não corresponde. Execute --plan e passe --confirm-ids=${expectedChecksum}.`,
    };
  }

  return { ok: true, checksum: expectedChecksum };
}

export async function createDbClient() {
  await import('dotenv/config');
  const rawUrl = (process.env.DIRECT_URL || process.env.DATABASE_URL || '').trim();
  if (!rawUrl) {
    throw new Error('DATABASE_URL / DIRECT_URL não configurada.');
  }

  const [{ PrismaClient }, { PrismaNeon }, { PrismaPg }, { neonConfig }, wsMod] =
    await Promise.all([
      import('../src/generated/prisma/client.ts'),
      import('@prisma/adapter-neon'),
      import('@prisma/adapter-pg'),
      import('@neondatabase/serverless'),
      import('ws'),
    ]);

  let isNeon = false;
  try {
    isNeon = new URL(rawUrl).hostname.toLowerCase().endsWith('.neon.tech');
  } catch {
    isNeon = false;
  }

  const adapter = isNeon
    ? (() => {
        neonConfig.webSocketConstructor = wsMod.default ?? wsMod;
        return new PrismaNeon({ connectionString: rawUrl, max: 1, allowExitOnIdle: true });
      })()
    : new PrismaPg({ connectionString: rawUrl, max: 1, allowExitOnIdle: true });

  return new PrismaClient({ adapter });
}

export async function buildCleanupPlan(prisma, options = {}) {
  const extraSlugs = options.extraSlugs ?? [];
  const extraEmails = options.extraEmails ?? [];
  const includeDemo = Boolean(options.includeDemo);

  const dbRows = await prisma.$queryRaw`SELECT current_database()::text AS db_name`;
  const dbName = Array.isArray(dbRows) ? String(dbRows[0]?.db_name || '').trim() : '';

  const allRestaurants = await prisma.restaurant.findMany({
    select: { id: true, slug: true, name: true },
  });
  const matchedRestaurants = allRestaurants.filter((r) =>
    isTestRestaurantSlug(r.slug, extraSlugs, includeDemo),
  );
  const restaurantIds = matchedRestaurants.map((r) => r.id);

  const allUsers = await prisma.user.findMany({
    select: { id: true, email: true, name: true, globalRole: true },
  });
  const matchedUsers = allUsers.filter(
    (u) => u.globalRole !== 'SUPER_ADMIN' && isTestUserEmail(u.email, extraEmails, includeDemo),
  );
  const userIds = matchedUsers.map((u) => u.id);

  const orderFilter =
    restaurantIds.length || userIds.length
      ? {
          OR: [
            ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
            ...(userIds.length ? [{ customerUserId: { in: userIds } }] : []),
          ],
        }
      : { id: { in: [] } };

  const [
    memberships,
    menus,
    categories,
    products,
    orders,
    orderNotifications,
    systemNotifications,
    subscriptions,
    payments,
    renewalRequests,
    tableCalls,
    loyaltyCards,
    reviews,
    favoriteRestaurants,
    favoriteProducts,
    customerAddresses,
    userSessions,
    passwordResetTokens,
    auditLogs,
  ] = await Promise.all([
    prisma.membership.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.menu.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.category.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.product.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.order.count({ where: orderFilter }),
    prisma.orderNotification.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.systemNotification.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.subscription.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.payment.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.renewalRequest.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.tableCall.count({ where: { restaurantId: { in: restaurantIds } } }),
    prisma.loyaltyCard.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.review.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.favoriteRestaurant.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.favoriteProduct.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ userId: { in: userIds } }] : []),
        ],
      },
    }),
    prisma.customerAddress.count({ where: { userId: { in: userIds } } }),
    prisma.userSession.count({ where: { userId: { in: userIds } } }),
    prisma.passwordResetToken.count({ where: { userId: { in: userIds } } }),
    prisma.auditLog.count({
      where: {
        OR: [
          ...(restaurantIds.length ? [{ restaurantId: { in: restaurantIds } }] : []),
          ...(userIds.length ? [{ actorUserId: { in: userIds } }] : []),
        ],
      },
    }),
  ]);

  const checksum = computePlanChecksum(restaurantIds, userIds);

  return {
    dbName,
    checksum,
    restaurants: matchedRestaurants,
    users: matchedUsers.map((u) => ({ id: u.id, email: u.email, name: u.name })),
    counts: {
      restaurants: matchedRestaurants.length,
      users: matchedUsers.length,
      memberships,
      menus,
      categories,
      products,
      orders,
      orderNotifications,
      systemNotifications,
      subscriptions,
      payments,
      renewalRequests,
      tableCalls,
      loyaltyCards,
      reviews,
      favoriteRestaurants,
      favoriteProducts,
      customerAddresses,
      userSessions,
      passwordResetTokens,
      auditLogs,
    },
  };
}

export async function executeCleanupPlan(prisma, plan) {
  const restaurantIds = plan.restaurants.map((r) => r.id);
  const userIds = plan.users.map((u) => u.id);

  const orRestOrUser = (restField, userField) => ({
    OR: [
      ...(restaurantIds.length ? [{ [restField]: { in: restaurantIds } }] : []),
      ...(userIds.length ? [{ [userField]: { in: userIds } }] : []),
    ],
  });

  return prisma.$transaction(async (tx) => {
    const orderRows =
      restaurantIds.length || userIds.length
        ? await tx.order.findMany({
            where: orRestOrUser('restaurantId', 'customerUserId'),
            select: { id: true },
          })
        : [];
    const orderIds = orderRows.map((o) => o.id);

    // Ordem segura por chave estrangeira (filhos antes dos pais). Nunca usa TRUNCATE.
    if (restaurantIds.length || userIds.length) {
      await tx.orderNotification.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.systemNotification.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.review.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.favoriteProduct.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.favoriteRestaurant.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.loyaltyCard.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.membership.deleteMany({ where: orRestOrUser('restaurantId', 'userId') });
      await tx.auditLog.deleteMany({ where: orRestOrUser('restaurantId', 'actorUserId') });
    }

    if (orderIds.length) {
      await tx.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.order.deleteMany({ where: { id: { in: orderIds } } });
    }

    if (restaurantIds.length) {
      await tx.tableCall.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.renewalRequest.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.payment.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.subscription.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.product.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.category.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.menu.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.theme.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.restaurantSettings.deleteMany({ where: { restaurantId: { in: restaurantIds } } });
      await tx.restaurant.deleteMany({ where: { id: { in: restaurantIds } } });
    }

    if (userIds.length) {
      await tx.customerAddress.deleteMany({ where: { userId: { in: userIds } } });
      await tx.userSession.deleteMany({ where: { userId: { in: userIds } } });
      await tx.passwordResetToken.deleteMany({ where: { userId: { in: userIds } } });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });
    }

    return {
      deletedRestaurants: restaurantIds.length,
      deletedUsers: userIds.length,
      deletedOrders: orderIds.length,
    };
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const executeMode = argv.includes('--execute');
  const includeDemo = argv.includes('--include-demo');
  const extraSlugs = parseCsvArg(argv, '--slugs');
  const extraEmails = parseCsvArg(argv, '--emails');

  const prisma = await createDbClient();
  try {
    const plan = await buildCleanupPlan(prisma, { extraSlugs, extraEmails, includeDemo });
    console.log(JSON.stringify({ mode: executeMode ? 'execute' : 'plan', ...plan }, null, 2));

    if (!executeMode) {
      console.log(
        `\n[Dry-run] Nenhum registo foi eliminado. Para executar após backup, confirme com:\n` +
          `npm run test:cleanup:execute -- --confirm-backup=yes --confirm-target=${plan.dbName} --confirm-ids=${plan.checksum}` +
          (includeDemo ? ' --include-demo' : '') +
          (extraSlugs.length ? ` --slugs=${extraSlugs.join(',')}` : '') +
          (extraEmails.length ? ` --emails=${extraEmails.join(',')}` : ''),
      );
      return;
    }

    const check = validateExecuteConfirmations({
      argv,
      dbName: plan.dbName,
      restaurantIds: plan.restaurants.map((r) => r.id),
      userIds: plan.users.map((u) => u.id),
    });

    if (!check.ok) {
      console.error(`[ABORTADO] ${check.reason}`);
      process.exit(1);
    }

    const result = await executeCleanupPlan(prisma, plan);
    console.log('[Concluído] Limpeza executada exclusivamente por IDs confirmados:', result);
  } finally {
    await prisma.$disconnect().catch(() => {});
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[Erro]', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
