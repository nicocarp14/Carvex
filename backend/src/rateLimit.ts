import type { RequestHandler } from "express";

// Rate limit simple en memoria, sin dependencias externas.
// Alcanza para el backend de una sola instancia en Render: frena fuerza bruta
// en el login y picos de pedidos sin tocar la base.
//
// Si algún día hay más de una instancia, esto se reemplaza por un store
// compartido (Redis/Upstash). Hoy no hace falta.

type Bucket = { count: number; resetAt: number };

const MAX_BUCKETS = 5_000;

export function rateLimit(options: {
  windowMs: number;
  max: number;
  message?: string;
}): RequestHandler {
  const buckets = new Map<string, Bucket>();

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip ?? req.socket.remoteAddress ?? "desconocido";

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    if (bucket.count > options.max) {
      const retryAfter = Math.ceil((bucket.resetAt - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({
        error: options.message ?? "Demasiados intentos. Probá de nuevo en un rato.",
      });
    }

    // Evita que el Map crezca sin control con IPs que ya no vuelven.
    if (buckets.size > MAX_BUCKETS) {
      for (const [bucketKey, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(bucketKey);
      }
    }

    next();
  };
}
