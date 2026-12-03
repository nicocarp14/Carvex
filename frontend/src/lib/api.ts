import type { Product, Category } from "../types";
import { productsFallback, categoriesFallback } from "../data/fallback";
import * as real from "./api.real";

// Productos que todavía no están listos para publicar (sin foto/descripción).
// No se borran porque tienen pedidos asociados: solo se ocultan de la tienda.
const HIDDEN_PRODUCT_SLUGS = new Set(["blend-500", "vertex-500ml", "native-spray-wax"]);
const isHidden = (product: Product) => HIDDEN_PRODUCT_SLUGS.has(product.slug);

export const fetchProducts = async (params?: {
  category?: string;
  featured?: boolean;
  q?: string;
}): Promise<Product[]> => {
  try {
    const data = await real.fetchProducts(params);
    const visible = data.filter((product) => !isHidden(product));
    return visible.length ? visible : filterFallback(params);
  } catch {
    return filterFallback(params);
  }
};

const filterFallback = (params?: {
  category?: string;
  featured?: boolean;
  q?: string;
}): Product[] => {
  return productsFallback.filter((p) => {
    if (isHidden(p)) return false;
    if (params?.category && p.category.slug !== params.category) return false;
    if (params?.featured && !p.featured) return false;
    if (params?.q) {
      const q = params.q.toLowerCase();
      const hay = `${p.name} ${p.description}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
};

export const fetchProductBySlug = async (slug: string): Promise<Product | null> => {
  if (HIDDEN_PRODUCT_SLUGS.has(slug)) return null;

  try {
    const live = await real.fetchProductBySlug(slug);
    if (live) {
      return {
        ...live,
        related: (live.related ?? []).filter((p) => !isHidden(p)),
      };
    }
  } catch {
    // API dormida/caída: seguimos con el catálogo estático.
  }

  const found = productsFallback.find((p) => p.slug === slug) ?? null;
  if (!found) return null;

  return {
    ...found,
    related: productsFallback
      .filter((p) => p.category.slug === found.category.slug && p.slug !== slug && !isHidden(p))
      .slice(0, 4),
  };
};

export const fetchCategories = async (): Promise<Category[]> => {
  try {
    const data = await real.fetchCategories();
    return data.length ? data : categoriesFallback;
  } catch {
    return categoriesFallback;
  }
};

export { createOrder } from "./api.real";
export type { CreateOrderPayload } from "./api.real";
