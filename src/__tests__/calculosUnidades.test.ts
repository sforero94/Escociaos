import { describe, it, expect } from 'vitest';
import { construirPyG } from '@/utils/calculosPyG';
import { construirPeriodos } from '@/utils/periodosReporte';
import {
  construirDetalleCifra,
  construirUnidades,
  construirUnidadesGlobal,
  inventarioSemovientesAlCorte,
  type FilaUnidades,
  type NumeradorDetalle,
  type ReporteUnidades,
} from '@/utils/calculosUnidades';
import type {
  DatosCrudosReportes,
  GastoCrudo,
  IngresoCrudo,
  TransaccionGanadoCruda,
} from '@/types/reportesFinancieros';

// ── Fixtures ────────────────────────────────────────────────────────────────

const AGUA = 'neg-agua';
const GANA = 'neg-gana';
const HATO = 'neg-hato';
const OFI = 'neg-ofi';
const CAB = 'neg-cab';

let n = 0;
function gasto(over: Partial<GastoCrudo> & { fecha: string; valor: number }): GastoCrudo {
  n += 1;
  return {
    id: `g${n}`,
    negocio_id: AGUA,
    estado: 'Confirmado',
    categoria_id: 'cat-mo',
    categoria_nombre: 'Mano de Obra',
    categoria_tipo_costo: 'directo',
    concepto_id: 'con-j',
    concepto_nombre: 'Jornales',
    concepto_tipo_costo: null,
    ...over,
  } as GastoCrudo;
}

function ingreso(over: Partial<IngresoCrudo> & { fecha: string; valor: number }): IngresoCrudo {
  n += 1;
  return {
    id: `i${n}`,
    negocio_id: AGUA,
    categoria_id: 'cati',
    categoria_nombre: 'Exportación',
    cosecha: null,
    cantidad: null,
    ...over,
  } as IngresoCrudo;
}

const indirecto = { categoria_id: 'cat-adm', categoria_nombre: 'Administración', categoria_tipo_costo: 'indirecto' as const };

const GANADO: TransaccionGanadoCruda[] = [
  { id: 't1', fecha: '2026-01-10', tipo: 'compra', cantidad_cabezas: 20, kilos_pagados: 8000, valor_total: 60_000_000 },
  { id: 't2', fecha: '2026-02-10', tipo: 'venta', cantidad_cabezas: 10, kilos_pagados: 5000, valor_total: 50_000_000 },
  { id: 't3', fecha: '2026-05-10', tipo: 'venta', cantidad_cabezas: 5, kilos_pagados: 2400, valor_total: 26_000_000 },
];

function datos(over: Partial<DatosCrudosReportes> = {}): DatosCrudosReportes {
  return {
    anio: 2026,
    negocios: [
      { id: AGUA, nombre: 'Aguacate Hass' },
      { id: GANA, nombre: 'Ganado' },
      { id: HATO, nombre: 'Hato Lechero' },
      { id: OFI, nombre: 'Oficina Central' },
      { id: CAB, nombre: 'Caballos' },
    ],
    ingresos: [
      ingreso({ fecha: '2026-02-01', valor: 59_200_000, cantidad: 10_000 }),
      ingreso({ fecha: '2026-05-01', valor: 30_000_000, cantidad: 5_000 }),
      ingreso({ fecha: '2026-03-01', valor: 19_200_000, cantidad: 10_000, negocio_id: HATO, categoria_nombre: 'Venta de leche' }),
      ingreso({ fecha: '2026-03-05', valor: 1_000_000, cantidad: 2, negocio_id: HATO, categoria_nombre: 'Venta de terneros' }),
      ingreso({ fecha: '2026-03-10', valor: 4_000_000, negocio_id: CAB, categoria_nombre: 'Caballos' }),
    ],
    gastos: [
      gasto({ fecha: '2026-01-15', valor: 20_000_000 }),
      gasto({ fecha: '2026-02-15', valor: 9_000_000, ...indirecto }),
      gasto({ fecha: '2026-02-20', valor: 7_000_000, estado: 'Pendiente' }),
      gasto({ fecha: '2026-02-12', valor: 3_000_000, negocio_id: GANA, categoria_nombre: 'Alimentación' }),
      gasto({ fecha: '2026-03-12', valor: 1_000_000, negocio_id: GANA, ...indirecto }),
      gasto({ fecha: '2026-03-01', valor: 8_000_000, negocio_id: HATO, categoria_nombre: 'Concentrado' }),
      gasto({ fecha: '2026-03-02', valor: 2_000_000, negocio_id: OFI, ...indirecto }),
      gasto({ fecha: '2026-03-03', valor: 6_000_000, negocio_id: CAB }),
    ],
    ganado: GANADO,
    parametros: [],
    truncado: false,
    ...over,
  };
}

const PERIODOS = construirPeriodos(2026, 'trimestres');

const fila = (r: ReporteUnidades, id: string): FilaUnidades =>
  r.secciones.flatMap((s) => s.filas).find((f) => f.id === id)!;

// ── Aguacate ────────────────────────────────────────────────────────────────

describe('Unidades · Aguacate', () => {
  const d = datos();
  const r = construirUnidades(d, PERIODOS, { vista: 'aguacate', modo: 'trimestres' });
  const pyg = construirPyG(d, PERIODOS, { vista: 'aguacate', modo: 'trimestres' });

  it('trae las seis métricas de RF-02 con los nombres del §6', () => {
    expect(r.secciones[0].filas.map((f) => f.etiqueta)).toEqual([
      'Kilos vendidos',
      'Precio promedio por kilo',
      'Costo directo por kilo vendido',
      'Costo por kilo vendido',
      'Margen por kilo vendido',
      'Margen % sobre ingresos',
    ]);
  });

  it('consume el P&G: el costo por kilo vendido es el mismo indicador del P&G', () => {
    const pygCosto = pyg.lineas.find((l) => l.id === 'ind_costo')!.valores;
    expect(fila(r, 'costo_total').valores).toEqual(pygCosto);
  });

  it('Q1: 10.000 kg, $5.920/kg, $2.000/kg directo, $2.900/kg total, $3.020 de margen', () => {
    expect(fila(r, 'unidades').valores[0]).toBe(10_000);
    expect(fila(r, 'precio').valores[0]).toBe(5_920);
    expect(fila(r, 'costo_directo').valores[0]).toBe(2_000);
    expect(fila(r, 'costo_total').valores[0]).toBe(2_900);
    expect(fila(r, 'margen').valores[0]).toBe(3_020);
    expect(fila(r, 'margen_pct').valores[0]).toBe(51);
  });

  it('CA-02: el gasto pendiente no entra a ningún costo por unidad', () => {
    // Si entrara, el costo directo de Q1 sería (20M + 7M) / 10.000 = 2.700.
    expect(fila(r, 'costo_directo').valores[0]).toBe(2_000);
  });

  it('CA-03: reclasificar directo ↔ indirecto mueve el costo directo pero no el costo total ni el margen', () => {
    const d2 = datos({
      gastos: d.gastos.map((g) =>
        g.categoria_id === 'cat-adm' ? { ...g, categoria_tipo_costo: 'directo' as const } : g
      ),
    });
    const r2 = construirUnidades(d2, PERIODOS, { vista: 'aguacate', modo: 'trimestres' });
    expect(fila(r2, 'costo_directo').valores[0]).not.toBe(fila(r, 'costo_directo').valores[0]);
    expect(fila(r2, 'costo_total').valores).toEqual(fila(r, 'costo_total').valores);
    expect(fila(r2, 'margen').valores).toEqual(fila(r, 'margen').valores);
  });
});

describe('CA-05 · período sin ventas', () => {
  const d = datos({ ingresos: [], ganado: [] });
  const r = construirUnidades(d, PERIODOS, { vista: 'aguacate', modo: 'trimestres' });

  it('las unidades vendidas son 0 (un hecho) y las cifras por kilo son sin dato, nunca 0', () => {
    expect(fila(r, 'unidades').valores[0]).toBe(0);
    for (const id of ['precio', 'costo_directo', 'costo_total', 'margen', 'margen_pct']) {
      expect(fila(r, id).valores[0], id).toBeNull();
    }
  });
});

// ── Hato ────────────────────────────────────────────────────────────────────

describe('Unidades · Hato', () => {
  const r = construirUnidades(datos(), PERIODOS, { vista: 'hato', modo: 'trimestres' });
  it('solo la leche cuenta litros: los terneros no contaminan el costo por litro', () => {
    expect(fila(r, 'unidades').valores[0]).toBe(10_000);
    expect(fila(r, 'costo_total').etiqueta).toBe('Costo por litro');
    expect(fila(r, 'costo_total').valores[0]).toBe(800);
  });
});

// ── Ganado ──────────────────────────────────────────────────────────────────

describe('Unidades · Ganado (decisiones 1-dic-2026)', () => {
  const d = datos();
  const r = construirUnidades(d, PERIODOS, { vista: 'ganado', modo: 'trimestres' });
  const pyg = construirPyG(d, PERIODOS, { vista: 'ganado', modo: 'trimestres' });

  it('la unidad principal es el kilo vendido; luego por cabeza e inventario', () => {
    expect(r.secciones.map((s) => s.titulo)).toEqual([
      'Por kilo vendido',
      'Por cabeza vendida',
      'Inventario al cierre del periodo',
    ]);
    expect(fila(r, 'precio_kilo').etiqueta).toBe('Precio promedio por kilo vendido');
    expect(fila(r, 'produccion_kilo').etiqueta).toBe('Costo de producción por kilo');
  });

  it('costo de producción por kilo = compra del animal por kilo + engorde por kilo', () => {
    // Q1: compra 10 cab × 3M = 30M; engorde 3M directo + 1M indirecto = 4M; 5.000 kg.
    expect(fila(r, 'compra_kilo').valores[0]).toBe(6_000);
    expect(fila(r, 'engorde_kilo').valores[0]).toBe(800);
    expect(fila(r, 'produccion_kilo').valores[0]).toBe(6_800);
    expect(fila(r, 'margen_kilo').valores[0]).toBe(10_000 - 6_800);
  });

  it('margen por cabeza vendida = ingreso − costo total, y es la misma cifra que el P&G', () => {
    // Q1: (50M − 30M − 4M) / 10 = 1,6M. La definición anterior (margen de
    // contribución) habría dado (50M − 33M) / 10 = 1,7M.
    expect(fila(r, 'margen_cabeza').valores[0]).toBe(1_600_000);
    const pygMargen = pyg.lineas.find((l) => l.id === 'ind_costo')!;
    expect(pygMargen.etiqueta).toBe('Margen por cabeza vendida');
    expect(fila(r, 'margen_cabeza').valores).toEqual(pygMargen.valores);
  });

  it('el costo total por cabeza se separa en compra del animal y engorde', () => {
    expect(fila(r, 'compra_cabeza').valores[0]).toBe(3_000_000);
    expect(fila(r, 'engorde_cabeza').valores[0]).toBe(400_000);
    expect(fila(r, 'total_cabeza').valores[0]).toBe(3_400_000);
  });

  it('el inventario al cierre es la misma cifra que el P&G y no se abre', () => {
    const pygInv = pyg.lineas.find((l) => l.id === 'ind_inventario_ganado')!;
    expect(fila(r, 'inv_valor').valores).toEqual(pygInv.valores);
    expect(fila(r, 'inv_valor').detalle).toBeNull();
    expect(fila(r, 'inv_cabezas').valores[0]).toBe(10);
  });

  it('RF-15: sin ventas sin respaldo no hay marca de estimación', () => {
    expect(r.estimacion).toBe(false);
    expect(fila(r, 'compra_kilo').estimacion).toBe(false);
  });

  it('RF-15: si se venden más cabezas de las registradas, las cifras de compra se marcan', () => {
    const d2 = datos({
      ganado: [...GANADO, { id: 't4', fecha: '2026-06-10', tipo: 'venta', cantidad_cabezas: 30, kilos_pagados: 14_000, valor_total: 150_000_000 }],
    });
    const r2 = construirUnidades(d2, PERIODOS, { vista: 'ganado', modo: 'trimestres' });
    expect(r2.estimacion).toBe(true);
    expect(fila(r2, 'compra_kilo').estimacion).toBe(true);
    expect(fila(r2, 'engorde_kilo').estimacion).toBe(false);
  });

  it('CA-04: el costo de ganado no cambia si la vista es de otro año: la serie se lee completa', () => {
    const d2026 = construirUnidades(d, PERIODOS, { vista: 'ganado', modo: 'trimestres' });
    const otroAnio = construirUnidades({ ...d, anio: 2027 }, PERIODOS, { vista: 'ganado', modo: 'trimestres' });
    expect(fila(otroAnio, 'compra_cabeza').valores).toEqual(fila(d2026, 'compra_cabeza').valores);
  });
});

// ── Detalle por cifra (CA-01, RF-06, RF-07) ─────────────────────────────────

describe('Detalle por cifra', () => {
  const d = datos();

  const casos: [Parameters<typeof construirDetalleCifra>[2]['vista'], NumeradorDetalle][] = [
    ['aguacate', 'ingresos'],
    ['aguacate', 'costos_directos'],
    ['aguacate', 'costos_totales'],
    ['aguacate', 'utilidad'],
    ['aguacate', 'cantidad'],
    ['hato', 'cantidad'],
    ['hato', 'costos_totales'],
    ['ganado', 'ingresos'],
    ['ganado', 'compra_animal'],
    ['ganado', 'engorde'],
    ['ganado', 'costos_totales'],
    ['ganado', 'utilidad'],
    ['ganado', 'kilos_ganado'],
    ['ganado', 'cabezas_ganado'],
  ];

  for (const [vista, numerador] of casos) {
    it(`CA-01: ${vista} · ${numerador} — la suma del detalle es igual al agregado en todos los períodos`, () => {
      PERIODOS.forEach((_, i) => {
        const det = construirDetalleCifra(d, PERIODOS, { vista, modo: 'trimestres' }, numerador, i);
        expect(det.cuadra, det.motivos.join(' ')).toBe(true);
        expect(Math.abs(det.suma - det.agregado)).toBeLessThan(1);
      });
    });
  }

  it('RF-06: ninguna fila pertenece a otro negocio', () => {
    const det = construirDetalleCifra(d, PERIODOS, { vista: 'aguacate', modo: 'trimestres' }, 'utilidad', 3);
    expect(det.filas.every((f) => f.negocio === 'Aguacate Hass')).toBe(true);
  });

  it('RF-07: el detalle de Ganado rotula cada fila con su origen', () => {
    const det = construirDetalleCifra(d, PERIODOS, { vista: 'ganado', modo: 'trimestres' }, 'utilidad', 0);
    expect(new Set(det.filas.map((f) => f.origen))).toEqual(new Set(['venta_ganado', 'calculo', 'gasto']));
    expect(det.filas.find((f) => f.origen === 'calculo')!.grupo).toBe('Costo de compra del animal');
    expect(det.filas.filter((f) => f.origen === 'gasto').every((f) => f.grupo === 'Costo de engorde')).toBe(true);
  });

  it('RF-07: la compra de ganado va como línea propia y no entra a la suma', () => {
    const det = construirDetalleCifra(d, PERIODOS, { vista: 'ganado', modo: 'trimestres' }, 'utilidad', 0);
    expect(det.comprasGanado).toHaveLength(1);
    expect(det.comprasGanado[0].valor).toBe(-60_000_000);
    expect(det.filas.some((f) => f.id === 't1')).toBe(false);
    expect(det.suma).toBe(16_000_000);
  });

  it('RF-08: un agregado que no cuadra bloquea la cifra con su motivo', () => {
    const pyg = construirPyG(d, PERIODOS, { vista: 'hato', modo: 'trimestres' });
    const alterado = { ...pyg, totales: { ...pyg.totales, gastos_indirectos: pyg.totales.gastos_indirectos.map((v) => v + 1_277_300) } };
    const det = construirDetalleCifra(d, PERIODOS, { vista: 'hato', modo: 'trimestres' }, 'costos_totales', 0, alterado);
    expect(det.cuadra).toBe(false);
    expect(Math.round(det.diferencia)).toBe(-1_277_300);
    expect(det.motivos[0]).toMatch(/no es igual/);
  });
});

// ── Global ──────────────────────────────────────────────────────────────────

describe('Unidades · Global', () => {
  const d = datos();
  const g = construirUnidadesGlobal(d, PERIODOS[0]);

  it('cada negocio con su unidad; Ganado por kilo', () => {
    const ganado = g.filas.find((f) => f.vista === 'ganado')!;
    expect(ganado.unidad).toBe('Kilo vendido (kilo pagado)');
    expect(ganado.unidadesVendidas).toBe(5_000);
  });

  it('Caballos sin unidad definida y sin costo por unidad calculado a medias', () => {
    const cab = g.filas.find((f) => f.negocio === 'Caballos')!;
    expect(cab.unidad).toBeNull();
    expect(cab.costoTotalUnidad).toBeNull();
    expect(cab.margenUnidad).toBeNull();
    expect(cab.utilidad).toBe(-2_000_000);
  });

  it('Oficina Central solo en Global, sin prorrateo, y su margen % es sin dato (no tiene ingresos)', () => {
    const ofi = g.filas.find((f) => f.negocio === 'Oficina Central')!;
    expect(ofi.soloGlobal).toBe(true);
    expect(ofi.margenPct).toBeNull();
    expect(ofi.utilidad).toBe(-2_000_000);
  });

  it('la suma de los negocios es la utilidad e ingresos del P&G global', () => {
    const suma = g.filas.reduce((s, f) => s + f.utilidad, 0);
    expect(Math.round(suma)).toBe(Math.round(g.total.utilidad));
    expect(Math.round(g.filas.reduce((s, f) => s + f.ingresos, 0))).toBe(Math.round(g.total.ingresos));
  });
});

// ── Inventario al corte ─────────────────────────────────────────────────────

describe('Inventario de semovientes al corte', () => {
  it('es una foto a la fecha: cabezas, valor y costo promedio', () => {
    const inv = inventarioSemovientesAlCorte(datos(), '2026-03-31');
    expect(inv).toMatchObject({ cabezas: 10, valor: 30_000_000, costoPromedio: 3_000_000, estimacion: false });
  });

  it('sin cabezas no hay costo promedio: sin dato, nunca 0', () => {
    const inv = inventarioSemovientesAlCorte(datos({ ganado: [] }), '2026-03-31');
    expect(inv.costoPromedio).toBeNull();
  });
});

describe('PEPS por finca con ajustes (migración 208)', () => {
  const movimientos = [
    { id: 'ap1', fecha: '2023-01-01', tipo: 'apertura' as const, finca: 'Escocia', finca_destino: null, cabezas: 5, costo_cabeza: 1_000_000 },
    { id: 'mu1', fecha: '2026-02-20', tipo: 'muerte' as const, finca: 'Escocia', finca_destino: null, cabezas: 2, costo_cabeza: null },
  ];
  const d = datos({
    ganado: GANADO.map((t) => ({ ...t, finca: 'Escocia' })),
    inventario_ganado: movimientos,
  });

  it('la muerte entra al costo de compra del animal y se ve en el detalle, y el detalle cuadra', () => {
    const det = construirDetalleCifra(d, PERIODOS, { vista: 'ganado', modo: 'trimestres' }, 'compra_animal', 0);
    expect(det.cuadra, det.motivos.join(' ')).toBe(true);
    const ajuste = det.filas.find((f) => f.categoria === 'Ajuste de inventario: muerte');
    expect(ajuste).toBeDefined();
    // PEPS: la venta del 10-feb (10 cab) consume 5 de la apertura a 1M y 5 de
    // la compra a 3M; la muerte del 20-feb toma 2 de la compra, a 3M.
    expect(ajuste!.valor).toBe(-6_000_000);
    const venta = det.filas.find((f) => f.id === 'cogs_t2')!;
    expect(venta.valor).toBe(-(5 * 1_000_000 + 5 * 3_000_000));
  });

  it('el inventario al corte trae el reparto por finca', () => {
    const inv = inventarioSemovientesAlCorte(d, '2026-03-31');
    expect(inv.modo).toBe('finca');
    expect(inv.cabezas).toBe(13); // 5 + 20 − 10 − 2
    expect(inv.porFinca).toEqual([{ finca: 'Escocia', cabezas: 13, valor: 39_000_000 }]);
    expect(inv.estimacion).toBe(false);
  });
});
