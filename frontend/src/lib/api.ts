import type { Product, Category } from "../types";
import { productsFallback, categoriesFallback } from "../data/fallback";

// La tienda pública es 100% estática: para mostrar el catálogo NO llama a la
// API. Así Render y Neon pueden dormir y no se consume la cuota free.
// El catálogo vive en ../data/fallback.ts y se regenera con
// `npm run export:catalog` (ver README).
//
// Lo único que sigue usando la API es el checkout (`createOrder`), y si la API
// está dormida/caída la venta sigue igual por WhatsApp.

// Productos que todavía no están listos para publicar (sin foto/descripción).
// No se borran porque tienen pedidos asociados: solo se ocultan de la tienda.
const HIDDEN_PRODUCT_SLUGS = new Set(["blend-500", "vertex-500ml", "native-spray-wax"]);
const isHidden = (product: Product) => HIDDEN_PRODUCT_SLUGS.has(product.slug);

type CatalogParams = {
  category?: string;
  featured?: boolean;
  q?: string;
};

const filterProducts = (params?: CatalogParams): Product[] => {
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

export const fetchProducts = async (params?: CatalogParams): Promise<Product[]> =>
  filterProducts(params);

export const fetchProductBySlug = async (slug: string): Promise<Product | null> => {
  if (HIDDEN_PRODUCT_SLUGS.has(slug)) return null;

  const found = productsFallback.find((p) => p.slug === slug);
  if (!found) return null;

  return {
    ...found,
    related: productsFallback
      .filter((p) => p.category.slug === found.category.slug && p.slug !== slug && !isHidden(p))
      .slice(0, 4),
  };
};

export const fetchCategories = async (): Promise<Category[]> => categoriesFallback;

export { createOrder } from "./api.real";
export type { CreateOrderPayload } from "./api.real";
