# Turnos fijos: cobro por mes (de enero a diciembre)

Pedido de la clienta (punto 4): los fijos ya se cobran por semana; falta poder cobrarlos **por mes**, enero a
diciembre, porque "suelo alargar el período" y hoy no hay cómo cobrar los meses nuevos.

## Decisión

Tercer modo de cobro de un fijo, exclusivo con los otros dos: **abono** (un monto por todo el período),
**semanal** (cada fecha es su reserva) y **mensual** (nuevo). Es el mismo diseño que la academia.

- `TurnoFijo.montoMensual` (valor por mes). No nulo = el fijo cobra por mes. Excluye a `montoAbono`. Exige período.
- `TurnoFijoMesMonto(turnoFijoId, mes, monto)`: monto propio de un mes. Sin fila vale `montoMensual`; 0 = sin cargo.
- `Cobro.turnoFijoMes` (primer día del mes) + `turnoFijoId`, origen `ABONO`: en caja cuenta como abono, y si se
  elimina el fijo el cobro se conserva igual que hoy.
- Los turnos de un fijo mensual salen en $0 (como con abono): lo que se debe es el mes, no cada partido.
- Alargar el período = editar "hasta"; aparecen los meses nuevos. Achicarlo no puede dejar afuera meses con pagos.
- Cambiar `montoMensual` rige desde el mes actual; los meses pasados sin monto propio se congelan con el valor viejo
  y no puede quedar por debajo de lo cobrado en los meses que lo toman.
- Un fijo mensual puede pasar a semanal (un solo sentido, igual que el abono); los pagos se conservan.
- Panel: el mismo diálogo de "Cobros por mes" de la academia, con otra fuente de datos.

## Fuera de alcance
Pasar de semanal a mensual con turnos ya cobrados; recordatorios de deuda (punto 7).
