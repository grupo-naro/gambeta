-- Cobro por semana en los bloqueos recurrentes que no son entrenamiento (ej. cancha abierta):
-- cada semana tiene su monto y sus pagos. Los turnos fijos no necesitan tablas nuevas: cada semana
-- es la reserva de ese día.

CREATE TABLE "BloqueoSemana" (
    "id" TEXT NOT NULL,
    "bloqueoId" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "monto" DECIMAL(10,2) NOT NULL,
    CONSTRAINT "BloqueoSemana_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BloqueoSemana_bloqueoId_fecha_key" ON "BloqueoSemana"("bloqueoId", "fecha");

ALTER TABLE "BloqueoSemana" ADD CONSTRAINT "BloqueoSemana_bloqueoId_fkey"
  FOREIGN KEY ("bloqueoId") REFERENCES "Bloqueo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Qué semana paga un cobro (null en los demás cobros).
ALTER TABLE "Cobro" ADD COLUMN "bloqueoFecha" DATE;
