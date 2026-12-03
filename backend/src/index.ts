import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { PrismaClient } from "@prisma/client";
import { createOrder, validateOrder, type CreateOrderInput } from "./orders.js";
import { adminRouter } from "./admin.js";
import { withProductVariants } from "./productVariants.js";
import { rateLimit } from "./rateLimit.js";

// En desarrollo, Neon CLI escribe las URLs en la raíz del monorepo.
// backend/.env tiene prioridad si existe (por ejemplo, en producción).
dotenv.config({ path: "../.env.local" });
dotenv.config();

const app = express();
const prisma = new PrismaClient();
// Render está detrás de un proxy: así req.ip es la IP real del cliente.
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT ?? 4000);
const allowedOrigins = (process.env.FRONTEND_URL ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      // Sin Origin: health checks, curl y llamadas servidor-a-servidor.
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Origen no permitido por CORS"));
    },
  }),
);
// Solo la subida de fotos acepta cuerpos grandes (base64).
// El resto de la API queda con un límite chico para no aceptar payloads enormes.
app.use("/api/admin/upload", express.json({ limit: "10mb" }));
app.use(express.json({ limit: "200kb" }));

// Health liviano: NO toca la base. Render lo usa para saber si el proceso vive
// sin despertar el compute de Neon (eso era lo que agotaba la cuota free).
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "carvex-api" });
});

// Chequeo real de base, solo para diagnóstico manual/monitoreo puntual.
app.get("/api/health/db", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, db: true });
  } catch (err) {
    console.error("Health check: falló la BD", err);
    res.status(503).json({ ok: false, db: false });
  }
});

// Sitemap dinámico (también queda el estático en frontend/public)
app.get("/sitemap.xml", async (_req, res, next) => {
  try {
    const [products, categories] = await Promise.all([
      prisma.product.findMany({
        where: { published: true },
        select: { slug: true, updatedAt: true },
        orderBy: { name: "asc" },
      }),
      prisma.category.findMany({ select: { slug: true, updatedAt: true }, orderBy: { name: "asc" } }),
    ]);
    const base = "https://carvexcorrientes.vercel.app";
    const esc = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const url = (loc: string, lastmod?: Date, priority = "0.8", changefreq = "weekly") =>
      `  <url><loc>${esc(loc)}</loc>${lastmod ? `<lastmod>${lastmod.toISOString().slice(0, 10)}</lastmod>` : ""}<changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`;
    const lines = [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
      url(`${base}/`, undefined, "1.0", "weekly"),
      url(`${base}/catalogo`, undefined, "0.9", "weekly"),
      url(`${base}/como-funciona`, undefined, "0.7", "monthly"),
      ...categories.map((c) =>
        url(`${base}/catalogo?category=${encodeURIComponent(c.slug)}`, c.updatedAt, "0.7")
      ),
      ...products.map((p) => url(`${base}/producto/${encodeURIComponent(p.slug)}`, p.updatedAt, "0.8")),
      `</urlset>`,
    ].join("\n");
    res.set("Content-Type", "application/xml").send(lines);
  } catch (err) {
    next(err);
  }
});

// El envío se coordina por WhatsApp, ya no hay cálculo por provincia.

app.get("/api/categories", async (_req, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { products: { where: { published: true } } },
        },
      },
    });
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

app.get("/api/products", async (req, res, next) => {
  try {
    const { category, featured, q } = req.query as Record<string, string | undefined>;
    const products = await prisma.product.findMany({
      where: {
        published: true,
        ...(category ? { category: { slug: category } } : {}),
        ...(featured === "true" ? { featured: true } : {}),
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { description: { contains: q, mode: "insensitive" } }] } : {}),
      },
      include: { category: true },
      orderBy: [{ featured: "desc" }, { name: "asc" }],
    });
    res.json(products.map(withProductVariants));
  } catch (err) {
    next(err);
  }
});

app.get("/api/products/:slug", async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { slug: req.params.slug },
      include: {
        category: true,
        // productos relacionados misma categoría
      },
    });
    if (!product || !product.published) {
      return res.status(404).json({ error: "Producto no encontrado" });
    }

    const related = await prisma.product.findMany({
      where: {
        categoryId: product.categoryId,
        published: true,
        slug: { not: product.slug },
      },
      include: { category: true },
      take: 4,
    });

    res.json({
      ...withProductVariants(product),
      related: related.map(withProductVariants),
    });
  } catch (err) {
    next(err);
  }
});

// Pedidos — creados desde el checkout y confirmados por WhatsApp.
// Límite por IP: un cliente normal hace 1-2 pedidos; esto frena el spam.
app.post("/api/orders", rateLimit({ windowMs: 10 * 60_000, max: 20 }), async (req, res, next) => {
  try {
    const input = req.body as CreateOrderInput;
    const errors = validateOrder(input);
    if (errors.length) return res.status(400).json({ error: errors.join(", ") });

    const { order, subtotal } = await createOrder(prisma, input);

    return res.status(201).json({
      order,
      subtotal,
      message: "Pedido registrado. Coordinamos pago y envío por WhatsApp.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error al crear pedido";
    return res.status(400).json({ error: msg });
  }
});

// El detalle de un pedido solo se ve desde el admin autenticado
// (/api/admin/orders/:id). No hay endpoint público con datos de clientes.

// Login: frena fuerza bruta por IP (10 intentos cada 15 minutos).
app.use(
  "/api/auth/login",
  rateLimit({ windowMs: 15 * 60_000, max: 10, message: "Demasiados intentos de login." }),
);

// Panel admin — auth + /admin/* (protegido con JWT)
app.use("/api", adminRouter(prisma));

// Error handler: respeta los códigos de body-parser (413/400) y no filtra internos.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const e = err as { status?: number; statusCode?: number; type?: string; message?: string };
  const status = e.status ?? e.statusCode ?? 500;

  if (status >= 500) console.error(err);

  if (status === 413 || e.type === "entity.too.large") {
    return res.status(413).json({ error: "El cuerpo de la petición es demasiado grande." });
  }
  if (e.type === "entity.parse.failed") {
    return res.status(400).json({ error: "JSON inválido." });
  }

  res
    .status(status >= 400 && status < 600 ? status : 500)
    .json({ error: status >= 500 ? "Error interno" : (e.message ?? "Solicitud inválida") });
});

app.listen(PORT, () => console.log(`Carvex API en http://localhost:${PORT}`));
