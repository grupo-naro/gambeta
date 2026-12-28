import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import type { Bloqueo, Cancha } from '@/lib/types';
import { clasesDeAcademia } from '@/lib/academia';
import type { TarifaPartido } from '@/lib/tarifas-partido';
import { BloqueosTable } from '@/components/bloqueos/bloqueos-table';

export default async function BloqueosPage() {
  await requireAdmin();
  const [bloqueos, canchas, tarifas] = await Promise.all([
    apiFetch<Bloqueo[]>('/bloqueos'),
    apiFetch<Cancha[]>('/canchas'),
    apiFetch<TarifaPartido[]>('/tarifas-partido').catch(() => [] as TarifaPartido[]),
  ]);
  // Las clases de la academia se manejan desde su propio módulo.
  const deAcademia = new Set(clasesDeAcademia(bloqueos).map((b) => b.id));
  return <BloqueosTable bloqueos={bloqueos.filter((b) => !deAcademia.has(b.id))} canchas={canchas} tarifas={tarifas} />;
}
