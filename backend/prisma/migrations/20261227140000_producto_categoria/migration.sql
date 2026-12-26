-- Accesorios (paletas, pelotas…) viven en el mismo catálogo que el buffet, con su categoría.
CREATE TYPE "CategoriaProducto" AS ENUM ('BUFFET', 'ACCESORIO');
ALTER TABLE "ProductoBuffet" ADD COLUMN "categoria" "CategoriaProducto" NOT NULL DEFAULT 'BUFFET';
