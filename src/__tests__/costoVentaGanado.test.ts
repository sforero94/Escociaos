import { describe, it, expect } from 'vitest';
import {
  costearVentasGanado,
  costoCompraAnimalEnRango,
  fincaCanonica,
  inventarioPorFincaAFecha,
  leerInventarioInicial,
  promedioPonderadoCompras,
  valorInventarioAFecha,
} from '@/utils/costoVentaGanado';
import type { MovimientoInventarioGanadoCrudo, TransaccionGanadoCruda } from '@/types/reportesFinancieros';

function compra(id: string, fecha: string, cabezas: number, valor: number, finca: string | null = null): TransaccionGanadoCruda {
  return { id, fecha, tipo: 'compra', cantidad_cabezas: cabezas, kilos_pagados: null, valor_total: valor, finca };
}
function venta(id: string, fecha: string, cabezas: number, valor: number, finca: string | null = null): TransaccionGanadoCruda {
  return { id, fecha, tipo: 'venta', cantidad_cabezas: cabezas, kilos_pagados: null, valor_total: valor, finca };
}
function mov(
  id: string,
  fecha: string,
  tipo: MovimientoInventarioGanadoCrudo['tipo'],
  finca: string,
  cabezas: number,
  extra: Partial<MovimientoInventarioGanadoCrudo> = {}
): MovimientoInventarioGanadoCrudo {
  return { id, fecha, tipo, finca, finca_destino: null, cabezas, costo_cabeza: null, ...extra };
}

describe('promedio ponderado de compras', () => {
  it('pondera por cabezas, no por transacción', () => {
    // 10 cabezas a 1M + 90 a 2M → 1.9M, no el promedio simple de 1.5M
    const promedio = promedioPonderadoCompras([
      compra('a', '2026-01-01', 10, 10_000_000),
      compra('b', '2026-02-01', 90, 180_000_000),
    ]);
    expect(promedio).toBe(1_900_000);
  });

  it('devuelve 0 sin compras en vez de dividir por cero', () => {
    expect(promedioPonderadoCompras([venta('v', '2026-01-01', 5, 20_000_000)])).toBe(0);
  });
});

describe('costeo PEPS (primeras en entrar, primeras en salir)', () => {
  it('la venta consume primero el lote más viejo, a su precio real', () => {
    const resultado = costearVentasGanado(
      [
        compra('c1', '2026-01-01', 10, 20_000_000), // 2M/cabeza
        compra('c2', '2026-02-01', 10, 40_000_000), // 4M/cabeza
        venta('v1', '2026-03-01', 5, 25_000_000),
      ],
      null
    );

    expect(resultado.ventas).toHaveLength(1);
    expect(resultado.ventas[0].cogs).toBe(10_000_000); // 5 × 2M del lote viejo, no un promedio
    expect(resultado.cabezasFinales).toBe(15);
    expect(resultado.valorInventarioFinal).toBe(50_000_000); // 5@2M + 10@4M
    expect(resultado.cabezasSinRespaldo).toBe(0);
  });

  it('una venta que agota un lote sigue con el siguiente', () => {
    const resultado = costearVentasGanado(
      [
        compra('c1', '2026-01-01', 10, 20_000_000), // 2M
        venta('v1', '2026-02-01', 4, 12_000_000),
        compra('c2', '2026-03-01', 10, 50_000_000), // 5M
        venta('v2', '2026-04-01', 8, 40_000_000),
      ],
      null
    );
    expect(resultado.ventas[0].cogs).toBe(8_000_000); // 4 × 2M
    expect(resultado.ventas[1].cogs).toBe(6 * 2_000_000 + 2 * 5_000_000); // 6 viejas + 2 nuevas
  });

  it('la compra nunca produce un evento de costo: es inventario, no gasto', () => {
    const resultado = costearVentasGanado([compra('c1', '2026-01-01', 10, 20_000_000)], null);
    expect(resultado.ventas).toHaveLength(0);
    expect(resultado.valorInventarioFinal).toBe(20_000_000);
  });
});

describe('ventas sin inventario que las respalde', () => {
  it('costea el faltante al promedio de compras, nunca a cero', () => {
    // Es el caso real de producción: 571 cabezas compradas, 801 vendidas.
    const resultado = costearVentasGanado(
      [compra('c1', '2026-01-01', 10, 30_000_000), venta('v1', '2026-02-01', 15, 60_000_000)],
      null
    );

    // 10 respaldadas a 3M + 5 faltantes al promedio de compras (3M) = 45M
    expect(resultado.ventas[0].cogs).toBe(45_000_000);
    expect(resultado.cabezasSinRespaldo).toBe(5);
    expect(resultado.cabezasFinales).toBe(0);
  });

  it('advierte que falta el inventario inicial cuando no está cargado', () => {
    const resultado = costearVentasGanado(
      [compra('c1', '2026-01-01', 10, 30_000_000), venta('v1', '2026-02-01', 15, 60_000_000)],
      null
    );
    expect(resultado.advertencias.map((a) => a.codigo)).toContain('ganado_sin_costo_inicial');
    expect(resultado.advertencias[0].valor).toBe(5);
    expect(resultado.advertencias[0].formatoValor).toBe('unidades');
  });

  it('con inventario inicial cargado, el faltante es otro problema y otra advertencia', () => {
    const resultado = costearVentasGanado(
      [venta('v1', '2026-02-01', 15, 60_000_000)],
      { cabezas: 10, costoPorCabeza: 2_000_000 }
    );
    expect(resultado.advertencias.map((a) => a.codigo)).toContain('ganado_venta_sin_inventario');
  });

  it('el inventario inicial elimina el faltante cuando alcanza', () => {
    const conInicial = costearVentasGanado(
      [venta('v1', '2026-02-01', 15, 60_000_000)],
      { cabezas: 20, costoPorCabeza: 2_000_000 }
    );
    expect(conInicial.cabezasSinRespaldo).toBe(0);
    expect(conInicial.ventas[0].cogs).toBe(30_000_000); // 15 × 2M
    expect(conInicial.advertencias).toHaveLength(0);
  });
});

describe('el costeo es path-dependent', () => {
  it('truncar el histórico cambia el costo de venta', () => {
    const serieCompleta = [
      compra('c1', '2025-01-01', 10, 10_000_000), // 1M/cabeza
      compra('c2', '2026-01-01', 10, 30_000_000), // 3M/cabeza
      venta('v1', '2026-06-01', 5, 15_000_000),
    ];

    const completo = costearVentasGanado(serieCompleta, null);
    const truncado = costearVentasGanado(serieCompleta.slice(1), null);

    expect(completo.ventas[0].cogs).toBe(5_000_000); // 5 × 1M del lote de 2025
    expect(truncado.ventas[0].cogs).toBe(15_000_000); // 5 × 3M — distinto
    expect(completo.ventas[0].cogs).not.toBe(truncado.ventas[0].cogs);
  });

  it('el orden es determinista aunque las transacciones lleguen desordenadas', () => {
    const desordenadas = [
      venta('v1', '2026-03-01', 5, 15_000_000),
      compra('c1', '2026-01-01', 10, 20_000_000),
    ];
    const resultado = costearVentasGanado(desordenadas, null);
    expect(resultado.ventas[0].cogs).toBe(10_000_000); // la compra se aplicó primero
    expect(resultado.cabezasSinRespaldo).toBe(0);
  });
});

describe('valorización del inventario a una fecha de corte', () => {
  const transacciones = [
    compra('c1', '2026-01-15', 10, 20_000_000),
    venta('v1', '2026-05-10', 4, 16_000_000),
    compra('c2', '2026-08-01', 6, 18_000_000),
  ];

  it('devuelve el estado tras el último movimiento anterior al corte', () => {
    const resultado = costearVentasGanado(transacciones, null);
    expect(valorInventarioAFecha(resultado, '2026-03-31', null)).toEqual({
      cabezas: 10,
      valor: 20_000_000,
    });
    expect(valorInventarioAFecha(resultado, '2026-06-30', null)).toEqual({
      cabezas: 6,
      valor: 12_000_000,
    });
  });

  it('antes del primer movimiento devuelve el inventario inicial', () => {
    const resultado = costearVentasGanado(transacciones, { cabezas: 3, costoPorCabeza: 1_000_000 });
    expect(valorInventarioAFecha(resultado, '2025-12-31', { cabezas: 3, costoPorCabeza: 1_000_000 })).toEqual({
      cabezas: 3,
      valor: 3_000_000,
    });
  });
});

describe('lectura del inventario inicial desde parámetros', () => {
  it('requiere ambos valores: uno solo se trata como no configurado', () => {
    expect(leerInventarioInicial([{ clave: 'cabezas_inventario_inicial', valor: 100 }])).toBeNull();
    expect(leerInventarioInicial([{ clave: 'costo_cabeza_inventario_inicial', valor: 2_000_000 }])).toBeNull();
  });

  it('lee el par completo', () => {
    expect(
      leerInventarioInicial([
        { clave: 'cabezas_inventario_inicial', valor: 100 },
        { clave: 'costo_cabeza_inventario_inicial', valor: 2_000_000 },
        { clave: 'saldo_inicial_caja', valor: 5_000_000 },
      ])
    ).toEqual({ cabezas: 100, costoPorCabeza: 2_000_000 });
  });

  it('cero cabezas es no configurado, no un inventario vacío', () => {
    expect(
      leerInventarioInicial([
        { clave: 'cabezas_inventario_inicial', valor: 0 },
        { clave: 'costo_cabeza_inventario_inicial', valor: 2_000_000 },
      ])
    ).toBeNull();
  });
});

describe('PEPS por finca (migración 208)', () => {
  const aperturas = [
    mov('a1', '2023-01-01', 'apertura', 'Escocia', 10, { costo_cabeza: 1_000_000 }),
    mov('a2', '2023-01-01', 'apertura', 'Supatá', 5, { costo_cabeza: 2_000_000 }),
  ];

  it('cada finca consume sus propios lotes', () => {
    const r = costearVentasGanado(
      [compra('c1', '2026-01-01', 10, 50_000_000, 'Escocia'), venta('v1', '2026-02-01', 4, 0, 'Supatá')],
      null,
      aperturas
    );
    expect(r.modo).toBe('finca');
    expect(r.ventas[0].cogs).toBe(8_000_000); // 4 × 2M de la apertura de Supatá, no de Escocia
    expect(r.ventas[0].finca).toBe('Supatá');
    expect(r.cabezasSinRespaldo).toBe(0);
  });

  it('agrupa los nombres viejos de la finca (Carrizal → Supatá)', () => {
    const r = costearVentasGanado([venta('v1', '2026-02-01', 5, 0, 'Carrizal y Andalucia')], null, aperturas);
    expect(r.ventas[0].finca).toBe('Supatá');
    expect(r.ventas[0].cogs).toBe(10_000_000);
  });

  it('si la finca no tiene lotes, costea al promedio de compras aunque otra finca tenga', () => {
    const r = costearVentasGanado(
      [compra('c1', '2026-01-01', 10, 30_000_000, 'Escocia'), venta('v1', '2026-02-01', 2, 0, 'santimp')],
      null,
      aperturas
    );
    expect(r.cabezasSinRespaldo).toBe(2);
    expect(r.ventas[0].cogs).toBe(6_000_000); // 2 × promedio de compras (3M)
    expect(r.advertencias.map((a) => a.codigo)).toContain('ganado_venta_sin_inventario');
  });

  it('un traslado pasa los lotes con su costo original', () => {
    const r = costearVentasGanado(
      [venta('v1', '2026-03-01', 3, 0, 'Supatá')],
      null,
      [...aperturas, mov('t1', '2026-02-01', 'traslado', 'Escocia', 3, { finca_destino: 'Supatá' })]
    );
    // Supatá tiene 5@2M (apertura, fecha 0000) y 3@1M que llegaron de Escocia
    // con la fecha de su lote de origen (también apertura): el orden PEPS
    // mantiene la apertura de Supatá primero porque entró antes en la cola.
    expect(r.ventas[0].cogs).toBe(6_000_000);
    const porFinca = inventarioPorFincaAFecha(r, '2026-12-31');
    expect(porFinca.find((f) => f.finca === 'Escocia')!.cabezas).toBe(7);
    expect(porFinca.find((f) => f.finca === 'Supatá')!.cabezas).toBe(5);
    expect(r.cabezasFinales).toBe(12); // un traslado no cambia el total
  });

  it('la muerte carga su costo al costo de compra del animal; el sobrante lo devuelve', () => {
    const r = costearVentasGanado([], null, [
      ...aperturas,
      mov('m1', '2026-05-01', 'muerte', 'Escocia', 2),
      mov('s1', '2026-06-01', 'sobrante', 'Supatá', 1),
    ]);
    expect(r.ajustes).toHaveLength(2);
    expect(r.ajustes[0]).toMatchObject({ tipo: 'muerte', finca: 'Escocia', costo: 2_000_000 });
    expect(r.ajustes[1]).toMatchObject({ tipo: 'sobrante', finca: 'Supatá', costo: -2_000_000 });
    expect(costoCompraAnimalEnRango(r, '2026-01-01', '2026-12-31')).toBe(0);
    expect(costoCompraAnimalEnRango(r, '2026-05-01', '2026-05-31')).toBe(2_000_000);
    expect(r.cabezasFinales).toBe(14);
  });

  it('el inventario inicial global solo aplica si no hay aperturas por finca', () => {
    const global = costearVentasGanado([venta('v1', '2026-02-01', 4, 0, 'Supatá')], { cabezas: 10, costoPorCabeza: 9_000_000 });
    expect(global.modo).toBe('global');
    expect(global.ventas[0].cogs).toBe(36_000_000);

    const porFinca = costearVentasGanado(
      [venta('v1', '2026-02-01', 4, 0, 'Supatá')],
      { cabezas: 10, costoPorCabeza: 9_000_000 },
      aperturas
    );
    expect(porFinca.modo).toBe('finca');
    expect(porFinca.ventas[0].cogs).toBe(8_000_000);
  });

  it('antes del primer evento, el valor al corte es la apertura', () => {
    const r = costearVentasGanado([venta('v1', '2026-02-01', 1, 0, 'Escocia')], null, aperturas);
    expect(valorInventarioAFecha(r, '2025-01-01')).toEqual({ cabezas: 15, valor: 20_000_000 });
  });
});

describe('fincaCanonica', () => {
  it('une los nombres viejos a la finca de hoy, sin importar tildes ni mayúsculas', () => {
    expect(fincaCanonica('Carrizal')).toBe('Supatá');
    expect(fincaCanonica('  carrizal   y Andalucía ')).toBe('Supatá');
    expect(fincaCanonica('SUPATA')).toBe('Supatá');
    expect(fincaCanonica('aumento emilio')).toBe('Escocia');
    expect(fincaCanonica('Mochuelos')).toBe('Escocia');
    expect(fincaCanonica('santimp')).toBe('santimp');
  });

  it('conserva un nombre desconocido y nombra la finca vacía', () => {
    expect(fincaCanonica(' La  Nueva ')).toBe('La Nueva');
    expect(fincaCanonica(null)).toBe('Sin finca');
    expect(fincaCanonica('  ')).toBe('Sin finca');
  });
});
