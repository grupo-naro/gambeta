-- Costo de los productos del buffet y costo de cada venta al momento de venderla.
ALTER TABLE "ProductoBuffet" ADD COLUMN "costo" DECIMAL(10,2);
ALTER TABLE "VentaBuffet" ADD COLUMN "costoUnit" DECIMAL(10,2);
