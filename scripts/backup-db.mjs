#!/usr/bin/env node
// Backup lógico de la base de Carvex.
//
// Uso:
//   npm run backup
//   npm run backup -- "C:\ruta\donde\guardar"
//
// Genera un JSON con todas las tablas y un README con instrucciones de
// restauración. El archivo se guarda FUERA del repo por defecto para no
// versionar datos de clientes.

import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    if (process.env[key]) continue; // no pisar variables ya definidas
    process.env[key] = match[2].replace(/^"|"$/g, "");
  }
}

loadEnv(path.resolve("backend/.env"));
loadEnv(path.resolve(".env.local"));

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const defaultDir = path.join(
  process.env.USERPROFILE ?? process.env.HOME ?? ".",
  "Desktop",
  "nico",
  "carvex-backups",
  stamp.slice(0, 10),
);
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : defaultDir;
fs.mkdirSync(outDir, { recursive: true });

const prisma = new PrismaClient();

try {
  console.log("Exportando base de Carvex…");
  const [categories, products, users, orders, orderItems] = await Promise.all([
    prisma.category.findMany({ orderBy: { id: "asc" } }),
    prisma.product.findMany({ orderBy: { id: "asc" } }),
    prisma.user.findMany({ orderBy: { id: "asc" } }),
    prisma.order.findMany({ orderBy: { id: "asc" } }),
    prisma.orderItem.findMany({ orderBy: { id: "asc" } }),
  ]);

  const payload = {
    meta: {
      exportedAt: new Date().toISOString(),
      source: "carvex/neon",
      counts: {
        categories: categories.length,
        products: products.length,
        users: users.length,
        orders: orders.length,
        orderItems: orderItems.length,
      },
    },
    categories,
    products,
    users,
    orders,
    orderItems,
  };

  const jsonFile = path.join(outDir, `carvex-db-${stamp}.json`);
  fs.writeFileSync(jsonFile, JSON.stringify(payload, null, 2), "utf8");

  const readme = path.join(outDir, "README.txt");
  fs.writeFileSync(
    readme,
    [
      `Backup Carvex — ${new Date().toLocaleString("es-AR")}`,
      "",
      "Contiene datos de clientes. NO subir al repo ni compartir.",
      "",
      "Restauración:",
      "1. Crear una base Postgres vacía y apuntar DATABASE_URL ahí.",
      "2. Desde backend/: npx prisma migrate deploy   (crea el esquema)",
      "3. npm run seed                                  (categorías + admin base)",
      "4. Reimportar los JSON con un script de carga (pedir a Nico/IA).",
      "",
      "El snapshot de Neon se llama: pre-hardcode-2026-12-03",
    ].join("\n"),
    "utf8",
  );

  console.log(`OK → ${jsonFile}`);
  console.log(`     ${JSON.stringify(payload.meta.counts)}`);
} catch (err) {
  console.error("Falló el backup:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect().catch(() => {});
}
