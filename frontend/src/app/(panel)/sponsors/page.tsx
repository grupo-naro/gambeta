import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import { hoyAR } from '@/lib/fecha';
import type { AlertasSponsors, Sponsor } from '@/lib/sponsors';
import { SponsorsPanel } from '@/components/sponsors/sponsors-panel';

export default async function SponsorsPage() {
  await requireAdmin();
  const [sponsors, avisos] = await Promise.all([apiFetch<Sponsor[]>('/sponsors'), apiFetch<AlertasSponsors>('/sponsors/alertas')]);
  return <SponsorsPanel sponsors={sponsors} avisos={avisos} mesActual={hoyAR().slice(0, 7)} />;
}
