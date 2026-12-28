import { DollarSign, CalendarDays, Trophy, Eye, Users, Wallet } from 'lucide-react';
import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import type { AcademiaResumen, BuffetResumen, ResultadoResumen, Cancha, Config, IngresoDia, OcupacionCelda, HorarioPico, Origenes, ReservasResumen } from '@/lib/types';
import { normalizarVista } from '@/lib/dashboard-vista';
import { hoyAR } from '@/lib/fecha';
import { resolverPeriodo } from '@/lib/dashboard-periodo';
import { resolverAperturaCierreUnificados } from '@/lib/hora';
import { MetricCard } from '@/components/dashboard/metric-card';
import { HorariosChart } from '@/components/dashboard/horarios-chart';
import { IngresosChart } from '@/components/dashboard/ingresos-chart';
import { OcupacionHeatmap } from '@/components/dashboard/ocupacion-heatmap';
import { PeriodoSelector } from '@/components/dashboard/periodo-selector';
import { ReservasDetalle } from '@/components/dashboard/reservas-detalle';
import { DashboardBloqueado } from '@/components/dashboard/dashboard-bloqueado';
import { BotonOjo } from '@/components/dashboard/boton-ojo';
import { OrigenesChart } from '@/components/dashboard/origenes-chart';
import { OrigenesTabla } from '@/components/dashboard/origenes-tabla';
import { VistaSelector } from '@/components/dashboard/vista-selector';
import { AcademiaResumenCard } from '@/components/dashboard/academia-resumen';
import { AcademiaEntrenamientos } from '@/components/dashboard/academia-entrenamientos';
import { BuffetResumenCard } from '@/components/dashboard/buffet-resumen';
import { BuffetPorDia } from '@/components/dashboard/buffet-por-dia';
import { DescargarPdf } from '@/components/dashboard/descargar-pdf';
import { BuffetMostradorCard } from '@/components/dashboard/buffet-mostrador-card';
import { ResultadoCard } from '@/components/dashboard/resultado-card';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');
async function safe<T>(p: Promise<T>, fallback: T): Promise<T> { try { return await p; } catch { return fallback; } }

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  // Con PIN y sin desbloquear no se pide ningún dato: el backend los rechazaría igual, y así la
  // pantalla muestra el candado en vez de ceros.
  const lock = await safe(apiFetch<{ configurado: boolean; desbloqueado: boolean }>('/config/dashboard-pin/estado'), { configurado: false, desbloqueado: true });
  if (lock.configurado && !lock.desbloqueado) return <DashboardBloqueado />;
  const hoy = hoyAR();
  const { periodo, desde, hasta, etiqueta } = resolverPeriodo(sp, hoy);
  const qs = `desde=${desde}&hasta=${hasta}`;
  const vista = normalizarVista(sp.vista);

  const periodoPdf = { desde, hasta, etiqueta };

  // Encabezado común a las dos vistas: título, vista (canchas / buffet), período, PDF y el ojo del PIN.
  const encabezado = (pdf: React.ReactNode) => (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-sm text-neutral-600">{vista === 'buffet' ? 'Ventas del buffet, por mostrador.' : vista === 'academia' ? 'Cobros y deuda de la academia.' : vista === 'resultado' ? 'Lo que entró, lo que costó y lo que se gastó.' : 'Resumen del complejo.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodoSelector periodo={periodo} vista={vista} desde={desde} hasta={hasta} hoy={hoy} />
          {pdf}
          <BotonOjo configurado={lock.configurado} />
        </div>
      </div>
      <VistaSelector vista={vista} periodo={periodo} desde={desde} hasta={hasta} />
    </div>
  );

  if (vista === 'resultado') {
    const vacio: ResultadoResumen = {
      ingresos: { canchas: 0, buffet: 0, total: 0, porConcepto: { turnos: 0, cuotas: 0, abonos: 0, eventos: 0, academia: 0, sponsors: 0 } },
      buffet: { ventas: 0, accesorios: 0, costoMercaderia: 0, ganancia: 0, unidadesSinCosto: 0, sinCargoValor: 0, sinCargoCosto: 0 },
      gastos: { total: 0, cantidad: 0 }, resultado: 0,
    };
    const r = await safe(apiFetch<ResultadoResumen>(`/analytics/resultado?${qs}`), vacio);
    return (
      <div className="space-y-6">
        {encabezado(<DescargarPdf vista="resultado" datos={r} periodo={periodoPdf} />)}
        <ResultadoCard r={r} />
      </div>
    );
  }

  if (vista === 'academia') {
    const academia = await safe(apiFetch<AcademiaResumen>(`/analytics/academia?${qs}`), { total: { cobrado: 0, porMedio: { EFECTIVO: 0, TRANSFERENCIA: 0 }, debe: 0, entrenamientos: 0, porSector: [] }, entrenamientos: [] });
    return (
      <div className="space-y-6">
        {encabezado(<DescargarPdf vista="academia" datos={academia} periodo={periodoPdf} />)}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Resumen</h2>
          <AcademiaResumenCard total={academia.total} />
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Por entrenamiento</h2>
          <AcademiaEntrenamientos entrenamientos={academia.entrenamientos} />
        </section>
      </div>
    );
  }

  if (vista === 'buffet') {
    const vacio = { monto: 0, tickets: 0, unidades: 0, ticketPromedio: 0, alquileres: 0, porMedio: { EFECTIVO: 0, TRANSFERENCIA: 0 }, masVendido: null };
    const buffet = await safe(apiFetch<BuffetResumen>(`/analytics/buffet?${qs}`), { total: vacio, mostradores: [], dias: [] });
    return (
      <div className="space-y-6">
        {encabezado(<DescargarPdf vista="buffet" datos={buffet} periodo={periodoPdf} />)}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Resumen</h2>
          <BuffetResumenCard total={buffet.total} />
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Por mostrador</h2>
          <div className="grid gap-4 lg:grid-cols-3">
            {buffet.mostradores.map((m) => <BuffetMostradorCard key={m.tipo} m={m} />)}
          </div>
        </section>
        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Por día</h2>
          <BuffetPorDia dias={buffet.dias} />
        </section>
      </div>
    );
  }

  const [ingresos, reservas, canchasTop, canchas, horarios, ingresosDia, ocupacion, config, origenes] = await Promise.all([
    safe(apiFetch<{ total: number; porCobrar: number }>(`/analytics/ingresos?${qs}`), { total: 0, porCobrar: 0 }),
    safe(apiFetch<ReservasResumen>(`/analytics/reservas?${qs}`), { total: 0, proximas: 0, canceladas: 0, esperandoSena: 0, porDeporte: { futbol: 0, padel: 0 }, porOrigen: { sueltas: 0, abonos: 0, socios: 0 } }),
    safe(apiFetch<{ canchaId: string; reservas: number }[]>(`/analytics/canchas-top?${qs}`), []),
    safe(apiFetch<Cancha[]>('/canchas'), []),
    safe(apiFetch<HorarioPico[]>(`/analytics/horarios-pico?${qs}`), []),
    safe(apiFetch<IngresoDia[]>(`/analytics/ingresos-por-dia?${qs}`), []),
    safe(apiFetch<OcupacionCelda[]>(`/analytics/ocupacion?${qs}`), []),
    safe(apiFetch<Config>('/config'), { horaApertura: '09:00', horaCierre: '23:00', horaAperturaFinde: '16:00', horaCierreFinde: '00:00' } as Config),
    safe(apiFetch<Origenes>(`/analytics/origenes?${qs}`), { total: 0, unicos: 0, porTipo: [], porEtiqueta: [] }),
  ]);

  const topNombre = canchasTop[0] ? (canchas.find((c) => c.id === canchasTop[0].canchaId)?.nombre ?? '—') : '—';
  const horariosData = horarios.map((h) => ({ hora: `${h.hora}:00`, reservas: Number(h.reservas) })).sort((a, b) => parseInt(a.hora) - parseInt(b.hora));
  const ingresosData = [...ingresosDia].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((d) => ({ fecha: d.fecha, total: Number(d.total) }));

  const { aperturaU, cierreU } = resolverAperturaCierreUnificados(config);

  return (
    <div className="space-y-6">
      {encabezado(<DescargarPdf vista="canchas" datos={{ ingresos: Number(ingresos.total), porCobrar: Number(ingresos.porCobrar), reservas, canchaTop: topNombre, ingresosPorDia: ingresosDia }} periodo={periodoPdf} />)}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard title="Cobrado en el período" value={money(ingresos.total)} hint="Es el mismo total que muestra la Caja" Icon={DollarSign} />
        <MetricCard title="Por cobrar" value={money(ingresos.porCobrar)} hint="Turnos ya jugados con saldo pendiente" Icon={Wallet} />
        <MetricCard title="Reservas del período" value={String(reservas.total)} hint="Turnos ya usados (terminó su horario)" Icon={CalendarDays} />
        <MetricCard title="Cancha más reservada" value={topNombre} Icon={Trophy} />
      </div>
      <ReservasDetalle r={reservas} />
      <IngresosChart data={ingresosData} />
      <div className="grid gap-4 lg:grid-cols-2">
        <HorariosChart data={horariosData} />
        <OcupacionHeatmap data={ocupacion} horaApertura={aperturaU} horaCierre={cierreU} />
      </div>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <MetricCard title="Visitas al sitio" value={String(origenes.total)} hint="Sesiones en la web de reservas" Icon={Eye} />
          <MetricCard title="Personas distintas" value={String(origenes.unicos)} Icon={Users} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <OrigenesChart data={origenes.porTipo} />
          <OrigenesTabla data={origenes.porEtiqueta} />
        </div>
      </div>
    </div>
  );
}
