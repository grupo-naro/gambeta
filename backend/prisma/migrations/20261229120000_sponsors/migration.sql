-- Sponsors: marcas que pagan un canon mensual. Sus pagos son Cobros con origen 'SPONSOR'.
CREATE TABLE "Sponsor" (
  "id" TEXT NOT NULL,
  "nombre" TEXT NOT NULL,
  "contacto" TEXT,
  "descripcion" TEXT,
  "montoMensual" DECIMAL(12,2) NOT NULL,
  "diaVencimiento" INTEGER NOT NULL,
  "desde" DATE NOT NULL,
  "hasta" DATE,
  "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Sponsor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sponsor_dia_valido" CHECK ("diaVencimiento" BETWEEN 1 AND 28)
);

CREATE TABLE "SponsorMesMonto" (
  "id" TEXT NOT NULL,
  "sponsorId" TEXT NOT NULL,
  "mes" DATE NOT NULL,
  "monto" DECIMAL(12,2) NOT NULL,
  CONSTRAINT "SponsorMesMonto_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SponsorMesMonto_sponsorId_mes_key" ON "SponsorMesMonto"("sponsorId", "mes");
ALTER TABLE "SponsorMesMonto" ADD CONSTRAINT "SponsorMesMonto_sponsorId_fkey"
  FOREIGN KEY ("sponsorId") REFERENCES "Sponsor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Cobro" ADD COLUMN "sponsorId" TEXT, ADD COLUMN "sponsorMes" DATE;
CREATE INDEX "Cobro_sponsorId_idx" ON "Cobro"("sponsorId");
ALTER TABLE "Cobro" ADD CONSTRAINT "Cobro_sponsorId_fkey"
  FOREIGN KEY ("sponsorId") REFERENCES "Sponsor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Un cobro tiene un solo destino; el de un sponsor eliminado queda sin destino y con origen SPONSOR.
ALTER TABLE "Cobro" DROP CONSTRAINT cobro_destino_unico;
ALTER TABLE "Cobro" ADD CONSTRAINT cobro_destino_unico
  CHECK (
    (("reservaId" IS NOT NULL)::int + ("suscripcionId" IS NOT NULL)::int
      + ("turnoFijoId" IS NOT NULL)::int + ("bloqueoId" IS NOT NULL)::int + ("sponsorId" IS NOT NULL)::int) = 1
    OR (
      "reservaId" IS NULL AND "suscripcionId" IS NULL AND "turnoFijoId" IS NULL AND "bloqueoId" IS NULL AND "sponsorId" IS NULL
      AND "origen" IN ('ABONO', 'EVENTO', 'ACADEMIA', 'SPONSOR')
    )
  );
