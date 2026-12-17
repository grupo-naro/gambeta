# Academia: monto y pago por mes

**Fecha:** 2026-12-17 · **Tamaño:** cambio chico · **Estado:** pendiente de aprobación

## Para qué

El cliente necesita cobrar la academia con la misma agilidad que las semanas en reservas: una lista de
meses por alumno donde edita el monto, anota lo que pagó y ve quién no pagó. Hoy cada clase tiene un solo
"valor por mes": no se puede cambiar el monto de un mes, y cambiar el valor desde "Editar" recalcula
también los meses pasados.

En la academia **una clase es un alumno** (confirmado). No se agregan fichas ni alumnos.

## Caminos considerados

1. **Monto propio por mes, solo cuando difiere (elegido).** Tabla nueva; sin fila, vale el valor de la
   clase. No hay que migrar datos ni generar meses.
2. **Generar una fila por cada mes.** Más explícito, pero requiere un proceso que las cree y una migración
   de datos para las clases sin fecha de inicio.
3. **Alumnos como entidad aparte.** Descartado: una clase ya es un alumno. Queda para el módulo de
   academia cotizado (fichas, fútbol y pádel).

## Comportamiento

- El botón **"Cobros por mes"** reemplaza a "Pagar" y "Meses". Las clases sin valor siguen con "Poner valor".
- El diálogo muestra los meses del período (5 atrás y 1 adelante, con botones para ver anteriores y
  siguientes). Cada fila tiene:
  - el **monto**, editable, que arranca con el valor de la clase;
  - el estado: Pagado, Parcial (debe $X), No pagó, o Sin cargo si el monto es 0;
  - lo pagado ($0 si no pagó);
  - **Registrar pago**: cuánto pagó (precargado con el saldo, se puede pagar en partes) y Efectivo o
    Transferencia;
  - **Anular pago** en cada pago ya cargado.
- **Carga rápida:** "Poner $X a los próximos N meses", contando desde el mes actual.

## Reglas

- El monto de un mes no puede ser menor a lo ya cobrado en ese mes.
- Monto 0: ese mes no se cobra ni cuenta como deuda (vacaciones, lesión).
- Un pago no puede superar el saldo del mes.
- **Cambiar el valor de la clase rige desde el mes actual.** Los meses anteriores sin monto propio quedan
  con el valor viejo (se les guarda al hacer el cambio). El control "no menor a lo ya cobrado" mira solo
  el mes actual y los siguientes sin monto propio.
- Para una clase sin fecha "Desde", los meses anteriores se cuentan desde su fecha de creación, igual que
  hoy en el dashboard.
- El estado en la lista de la academia y la deuda del dashboard usan el monto de cada mes.
- La caja no cambia: los pagos siguen entrando como ACADEMIA.

## Parte técnica

- Migración aditiva: `BloqueoMesMonto (bloqueoId, mes, monto)`, único por `bloqueoId + mes`, borrado en
  cascada con la clase.
- Backend: el "monto del mes" se resuelve en un solo lugar y lo usan `meses`, `listarCobros`,
  `registrarCobro`, `editar` y `analytics.academia`. Endpoints para fijar un mes y varios, siguiendo los de
  semanas (mismo reporte de guardadas y omitidas).
- Panel: el diálogo de meses pasa a tener filas editables como el de semanas.

## Fuera de alcance

Fichas de alumnos, separar fútbol y pádel, avisos por WhatsApp a los que deben, y el cobro por mes de
turnos fijos.

## Pruebas

Integración en backend para cada regla; unitarias en el panel para estados y carga rápida.
