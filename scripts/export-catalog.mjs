#!/usr/bin/env node
// Genera el catálogo estático que usa la tienda cuando la API no responde.
//
// Uso:
//   npm run export:catalog
//   CARVEX_API_URL=http://localhost:4000 npm run export:catalog
//
// Lee los productos desde la API (que ya calcula variantes y precio "desde"),
// filtra los que todavía no están publicados y escribe:
//   frontend/src/data/fallback.ts
//
// Requiere que la API esté despierta. Si Render está dormido, el primer
// request puede tardar hasta ~60 s.

import fs from "node:fs";
import path from "node:path";

const API_URL = (process.env.CARVEX_API_URL ?? "https://carvex-api.onrender.com").replace(/\/$/, "");

// Mismos slugs que oculta el backend: tienen pedidos asociados, pero todavía
// no tienen foto/descripción listas para publicar.
const HIDDEN_PRODUCT_SLUGS = new Set(["blend-500", "vertex-500ml", "native-spray-wax"]);

const outFile = path.resolve("frontend/src/data/fallback.ts");
const publicDir = path.resolve("frontend/public");

async function getJson(pathname) {
  const res = await fetch(`${API_URL}${pathname}`, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`${pathname} → HTTP ${res.status}`);
  return res.json();
}

try {
  console.log(`Leyendo catálogo de ${API_URL}…`);
  const [allProducts, allCategories] = await Promise.all([
    getJson("/api/products"),
    getJson("/api/categories"),
  ]);

  const products = allProducts.filter((p) => !HIDDEN_PRODUCT_SLUGS.has(p.slug));

  const countByCategory = new Map();
  for (const product of products) {
    const slug = product.category?.slug;
    if (!slug) continue;
    countByCategory.set(slug, (countByCategory.get(slug) ?? 0) + 1);
  }

  const categories = allCategories.map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    _count: { products: countByCategory.get(c.slug) ?? 0 },
  }));

  const missingImages = products
    .filter((p) => p.imageUrl?.startsWith("/"))
    .filter((p) => !fs.existsSync(path.join(publicDir, p.imageUrl)))
    .map((p) => `${p.slug} → ${p.imageUrl}`);

  if (missingImages.length) {
    console.warn(`⚠ Imágenes faltantes (${missingImages.length}):`);
    for (const line of missingImages) console.warn(`  - ${line}`);
  }

  const cleanProducts = products.map((p) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    brand: p.brand ?? "Vonixx",
    price: p.price,
    originalPrice: p.originalPrice ?? null,
    imageUrl: p.imageUrl ?? "",
    description: p.description ?? "",
    usage: p.usage ?? "",
    size: p.size ?? null,
    variants: p.variants ?? [],
    featured: Boolean(p.featured),
    category: {
      id: p.category.id,
      name: p.category.name,
      slug: p.category.slug,
    },
  }));

  const banner = `// GENERADO AUTOMÁTICAMENTE por scripts/export-catalog.mjs
// Fuente: ${API_URL}
// Fecha: ${new Date().toISOString()}
// No editar a mano: corré \`npm run export:catalog\`.
import type { Product, Category } from "../types";

export const categoriesFallback: Category[] = ${JSON.stringify(categories, null, 2)};

export const productsFallback: Product[] = ${JSON.stringify(cleanProducts, null, 2)};
`;

  fs.writeFileSync(outFile, banner, "utf8");
  console.log(`OK → ${path.relative(process.cwd(), outFile)}`);
  console.log(`   ${cleanProducts.length} productos, ${categories.length} categorías`);
} catch (err) {
  console.error("Falló el export:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
