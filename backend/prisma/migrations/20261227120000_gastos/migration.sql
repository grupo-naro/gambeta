-- Gastos del complejo, en pesos o dólares (con la cotización de compra).
CREATE TYPE "MonedaGasto" AS ENUM ('ARS', 'USD');

CREATE TABLE "Gasto" (
    "id" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "concepto" TEXT NOT NULL,
    "moneda" "MonedaGasto" NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "cotizacion" DECIMAL(10,2),
    "montoPesos" DECIMAL(12,2) NOT NULL,
    "registradoPorId" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Gasto_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Gasto_fecha_idx" ON "Gasto"("fecha");
