-- Sector de la academia de una clase (fútbol femenino, masculino o pádel).
CREATE TYPE "SectorAcademia" AS ENUM ('FUTBOL_FEMENINO', 'FUTBOL_MASCULINO', 'PADEL');
ALTER TABLE "Bloqueo" ADD COLUMN "sectorAcademia" "SectorAcademia";
