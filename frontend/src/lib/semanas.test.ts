import { describe, it, expect } from 'vitest';
import { estadoSemana, etiquetaSemana, semanaEditable, semanasConDeuda, ventanaSemanas, type SemanaCobro } from './semanas';

const sem = (o: Partial<SemanaCobro> = {}): SemanaCobro => ({ fecha: '2026-11-11', liberada: false, monto: 40000, pagado: 0, saldo: 40000, cobros: [], ...o });

describe('estadoSemana', () => {
  it('no pagó: tiene monto y no se pagó nada', () => {
    expect(estadoSemana(sem())).toEqual({ tipo: 'no-pago', texto: 'No pagó' });
  });
  it('pagó: el saldo es 0', () => {
    expect(estadoSemana(sem({ pagado: 40000, saldo: 0 }))).toEqual({ tipo: 'pago', texto: 'Pagó' });
  });
  it('pagó una parte', () => {
    expect(estadoSemana(sem({ pagado: 15000, saldo: 25000 }))).toEqual({ tipo: 'parcial', texto: 'Pagó $15.000 · debe $25.000' });
  });
  it('sin monto (bloqueo al que todavía no se le puso)', () => {
    expect(estadoSemana(sem({ monto: null, saldo: 0 })).tipo).toBe('sin-monto');
    expect(estadoSemana(sem({ monto: 0, saldo: 0 })).tipo).toBe('sin-monto');
  });
  it('liberada y abono mandan sobre todo lo demás', () => {
    expect(estadoSemana(sem({ liberada: true })).tipo).toBe('liberada');
    expect(estadoSemana(sem({ abono: true, monto: 0, saldo: 0 })).tipo).toBe('abono');
  });
});

describe('semanaEditable', () => {
  it('no se edita una semana liberada ni una cubierta por el abono', () => {
    expect(semanaEditable(sem())).toBe(true);
    expect(semanaEditable(sem({ liberada: true }))).toBe(false);
    expect(semanaEditable(sem({ abono: true }))).toBe(false);
  });
});

describe('etiquetaSemana', () => {
  it('día de la semana y fecha', () => {
    expect(etiquetaSemana('2026-11-11')).toBe('mié 11/11');
    expect(etiquetaSemana('2026-11-08')).toBe('dom 08/11');
  });
});

describe('ventanaSemanas', () => {
  it('4 semanas atrás y 4 adelante', () => {
    expect(ventanaSemanas('2026-11-11')).toEqual({ desde: '2026-10-14', hasta: '2026-12-09' });
  });
});

describe('semanasConDeuda', () => {
  it('cuenta las semanas con monto y saldo, sin las liberadas ni las sin monto', () => {
    const lista = [sem(), sem({ pagado: 40000, saldo: 0 }), sem({ liberada: true }), sem({ monto: null, saldo: 0 }), sem({ pagado: 10000, saldo: 30000 })];
    expect(semanasConDeuda(lista)).toBe(2);
  });
});
