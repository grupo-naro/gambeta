-- Lista de precios por partido de torneos, ligas y cancha abierta (por deporte y tamaño de cancha).
CREATE TABLE "TarifaPartido" (
  "id" TEXT NOT NULL,
  "motivo" "MotivoBloqueo" NOT NULL,
  "tipo" TEXT NOT NULL,
  "jugadores" INTEGER NOT NULL DEFAULT 0,
  "monto" DECIMAL(10,2) NOT NULL,
  "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TarifaPartido_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TarifaPartido_motivo_tipo_jugadores_key" ON "TarifaPartido"("motivo", "tipo", "jugadores");
