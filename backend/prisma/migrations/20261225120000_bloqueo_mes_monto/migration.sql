-- Monto propio de un mes de una clase de academia (sin fila, el mes vale Bloqueo.valor).
CREATE TABLE "BloqueoMesMonto" (
    "id" TEXT NOT NULL,
    "bloqueoId" TEXT NOT NULL,
    "mes" DATE NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    CONSTRAINT "BloqueoMesMonto_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BloqueoMesMonto_bloqueoId_mes_key" ON "BloqueoMesMonto"("bloqueoId", "mes");

ALTER TABLE "BloqueoMesMonto" ADD CONSTRAINT "BloqueoMesMonto_bloqueoId_fkey" FOREIGN KEY ("bloqueoId") REFERENCES "Bloqueo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
