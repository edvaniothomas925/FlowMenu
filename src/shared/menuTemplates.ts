export type MenuTemplateId =
  | 'CHURRASQUEIRA'
  | 'HAMBURGUERIA'
  | 'PASTELARIA'
  | 'BAR_LOUNGE';

export interface MenuTemplateProductSeed {
  name: string;
  description: string;
  priceKz: number;
  isFeatured?: boolean;
}

export interface MenuTemplateCategorySeed {
  name: string;
  description: string;
  products: MenuTemplateProductSeed[];
}

export interface MenuTemplateDefinition {
  id: MenuTemplateId;
  name: string;
  shortLabel: string;
  description: string;
  categories: MenuTemplateCategorySeed[];
}

export const MENU_TEMPLATES: ReadonlyArray<MenuTemplateDefinition> = [
  {
    id: 'CHURRASQUEIRA',
    name: 'Restaurante & Churrasqueira',
    shortLabel: 'Churrasqueira',
    description: 'Pratos tradicionais angolanos, grelhados no carvão, entradas e bebidas.',
    categories: [
      {
        name: 'Entradas & Petiscos',
        description: 'Para abrir o apetite antes do prato principal.',
        products: [
          {
            name: 'Choco Frito à Casa',
            description: 'Tiras de choco crocantes com limão e molho tártaro.',
            priceKz: 4500,
          },
          {
            name: 'Asinhas Grelhadas (6 unid.)',
            description: 'Temperadas com jindungo suave, alho e ervas.',
            priceKz: 3800,
          },
          {
            name: 'Pão de Alho na Brasa',
            description: 'Baguete crocante com manteiga de alho e salsa.',
            priceKz: 1800,
          },
        ],
      },
      {
        name: 'Pratos da Terra',
        description: 'Cozinha tradicional angolana preparada no dia.',
        products: [
          {
            name: 'Mufete de Cacusso',
            description: 'Cacusso grelhado com feijão de óleo de palma, mandioca e farinha musseque.',
            priceKz: 8500,
            isFeatured: true,
          },
          {
            name: 'Muamba de Galinha',
            description: 'Servida com funge de bombó ou arroz branco.',
            priceKz: 7200,
            isFeatured: true,
          },
          {
            name: 'Calulu de Peixe Seco e Fresco',
            description: 'Com quiabos, beringela, folha de batata-doce e funge.',
            priceKz: 7800,
          },
        ],
      },
      {
        name: 'Grelhados no Carvão',
        description: 'Acompanhados de arroz, batata frita ou salada.',
        products: [
          {
            name: 'Meio Frango no Churrasco',
            description: 'Marinado em limão, alho e jindungo à escolha.',
            priceKz: 6000,
            isFeatured: true,
          },
          {
            name: 'Bitoque de Vaca',
            description: 'Bife grelhado com ovo estrelado, batata frita e arroz.',
            priceKz: 7500,
          },
          {
            name: 'Espetada Mista na Brasa',
            description: 'Carne de vaca, pimento, cebola e chouriço grelhado.',
            priceKz: 8900,
          },
        ],
      },
      {
        name: 'Bebidas & Sumos Naturais',
        description: 'Sempre frescas.',
        products: [
          {
            name: 'Sumo Natural de Múcua',
            description: 'Preparado na hora (copo 350ml).',
            priceKz: 1500,
          },
          {
            name: 'Sumo de Maracujá / Manga',
            description: 'Fruta natural da época sem conservantes.',
            priceKz: 1500,
          },
          {
            name: 'Refrigerante Lata 330ml',
            description: 'Coca-Cola, Fanta, Sprite ou Guaraná.',
            priceKz: 1000,
          },
          {
            name: 'Água Mineral 500ml',
            description: 'Natural ou fresca.',
            priceKz: 500,
          },
        ],
      },
    ],
  },
  {
    id: 'HAMBURGUERIA',
    name: 'Hamburgueria & Fast-Food',
    shortLabel: 'Hamburgueria',
    description: 'Burgers artesanais, combos com batata, cachorros e batidos.',
    categories: [
      {
        name: 'Burgers Artesanais',
        description: 'Pão brioche macio e carne grelhada na chapa.',
        products: [
          {
            name: 'Burger Clássico da Casa',
            description: 'Hambúrguer 160g, queijo cheddar, alface, tomate e molho especial.',
            priceKz: 4500,
            isFeatured: true,
          },
          {
            name: 'Duplo Bacon Cheddar',
            description: 'Dois discos de 140g, bacon crocante, cheddar derretido e cebola caramelizada.',
            priceKz: 6800,
            isFeatured: true,
          },
          {
            name: 'Chicken Crispy Burger',
            description: 'Peito de frango panado estaladiço com maionese de alho.',
            priceKz: 4900,
          },
        ],
      },
      {
        name: 'Combos & Acompanhamentos',
        description: 'Inclui batata frita crocante e bebida.',
        products: [
          {
            name: 'Combo Clássico + Batata + Lata',
            description: 'Burger Clássico com dose individual de batata e refrigerante 330ml.',
            priceKz: 5900,
            isFeatured: true,
          },
          {
            name: 'Dose de Batata Frita com Cheddar',
            description: 'Batatas fritas com molho cheddar e cubos de bacon.',
            priceKz: 2800,
          },
          {
            name: 'Nuggets de Frango (8 unid.)',
            description: 'Com molho barbecue ou picante.',
            priceKz: 3200,
          },
        ],
      },
      {
        name: 'Bebidas & Batidos',
        description: 'Refrigerantes e milkshakes cremosos.',
        products: [
          {
            name: 'Milkshake de Baunilha ou Chocolate',
            description: 'Copo grande 400ml com chantilly.',
            priceKz: 3500,
          },
          {
            name: 'Refrigerante Lata 330ml',
            description: 'Bem fresco.',
            priceKz: 1000,
          },
          {
            name: 'Água Mineral 500ml',
            description: 'Natural ou fresca.',
            priceKz: 500,
          },
        ],
      },
    ],
  },
  {
    id: 'PASTELARIA',
    name: 'Café, Padaria & Pastelaria',
    shortLabel: 'Café & Pastelaria',
    description: 'Pequeno-almoço, tostas, bolos caseiros e cafetaria.',
    categories: [
      {
        name: 'Pequeno-Almoço & Tostas',
        description: 'Servido fresco desde a abertura.',
        products: [
          {
            name: 'Tosta Mista em Pão Caseiro',
            description: 'Queijo, fiambre e manteiga em pão tostado na prensa.',
            priceKz: 2200,
            isFeatured: true,
          },
          {
            name: 'Omelete Completa com Torradas',
            description: '3 ovos, queijo, tomate, ervas e 2 fatias de pão torrado.',
            priceKz: 3400,
          },
          {
            name: 'Croissant Misto Quente',
            description: 'Massa folhada estaladiça com queijo e fiambre.',
            priceKz: 2500,
          },
        ],
      },
      {
        name: 'Pastelaria & Bolos',
        description: 'Doces e salgados feitos todos os dias.',
        products: [
          {
            name: 'Pastel de Nata (Unidade)',
            description: 'Recheio cremoso com toque de canela.',
            priceKz: 850,
            isFeatured: true,
          },
          {
            name: 'Fatia de Bolo de Chocolate',
            description: 'Bolo húmido com cobertura cremosa de cacau.',
            priceKz: 2400,
          },
          {
            name: 'Rissol de Camarão / Carne',
            description: 'Salgado tradicional frito na hora.',
            priceKz: 750,
          },
        ],
      },
      {
        name: 'Cafetaria & Sumos',
        description: 'Café espresso e bebidas quentes ou frias.',
        products: [
          {
            name: 'Café Espresso / Bica',
            description: 'Grão torrado na hora.',
            priceKz: 700,
          },
          {
            name: 'Galão / Meia de Leite',
            description: 'Café espresso com leite vaporizado.',
            priceKz: 1300,
          },
          {
            name: 'Sumo Natural de Laranja',
            description: 'Espremido na hora.',
            priceKz: 1800,
          },
        ],
      },
    ],
  },
  {
    id: 'BAR_LOUNGE',
    name: 'Bar, Esplanada & Lounge',
    shortLabel: 'Bar & Lounge',
    description: 'Petiscos para partilhar, cervejas, cocktails e tábuas.',
    categories: [
      {
        name: 'Petiscos & Tábuas para Partilhar',
        description: 'Ideais para acompanhar a conversa na esplanada.',
        products: [
          {
            name: 'Tábua Mista da Esplanada',
            description: 'Picanha fatiada, chouriço assado, batata frita e azeitonas (2–3 pessoas).',
            priceKz: 14500,
            isFeatured: true,
          },
          {
            name: 'Moelas Estufadas com Pão',
            description: 'Molho apurado com jindungo opcional.',
            priceKz: 3900,
          },
          {
            name: 'Gambas ao Alho',
            description: 'Salteadas em azeite, alho laminado e coentros.',
            priceKz: 8500,
          },
        ],
      },
      {
        name: 'Cocktails & Long Drinks',
        description: 'Preparados no bar.',
        products: [
          {
            name: 'Caipirinha Clássica / Maracujá',
            description: 'Lima ou maracujá fresco com açúcar e gelo picado.',
            priceKz: 4500,
            isFeatured: true,
          },
          {
            name: 'Gin Tónico Clássico',
            description: 'Com rodela de limão, zimbro e água tónica bem fresca.',
            priceKz: 5500,
          },
          {
            name: 'Mojito Fresco',
            description: 'Hortelã fresca, lima, açúcar mascavado e soda.',
            priceKz: 4800,
          },
        ],
      },
      {
        name: 'Cervejas & Sem Álcool',
        description: 'Servidas sempre bem geladas.',
        products: [
          {
            name: 'Cuca / Eka Garrafa 330ml',
            description: 'Bem gelada.',
            priceKz: 1200,
          },
          {
            name: 'Tigra / Nocal Lata',
            description: 'Servida no copo fresco.',
            priceKz: 1200,
          },
          {
            name: 'Água com Gás / Tónica',
            description: 'Com rodela de limão.',
            priceKz: 1000,
          },
        ],
      },
    ],
  },
];

export function getMenuTemplateById(id: MenuTemplateId): MenuTemplateDefinition {
  const found = MENU_TEMPLATES.find((tpl) => tpl.id === id);
  if (!found) {
    throw new Error(`Modelo de cardápio desconhecido: ${id}`);
  }
  return found;
}

export function countMenuTemplateItems(template: MenuTemplateDefinition): {
  categoriesCount: number;
  productsCount: number;
} {
  return {
    categoriesCount: template.categories.length,
    productsCount: template.categories.reduce((acc, cat) => acc + cat.products.length, 0),
  };
}
