import { apiFetch } from '@/lib/api';
import type { Cancha, AgendaDia, Config } from '@/lib/types';
import { hoyAR } from '@/lib/fecha';
import { AgendaHoy } from '@/components/hoy/agenda-hoy';

export default async function HoyPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const fecha = sp.fecha && /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha) ? sp.fecha : hoyAR();

  const [canchas, agenda, config] = await Promise.all([
    apiFetch<Cancha[]>('/canchas'),
    apiFetch<AgendaDia>(`/agenda?fecha=${fecha}`),
    apiFetch<Config>('/config'),
  ]);

  return <AgendaHoy agenda={agenda} canchas={canchas} fecha={fecha} senaMontoFijo={Number(config.senaMontoFijo)} />;
}
