-- Visibilidad de productos en la tienda pública.
-- Los productos con pedidos no se borran: se ocultan con published = false.
ALTER TABLE "Product" ADD COLUMN "published" BOOLEAN NOT NULL DEFAULT true;

-- Los 3 productos incompletos (sin foto/descripción) dejan de mostrarse.
UPDATE "Product"
SET "published" = false
WHERE "slug" IN ('blend-500', 'vertex-500ml', 'native-spray-wax');
