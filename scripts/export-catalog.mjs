#!/usr/bin/env node
// Genera el catálogo estático que usa la tienda cuando la API no responde.
//
// Uso:
//   npm run export:catalog
//   CARVEX_API_URL=http://localhost:4000 npm run export:catalog
//
// Lee los productos desde la API (que ya calcula variantes y precio "desde"),
// descarta los no publicados y escribe:
//   frontend/src/data/fallback.ts
//   frontend/public/sitemap.xml
//
// Requiere que la API esté despierta. Si Render está dormido, el primer
// request puede tardar hasta ~60 s.

import fs from "node:fs";
import path from "node:path";

const API_URL = (process.env.CARVEX_API_URL ?? "https://carvex-api.onrender.com").replace(/\/$/, "");
const SITE_URL = (process.env.SITE_URL ?? "https://carvexcorrientes.vercel.app").replace(/\/$/, "");

const outFile = path.resolve("frontend/src/data/fallback.ts");
const sitemapFile = path.resolve("frontend/public/sitemap.xml");
const publicDir = path.resolve("frontend/public");

const escapeXml = (value) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

// Mismo formato que renderSitemap() en backend/src/catalog.ts.
// Sin <lastmod> para que el archivo solo cambie cuando cambian las URLs.
function renderSitemap(products, categories) {
  const entry = (loc, priority, changefreq) =>
    `  <url><loc>${escapeXml(loc)}</loc><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
    entry(`${SITE_URL}/`, "1.0", "weekly"),
    entry(`${SITE_URL}/catalogo`, "0.9", "weekly"),
    entry(`${SITE_URL}/como-funciona`, "0.7", "monthly"),
    ...categories
      .filter((category) => category._count.products > 0)
      .map((category) =>
        entry(
          `${SITE_URL}/catalogo?category=${encodeURIComponent(category.slug)}`,
          "0.7",
          "weekly",
        ),
      ),
    ...products.map((product) =>
      entry(`${SITE_URL}/producto/${encodeURIComponent(product.slug)}`, "0.8", "weekly"),
    ),
    `</urlset>`,
    ``,
  ].join("\n");
}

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

  // La API ya devuelve solo productos publicados (published = true).
  const products = allProducts;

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

  const banner = `// GENERADO AUTOMÁTICAMENTE desde el panel admin de Carvex.
// No editar a mano: usá "Publicar catálogo" en el admin o \`npm run export:catalog\`.
import type { Product, Category } from "../types";

export const categoriesFallback: Category[] = ${JSON.stringify(categories, null, 2)};

export const productsFallback: Product[] = ${JSON.stringify(cleanProducts, null, 2)};
`;

  fs.writeFileSync(outFile, banner, "utf8");
  console.log(`OK → ${path.relative(process.cwd(), outFile)}`);

  fs.writeFileSync(sitemapFile, renderSitemap(cleanProducts, categories), "utf8");
  console.log(`OK → ${path.relative(process.cwd(), sitemapFile)}`);
  console.log(`   ${cleanProducts.length} productos, ${categories.length} categorías`);
} catch (err) {
  console.error("Falló el export:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
}
