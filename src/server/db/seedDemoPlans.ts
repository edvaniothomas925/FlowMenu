import type { PrismaClient } from '@prisma/client';
import { hashPassword } from '../security/password.ts';

export const DEMO_PLAN_ACCOUNTS = [
  {
    plan: 'START' as const,
    email: 'demo.cafebaia@flowmenu.ao',
    restaurantSlug: 'cafe-baia-marginal',
    restaurantName: 'Café Baía da Marginal',
  },
  {
    plan: 'PRO' as const,
    email: 'demo.kwanzagrill@flowmenu.ao',
    restaurantSlug: 'kwanza-grill-sabores',
    restaurantName: 'Kwanza Grill & Sabores',
  },
  {
    plan: 'PREMIUM' as const,
    email: 'demo.palaciodomar@flowmenu.ao',
    restaurantSlug: 'palacio-do-mar',
    restaurantName: 'Palácio do Mar — Ilha',
  },
] as const;

let demoSeedPromise: Promise<void> | null = null;

function addDays(base: Date, days: number): Date {
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
}

async function runDemoPlanSeed(prisma: PrismaClient): Promise<void> {
  const existingUsers = await prisma.user.findMany({
    where: {
      email: {
        in: [
          'demo.cafebaia@flowmenu.ao',
          'demo.palaciodomar@flowmenu.ao',
          'staff.palaciodomar@flowmenu.ao',
        ],
      },
    },
    select: { email: true },
  });

  const existingEmails = new Set(existingUsers.map((u) => u.email));
  const now = new Date();
  const expiresAt = addDays(now, 30);

  // 1. Plano START — Café Baía da Marginal
  if (!existingEmails.has('demo.cafebaia@flowmenu.ao')) {
    const startSlugTaken = await prisma.restaurant.findUnique({
      where: { slug: 'cafe-baia-marginal' },
      select: { id: true },
    });

    if (!startSlugTaken) {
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

      console.log('[FlowMenu Demo] Conta Plano START criada: demo.cafebaia@flowmenu.ao');
    }
  }

  // 2. Plano PREMIUM — Palácio do Mar — Ilha
  if (!existingEmails.has('demo.palaciodomar@flowmenu.ao')) {
    const premiumSlugTaken = await prisma.restaurant.findUnique({
      where: { slug: 'palacio-do-mar' },
      select: { id: true },
    });

    if (!premiumSlugTaken) {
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

      console.log(
        '[FlowMenu Demo] Conta Plano PREMIUM criada: demo.palaciodomar@flowmenu.ao (+ staff.palaciodomar@flowmenu.ao)',
      );
    }
  }
}

export function ensureDemoPlanAccounts(prisma: PrismaClient): Promise<void> {
  if (!demoSeedPromise) {
    demoSeedPromise = runDemoPlanSeed(prisma).catch((err: unknown) => {
      demoSeedPromise = null;
      console.warn(
        '[FlowMenu Demo] Não foi possível verificar/criar contas de exemplo:',
        err instanceof Error ? err.message : 'erro desconhecido',
      );
    });
  }
  return demoSeedPromise;
}
