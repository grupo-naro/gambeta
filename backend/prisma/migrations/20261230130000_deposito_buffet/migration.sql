-- Depósito del buffet: mercadería guardada que todavía no está en ningún mostrador.
ALTER TABLE "ProductoBuffet" ADD COLUMN "stockDeposito" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ProductoBuffet" ADD CONSTRAINT "ProductoBuffet_stockDeposito_no_negativo" CHECK ("stockDeposito" >= 0);

CREATE TYPE "TipoMovimientoDeposito" AS ENUM ('INGRESO', 'TRASLADO', 'AJUSTE');

CREATE TABLE "MovimientoDeposito" (
  "id" TEXT NOT NULL,
  "productoId" TEXT NOT NULL,
  "tipo" "TipoMovimientoDeposito" NOT NULL,
  "cantidad" INTEGER NOT NULL,
  "destinoMostradorId" TEXT,
  "nota" TEXT,
  "adminId" TEXT,
  "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MovimientoDeposito_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MovimientoDeposito_creadoEn_idx" ON "MovimientoDeposito"("creadoEn");
CREATE INDEX "MovimientoDeposito_productoId_idx" ON "MovimientoDeposito"("productoId");
ALTER TABLE "MovimientoDeposito" ADD CONSTRAINT "MovimientoDeposito_productoId_fkey"
  FOREIGN KEY ("productoId") REFERENCES "ProductoBuffet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
