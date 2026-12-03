import { Link } from "react-router-dom";
import { useSeo } from "../lib/seo";

export default function NotFound() {
  useSeo({
    title: "Página no encontrada | Carvex",
    description: "La página o el producto que buscás no existe o ya no está disponible.",
    path: "/",
    noindex: true,
  });

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-4 py-20 text-center">
      <p className="font-display text-6xl font-bold text-carvex-900">404</p>
      <h1 className="mt-4 font-display text-2xl font-bold text-slate-800">
        No encontramos esta página
      </h1>
      <p className="mt-2 text-slate-600">
        Puede que el producto ya no esté disponible o que el link esté mal escrito.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          to="/catalogo"
          className="rounded-full bg-carvex-900 px-6 py-3 text-sm font-bold text-white transition hover:bg-carvex-800"
        >
          Ver catálogo
        </Link>
        <Link
          to="/"
          className="rounded-full border border-slate-300 px-6 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          Volver al inicio
        </Link>
      </div>
    </div>
  );
}
