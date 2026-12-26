import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import { hoyAR } from '@/lib/fecha';
import { mesValido, type GastosDelAnio, type GastosDelMes } from '@/lib/gastos';
import { GastosPanel } from '@/components/gastos/gastos-panel';

export default async function GastosPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const hoy = hoyAR();
  const mes = mesValido(sp.mes) ? sp.mes : hoy.slice(0, 7);
  const [delMes, delAnio] = await Promise.all([
    apiFetch<GastosDelMes>(`/gastos?mes=${mes}`),
    apiFetch<GastosDelAnio>(`/gastos/por-mes?anio=${mes.slice(0, 4)}`),
  ]);
  return <GastosPanel mes={mes} hoy={hoy} datos={delMes} anio={delAnio} />;
}
