import type { Product, Category } from "../types";
import { productsFallback, categoriesFallback } from "../data/fallback";

// La tienda pública es 100% estática: para mostrar el catálogo NO llama a la
// API. Así Render y Neon pueden dormir y no se consume la cuota free.
// El catálogo vive en ../data/fallback.ts y lo publica el panel admin (o
// `npm run export:catalog`). Los productos ocultos no se exportan.
//
// Lo único que sigue usando la API es el checkout (`createOrder`), y si la API
// está dormida/caída la venta sigue igual por WhatsApp.

type CatalogParams = {
  category?: string;
  featured?: boolean;
  q?: string;
};

const filterProducts = (params?: CatalogParams): Product[] => {
  return productsFallback.filter((p) => {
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
  const found = productsFallback.find((p) => p.slug === slug);
  if (!found) return null;

  return {
    ...found,
    related: productsFallback
      .filter((p) => p.category.slug === found.category.slug && p.slug !== slug)
      .slice(0, 4),
  };
};

export const fetchCategories = async (): Promise<Category[]> => categoriesFallback;

export { createOrder } from "./api.real";
export type { CreateOrderPayload } from "./api.real";
