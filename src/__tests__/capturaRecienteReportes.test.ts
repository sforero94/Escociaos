/**
 * ESCO-201 — aviso de captura reciente en el P&G y el Flujo de Caja.
 *
 * Dos avisos 'info', sin tocar ninguna cifra:
 *   (a) «Último gasto registrado: dd/mm (hace N días)», desde `fin_gastos.created_at`
 *       convertido a día Bogotá (nunca el día UTC ni el del navegador).
 *   (b) «Los gastos de {mes} pueden estar incompletos» para el mes anterior a
 *       `hoy`, durante TODO el mes siguiente a su cierre (ESCO-209; antes se
 *       apagaba el día 15 y el 24 % del gasto de noviembre de 2026 entró desde
 *       ese día).
 *
 * `hoy` entra como argumento (el hook lo toma con `obtenerFechaHoy()` y lo
 * guarda en `datos.leido_en`), así que el test no depende del reloj.
 */

import { describe, it, expect } from 'vitest';
import { advertenciaCapturaReciente } from '@/utils/reportesFinancierosComun';
import { construirPyG } from '@/utils/calculosPyG';
import { construirFlujoCaja } from '@/utils/calculosFlujoCaja';
import { construirPeriodos } from '@/utils/periodosReporte';
import type { DatosCrudosReportes, GastoCrudo } from '@/types/reportesFinancieros';
import {
  advertenciaCapturaReciente as advertenciaCapturaRecienteEdge,
  construirResumenPyG,
  construirResumenFlujoCaja,
  construirPeriodos as construirPeriodosEdge,
  type DatosReportes,
} from '../supabase/functions/server/reportes-financieros';

const ANIO_2026 = [{ desde: '2026-01-01', hasta: '2026-12-31' }];

function gasto(id: string, fecha: string, created_at: string | null, estado = 'Confirmado'): GastoCrudo {
  return {
    id,
    fecha,
    negocio_id: 'n1',
    valor: 1_000_000,
    estado,
    categoria_id: 'c1',
    categoria_nombre: 'Gastos Generales',
    categoria_tipo_costo: 'indirecto',
    concepto_id: null,
    concepto_nombre: null,
    concepto_tipo_costo: null,
    created_at,
  };
}

describe('advertenciaCapturaReciente — función pura', () => {
  it('el 2026-12-05, con noviembre en el período, nombra noviembre', () => {
    const avisos = advertenciaCapturaReciente([], '2026-12-05', ANIO_2026);
    const mes = avisos.find((a) => a.codigo === 'captura_mes_reciente');
    expect(mes).toBeDefined();
    expect(mes!.severidad).toBe('info');
    expect(mes!.mensaje).toContain('Los gastos de noviembre pueden estar incompletos');
  });

  it('avisa todo el mes siguiente: primer día, día 14, día 15, día 20 y último día (ESCO-209)', () => {
    for (const hoy of ['2026-12-01', '2026-12-14', '2026-12-15', '2026-12-20', '2026-12-31']) {
      const mes = advertenciaCapturaReciente([], hoy, ANIO_2026).find((a) => a.codigo === 'captura_mes_reciente');
      expect(mes?.mensaje, hoy).toContain('Los gastos de noviembre pueden estar incompletos');
      expect(mes?.mensaje, hoy).toContain(`cerró hace ${Number(hoy.slice(-2))} día`);
    }
  });

  it('al empezar el mes siguiente deja de nombrar noviembre y pasa a diciembre', () => {
    const mensajes = advertenciaCapturaReciente([], '2027-01-01', ANIO_2026)
      .filter((a) => a.codigo === 'captura_mes_reciente')
      .map((a) => a.mensaje);
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0]).toContain('diciembre de 2026');
  });

  it('no avisa un mes que no está en el período del reporte', () => {
    // Reporte 2025 visto el 2026-01-05: diciembre 2025 SÍ está; un reporte 2027 no lo tiene.
    expect(
      advertenciaCapturaReciente([], '2026-01-05', [{ desde: '2025-01-01', hasta: '2025-12-31' }])
        .find((a) => a.codigo === 'captura_mes_reciente')?.mensaje
    ).toContain('diciembre de 2025');
    expect(
      advertenciaCapturaReciente([], '2026-01-05', [{ desde: '2027-01-01', hasta: '2027-12-31' }])
        .some((a) => a.codigo === 'captura_mes_reciente')
    ).toBe(false);
  });

  it('un gasto creado el 04/12 a las 21:30 Bogotá (02:30Z del 05) se muestra como 04/12', () => {
    const avisos = advertenciaCapturaReciente(
      [gasto('g1', '2026-12-04', '2026-12-05T02:30:00+00:00')],
      '2026-12-05',
      ANIO_2026
    );
    const ultimo = avisos.find((a) => a.codigo === 'captura_ultimo_gasto');
    expect(ultimo).toBeDefined();
    expect(ultimo!.severidad).toBe('info');
    expect(ultimo!.mensaje).toBe('Último gasto registrado: 04/12 (hace 1 día).');
  });

  it('toma el más reciente por instante, no por orden ni por texto, e ignora nulos', () => {
    const avisos = advertenciaCapturaReciente(
      [
        gasto('g1', '2026-11-02', '2026-11-03T15:00:00+00:00'),
        gasto('g2', '2026-11-20', '2026-11-28T13:00:00-05:00'),
        gasto('g3', '2026-11-25', null),
        gasto('g4', '2026-11-10', '2026-11-12T10:00:00+00:00', 'Pendiente'),
      ],
      '2026-12-10',
      ANIO_2026
    );
    expect(avisos.find((a) => a.codigo === 'captura_ultimo_gasto')!.mensaje).toBe(
      'Último gasto registrado: 28/11 (hace 12 días).'
    );
  });

  it('el mismo día dice «hoy»; otro año lleva el año', () => {
    expect(
      advertenciaCapturaReciente([gasto('g1', '2026-12-10', '2026-12-10T14:00:00Z')], '2026-12-10', ANIO_2026)
        .find((a) => a.codigo === 'captura_ultimo_gasto')!.mensaje
    ).toBe('Último gasto registrado: 10/12 (hoy).');
    expect(
      advertenciaCapturaReciente([gasto('g1', '2025-12-30', '2025-12-30T14:00:00Z')], '2026-01-02', ANIO_2026)
        .find((a) => a.codigo === 'captura_ultimo_gasto')!.mensaje
    ).toBe('Último gasto registrado: 30/12/2025 (hace 3 días).');
  });

  it('sin created_at no inventa fecha', () => {
    const avisos = advertenciaCapturaReciente([gasto('g1', '2026-11-02', null)], '2026-12-20', ANIO_2026);
    expect(avisos.some((a) => a.codigo === 'captura_ultimo_gasto')).toBe(false);
  });
});

// ── Motores ────────────────────────────────────────────────────────────────

const GASTOS = [
  gasto('g1', '2026-11-20', '2026-12-05T02:30:00+00:00'),
  gasto('g2', '2026-03-10', '2026-03-11T15:00:00+00:00'),
  gasto('g3', '2026-11-28', '2026-11-29T15:00:00+00:00', 'Pendiente'),
];

function datos(leido_en?: string): DatosCrudosReportes {
  return {
    anio: 2026,
    negocios: [{ id: 'n1', nombre: 'Aguacate Hass' }],
    ingresos: [],
    gastos: GASTOS,
    ganado: [],
    parametros: [],
    truncado: false,
    leido_en,
  };
}

describe('P&G y Flujo de Caja — el aviso entra sin tocar las cifras', () => {
  it('el P&G lleva los dos avisos y los mismos totales que sin aviso', () => {
    const periodos = construirPeriodos(2026, 'trimestres');
    const con = construirPyG(datos('2026-12-05'), periodos, { vista: 'aguacate', modo: 'trimestres' });
    const sin = construirPyG(datos(undefined), periodos, { vista: 'aguacate', modo: 'trimestres' });

    expect(con.advertencias.map((a) => a.codigo)).toEqual(
      expect.arrayContaining(['captura_ultimo_gasto', 'captura_mes_reciente'])
    );
    expect(con.advertencias.find((a) => a.codigo === 'captura_ultimo_gasto')!.mensaje).toBe(
      'Último gasto registrado: 04/12 (hace 1 día).'
    );
    expect(sin.advertencias.some((a) => a.codigo.startsWith('captura_'))).toBe(false);
    expect(JSON.stringify(con.lineas)).toBe(JSON.stringify(sin.lineas));
    expect(con.totales).toEqual(sin.totales);
  });

  it('el Flujo de Caja lleva los dos avisos y los mismos totales que sin aviso', () => {
    const con = construirFlujoCaja(datos('2026-12-05'), 'global');
    const sin = construirFlujoCaja(datos(undefined), 'global');

    expect(con.advertencias.map((a) => a.codigo)).toEqual(
      expect.arrayContaining(['captura_ultimo_gasto', 'captura_mes_reciente'])
    );
    expect(JSON.stringify(con.lineas)).toBe(JSON.stringify(sin.lineas));
    expect(con.totales).toEqual(sin.totales);
  });

  it('el 2026-12-20 siguen los dos avisos', () => {
    const r = construirFlujoCaja(datos('2026-12-20'), 'global');
    expect(r.advertencias.filter((a) => a.codigo.startsWith('captura_')).map((a) => a.codigo)).toEqual([
      'captura_ultimo_gasto',
      'captura_mes_reciente',
    ]);
  });
});

// ── Paridad con el port de Deno ─────────────────────────────────────────────

describe('paridad frontend ↔ edge del aviso de captura', () => {
  const casos: [string, { desde: string; hasta: string }[]][] = [
    ['2026-12-05', ANIO_2026],
    ['2026-12-20', ANIO_2026],
    ['2026-01-05', [{ desde: '2025-01-01', hasta: '2025-12-31' }]],
    ['2026-12-10', ANIO_2026],
  ];

  for (const [hoy, rangos] of casos) {
    it(`mismos avisos el ${hoy}`, () => {
      const front = advertenciaCapturaReciente(GASTOS, hoy, rangos).map((a) => ({ codigo: a.codigo, mensaje: a.mensaje }));
      const edge = advertenciaCapturaRecienteEdge(GASTOS, hoy, rangos);
      expect(edge).toEqual(front);
    });
  }

  it('los resúmenes de Esco llevan los mismos mensajes que la pantalla', () => {
    const datosEdge: DatosReportes = {
      anio: 2026,
      negocios: [{ id: 'n1', nombre: 'Aguacate Hass' }],
      ingresos: [],
      gastos: GASTOS,
      ganado: [],
      parametros: [],
      hoy: '2026-12-05',
    };
    const front = construirPyG(datos('2026-12-05'), construirPeriodos(2026, 'trimestres'), {
      vista: 'aguacate',
      modo: 'trimestres',
    });
    const edge = construirResumenPyG(datosEdge, construirPeriodosEdge(2026, 'trimestres'), 'aguacate', 'trimestres');
    const mensajesFront = front.advertencias.filter((a) => a.codigo.startsWith('captura_')).map((a) => a.mensaje);
    expect(mensajesFront).toHaveLength(2);
    for (const m of mensajesFront) expect(edge.advertencias).toContain(m);

    const flujoFront = construirFlujoCaja(datos('2026-12-05'), 'aguacate');
    const flujoEdge = construirResumenFlujoCaja(datosEdge, 'aguacate');
    for (const m of flujoFront.advertencias.filter((a) => a.codigo.startsWith('captura_')).map((a) => a.mensaje)) {
      expect(flujoEdge.advertencias).toContain(m);
    }
  });

  it('sin hoy, Esco no emite el aviso (las cifras no cambian)', () => {
    const datosEdge: DatosReportes = {
      anio: 2026,
      negocios: [{ id: 'n1', nombre: 'Aguacate Hass' }],
      ingresos: [],
      gastos: GASTOS,
      ganado: [],
      parametros: [],
    };
    const con = construirResumenPyG({ ...datosEdge, hoy: '2026-12-05' }, construirPeriodosEdge(2026, 'trimestres'), 'aguacate', 'trimestres');
    const sin = construirResumenPyG(datosEdge, construirPeriodosEdge(2026, 'trimestres'), 'aguacate', 'trimestres');
    expect(sin.advertencias.some((m) => m.startsWith('Último gasto'))).toBe(false);
    expect(con.totales).toEqual(sin.totales);
  });
});
