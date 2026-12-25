-- Turnos fijos con cobro por mes: valor mensual, monto propio de cada mes y el mes que paga cada cobro.
ALTER TABLE "TurnoFijo" ADD COLUMN "montoMensual" DECIMAL(10,2);
ALTER TABLE "Cobro" ADD COLUMN "turnoFijoMes" DATE;

CREATE TABLE "TurnoFijoMesMonto" (
    "id" TEXT NOT NULL,
    "turnoFijoId" TEXT NOT NULL,
    "mes" DATE NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    CONSTRAINT "TurnoFijoMesMonto_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TurnoFijoMesMonto_turnoFijoId_mes_key" ON "TurnoFijoMesMonto"("turnoFijoId", "mes");
ALTER TABLE "TurnoFijoMesMonto" ADD CONSTRAINT "TurnoFijoMesMonto_turnoFijoId_fkey" FOREIGN KEY ("turnoFijoId") REFERENCES "TurnoFijo"("id") ON DELETE CASCADE ON UPDATE CASCADE;
