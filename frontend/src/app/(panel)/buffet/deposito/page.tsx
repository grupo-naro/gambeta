import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import type { ProductoBuffet, MostradorAdmin, MovimientoDeposito } from '@/lib/types';
import { DepositoPanel } from '@/components/buffet/deposito-panel';
import { DepositoTabla } from '@/components/buffet/deposito-tabla';
import { SubNavBuffet } from '@/components/buffet/sub-nav';

const TERCERO = 'mostrador-tercero';

/** Todo lo del depósito: ingresar mercadería, pasarla a un mostrador, devolverla, contarla y ver el historial. */
export default async function DepositoPage() {
  await requireAdmin();
  const [productos, mostradores, propiosTercero, movimientos] = await Promise.all([
    apiFetch<ProductoBuffet[]>('/buffet/productos'),
    apiFetch<MostradorAdmin[]>('/buffet/mostradores'),
    apiFetch<ProductoBuffet[]>(`/buffet/productos?mostradorId=${TERCERO}`).catch(() => [] as ProductoBuffet[]),
    apiFetch<MovimientoDeposito[]>('/buffet/deposito/movimientos').catch(() => [] as MovimientoDeposito[]),
  ]);
  // El principal y el secundario venden del catálogo general; el tercero tiene productos propios.
  const destinos = mostradores.filter((m) => m.activo && m.tipo !== 'TERCERO').map((m) => ({ id: m.id, nombre: m.nombre }));
  const tercero = mostradores.find((m) => m.tipo === 'TERCERO' && m.activo);

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Depósito</h1>
        <p className="text-sm text-neutral-600">La mercadería llega acá y de acá se pasa a cada mostrador.</p>
      </header>
      <SubNavBuffet activa="deposito" />

      <DepositoPanel productos={productos} destinos={destinos} movimientos={movimientos} />
      <DepositoTabla productos={productos} />

      {tercero && (
        <section className="space-y-3 pt-2">
          <h2 className="font-medium">Productos del mostrador tercero</h2>
          <DepositoPanel titulo="Depósito del tercero" productos={propiosTercero} destinos={[{ id: tercero.id, nombre: tercero.nombre }]} />
          <DepositoTabla productos={propiosTercero} />
        </section>
      )}
    </div>
  );
}
