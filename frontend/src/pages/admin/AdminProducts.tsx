import { useEffect, useState } from "react";
import {
  createProduct,
  deleteProduct,
  fetchAdminCategories,
  fetchAdminProducts,
  fetchCatalogStatus,
  publishCatalog,
  updateProduct,
  uploadProductImage,
  type CatalogStatus,
  type ProductInput,
} from "../../lib/adminApi";
import { compressProductImage } from "../../lib/image";
import { formatPrice } from "../../lib/format";
import type { Category, Product } from "../../types";

type FormState = {
  name: string;
  slug: string;
  categoryId: string;
  variants: Array<{ id: string; size: string; price: string; originalPrice: string }>;
  imageUrl: string;
  description: string;
  usage: string;
  featured: boolean;
  published: boolean;
};

const emptyForm: FormState = {
  name: "",
  slug: "",
  categoryId: "",
  variants: [{ id: "", size: "", price: "", originalPrice: "" }],
  imageUrl: "",
  description: "",
  usage: "",
  featured: false,
  published: true,
};

const formatDate = (value: string) => new Date(value).toLocaleString("es-AR");

export default function AdminProducts() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);

  const [preview, setPreview] = useState("");
  const [uploading, setUploading] = useState(false);

  const [status, setStatus] = useState<CatalogStatus | null>(null);
  const [publishing, setPublishing] = useState(false);

  const refreshStatus = async () => {
    try {
      setStatus(await fetchCatalogStatus());
    } catch {
      // El estado es informativo: si falla, no rompemos la pantalla.
    }
  };

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [productList, categoryList] = await Promise.all([
        fetchAdminProducts(),
        fetchAdminCategories(),
      ]);
      setProducts(productList);
      setCategories(categoryList);
      void refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar los productos");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openNew = () => {
    setEditing(null);
    setForm({ ...emptyForm, categoryId: categories[0] ? String(categories[0].id) : "" });
    setPreview("");
    setFormOpen(true);
    setError(null);
    setNotice("");
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    setForm({
      name: product.name,
      slug: product.slug,
      categoryId: String(product.category.id),
      variants: product.variants.map((variant) => ({
        id: variant.id,
        size: variant.size,
        price: String(variant.price),
        originalPrice: variant.originalPrice ? String(variant.originalPrice) : "",
      })),
      imageUrl: product.imageUrl ?? "",
      description: product.description,
      usage: product.usage,
      featured: product.featured,
      published: product.published !== false,
    });
    setPreview("");
    setFormOpen(true);
    setError(null);
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
    setForm(emptyForm);
    setPreview("");
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const updateVariant = (
    index: number,
    key: "size" | "price" | "originalPrice",
    value: string,
  ) => {
    setForm((prev) => ({
      ...prev,
      variants: prev.variants.map((variant, variantIndex) =>
        variantIndex === index ? { ...variant, [key]: value } : variant,
      ),
    }));
  };

  const afterChange = async () => {
    await refreshStatus();
    // La publicación automática tarda ~20 s: refrescamos el estado después.
    window.setTimeout(() => {
      void refreshStatus();
    }, 22_000);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice("");

    const payload: ProductInput = {
      name: form.name.trim(),
      slug: form.slug.trim() || undefined,
      categoryId: Number(form.categoryId),
      description: form.description.trim(),
      usage: form.usage.trim(),
      variants: form.variants.map((variant) => ({
        id: variant.id,
        size: variant.size.trim(),
        price: Number(variant.price),
        originalPrice: variant.originalPrice.trim() ? Number(variant.originalPrice) : null,
      })),
      imageUrl: form.imageUrl.trim() || undefined,
      featured: form.featured,
      published: form.published,
    };

    setSaving(true);
    try {
      if (editing) await updateProduct(editing.id, payload);
      else await createProduct(payload);
      closeForm();
      setNotice("Guardado. El catálogo se publica solo en ~20 segundos.");
      await load();
      await afterChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el producto");
    } finally {
      setSaving(false);
    }
  };

  const onImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    setError(null);
    setNotice("");
    try {
      const data = await compressProductImage(file);
      setPreview(data);
      const { url } = await uploadProductImage(data, file.name);
      set("imageUrl", url);
      setNotice("Foto subida. Guardá el producto para asociarla.");
    } catch (err) {
      setPreview("");
      setError(err instanceof Error ? err.message : "No se pudo subir la imagen");
    } finally {
      setUploading(false);
    }
  };

  const onDelete = async (product: Product) => {
    const message =
      product.published === false
        ? `¿Borrar "${product.name}" definitivamente? Si tiene pedidos, solo se ocultará.`
        : `¿Borrar "${product.name}"? Si tiene pedidos, se ocultará de la tienda sin perder el historial.`;
    if (!window.confirm(message)) return;

    setError(null);
    setNotice("");
    try {
      const result = await deleteProduct(product.id);
      if (result.hidden) {
        setProducts((prev) =>
          prev.map((p) => (p.id === product.id ? { ...p, published: false } : p)),
        );
        setNotice("El producto tiene pedidos: se ocultó de la tienda.");
      } else {
        setProducts((prev) => prev.filter((p) => p.id !== product.id));
        setNotice("Producto borrado.");
      }
      await afterChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo borrar el producto");
    }
  };

  const onPublish = async () => {
    setPublishing(true);
    setError(null);
    setNotice("");
    try {
      const result = await publishCatalog();
      setNotice(
        result.changed
          ? "Publicado. Vercel está desplegando: en 1-2 minutos está en la web."
          : "No había cambios para publicar.",
      );
      setStatus(result.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo publicar el catálogo");
      await refreshStatus();
    } finally {
      setPublishing(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-carvex-500 focus:ring-2 focus:ring-carvex-200";

  const delaySeconds = Math.round((status?.autoPublishDelayMs ?? 20_000) / 1000);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-carvex-900">Productos</h1>
          <p className="mt-1 text-sm text-slate-500">Cargá, editá y organizá el catálogo Vonixx.</p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="rounded-lg bg-carvex-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-carvex-800"
        >
          + Nuevo producto
        </button>
      </div>

      {status && !status.configured && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <strong>Publicación no configurada:</strong> falta la variable{" "}
          <code className="rounded bg-rose-100 px-1">GITHUB_TOKEN</code> en Render. Los cambios se
          guardan en la base, pero no llegan a la web.
        </div>
      )}

      {status?.configured && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div>
            <p>
              <strong>Publicación automática:</strong> los cambios llegan a la web ~
              {delaySeconds} s después de guardar (Vercel tarda 1-2 min en desplegar).
            </p>
            <p className="mt-1 text-xs text-emerald-700">
              {status.pending && "Publicación pendiente… "}
              {status.last
                ? status.last.ok
                  ? status.last.changed
                    ? `Última publicación: ${formatDate(status.last.at)}.`
                    : `Sin cambios en la última publicación (${formatDate(status.last.at)}).`
                  : `Último intento falló: ${status.last.error ?? "error"}`
                : "Sin publicaciones desde que se reinició el servidor."}
              {status.last?.commitUrl && (
                <>
                  {" "}
                  <a
                    href={status.last.commitUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    Ver commit
                  </a>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onPublish}
            disabled={publishing}
            className="rounded-lg border border-emerald-700 px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-60"
          >
            {publishing ? "Publicando..." : "Publicar ahora"}
          </button>
        </div>
      )}

      {notice && (
        <p className="mb-4 rounded-lg bg-sky-50 px-4 py-3 text-sm font-medium text-sky-800">
          {notice}
        </p>
      )}

      {error && (
        <p className="mb-4 rounded-lg bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </p>
      )}

      {formOpen && (
        <form onSubmit={onSubmit} className="mb-6 rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-carvex-900">
              {editing ? `Editar: ${editing.name}` : "Nuevo producto"}
            </h2>
            <button
              type="button"
              onClick={closeForm}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Nombre *</label>
              <input
                required
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                className={inputCls}
                placeholder="Ej: Iron Remover"
              />
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Categoría *</label>
              <select
                required
                value={form.categoryId}
                onChange={(e) => set("categoryId", e.target.value)}
                className={inputCls}
              >
                <option value="">Elegí una categoría</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-800">Tamaños y precios *</h3>
                  <p className="text-xs text-slate-500">
                    Una sola ficha e imagen; agregá un tamaño y precio por cada opción.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    set("variants", [
                      ...form.variants,
                      { id: "", size: "", price: "", originalPrice: "" },
                    ])
                  }
                  className="shrink-0 rounded-lg border border-carvex-900 px-3 py-2 text-xs font-semibold text-carvex-900 hover:bg-carvex-50"
                >
                  + Agregar tamaño
                </button>
              </div>
              <div className="space-y-3">
                {form.variants.map((variant, index) => (
                  <div
                    key={index}
                    className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:grid-cols-3"
                  >
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Tamaño
                      </label>
                      <input
                        required
                        value={variant.size}
                        onChange={(event) => updateVariant(index, "size", event.target.value)}
                        className={inputCls}
                        placeholder="Ej: 500 ml"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        Precio (ARS) *
                      </label>
                      <input
                        required
                        type="number"
                        min={1}
                        step={1}
                        value={variant.price}
                        onChange={(event) => updateVariant(index, "price", event.target.value)}
                        className={inputCls}
                        placeholder="25000"
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Precio anterior
                        </label>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={variant.originalPrice}
                          onChange={(event) =>
                            updateVariant(index, "originalPrice", event.target.value)
                          }
                          className={inputCls}
                          placeholder="Opcional"
                        />
                      </div>
                      {form.variants.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            set(
                              "variants",
                              form.variants.filter((_, variantIndex) => variantIndex !== index),
                            )
                          }
                          aria-label={`Quitar tamaño ${variant.size || index + 1}`}
                          className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">Slug</label>
              <input
                value={form.slug}
                onChange={(e) => set("slug", e.target.value)}
                className={inputCls}
                placeholder="Se genera solo si lo dejás vacío"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium text-slate-700">Foto</label>
              <div className="flex flex-wrap items-center gap-3">
                {(preview || form.imageUrl) && (
                  <img
                    src={preview || form.imageUrl}
                    alt="Vista previa"
                    className="h-16 w-16 rounded-lg border border-slate-200 object-cover"
                  />
                )}
                <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
                  {uploading ? "Subiendo..." : "Subir foto"}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={onImageChange}
                    disabled={uploading}
                    className="hidden"
                  />
                </label>
                <span className="text-xs text-slate-500">
                  Se comprime sola. También podés pegar una URL abajo.
                </span>
              </div>
              <input
                value={form.imageUrl}
                onChange={(e) => {
                  set("imageUrl", e.target.value);
                  setPreview("");
                }}
                className={`${inputCls} mt-2`}
                placeholder="/productos/foto.jpg"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-sm font-medium text-slate-700">Descripción *</label>
              <textarea
                required
                rows={3}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-sm font-medium text-slate-700">Modo de uso *</label>
              <textarea
                required
                rows={3}
                value={form.usage}
                onChange={(e) => set("usage", e.target.value)}
                className={inputCls}
              />
            </div>

            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={form.featured}
                onChange={(e) => set("featured", e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-carvex-600 focus:ring-carvex-500"
              />
              Producto destacado en la home
            </label>

            <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={form.published}
                onChange={(e) => set("published", e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-carvex-600 focus:ring-carvex-500"
              />
              Visible en la tienda
            </label>
          </div>

          <div className="mt-4 flex items-center gap-3">
            <button
              type="submit"
              disabled={saving || uploading}
              className="rounded-lg bg-carvex-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-carvex-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Guardando..." : editing ? "Guardar cambios" : "Crear producto"}
            </button>
            {uploading && <span className="text-xs text-slate-500">Subiendo la foto...</span>}
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-4 py-3">Producto</th>
              <th className="px-4 py-3">Categoría</th>
              <th className="px-4 py-3">Precio</th>
              <th className="px-4 py-3">Web</th>
              <th className="px-4 py-3">Destacado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  Cargando productos...
                </td>
              </tr>
            )}

            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No hay productos cargados.
                </td>
              </tr>
            )}

            {!loading &&
              products.map((product) => (
                <tr key={product.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-800">{product.name}</p>
                    <p className="text-xs text-slate-500">{product.slug}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{product.category?.name ?? "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <p className="font-semibold text-slate-800">
                      {product.variants.length > 1 ? "Desde " : ""}
                      {formatPrice(product.price)}
                    </p>
                    {product.variants.length > 1 && (
                      <p className="text-xs text-slate-500">
                        {product.variants.map((variant) => variant.size).join(" · ")}
                      </p>
                    )}
                    {product.originalPrice && (
                      <p className="text-xs text-slate-400 line-through">
                        {formatPrice(product.originalPrice)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {product.published === false ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                        Oculto
                      </span>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        Visible
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {product.featured ? (
                      <span className="rounded-full bg-carvex-50 px-2 py-0.5 text-xs font-semibold text-carvex-700">
                        Sí
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">No</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(product)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(product)}
                        className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                      >
                        Borrar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
