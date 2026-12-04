import { describe, it, expect } from 'vitest';
import {
  cierresDeMes,
  conciliacionPorFinca,
  fisicoPorFincaAFecha,
  pendientesDeConciliar,
  type GanMovimientoConciliable,
} from '@/utils/conciliacionGanado';

const fincas = [
  { id: 'fe', nombre: 'Escocia' },
  { id: 'fs', nombre: 'Supatá' },
  { id: 'fm', nombre: 'santimp' },
];
const potreros = [
  { id: 'pe1', finca_id: 'fe' },
  { id: 'pe2', finca_id: 'fe' },
  { id: 'ps1', finca_id: 'fs' },
  { id: 'pm1', finca_id: 'fm' },
];

let n = 0;
function mov(over: Partial<GanMovimientoConciliable> & { tipo: string; fecha: string; delta: number; potrero: string }): GanMovimientoConciliable {
  n += 1;
  const { delta, potrero, ...rest } = over;
  return {
    id: `m${n}`,
    estado: 'confirmado',
    novillos_delta: delta,
    toros_delta: 0,
    potrero_origen_id: delta < 0 ? potrero : null,
    potrero_destino_id: delta >= 0 ? potrero : null,
    grupo_id: null,
    transaccion_ganado_id: null,
    notas: null,
    ...rest,
  };
}

// Carga inicial antes del ancla y los ajustes reales de octubre de 2026.
const MOVS = [
  mov({ tipo: 'ajuste', fecha: '2026-08-16', delta: 100, potrero: 'pe1' }),
  mov({ tipo: 'ajuste', fecha: '2026-08-16', delta: 30, potrero: 'ps1' }),
  mov({ tipo: 'ajuste', fecha: '2026-08-16', delta: 20, potrero: 'pm1' }),
  mov({ id: 'aj1', tipo: 'ajuste', fecha: '2026-10-06', delta: -1, potrero: 'pm1', notas: 'ajuste de inventario' }),
  mov({ id: 'aj2', tipo: 'ajuste', fecha: '2026-10-17', delta: -1, potrero: 'ps1', notas: 'venta beca diomedes' }),
  mov({ id: 'aj3', tipo: 'ajuste', fecha: '2026-10-27', delta: 1, potrero: 'pm1' }),
  // Traslado dentro de Escocia: no cruza de finca.
  mov({ tipo: 'traslado_salida', fecha: '2026-10-30', delta: -5, potrero: 'pe1', grupo_id: 'g1' }),
  mov({ tipo: 'traslado_entrada', fecha: '2026-10-30', delta: 5, potrero: 'pe2', grupo_id: 'g1' }),
  // Traslado Supatá → Escocia: sí cruza.
  mov({ tipo: 'traslado_salida', fecha: '2026-11-04', delta: -4, potrero: 'ps1', grupo_id: 'g2' }),
  mov({ tipo: 'traslado_entrada', fecha: '2026-11-04', delta: 4, potrero: 'pe1', grupo_id: 'g2' }),
];

describe('conciliación de ganado', () => {
  it('el físico por finca acumula los movimientos hasta la fecha', () => {
    const f = fisicoPorFincaAFecha(MOVS, potreros, fincas, '2026-10-31')!;
    expect(f.get('Escocia')).toBe(100);
    expect(f.get('Supatá')).toBe(29);
    expect(f.get('santimp')).toBe(20);
  });

  it('antes del ancla no hay físico: sin dato, nunca 0', () => {
    expect(fisicoPorFincaAFecha(MOVS, potreros, fincas, '2026-07-31')).toBeNull();
    const filas = conciliacionPorFinca([{ finca: 'Escocia', cabezas: 10 }], null);
    expect(filas).toEqual([{ finca: 'Escocia', finanzas: 10, fisico: null, diferencia: null }]);
  });

  it('la diferencia es Finanzas − físico', () => {
    const fisico = fisicoPorFincaAFecha(MOVS, potreros, fincas, '2026-10-31')!;
    const filas = conciliacionPorFinca(
      [
        { finca: 'Escocia', cabezas: 100 },
        { finca: 'Supatá', cabezas: 30 },
        { finca: 'santimp', cabezas: 20 },
      ],
      fisico
    );
    expect(filas.find((f) => f.finca === 'Supatá')!.diferencia).toBe(1);
    expect(filas.find((f) => f.finca === 'Escocia')!.diferencia).toBe(0);
  });

  it('lista los ajustes y solo los traslados que cruzan de finca', () => {
    const p = pendientesDeConciliar(MOVS, potreros, fincas, []);
    expect(p.map((x) => [x.fecha, x.clase, x.finca, x.cabezas])).toEqual([
      ['2026-10-06', 'ajuste', 'santimp', 1],
      ['2026-10-17', 'ajuste', 'Supatá', 1],
      ['2026-10-27', 'ajuste', 'santimp', 1],
      ['2026-11-04', 'traslado', 'Supatá', 4],
    ]);
    expect(p[0].tiposPosibles).toEqual(['faltante', 'muerte']);
    expect(p[2].tiposPosibles).toEqual(['sobrante']);
    expect(p[3].fincaDestino).toBe('Escocia');
  });

  it('lo registrado o revisado sale de la lista', () => {
    const p = pendientesDeConciliar(MOVS, potreros, fincas, [
      { id: 'r1', fecha: '2026-10-17', tipo: 'revisado', finca: 'Supatá', finca_destino: null, cabezas: 1, costo_cabeza: null, gan_movimiento_id: 'aj2' },
      { id: 'r2', fecha: '2026-11-04', tipo: 'traslado', finca: 'Supatá', finca_destino: 'Escocia', cabezas: 4, costo_cabeza: null, gan_grupo_id: 'g2' },
    ]);
    expect(p.map((x) => x.ganMovimientoId)).toEqual(['aj1', 'aj3']);
  });

  it('los cierres de mes van del mes del ancla a hoy, sin pasar de hoy', () => {
    expect(cierresDeMes('2026-12-02')).toEqual(['2026-12-02', '2026-11-30', '2026-10-31', '2026-09-30', '2026-08-31']);
  });
});
