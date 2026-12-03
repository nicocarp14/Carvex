import { fetchWithTimeout } from "./http";

// En desarrollo queda vacío y Vite usa el proxy /api → localhost:4000.
// En Vercel definir VITE_API_URL=https://tu-api.onrender.com
const API_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const apiUrl = (path: string) => `${API_URL}${path}`;

export type CreateOrderPayload = {
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  items: Array<{ slug: string; variantId: string; qty: number }>;
};

// Único pedido real a la API que queda en la tienda pública. Se da un margen
// corto: si Render está dormido, el checkout igual sigue por WhatsApp.
export const createOrder = async (payload: CreateOrderPayload) => {
  const res = await fetchWithTimeout(
    apiUrl("/api/orders"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    6000,
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "No se pudo crear el pedido");
  return data as {
    order: {
      id: number;
      status: string;
      total: number;
      customerName: string;
      customerEmail: string;
      customerPhone: string;
      createdAt: string;
    };
    subtotal: number;
    message?: string;
  };
};
