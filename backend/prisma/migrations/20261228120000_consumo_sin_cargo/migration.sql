-- Consumo sin cargo del mostrador (cortesías, regalos, consumo del personal).
CREATE TYPE "MotivoSinCargo" AS ENUM ('CORTESIA', 'REGALO', 'PERSONAL', 'OTRO');

CREATE TABLE "ConsumoSinCargo" (
    "id" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "cajaId" TEXT NOT NULL,
    "mostradorId" TEXT NOT NULL,
    "motivo" "MotivoSinCargo" NOT NULL,
    "destinatario" TEXT,
    "nota" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ConsumoSinCargo_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ConsumoSinCargo_uid_key" ON "ConsumoSinCargo"("uid");
CREATE INDEX "ConsumoSinCargo_creadoEn_idx" ON "ConsumoSinCargo"("creadoEn");
CREATE INDEX "ConsumoSinCargo_cajaId_idx" ON "ConsumoSinCargo"("cajaId");
ALTER TABLE "ConsumoSinCargo" ADD CONSTRAINT "ConsumoSinCargo_cajaId_fkey" FOREIGN KEY ("cajaId") REFERENCES "CajaBuffet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ConsumoSinCargo" ADD CONSTRAINT "ConsumoSinCargo_mostradorId_fkey" FOREIGN KEY ("mostradorId") REFERENCES "Mostrador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "ConsumoSinCargoLinea" (
    "id" TEXT NOT NULL,
    "consumoId" TEXT NOT NULL,
    "productoId" TEXT NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "precioUnit" DECIMAL(10,2) NOT NULL,
    "costoUnit" DECIMAL(10,2),
    CONSTRAINT "ConsumoSinCargoLinea_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ConsumoSinCargoLinea_consumoId_idx" ON "ConsumoSinCargoLinea"("consumoId");
ALTER TABLE "ConsumoSinCargoLinea" ADD CONSTRAINT "ConsumoSinCargoLinea_consumoId_fkey" FOREIGN KEY ("consumoId") REFERENCES "ConsumoSinCargo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConsumoSinCargoLinea" ADD CONSTRAINT "ConsumoSinCargoLinea_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "ProductoBuffet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
