import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { ApiAuthError } from '@/lib/types';
import { AppShell } from '@/components/app-shell';
import { AutoRefresh } from '@/components/auto-refresh';
import { AvisoSponsors } from '@/components/sponsors/aviso-sponsors';
import { apiFetch } from '@/lib/api';
import type { AlertasSponsors } from '@/lib/sponsors';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  let session;
  try {
    session = await getSession();
  } catch (e) {
    if (e instanceof ApiAuthError) redirect('/login');
    throw e;
  }
  // Solo el administrador ve los sponsors. Si el aviso falla no tumba el panel: simplemente no se muestra.
  let avisos: AlertasSponsors | null = null;
  if (session.rol === 'ADMIN') {
    try { avisos = await apiFetch<AlertasSponsors>('/sponsors/alertas'); } catch { avisos = null; }
  }
  return <AppShell email={session.email} rol={session.rol}><AutoRefresh />{avisos && <AvisoSponsors avisos={avisos} />}{children}</AppShell>;
}
