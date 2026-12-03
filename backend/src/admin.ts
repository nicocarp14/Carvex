import { Router } from "express";
import type { PrismaClient, OrderStatus } from "@prisma/client";
import { findAdminByEmail, requireAuth, signToken, verifyPassword } from "./auth.js";
import {
  variantIdForSize,
  withProductVariants,
  type ProductVariant,
} from "./productVariants.js";
import {
  AUTO_PUBLISH_DELAY_MS,
  getPublishStatus,
  publishCatalogNow,
  scheduleCatalogPublish,
} from "./catalogPublisher.js";
import { commitFiles, isGitHubConfigured } from "./github.js";

const ORDER_STATUSES = [
  "PENDIENTE",
  "CONFIRMADO",
  "PREPARANDO",
  "ENVIADO",
  "ENTREGADO",
  "CANCELADO",
] as const;

export const slugify = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const isPositiveInt = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n > 0;

export function adminRouter(prisma: PrismaClient) {
  const router = Router();
  const withOrderProductVariants = <T extends { items: Array<{ product: Parameters<typeof withProductVariants>[0] }> }>(
    order: T,
  ) => ({
    ...order,
    items: order.items.map((item) => ({
      ...item,
      product: withProductVariants(item.product),
    })),
  });

  // ---------- Auth ----------
  router.post("/auth/login", async (req, res, next) => {
    try {
      const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
      if (!email || !password) {
        return res.status(400).json({ error: "Email y contraseña son requeridos" });
      }

      const user = await findAdminByEmail(prisma, email);
      if (!user || !(await verifyPassword(password, user.password))) {
        return res.status(401).json({ error: "Credenciales incorrectas" });
      }

      const token = signToken({ sub: user.id, email: user.email });
      return res.json({
        token,
        user: { id: user.id, email: user.email, name: user.name },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/auth/me", requireAuth, async (req, res, next) => {
    try {
      const admin = (req as typeof req & { admin: { sub: number } }).admin;
      const user = await prisma.user.findUnique({
        where: { id: admin.sub },
        select: { id: true, email: true, name: true },
      });
      if (!user) return res.status(401).json({ error: "Usuario no encontrado" });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  // A partir de acá, todo /admin requiere token.
  // Se limita la ruta para no bloquear endpoints públicos que pasen por este router.
  router.use("/admin", requireAuth);

  // ---------- Dashboard ----------
  router.get("/admin/stats", async (_req, res, next) => {
    try {
      const [pending, inProgress, delivered, cancelled, revenue, totalOrders, products] =
        await Promise.all([
          prisma.order.count({ where: { status: "PENDIENTE" } }),
          prisma.order.count({ where: { status: { in: ["CONFIRMADO", "PREPARANDO"] } } }),
          prisma.order.count({ where: { status: "ENVIADO" } }),
          prisma.order.count({ where: { status: "CANCELADO" } }),
          prisma.order.aggregate({
            where: { status: { not: "CANCELADO" } },
            _sum: { total: true },
          }),
          prisma.order.count(),
          prisma.product.count(),
        ]);

      res.json({
        pending,
        inProgress,
        shipped: delivered,
        cancelled,
        revenue: revenue._sum.total ?? 0,
        totalOrders,
        products,
      });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Pedidos ----------
  router.get("/admin/orders", async (req, res, next) => {
    try {
      const { status, q } = req.query as Record<string, string | undefined>;
      const where: Record<string, unknown> = {};

      if (status && (ORDER_STATUSES as readonly string[]).includes(status)) {
        where.status = status;
      }
      if (q?.trim()) {
        const term = q.trim();
        where.OR = [
          { customerName: { contains: term, mode: "insensitive" } },
          { customerEmail: { contains: term, mode: "insensitive" } },
          { customerPhone: { contains: term, mode: "insensitive" } },
        ];
      }

      const orders = await prisma.order.findMany({
        where,
        include: { items: { include: { product: true } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      });

      res.json(orders.map(withOrderProductVariants));
    } catch (err) {
      next(err);
    }
  });

  router.get("/admin/orders/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!isPositiveInt(id)) return res.status(400).json({ error: "ID inválido" });

      const order = await prisma.order.findUnique({
        where: { id },
        include: { items: { include: { product: true } } },
      });
      if (!order) return res.status(404).json({ error: "Pedido no encontrado" });
      res.json(withOrderProductVariants(order));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/admin/orders/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!isPositiveInt(id)) return res.status(400).json({ error: "ID inválido" });

      const { status, trackingCode, carrier, notes } = (req.body ?? {}) as {
        status?: string;
        trackingCode?: string | null;
        carrier?: string | null;
        notes?: string | null;
      };

      if (status && !(ORDER_STATUSES as readonly string[]).includes(status)) {
        return res.status(400).json({ error: "Estado inválido" });
      }

      const order = await prisma.order.update({
        where: { id },
        data: {
          ...(status ? { status: status as OrderStatus } : {}),
          ...(trackingCode !== undefined ? { trackingCode: trackingCode || null } : {}),
          ...(carrier !== undefined ? { carrier: carrier || null } : {}),
          ...(notes !== undefined ? { notes: notes || null } : {}),
        },
        include: { items: { include: { product: true } } },
      });

      res.json(withOrderProductVariants(order));
    } catch (err) {
      next(err);
    }
  });

  // ---------- Productos ----------
  router.get("/admin/products", async (_req, res, next) => {
    try {
      const products = await prisma.product.findMany({
        include: { category: true },
        orderBy: { name: "asc" },
      });
      res.json(products.map(withProductVariants));
    } catch (err) {
      next(err);
    }
  });

  const parseProduct = (body: Record<string, unknown>) => {
    const name = String(body.name ?? "").trim();
    const categoryId = Number(body.categoryId);
    const description = String(body.description ?? "").trim();
    const usage = String(body.usage ?? "").trim();
    const errors: string[] = [];

    if (name.length < 2) errors.push("El nombre es obligatorio");
    if (!isPositiveInt(categoryId)) errors.push("La categoría es obligatoria");
    if (!description) errors.push("La descripción es obligatoria");
    if (!usage) errors.push("El modo de uso es obligatorio");

    const rawVariants = Array.isArray(body.variants)
      ? body.variants
      : [{ size: body.size, price: body.price, originalPrice: body.originalPrice }];
    const variants: ProductVariant[] = [];

    if (rawVariants.length === 0) errors.push("Agregá al menos un tamaño");
    for (const [index, rawVariant] of rawVariants.entries()) {
      if (typeof rawVariant !== "object" || rawVariant === null || Array.isArray(rawVariant)) {
        errors.push(`El tamaño ${index + 1} es inválido`);
        continue;
      }

      const variant = rawVariant as Record<string, unknown>;
      const size = String(variant.size ?? "").trim() || "Único";
      const price = Number(variant.price);
      const originalPriceRaw = variant.originalPrice;
      const originalPrice =
        originalPriceRaw === null || originalPriceRaw === undefined || originalPriceRaw === ""
          ? null
          : Number(originalPriceRaw);
      const id =
        typeof variant.id === "string" && variant.id.trim()
          ? variant.id.trim()
          : variantIdForSize(size);

      if (!Number.isInteger(price) || price <= 0) {
        errors.push(`El precio del tamaño ${index + 1} debe ser un entero mayor a 0`);
      }
      if (originalPrice !== null && (!Number.isInteger(originalPrice) || originalPrice <= 0)) {
        errors.push(`El precio anterior del tamaño ${index + 1} debe ser un entero mayor a 0`);
      }
      if (
        variants.some(
          (existing) =>
            existing.id === id || variantIdForSize(existing.size) === variantIdForSize(size),
        )
      ) {
        errors.push("Cada tamaño debe ser distinto");
      }

      variants.push({ id, size, price, originalPrice });
    }

    const firstVariant = variants[0];
    return {
      errors,
      data: {
        name,
        price: firstVariant?.price ?? 0,
        originalPrice: firstVariant?.originalPrice ?? null,
        categoryId,
        description,
        usage,
        size: firstVariant?.size || null,
        variants,
        imageUrl: body.imageUrl ? String(body.imageUrl).trim() : "",
        featured: Boolean(body.featured),
        // Al crear, si no se especifica, queda visible.
        published: body.published === undefined ? true : Boolean(body.published),
      },
    };
  };

  router.post("/admin/products", async (req, res, next) => {
    try {
      const { errors, data } = parseProduct((req.body ?? {}) as Record<string, unknown>);
      if (errors.length) return res.status(400).json({ error: errors.join(". ") });

      const slug = String((req.body as Record<string, unknown>).slug ?? "").trim() || slugify(data.name);
      const exists = await prisma.product.findUnique({ where: { slug } });
      if (exists) return res.status(409).json({ error: "Ya existe un producto con ese nombre/slug" });

      const product = await prisma.product.create({
        data: { ...data, slug, brand: "Vonixx", imageUrl: data.imageUrl || `/images/${slug}.jpg` },
        include: { category: true },
      });

      scheduleCatalogPublish(prisma);
      res.status(201).json(withProductVariants(product));
    } catch (err) {
      next(err);
    }
  });

  router.put("/admin/products/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!isPositiveInt(id)) return res.status(400).json({ error: "ID inválido" });

      const { errors, data } = parseProduct((req.body ?? {}) as Record<string, unknown>);
      if (errors.length) return res.status(400).json({ error: errors.join(". ") });

      const current = await prisma.product.findUnique({ where: { id } });
      if (!current) return res.status(404).json({ error: "Producto no encontrado" });

      const slug = String((req.body as Record<string, unknown>).slug ?? "").trim() || current.slug;

      const conflict = await prisma.product.findFirst({
        where: { slug, id: { not: id } },
      });
      if (conflict) return res.status(409).json({ error: "Ya existe otro producto con ese slug" });

      const product = await prisma.product.update({
        where: { id },
        data: {
          ...data,
          slug,
          imageUrl: data.imageUrl || `/images/${slug}.jpg`,
        },
        include: { category: true },
      });

      scheduleCatalogPublish(prisma);
      res.json(withProductVariants(product));
    } catch (err) {
      next(err);
    }
  });

  router.delete("/admin/products/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!isPositiveInt(id)) return res.status(400).json({ error: "ID inválido" });

      const used = await prisma.orderItem.count({ where: { productId: id } });
      if (used > 0) {
        // Tiene pedidos: no se borra para no romper el historial, se oculta.
        await prisma.product.update({ where: { id }, data: { published: false } });
        scheduleCatalogPublish(prisma);
        return res.json({ ok: true, hidden: true });
      }

      await prisma.product.delete({ where: { id } });
      scheduleCatalogPublish(prisma);
      res.json({ ok: true, hidden: false });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Categorías ----------
  router.get("/admin/categories", async (_req, res, next) => {
    try {
      const categories = await prisma.category.findMany({
        include: { _count: { select: { products: true } } },
        orderBy: { name: "asc" },
      });
      res.json(categories);
    } catch (err) {
      next(err);
    }
  });

  router.post("/admin/categories", async (req, res, next) => {
    try {
      const name = String((req.body ?? {}).name ?? "").trim();
      if (name.length < 2) return res.status(400).json({ error: "El nombre es obligatorio" });

      const slug = String((req.body as Record<string, unknown>).slug ?? "").trim() || slugify(name);

      const conflict = await prisma.category.findFirst({
        where: { OR: [{ name }, { slug }] },
      });
      if (conflict) {
        return res.status(409).json({ error: "Ya existe una categoría con ese nombre o slug" });
      }

      const category = await prisma.category.create({ data: { name, slug } });
      scheduleCatalogPublish(prisma);
      res.status(201).json(category);
    } catch (err) {
      next(err);
    }
  });

  router.put("/admin/categories/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!isPositiveInt(id)) return res.status(400).json({ error: "ID inválido" });

      const name = String((req.body ?? {}).name ?? "").trim();
      if (name.length < 2) return res.status(400).json({ error: "El nombre es obligatorio" });

      const current = await prisma.category.findUnique({ where: { id } });
      if (!current) return res.status(404).json({ error: "Categoría no encontrada" });

      const slug = String((req.body as Record<string, unknown>).slug ?? "").trim() || current.slug;

      const conflict = await prisma.category.findFirst({
        where: { id: { not: id }, OR: [{ name }, { slug }] },
      });
      if (conflict) {
        return res.status(409).json({ error: "Ya existe otra categoría con ese nombre o slug" });
      }

      const category = await prisma.category.update({ where: { id }, data: { name, slug } });
      scheduleCatalogPublish(prisma);
      res.json(category);
    } catch (err) {
      next(err);
    }
  });

  router.delete("/admin/categories/:id", async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!isPositiveInt(id)) return res.status(400).json({ error: "ID inválido" });

      const count = await prisma.product.count({ where: { categoryId: id } });
      if (count > 0) {
        return res.status(409).json({
          error: `No se puede borrar: tiene ${count} producto(s) asociado(s).`,
        });
      }

      await prisma.category.delete({ where: { id } });
      scheduleCatalogPublish(prisma);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---------- Catálogo estático ----------
  router.get("/admin/catalog/status", (_req, res) => {
    res.json({ ...getPublishStatus(), autoPublishDelayMs: AUTO_PUBLISH_DELAY_MS });
  });

  router.post("/admin/catalog/publish", async (_req, res, next) => {
    try {
      const result = await publishCatalogNow(prisma);
      res.json({ ok: true, ...result, status: getPublishStatus() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "No se pudo publicar el catálogo",
      });
    }
  });

  // Sube una foto y la commitea a frontend/public/productos/.
  // El navegador ya la comprime antes de mandarla.
  router.post("/admin/upload", async (req, res, next) => {
    try {
      if (!isGitHubConfigured()) {
        return res.status(400).json({
          error: "Falta configurar GITHUB_TOKEN en Render para subir imágenes.",
        });
      }

      const { data, filename } = (req.body ?? {}) as { data?: string; filename?: string };
      const match =
        typeof data === "string"
          ? data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/)
          : null;

      if (!match) {
        return res.status(400).json({ error: "Formato de imagen inválido (JPG, PNG o WebP)." });
      }

      const [, kind, base64] = match;
      const buffer = Buffer.from(base64, "base64");
      if (buffer.length === 0) return res.status(400).json({ error: "La imagen está vacía." });
      if (buffer.length > 6 * 1024 * 1024) {
        return res.status(413).json({ error: "La imagen supera los 6 MB." });
      }

      const ext = kind === "jpeg" ? "jpg" : kind;
      const base = slugify(String(filename ?? "imagen").replace(/\.[^.]+$/, "")) || "imagen";
      const file = `${base}-${Date.now()}.${ext}`;

      const commit = await commitFiles(
        [{ path: `frontend/public/productos/${file}`, content: buffer }],
        `Subir imagen ${file}`,
      );

      res.status(201).json({ url: `/productos/${file}`, commitUrl: commit.url });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
