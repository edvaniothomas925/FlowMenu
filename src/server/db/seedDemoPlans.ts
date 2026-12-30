import type { PlanTier, PrismaClient } from '../../generated/prisma/client.ts';
import { DEMO_ACCOUNT_EMAILS } from '../../shared/demoAccounts.ts';
import { ensureAuthSchemaOnce } from './authSchemaSync.ts';
import { ensureCustomerExperienceSchemaOnce } from './customerSchemaSync.ts';
import { hashPassword } from '../security/password.ts';
import { logServerWarn } from '../security/logger.ts';

export const DEMO_PLAN_ACCOUNTS = [
  {
    plan: 'START' as const,
    email: DEMO_ACCOUNT_EMAILS.START,
    restaurantSlug: 'cafe-baia-marginal',
    restaurantName: 'Café Baía da Marginal',
  },
  {
    plan: 'PRO' as const,
    email: DEMO_ACCOUNT_EMAILS.PRO,
    restaurantSlug: 'kwanza-grill-sabores',
    restaurantName: 'Kwanza Grill & Sabores',
  },
  {
    plan: 'PREMIUM' as const,
    email: DEMO_ACCOUNT_EMAILS.PREMIUM,
    restaurantSlug: 'palacio-do-mar',
    restaurantName: 'Palácio do Mar — Ilha',
  },
] as const;

export const DEMO_CUSTOMER_ACCOUNT = {
  email: DEMO_ACCOUNT_EMAILS.CUSTOMER,
  name: 'Mateus Domingos',
} as const;

let demoSeedPromise: Promise<void> | null = null;

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

function daysAgo(base: Date, days: number): Date {
  return new Date(base.getTime() - days * 24 * 60 * 60 * 1000);
}

function minutesAgo(base: Date, mins: number): Date {
  return new Date(base.getTime() - mins * 60 * 1000);
}

async function attachAdminAndEnsureActiveDemoPlan(
  prisma: PrismaClient,
  params: {
    restaurantSlug: string;
    adminEmail: string;
    adminName: string;
    adminPhone: string;
    adminPassword: string;
    plan: PlanTier;
    setupFeeKz: string;
    monthlyFeeKz: string;
    now: Date;
    expiresAt: Date;
  },
): Promise<boolean> {
  const existingRestaurant = await prisma.restaurant.findUnique({
    where: { slug: params.restaurantSlug },
    select: {
      id: true,
      status: true,
      subscriptions: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: {
          id: true,
          plan: true,
          status: true,
          setupFeeKz: true,
          monthlyFeeKz: true,
          expiresAt: true,
        },
      },
    },
  });

  if (!existingRestaurant) {
    return false;
  }

  let user = await prisma.user.findUnique({
    where: { email: params.adminEmail },
    select: { id: true },
  });

  if (!user) {
    const passwordHash = await hashPassword(params.adminPassword);
    user = await prisma.user.create({
      data: {
        name: params.adminName,
        email: params.adminEmail,
        phone: params.adminPhone,
        passwordHash,
        authProvider: 'LOCAL',
        onboardingCompleted: true,
        globalRole: 'USER',
        isActive: true,
      },
      select: { id: true },
    });
  }

  await prisma.membership.upsert({
    where: {
      userId_restaurantId: {
        userId: user.id,
        restaurantId: existingRestaurant.id,
      },
    },
    update: {
      role: 'RESTAURANT_ADMIN',
      canManageOrders: true,
      canManageAvailability: true,
    },
    create: {
      userId: user.id,
      restaurantId: existingRestaurant.id,
      role: 'RESTAURANT_ADMIN',
      canManageOrders: true,
      canManageAvailability: true,
    },
  });

  if (existingRestaurant.status !== 'ACTIVE') {
    await prisma.restaurant.update({
      where: { id: existingRestaurant.id },
      data: { status: 'ACTIVE' },
    });
  }

  const latestSub = existingRestaurant.subscriptions[0];
  const needsFreshDemoSub =
    !latestSub ||
    latestSub.plan !== params.plan ||
    latestSub.status !== 'ACTIVE' ||
    Number(latestSub.setupFeeKz) !== Number(params.setupFeeKz) ||
    Number(latestSub.monthlyFeeKz) !== Number(params.monthlyFeeKz) ||
    (latestSub.expiresAt !== null && latestSub.expiresAt.getTime() < params.now.getTime());

  if (needsFreshDemoSub) {
    if (latestSub) {
      await prisma.subscription.update({
        where: { id: latestSub.id },
        data: {
          plan: params.plan,
          status: 'ACTIVE',
          setupFeeKz: params.setupFeeKz,
          monthlyFeeKz: params.monthlyFeeKz,
          expiresAt: params.expiresAt,
        },
      });
    } else {
      await prisma.subscription.create({
        data: {
          restaurantId: existingRestaurant.id,
          plan: params.plan,
          status: 'ACTIVE',
          billingCycle: 'MONTHLY',
          setupFeeKz: params.setupFeeKz,
          monthlyFeeKz: params.monthlyFeeKz,
          startsAt: params.now,
          expiresAt: params.expiresAt,
          notes: `Conta demo Plano ${params.plan} (FlowMenu).`,
        },
      });
    }
  }

  return true;
}

async function runDemoPlanSeed(prisma: PrismaClient): Promise<void> {
  await ensureAuthSchemaOnce(prisma);
  await ensureCustomerExperienceSchemaOnce(prisma);

  const existingUsers = await prisma.user.findMany({
    where: {
      email: {
        in: [
          DEMO_ACCOUNT_EMAILS.START,
          DEMO_ACCOUNT_EMAILS.PRO,
          DEMO_ACCOUNT_EMAILS.PREMIUM,
          'staff.palaciodomar@flowmenu.ao',
          DEMO_ACCOUNT_EMAILS.CUSTOMER,
        ],
      },
    },
    select: { email: true },
  });

  const existingEmails = new Set(existingUsers.map((u) => u.email));
  const now = new Date();
  const expiresAt = addDays(now, 30);

  // 1. Plano START — Café Baía da Marginal
  const startAttachedOrExists = await attachAdminAndEnsureActiveDemoPlan(prisma, {
    restaurantSlug: 'cafe-baia-marginal',
    adminEmail: DEMO_ACCOUNT_EMAILS.START,
    adminName: 'Inês Domingos',
    adminPhone: '+244924112233',
    adminPassword: 'BaiaDemo2026!',
    plan: 'START',
    setupFeeKz: '15000.00',
    monthlyFeeKz: '3000.00',
    now,
    expiresAt,
  });

  if (!startAttachedOrExists && !existingEmails.has(DEMO_ACCOUNT_EMAILS.START)) {
      const startPasswordHash = await hashPassword('BaiaDemo2026!');

      await prisma.$transaction(async (tx) => {
        const owner = await tx.user.create({
          data: {
            name: 'Inês Domingos',
            email: 'demo.cafebaia@flowmenu.ao',
            phone: '+244924112233',
            passwordHash: startPasswordHash,
            authProvider: 'LOCAL',
            onboardingCompleted: true,
            globalRole: 'USER',
            isActive: true,
          },
        });

        const restaurant = await tx.restaurant.create({
          data: {
            name: 'Café Baía da Marginal',
            slug: 'cafe-baia-marginal',
            description:
              'Cafetaria artesanal e pastelaria fresca na Marginal de Luanda. Bica portuguesa, pastéis de nata quentes e tostas preparadas na hora.',
            logoUrl: '/demo/cafe-baia-logo.jpg',
            coverUrl: '/demo/cafe-baia-cover.jpg',
            status: 'ACTIVE',
          },
        });

        await tx.membership.create({
          data: {
            userId: owner.id,
            restaurantId: restaurant.id,
            role: 'RESTAURANT_ADMIN',
            canManageOrders: true,
            canManageAvailability: true,
          },
        });

        await tx.theme.create({
          data: {
            restaurantId: restaurant.id,
            primaryColor: '#0B3B2B',
            accentColor: '#16A34A',
            surfaceColor: '#FFFFFF',
            fontPreset: 'jakarta',
            showCoverImage: true,
          },
        });

        await tx.restaurantSettings.create({
          data: {
            restaurantId: restaurant.id,
            whatsappNumber: '+244924112233',
            phone: '+244924112233',
            address: 'Av. 4 de Fevereiro, Edifício Baía, Loja 2',
            neighborhood: 'Ingombota',
            city: 'Luanda',
            latitude: -8.8075,
            longitude: 13.2341,
            openingHours: 'Seg–Sáb · 07:00–19:30',
            estimatedPrepMinutes: 15,
            deliveryFeeKz: '0.00',
            isOpenNow: true,
            acceptsDelivery: false,
            currencyCode: 'AOA',
            loyaltyEnabled: false,
          },
        });

        const subscription = await tx.subscription.create({
          data: {
            restaurantId: restaurant.id,
            plan: 'START',
            status: 'ACTIVE',
            billingCycle: 'MONTHLY',
            setupFeeKz: '15000.00',
            monthlyFeeKz: '3000.00',
            startsAt: now,
            expiresAt,
            notes: 'Conta demo Plano Start (FlowMenu).',
          },
        });

        await tx.payment.create({
          data: {
            restaurantId: restaurant.id,
            subscriptionId: subscription.id,
            amountKz: '3000.00',
            method: 'MULTICAIXA_EXPRESS',
            reference: 'DEMO-START-2026',
            notes: 'Activação demonstração Plano Start',
            paidAt: now,
          },
        });

        const menu = await tx.menu.create({
          data: {
            restaurantId: restaurant.id,
            title: 'Cardápio Principal',
            isPublished: true,
            publishedAt: now,
          },
        });

        const catCafes = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Cafés & Infusões',
            description: 'Grão torrado em casa e infusões naturais',
            sortOrder: 0,
            isActive: true,
          },
        });

        const catPastelaria = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Pastelaria Artesanal',
            description: 'Fornadas frescas todas as manhãs',
            sortOrder: 1,
            isActive: true,
          },
        });

        const catTostas = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Pequeno-Almoço & Tostas',
            description: 'Servido até às 16:00',
            sortOrder: 2,
            isActive: true,
          },
        });

        await tx.product.createMany({
          data: [
            {
              restaurantId: restaurant.id,
              categoryId: catCafes.id,
              name: 'Café Expresso / Bica',
              description: 'Extracção curta com creme dourado e aroma intenso.',
              priceKz: '800.00',
              isAvailable: true,
              isFeatured: true,
              sortOrder: 0,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catCafes.id,
              name: 'Galão da Baía',
              description: 'Café espresso duplo com leite vaporizado em copo alto.',
              priceKz: '1400.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 1,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catCafes.id,
              name: 'Chá Verde com Gengibre e Limão',
              description: 'Infusão quente ou fresca com raiz de gengibre natural.',
              priceKz: '1200.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 2,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catPastelaria.id,
              name: 'Pastel de Nata Quente',
              description: 'Massa folhada crocante com creme tradicional e canela.',
              priceKz: '950.00',
              imageUrl: '/demo/pastel-nata-baia.jpg',
              isAvailable: true,
              isFeatured: true,
              sortOrder: 0,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catPastelaria.id,
              name: 'Croissant de Manteiga',
              description: 'Folhado artesanal de fermentação lenta.',
              priceKz: '1500.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 1,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catPastelaria.id,
              name: 'Bolo de Mandioca e Coco',
              description: 'Receita caseira húmida servida à fatia.',
              priceKz: '1600.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 2,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catTostas.id,
              name: 'Tosta de Abacate & Ovo Escalfado',
              description: 'Pão de fermentação natural com abacate maduro, sementes e flor de sal.',
              priceKz: '4200.00',
              imageUrl: '/demo/tosta-abacate-baia.jpg',
              isAvailable: true,
              isFeatured: true,
              sortOrder: 0,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catTostas.id,
              name: 'Tosta Mista em Pão Caseiro',
              description: 'Fiambre de peru, queijo flamengo derretido e manteiga de ervas.',
              priceKz: '2800.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 1,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catTostas.id,
              name: 'Sumo Natural de Laranja do Kwanza',
              description: 'Espremido no momento sem adição de açúcar.',
              priceKz: '1900.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 2,
            },
          ],
        });
      });
  }

  // 2. Plano PRO — Kwanza Grill & Sabores
  const proAttachedOrExists = await attachAdminAndEnsureActiveDemoPlan(prisma, {
    restaurantSlug: 'kwanza-grill-sabores',
    adminEmail: DEMO_ACCOUNT_EMAILS.PRO,
    adminName: 'Helder Baptista',
    adminPhone: '+244923456789',
    adminPassword: 'KwanzaDemo2026!',
    plan: 'PRO',
    setupFeeKz: '30000.00',
    monthlyFeeKz: '5000.00',
    now,
    expiresAt,
  });

  if (!proAttachedOrExists && !existingEmails.has(DEMO_ACCOUNT_EMAILS.PRO)) {
    const proPasswordHash = await hashPassword('KwanzaDemo2026!');

    await prisma.$transaction(async (tx) => {
      const owner = await tx.user.create({
        data: {
          name: 'Helder Baptista',
          email: DEMO_ACCOUNT_EMAILS.PRO,
          phone: '+244923456789',
          passwordHash: proPasswordHash,
          authProvider: 'LOCAL',
          onboardingCompleted: true,
          globalRole: 'USER',
          isActive: true,
        },
      });

      const restaurant = await tx.restaurant.create({
        data: {
          name: 'Kwanza Grill & Sabores',
          slug: 'kwanza-grill-sabores',
          description:
            'Grelhados no carvão, cozinha tradicional angolana e sumos naturais em Talatona. Pedidos rápidos na mesa, retirada ao balcão ou entrega em Luanda.',
          logoUrl: '/demo/kwanza-grill-logo.jpg',
          coverUrl: '/demo/kwanza-grill-cover.jpg',
          status: 'ACTIVE',
        },
      });

      await tx.membership.create({
        data: {
          userId: owner.id,
          restaurantId: restaurant.id,
          role: 'RESTAURANT_ADMIN',
          canManageOrders: true,
          canManageAvailability: true,
        },
      });

      await tx.theme.create({
        data: {
          restaurantId: restaurant.id,
          primaryColor: '#0B3B2B',
          accentColor: '#D97706',
          surfaceColor: '#FFFFFF',
          fontPreset: 'jakarta',
          showCoverImage: true,
        },
      });

      await tx.restaurantSettings.create({
        data: {
          restaurantId: restaurant.id,
          whatsappNumber: '+244923456789',
          phone: '+244923456789',
          address: 'Av. Samora Machel, Belas Business Park, Loja 4',
          neighborhood: 'Talatona',
          city: 'Luanda',
          latitude: -8.9186,
          longitude: 13.1892,
          openingHours: 'Seg–Dom · 11:00–23:00',
          estimatedPrepMinutes: 25,
          deliveryFeeKz: '1500.00',
          isOpenNow: true,
          acceptsDelivery: true,
          currencyCode: 'AOA',
          loyaltyEnabled: false,
          paymentBankName: 'Banco BAI',
          paymentIban: 'AO06004000001234567890123',
          paymentAccountHolder: 'Kwanza Grill & Sabores Lda',
          paymentExpressPhone: '+244923456789',
        },
      });

      const subscription = await tx.subscription.create({
        data: {
          restaurantId: restaurant.id,
          plan: 'PRO',
          status: 'ACTIVE',
          billingCycle: 'MONTHLY',
          setupFeeKz: '30000.00',
          monthlyFeeKz: '5000.00',
          startsAt: now,
          expiresAt,
          notes: 'Conta demo Plano Pro (FlowMenu).',
        },
      });

      await tx.payment.create({
        data: {
          restaurantId: restaurant.id,
          subscriptionId: subscription.id,
          amountKz: '5000.00',
          method: 'MULTICAIXA_EXPRESS',
          reference: 'DEMO-PRO-2026',
          notes: 'Activação demonstração Plano Pro',
          paidAt: now,
        },
      });

      const menu = await tx.menu.create({
        data: {
          restaurantId: restaurant.id,
          title: 'Cardápio Principal',
          isPublished: true,
          publishedAt: now,
        },
      });

      const catEntradas = await tx.category.create({
        data: {
          restaurantId: restaurant.id,
          menuId: menu.id,
          name: 'Entradas & Petiscos',
          description: 'Para abrir o apetite antes do prato principal.',
          sortOrder: 0,
          isActive: true,
        },
      });

      const catGrelhados = await tx.category.create({
        data: {
          restaurantId: restaurant.id,
          menuId: menu.id,
          name: 'Grelhados na Brasa',
          description: 'Carnes grelhadas no carvão com acompanhamentos angolanos.',
          sortOrder: 1,
          isActive: true,
        },
      });

      const catTradicional = await tx.category.create({
        data: {
          restaurantId: restaurant.id,
          menuId: menu.id,
          name: 'Cozinha Tradicional',
          description: 'Pratos clássicos preparados diariamente.',
          sortOrder: 2,
          isActive: true,
        },
      });

      const prodChoco = await tx.product.create({
        data: {
          restaurantId: restaurant.id,
          categoryId: catEntradas.id,
          name: 'Choco Frito à Casa',
          description: 'Tiras de choco crocantes com limão e molho tártaro.',
          priceKz: '4500.00',
          imageUrl: '/demo/sumo-mucua-choco.jpg',
          isAvailable: true,
          isFeatured: false,
          sortOrder: 0,
        },
      });

      const prodEspetada = await tx.product.create({
        data: {
          restaurantId: restaurant.id,
          categoryId: catGrelhados.id,
          name: 'Espetada Mista na Brasa',
          description:
            'Carne de vaca e frango grelhados com mandioca frita, arroz branco e salada.',
          priceKz: '8500.00',
          promoPriceKz: '7200.00',
          promoLabel: 'Promo do Dia',
          imageUrl: '/demo/espetada-brasa.jpg',
          optionsJson: [
            {
              id: 'opt-ponto-espetada',
              name: 'Ponto da carne',
              required: true,
              maxSelect: 1,
              choices: [
                { id: 'c-mal', name: 'Mal passada', priceDeltaKz: 0 },
                { id: 'c-ponto', name: 'No ponto', priceDeltaKz: 0 },
                { id: 'c-bem', name: 'Bem passada', priceDeltaKz: 0 },
              ],
            },
          ],
          isAvailable: true,
          isFeatured: true,
          sortOrder: 0,
        },
      });

      await tx.product.create({
        data: {
          restaurantId: restaurant.id,
          categoryId: catTradicional.id,
          name: 'Muamba de Galinha com Funge',
          description: 'Receita tradicional em óleo de palma com quiabos e funge de bombó.',
          priceKz: '6800.00',
          imageUrl: '/demo/muamba-galinha.jpg',
          isAvailable: true,
          isFeatured: true,
          sortOrder: 0,
        },
      });

      await tx.order.create({
        data: {
          restaurantId: restaurant.id,
          orderNumber: 'KG-2015',
          customerName: 'Paulo Kambundo',
          customerPhone: '+244922110099',
          deliveryAddress: 'Talatona, Condomínio Mirantes, Bloco B',
          fulfillmentType: 'ENTREGA',
          deliveryFeeKz: '1500.00',
          totalKz: '8700.00',
          status: 'PENDING',
          sentViaWhatsapp: true,
          createdAt: minutesAgo(now, 8),
          items: {
            create: [
              {
                productId: prodEspetada.id,
                productName: prodEspetada.name,
                selectedOptionsSummary: 'Ponto da carne: No ponto',
                unitPriceKz: '7200.00',
                quantity: 1,
                subtotalKz: '7200.00',
              },
            ],
          },
        },
      });

      await tx.order.create({
        data: {
          restaurantId: restaurant.id,
          orderNumber: 'KG-2014',
          customerName: 'Teresa Magalhães',
          customerPhone: '+244923776655',
          fulfillmentType: 'RETIRADA',
          deliveryFeeKz: '0.00',
          totalKz: '4500.00',
          status: 'COMPLETED',
          sentViaWhatsapp: true,
          createdAt: minutesAgo(now, 52),
          items: {
            create: [
              {
                productId: prodChoco.id,
                productName: prodChoco.name,
                unitPriceKz: '4500.00',
                quantity: 1,
                subtotalKz: '4500.00',
              },
            ],
          },
        },
      });
    });
  }

  // 3. Plano PREMIUM — Palácio do Mar — Ilha
  const premiumAttachedOrExists = await attachAdminAndEnsureActiveDemoPlan(prisma, {
    restaurantSlug: 'palacio-do-mar',
    adminEmail: DEMO_ACCOUNT_EMAILS.PREMIUM,
    adminName: 'Carlos Sebastião',
    adminPhone: '+244925334455',
    adminPassword: 'PalacioDemo2026!',
    plan: 'PREMIUM',
    setupFeeKz: '50000.00',
    monthlyFeeKz: '10000.00',
    now,
    expiresAt,
  });

  if (!premiumAttachedOrExists && !existingEmails.has(DEMO_ACCOUNT_EMAILS.PREMIUM)) {
      const adminPasswordHash = await hashPassword('PalacioDemo2026!');
      const staffPasswordHash = await hashPassword('PalacioStaff2026!');

      await prisma.$transaction(async (tx) => {
        const owner = await tx.user.create({
          data: {
            name: 'Carlos Sebastião',
            email: 'demo.palaciodomar@flowmenu.ao',
            phone: '+244925334455',
            passwordHash: adminPasswordHash,
            authProvider: 'LOCAL',
            onboardingCompleted: true,
            globalRole: 'USER',
            isActive: true,
          },
        });

        const staff = await tx.user.create({
          data: {
            name: 'Nádia Lopes',
            email: 'staff.palaciodomar@flowmenu.ao',
            phone: '+244925778899',
            passwordHash: staffPasswordHash,
            authProvider: 'LOCAL',
            onboardingCompleted: true,
            globalRole: 'USER',
            isActive: true,
          },
        });

        const restaurant = await tx.restaurant.create({
          data: {
            name: 'Palácio do Mar — Ilha',
            slug: 'palacio-do-mar',
            description:
              'Marisqueira e cozinha costeira na Ilha de Luanda. Lagosta grelhada, arroz de marisco, atendimento à mesa com chamadas digitais e programa de fidelidade.',
            logoUrl: '/demo/palacio-mar-logo.jpg',
            coverUrl: '/demo/palacio-mar-cover.jpg',
            status: 'ACTIVE',
            isSponsoredFeature: true,
            sponsoredUntil: addDays(now, 30),
          },
        });

        await tx.membership.createMany({
          data: [
            {
              userId: owner.id,
              restaurantId: restaurant.id,
              role: 'RESTAURANT_ADMIN',
              canManageOrders: true,
              canManageAvailability: true,
            },
            {
              userId: staff.id,
              restaurantId: restaurant.id,
              role: 'STAFF',
              canManageOrders: true,
              canManageAvailability: true,
            },
          ],
        });

        await tx.theme.create({
          data: {
            restaurantId: restaurant.id,
            primaryColor: '#0F2537',
            accentColor: '#C28E2B',
            surfaceColor: '#FAF8F5',
            fontPreset: 'jakarta',
            showCoverImage: true,
          },
        });

        await tx.restaurantSettings.create({
          data: {
            restaurantId: restaurant.id,
            whatsappNumber: '+244925334455',
            phone: '+244925334455',
            address: 'Av. Murtala Mohamed, Km 3, Marginal da Ilha',
            neighborhood: 'Ilha de Luanda',
            city: 'Luanda',
            latitude: -8.7862,
            longitude: 13.2264,
            openingHours: 'Ter–Dom · 12:00–23:30',
            estimatedPrepMinutes: 30,
            deliveryFeeKz: '2500.00',
            isOpenNow: true,
            acceptsDelivery: true,
            currencyCode: 'AOA',
            loyaltyEnabled: true,
            loyaltyTargetOrders: 6,
            loyaltyRewardText: 'Sobremesa da Casa ou Jarro de Sangria à escolha na 7.ª visita',
            paymentBankName: 'Banco Millenium Atlântico',
            paymentIban: 'AO06005500008899112233445',
            paymentAccountHolder: 'Palácio do Mar Ilha Lda',
            paymentExpressPhone: '+244925334455',
          },
        });

        const subscription = await tx.subscription.create({
          data: {
            restaurantId: restaurant.id,
            plan: 'PREMIUM',
            status: 'ACTIVE',
            billingCycle: 'MONTHLY',
            setupFeeKz: '50000.00',
            monthlyFeeKz: '10000.00',
            startsAt: now,
            expiresAt,
            notes: 'Conta demo Plano Premium (FlowMenu).',
          },
        });

        await tx.payment.create({
          data: {
            restaurantId: restaurant.id,
            subscriptionId: subscription.id,
            amountKz: '10000.00',
            method: 'TRANSFERENCIA',
            reference: 'DEMO-PREMIUM-2026',
            notes: 'Activação demonstração Plano Premium',
            paidAt: now,
          },
        });

        const menu = await tx.menu.create({
          data: {
            restaurantId: restaurant.id,
            title: 'Carta do Mar & Grelhados',
            isPublished: true,
            publishedAt: now,
          },
        });

        const catMariscos = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Mariscos da Ilha',
            description: 'Capturas frescas grelhadas na brasa com manteiga de alho',
            sortOrder: 0,
            isActive: true,
          },
        });

        const catArrozes = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Arrozes & Pratos Típicos',
            description: 'Para partilhar ou saborear com vista para o Atlântico',
            sortOrder: 1,
            isActive: true,
          },
        });

        const catBebidas = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Bebidas & Cocktails',
            description: 'Sumos frescos, cervejas geladas e vinhos seleccionados',
            sortOrder: 2,
            isActive: true,
          },
        });

        const catSobremesas = await tx.category.create({
          data: {
            restaurantId: restaurant.id,
            menuId: menu.id,
            name: 'Sobremesas da Casa',
            description: 'Toque doce para fechar a refeição',
            sortOrder: 3,
            isActive: true,
          },
        });

        const prodLagosta = await tx.product.create({
          data: {
            restaurantId: restaurant.id,
            categoryId: catMariscos.id,
            name: 'Lagosta Grelhada na Brasa',
            description:
              'Lagosta inteira aberta ao meio com manteiga de ervas, limão grelhado e mandioca frita.',
            priceKz: '34000.00',
            promoPriceKz: '29500.00',
            promoLabel: 'Especial Pôr do Sol',
            imageUrl: '/demo/lagosta-grelhada.jpg',
            optionsJson: [
              {
                id: 'opt-guarnicao-lagosta',
                name: 'Escolha o acompanhamento',
                required: true,
                maxSelect: 1,
                choices: [
                  { id: 'c-mandioca', name: 'Mandioca frita crocante', priceDeltaKz: 0 },
                  { id: 'c-batata', name: 'Batata a murro com alecrim', priceDeltaKz: 0 },
                  { id: 'c-arroz-coco', name: 'Arroz de coco e coentros', priceDeltaKz: 1500 },
                ],
              },
              {
                id: 'opt-molho-lagosta',
                name: 'Molho extra',
                required: false,
                maxSelect: 2,
                choices: [
                  { id: 'c-alho', name: 'Manteiga de alho e limão', priceDeltaKz: 1000 },
                  { id: 'c-gindungo', name: 'Gindungo artesanal da casa', priceDeltaKz: 500 },
                ],
              },
            ],
            isAvailable: true,
            isFeatured: true,
            sortOrder: 0,
          },
        });

        const prodArrozMarisco = await tx.product.create({
          data: {
            restaurantId: restaurant.id,
            categoryId: catArrozes.id,
            name: 'Arroz de Marisco em Tacho (2 Pessoas)',
            description:
              'Tacho cremoso com camarão tigre, amêijoas, mexilhão, lulas e coentros frescos.',
            priceKz: '26000.00',
            imageUrl: '/demo/arroz-marisco.jpg',
            optionsJson: [
              {
                id: 'opt-picante-arroz',
                name: 'Intensidade de picante',
                required: true,
                maxSelect: 1,
                choices: [
                  { id: 'p-suave', name: 'Suave (sem picante)', priceDeltaKz: 0 },
                  { id: 'p-medio', name: 'Médio', priceDeltaKz: 0 },
                  { id: 'p-forte', name: 'Forte com gindungo', priceDeltaKz: 0 },
                ],
              },
            ],
            isAvailable: true,
            isFeatured: true,
            sortOrder: 0,
          },
        });

        const prodMufete = await tx.product.create({
          data: {
            restaurantId: restaurant.id,
            categoryId: catArrozes.id,
            name: 'Mufete de Cacusso da Ilha',
            description:
              'Peixe cacusso fresco assado no carvão, feijão de óleo de palma, banana pão, batata doce e molho de cebola.',
            priceKz: '13500.00',
            imageUrl: '/demo/mufete-cacusso.jpg',
            isAvailable: true,
            isFeatured: false,
            sortOrder: 1,
          },
        });

        const prodCamarao = await tx.product.create({
          data: {
            restaurantId: restaurant.id,
            categoryId: catMariscos.id,
            name: 'Camarão Tigre à Guilho',
            description: 'Salteado em azeite virgem, alho laminado e salsa fresca com pão torrado.',
            priceKz: '19500.00',
            isAvailable: true,
            isFeatured: false,
            sortOrder: 1,
          },
        });

        const prodChoco = await tx.product.create({
          data: {
            restaurantId: restaurant.id,
            categoryId: catMariscos.id,
            name: 'Choco Grelhado à Ilha',
            description: 'Choco tenro grelhado na brasa com molho verde e salada fresca.',
            priceKz: '14800.00',
            isAvailable: true,
            isFeatured: false,
            sortOrder: 2,
          },
        });

        const prodMucua = await tx.product.create({
          data: {
            restaurantId: restaurant.id,
            categoryId: catBebidas.id,
            name: 'Sumo Gelado de Múcua',
            description: 'Preparado diariamente com polpa natural de múcua e hortelã.',
            priceKz: '2400.00',
            imageUrl: '/demo/sumo-mucua-choco.jpg',
            isAvailable: true,
            isFeatured: false,
            sortOrder: 0,
          },
        });

        await tx.product.createMany({
          data: [
            {
              restaurantId: restaurant.id,
              categoryId: catBebidas.id,
              name: 'Jarro de Sangria Tropical (1L)',
              description: 'Frutos tropicais angolanos, hortelã e espumante bem gelado.',
              priceKz: '9800.00',
              promoPriceKz: '8200.00',
              promoLabel: 'Happy Hour',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 1,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catBebidas.id,
              name: 'Água Mineral 500ml',
              description: 'Natural ou com gás.',
              priceKz: '900.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 2,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catSobremesas.id,
              name: 'Mousse de Maracujá & Coco',
              description: 'Textura leve com sementes frescas de maracujá.',
              priceKz: '3600.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 0,
            },
            {
              restaurantId: restaurant.id,
              categoryId: catSobremesas.id,
              name: 'Pudim de Leite Condensado',
              description: 'Receita clássica com calda de caramelo.',
              priceKz: '3200.00',
              isAvailable: true,
              isFeatured: false,
              sortOrder: 1,
            },
          ],
        });

        // Pedidos e chamada de mesa de demonstração para o KDS, Fecho Diário e Alertas
        const minutesAgo = (mins: number) => new Date(now.getTime() - mins * 60 * 1000);

        await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            orderNumber: 'PM-1042',
            customerName: 'Mesa 04 · Helena Tavares',
            customerPhone: '+244923889900',
            tableLabel: '04',
            fulfillmentType: 'MESA',
            deliveryFeeKz: '0.00',
            notes: 'Sem coentros no arroz, por favor.',
            totalKz: '30800.00',
            status: 'PENDING',
            sentViaWhatsapp: true,
            createdAt: minutesAgo(4),
            items: {
              create: [
                {
                  productId: prodArrozMarisco.id,
                  productName: prodArrozMarisco.name,
                  selectedOptionsSummary: 'Intensidade de picante: Médio',
                  unitPriceKz: '26000.00',
                  quantity: 1,
                  subtotalKz: '26000.00',
                },
                {
                  productId: prodMucua.id,
                  productName: prodMucua.name,
                  unitPriceKz: '2400.00',
                  quantity: 2,
                  subtotalKz: '4800.00',
                },
              ],
            },
          },
        });

        await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            orderNumber: 'PM-1041',
            customerName: 'Bruno Machado',
            customerPhone: '+244924556677',
            deliveryAddress: 'Miramar, Rua Kwame Nkrumah n.º 48',
            fulfillmentType: 'ENTREGA',
            deliveryFeeKz: '2500.00',
            notes: 'Ligar ao chegar ao portão.',
            totalKz: '33000.00',
            status: 'PREPARING',
            sentViaWhatsapp: true,
            createdAt: minutesAgo(14),
            items: {
              create: [
                {
                  productId: prodLagosta.id,
                  productName: prodLagosta.name,
                  selectedOptionsSummary:
                    'Acompanhamento: Mandioca frita crocante · Molho: Manteiga de alho e limão',
                  unitPriceKz: '30500.00',
                  quantity: 1,
                  subtotalKz: '30500.00',
                },
              ],
            },
          },
        });

        await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            orderNumber: 'PM-1040',
            customerName: 'Mesa 09 · Diogo Neto',
            customerPhone: '+244926114422',
            tableLabel: '09',
            fulfillmentType: 'MESA',
            deliveryFeeKz: '0.00',
            totalKz: '19500.00',
            status: 'READY',
            sentViaWhatsapp: true,
            createdAt: minutesAgo(26),
            items: {
              create: [
                {
                  productId: prodCamarao.id,
                  productName: prodCamarao.name,
                  unitPriceKz: '19500.00',
                  quantity: 1,
                  subtotalKz: '19500.00',
                },
              ],
            },
          },
        });

        await tx.order.create({
          data: {
            restaurantId: restaurant.id,
            orderNumber: 'PM-1039',
            customerName: 'Mesa 02 · Sofia Almeida',
            customerPhone: '+244921998877',
            tableLabel: '02',
            fulfillmentType: 'MESA',
            deliveryFeeKz: '0.00',
            totalKz: '28300.00',
            status: 'COMPLETED',
            sentViaWhatsapp: true,
            createdAt: minutesAgo(65),
            items: {
              create: [
                {
                  productId: prodMufete.id,
                  productName: prodMufete.name,
                  unitPriceKz: '13500.00',
                  quantity: 1,
                  subtotalKz: '13500.00',
                },
                {
                  productId: prodChoco.id,
                  productName: prodChoco.name,
                  unitPriceKz: '14800.00',
                  quantity: 1,
                  subtotalKz: '14800.00',
                },
              ],
            },
          },
        });

        await tx.tableCall.create({
          data: {
            restaurantId: restaurant.id,
            tableLabel: '04',
            callType: 'CHAMAR_EMPREGADO',
            status: 'OPEN',
            notes: 'Cliente solicitou carta de vinhos e guardanapos extra.',
            createdAt: minutesAgo(2),
          },
        });
      });
  }

  // 4. Conta de Cliente de Demonstração — Mateus Domingos
  if (!existingEmails.has(DEMO_ACCOUNT_EMAILS.CUSTOMER)) {
    const [customerPasswordHash, customerPinHash, palacio, kwanza] = await Promise.all([
      hashPassword('ClienteDemo2026!'),
      hashPassword('2468'),
      prisma.restaurant.findUnique({
        where: { slug: 'palacio-do-mar' },
        select: {
          id: true,
          name: true,
          products: {
            where: { isAvailable: true },
            orderBy: { sortOrder: 'asc' },
            take: 4,
            select: {
              id: true,
              name: true,
              priceKz: true,
              promoPriceKz: true,
            },
          },
        },
      }),
      prisma.restaurant.findUnique({
        where: { slug: 'kwanza-grill-sabores' },
        select: {
          id: true,
          name: true,
          products: {
            where: { isAvailable: true },
            orderBy: { sortOrder: 'asc' },
            take: 2,
            select: {
              id: true,
              name: true,
              priceKz: true,
              promoPriceKz: true,
            },
          },
        },
      }),
    ]);

    await prisma.$transaction(async (tx) => {
      const customer = await tx.user.create({
        data: {
          name: DEMO_CUSTOMER_ACCOUNT.name,
          email: DEMO_ACCOUNT_EMAILS.CUSTOMER,
          phone: '+244923445566',
          passwordHash: customerPasswordHash,
          pinHash: customerPinHash,
          authProvider: 'LOCAL',
          onboardingCompleted: true,
          globalRole: 'USER',
          isActive: true,
          defaultFulfillment: 'ENTREGA',
          defaultPaymentMethod: 'MULTICAIXA_EXPRESS',
          defaultOrderNotes: 'Ligar ao chegar ao portão principal.',
        },
      });

      await tx.customerAddress.createMany({
        data: [
          {
            userId: customer.id,
            label: 'Casa · Talatona',
            addressLine: 'Condomínio Jardim de Rosas, Vivenda 14, Talatona',
            referencePoint: 'Portão verde após a farmácia',
            latitude: -8.9182,
            longitude: 13.1924,
            isDefault: true,
          },
          {
            userId: customer.id,
            label: 'Escritório · Ingombota',
            addressLine: 'Rua Rainha Ginga n.º 82, 4.º andar, Ingombota',
            referencePoint: 'Edifício junto ao Largo do Kinaxixi',
            latitude: -8.8147,
            longitude: 13.2358,
            isDefault: false,
          },
        ],
      });

      if (palacio) {
        await tx.favoriteRestaurant.create({
          data: {
            userId: customer.id,
            restaurantId: palacio.id,
          },
        });

        await tx.loyaltyCard.create({
          data: {
            userId: customer.id,
            restaurantId: palacio.id,
            stampsCount: 4,
            redeemedCount: 1,
            lastStampAt: daysAgo(now, 3),
          },
        });

        const primaryProduct = palacio.products[0];
        const secondaryProduct = palacio.products[1] ?? palacio.products[0];

        if (primaryProduct) {
          await tx.favoriteProduct.create({
            data: {
              userId: customer.id,
              restaurantId: palacio.id,
              productId: primaryProduct.id,
            },
          });

          const unitPrice = Number(primaryProduct.promoPriceKz ?? primaryProduct.priceKz);
          const deliveryFee = 2500;
          const activeOrder = await tx.order.create({
            data: {
              restaurantId: palacio.id,
              customerUserId: customer.id,
              orderNumber: 'PM-DEMO-208',
              customerName: DEMO_CUSTOMER_ACCOUNT.name,
              customerPhone: '+244923445566',
              deliveryAddress: 'Condomínio Jardim de Rosas, Vivenda 14, Talatona',
              fulfillmentType: 'ENTREGA',
              deliveryFeeKz: deliveryFee.toFixed(2),
              notes: 'Ligar ao chegar ao portão principal.',
              totalKz: (unitPrice + deliveryFee).toFixed(2),
              status: 'PREPARING',
              sentViaWhatsapp: true,
              createdAt: minutesAgo(now, 12),
              items: {
                create: [
                  {
                    productId: primaryProduct.id,
                    productName: primaryProduct.name,
                    unitPriceKz: unitPrice.toFixed(2),
                    quantity: 1,
                    subtotalKz: unitPrice.toFixed(2),
                  },
                ],
              },
            },
          });

          await tx.orderNotification.create({
            data: {
              userId: customer.id,
              orderId: activeOrder.id,
              restaurantId: palacio.id,
              status: 'PREPARING',
              title: 'Pedido PM-DEMO-208 em preparação',
              message: `${palacio.name} já está a preparar o seu pedido.`,
              isRead: false,
            },
          });
        }

        if (secondaryProduct) {
          const unitPrice = Number(secondaryProduct.promoPriceKz ?? secondaryProduct.priceKz);
          const completedOrder = await tx.order.create({
            data: {
              restaurantId: palacio.id,
              customerUserId: customer.id,
              orderNumber: 'PM-DEMO-194',
              customerName: DEMO_CUSTOMER_ACCOUNT.name,
              customerPhone: '+244923445566',
              tableLabel: '07',
              fulfillmentType: 'MESA',
              deliveryFeeKz: '0.00',
              totalKz: unitPrice.toFixed(2),
              status: 'COMPLETED',
              sentViaWhatsapp: true,
              loyaltyAwarded: true,
              createdAt: daysAgo(now, 3),
              items: {
                create: [
                  {
                    productId: secondaryProduct.id,
                    productName: secondaryProduct.name,
                    unitPriceKz: unitPrice.toFixed(2),
                    quantity: 1,
                    subtotalKz: unitPrice.toFixed(2),
                  },
                ],
              },
            },
          });

          await tx.review.create({
            data: {
              orderId: completedOrder.id,
              userId: customer.id,
              restaurantId: palacio.id,
              rating: 5,
              tag: 'Sabor excelente',
              comment: 'Marisco fresco, atendimento rápido à mesa e óptimo ambiente.',
            },
          });
        }
      }

      if (kwanza) {
        await tx.favoriteRestaurant.create({
          data: {
            userId: customer.id,
            restaurantId: kwanza.id,
          },
        });

        const kwanzaProduct = kwanza.products[0];
        if (kwanzaProduct) {
          const unitPrice = Number(kwanzaProduct.promoPriceKz ?? kwanzaProduct.priceKz);
          await tx.order.create({
            data: {
              restaurantId: kwanza.id,
              customerUserId: customer.id,
              orderNumber: 'KG-DEMO-112',
              customerName: DEMO_CUSTOMER_ACCOUNT.name,
              customerPhone: '+244923445566',
              fulfillmentType: 'RETIRADA',
              deliveryFeeKz: '0.00',
              totalKz: (unitPrice * 2).toFixed(2),
              status: 'COMPLETED',
              sentViaWhatsapp: true,
              createdAt: daysAgo(now, 1),
              items: {
                create: [
                  {
                    productId: kwanzaProduct.id,
                    productName: kwanzaProduct.name,
                    unitPriceKz: unitPrice.toFixed(2),
                    quantity: 2,
                    subtotalKz: (unitPrice * 2).toFixed(2),
                  },
                ],
              },
            },
          });
        }
      }

      await tx.systemNotification.create({
        data: {
          userId: customer.id,
          restaurantId: palacio?.id ?? null,
          category: 'LOYALTY_REWARD',
          audience: 'CUSTOMER',
          title: 'Faltam apenas 2 carimbos no Palácio do Mar',
          message:
            'Complete 6 carimbos no cartão de fidelidade para desbloquear Sobremesa da Casa ou Jarro de Sangria.',
          actionPath: '/meus-pedidos',
          isRead: false,
        },
      });
    });
  }
}

export function ensureDemoPlanAccounts(prisma: PrismaClient): Promise<void> {
  if (!demoSeedPromise) {
    demoSeedPromise = runDemoPlanSeed(prisma).catch((err: unknown) => {
      demoSeedPromise = null;
      logServerWarn('demo_seed', err);
    });
  }
  return demoSeedPromise;
}
