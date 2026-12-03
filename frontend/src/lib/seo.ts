import { useEffect } from "react";

// SEO por ruta para la SPA. Actualiza title, description, canonical, Open Graph
// y Twitter Card cada vez que cambia la página. Google renderiza JS, pero
// conviene que el canonical y el OG no queden siempre apuntando al home.

export const SEO_SITE_URL = "https://carvexcorrientes.vercel.app";

const DEFAULT_TITLE = "Carvex | Detailing Vonixx Argentina";
const DEFAULT_DESCRIPTION =
  "Productos Vonixx originales para detailing en Argentina. Venta a pedido, pedí por WhatsApp. Envío a todo el país.";
const DEFAULT_IMAGE = `${SEO_SITE_URL}/banner.jpg`;

export type SeoOptions = {
  title?: string;
  description?: string;
  /** Ruta del sitio, por ejemplo "/producto/vonixx-alumax". */
  path?: string;
  image?: string;
  type?: "website" | "product" | "article";
  noindex?: boolean;
};

const toAbsolute = (value: string) => {
  if (/^https?:\/\//i.test(value)) return value;
  const path = value.startsWith("/") ? value : `/${value}`;
  return `${SEO_SITE_URL}${path}`;
};

const normalizeDescription = (value?: string) => {
  const clean = (value ?? DEFAULT_DESCRIPTION).replace(/\s+/g, " ").trim();
  return clean.length > 160 ? `${clean.slice(0, 157)}...` : clean;
};

const setMeta = (selector: string, attr: "name" | "property", key: string, content: string) => {
  let element = document.head.querySelector<HTMLMetaElement>(selector);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attr, key);
    document.head.appendChild(element);
  }
  element.setAttribute("content", content);
};

const setCanonical = (url: string) => {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = url;
};

export function applySeo(options: SeoOptions = {}) {
  const title = options.title?.trim() || DEFAULT_TITLE;
  const description = normalizeDescription(options.description);
  const url = toAbsolute(options.path ?? "/");
  const image = toAbsolute(options.image || DEFAULT_IMAGE);
  const type = options.type ?? "website";
  const robots = options.noindex ? "noindex, nofollow" : "index, follow";

  document.title = title;

  setMeta('meta[name="description"]', "name", "description", description);
  setMeta('meta[name="robots"]', "name", "robots", robots);

  setMeta('meta[property="og:type"]', "property", "og:type", type);
  setMeta('meta[property="og:site_name"]', "property", "og:site_name", "Carvex");
  setMeta('meta[property="og:title"]', "property", "og:title", title);
  setMeta('meta[property="og:description"]', "property", "og:description", description);
  setMeta('meta[property="og:url"]', "property", "og:url", url);
  setMeta('meta[property="og:image"]', "property", "og:image", image);
  setMeta('meta[property="og:locale"]', "property", "og:locale", "es_AR");

  setMeta('meta[name="twitter:card"]', "name", "twitter:card", "summary_large_image");
  setMeta('meta[name="twitter:title"]', "name", "twitter:title", title);
  setMeta('meta[name="twitter:description"]', "name", "twitter:description", description);
  setMeta('meta[name="twitter:image"]', "name", "twitter:image", image);

  setCanonical(url);
}

export function useSeo(options: SeoOptions) {
  const { title, description, path, image, type, noindex } = options;

  useEffect(() => {
    applySeo({ title, description, path, image, type, noindex });
  }, [title, description, path, image, type, noindex]);
}
