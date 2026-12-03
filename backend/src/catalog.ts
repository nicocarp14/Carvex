import type { Prisma, PrismaClient } from "@prisma/client";
import { withProductVariants } from "./productVariants.js";

// El catálogo público se genera acá y se commitea a GitHub como
// frontend/src/data/fallback.ts. Es la misma data que antes servía
// GET /api/products, pero "congelada" para que Neon pueda dormir.

type ProductWithCategory = {
  id: number;
  name: string;
  slug: string;
  brand: string;
  price: number;
  originalPrice: number | null;
  imageUrl: string;
  description: string;
  usage: string;
  size: string | null;
  variants: Prisma.JsonValue;
  featured: boolean;
  category: { id: number; name: string; slug: string };
};

type CategoryWithCount = {
  id: number;
  name: string;
  slug: string;
  _count: { products: number };
};

export type CatalogProduct = {
  id: number;
  name: string;
  slug: string;
  brand: string;
  price: number;
  originalPrice: number | null;
  imageUrl: string;
  description: string;
  usage: string;
  size: string | null;
  variants: ReturnType<typeof withProductVariants>["variants"];
  featured: boolean;
  category: { id: number; name: string; slug: string };
};

export type CatalogCategory = {
  id: number;
  name: string;
  slug: string;
  _count: { products: number };
};

const toCatalogProduct = (product: ProductWithCategory): CatalogProduct => {
  const withVariants = withProductVariants(product);
  return {
    id: withVariants.id,
    name: withVariants.name,
    slug: withVariants.slug,
    brand: withVariants.brand,
    price: withVariants.price,
    originalPrice: withVariants.originalPrice,
    imageUrl: withVariants.imageUrl,
    description: withVariants.description,
    usage: withVariants.usage,
    size: withVariants.size,
    variants: withVariants.variants,
    featured: withVariants.featured,
    category: {
      id: withVariants.category.id,
      name: withVariants.category.name,
      slug: withVariants.category.slug,
    },
  };
};

const toCatalogCategory = (category: CategoryWithCount): CatalogCategory => ({
  id: category.id,
  name: category.name,
  slug: category.slug,
  _count: { products: category._count.products },
});

export async function buildCatalog(prisma: PrismaClient) {
  const [products, categories] = await Promise.all([
    prisma.product.findMany({
      where: { published: true },
      include: { category: true },
      orderBy: [{ featured: "desc" }, { name: "asc" }],
    }),
    prisma.category.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: { select: { products: { where: { published: true } } } },
      },
    }),
  ]);

  return {
    products: products.map(toCatalogProduct),
    categories: categories.map(toCatalogCategory),
  };
}

export type CatalogData = Awaited<ReturnType<typeof buildCatalog>>;

export const CATALOG_FILE_PATH = "frontend/src/data/fallback.ts";

// Mismo formato que scripts/export-catalog.mjs. Sin fecha en el encabezado:
// así dos publicaciones con los mismos datos no generan un commit vacío.
export function renderFallbackFile(catalog: CatalogData): string {
  return `// GENERADO AUTOMÁTICAMENTE desde el panel admin de Carvex.
// No editar a mano: usá "Publicar catálogo" en el admin o \`npm run export:catalog\`.
import type { Product, Category } from "../types";

export const categoriesFallback: Category[] = ${JSON.stringify(catalog.categories, null, 2)};

export const productsFallback: Product[] = ${JSON.stringify(catalog.products, null, 2)};
`;
}
