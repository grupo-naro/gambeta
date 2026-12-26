import { redirect } from 'next/navigation';
import { getSession } from '@/lib/session';
import { ApiAuthError } from '@/lib/types';
import { AppShell } from '@/components/app-shell';
import { AutoRefresh } from '@/components/auto-refresh';
import { apiFetch } from '@/lib/api';
import { SIN_NOTIFICACIONES, type Notificaciones } from '@/lib/notificaciones';

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  let session;
  try {
    session = await getSession();
  } catch (e) {
    if (e instanceof ApiAuthError) redirect('/login');
    throw e;
  }
  // Solo el administrador ve las notificaciones. Si fallan no tumban el panel: la campana queda sin avisos.
  let notificaciones: Notificaciones = SIN_NOTIFICACIONES;
  if (session.rol === 'ADMIN') {
    try { notificaciones = await apiFetch<Notificaciones>('/notificaciones'); } catch { notificaciones = SIN_NOTIFICACIONES; }
  }
  return <AppShell email={session.email} rol={session.rol} notificaciones={session.rol === 'ADMIN' ? notificaciones : null}><AutoRefresh />{children}</AppShell>;
}
