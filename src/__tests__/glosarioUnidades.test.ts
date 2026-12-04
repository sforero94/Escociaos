import { describe, it, expect } from 'vitest';
import { construirPeriodos } from '@/utils/periodosReporte';
import { construirUnidades } from '@/utils/calculosUnidades';
import { GLOSARIO_UNIDADES, nombresGlosario } from '@/utils/glosarioUnidades';
import type { DatosCrudosReportes } from '@/types/reportesFinancieros';

const DATOS: DatosCrudosReportes = {
  anio: 2026,
  negocios: [
    { id: 'a', nombre: 'Aguacate Hass' },
    { id: 'g', nombre: 'Ganado' },
    { id: 'h', nombre: 'Hato Lechero' },
  ],
  ingresos: [],
  gastos: [],
  ganado: [],
  parametros: [],
  truncado: false,
};

describe('CA-09 · glosario de unidades', () => {
  it('toda etiqueta de la vista Unidades tiene su entrada en el glosario', () => {
    const nombres = nombresGlosario();
    for (const vista of ['aguacate', 'ganado', 'hato'] as const) {
      const r = construirUnidades(DATOS, construirPeriodos(2026, 'trimestres'), { vista, modo: 'trimestres' });
      for (const f of r.secciones.flatMap((s) => s.filas)) {
        expect(nombres.has(f.etiqueta), `«${f.etiqueta}» (${vista}) no está en el glosario`).toBe(true);
      }
    }
  });

  it('dentro de cada negocio no hay dos entradas con el mismo nombre', () => {
    for (const g of GLOSARIO_UNIDADES) {
      const nombres = g.terminos.map((t) => t.nombre);
      expect(new Set(nombres).size, g.titulo).toBe(nombres.length);
    }
  });

  it('mantiene los nombres exactos del §6 del PRD', () => {
    const nombres = nombresGlosario();
    for (const n of [
      'Costo por kilo vendido',
      'Costo por kilo cosechado (por lote)',
      'Precio promedio por kilo',
      'Costo por litro',
      'Margen por cabeza vendida',
      'Costo promedio por cabeza en inventario',
      'Kilo pagado',
      'Flujo acumulado del periodo',
    ]) {
      expect(nombres.has(n), n).toBe(true);
    }
  });

  it('no usa la palabra «auditable» (decisión 13.1)', () => {
    const texto = JSON.stringify(GLOSARIO_UNIDADES).toLowerCase();
    expect(texto).not.toContain('auditable');
  });
});
