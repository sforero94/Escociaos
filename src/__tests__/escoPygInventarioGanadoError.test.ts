/**
 * ESCO-196 — Esco (get_pyg_flujo_caja) no debe tragarse un error transitorio
 * al leer fin_inventario_ganado_movimientos (migración 208).
 *
 * Antes, chat.tsx envolvía la lectura en `.catch(() => [])`: cualquier 5xx o
 * fallo de red costeaba el ganado sin las aperturas por finca, emitía la
 * advertencia falsa «no hay inventario inicial» y daba un costo de compra del
 * animal distinto al de /finanzas/reportes. El frontend
 * (useReportesFinancierosData.ts) solo acepta el vacío cuando la tabla no
 * existe. Esta prueba fija ese mismo contrato del lado de Esco.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  esErrorTablaInexistente,
  leerMovimientosInventarioGanado,
} from '../supabase/functions/server/reportes-financieros';

describe('leerMovimientosInventarioGanado (ESCO-196)', () => {
  it('devuelve las filas cuando la consulta responde', async () => {
    const filas = [{ id: 'a', tipo: 'apertura' }];
    await expect(leerMovimientosInventarioGanado(async () => filas)).resolves.toBe(filas);
  });

  it('cae al vacío solo cuando la tabla no existe (PostgREST 404)', async () => {
    await expect(
      leerMovimientosInventarioGanado(async () => {
        throw new Error('source_error:404');
      })
    ).resolves.toEqual([]);
  });

  it('propaga un 500: nunca costea sin aperturas en silencio', async () => {
    await expect(
      leerMovimientosInventarioGanado(async () => {
        throw new Error('source_error:500');
      })
    ).rejects.toThrow('source_error:500');
  });

  it('propaga un fallo de red', async () => {
    await expect(
      leerMovimientosInventarioGanado(async () => {
        throw new TypeError('fetch failed');
      })
    ).rejects.toThrow('fetch failed');
  });

  it('reconoce los códigos de tabla inexistente del frontend', () => {
    expect(esErrorTablaInexistente({ code: 'PGRST205' })).toBe(true);
    expect(esErrorTablaInexistente({ code: '42P01' })).toBe(true);
    expect(esErrorTablaInexistente(new Error('source_error:404'))).toBe(true);
    expect(esErrorTablaInexistente(new Error('source_error:503'))).toBe(false);
    expect(esErrorTablaInexistente(new Error('source_error:4040'))).toBe(false);
    expect(esErrorTablaInexistente(null)).toBe(false);
  });
});

describe('chat.tsx no traga errores de fin_inventario_ganado_movimientos', () => {
  const arboles = [
    'src/supabase/functions/server/chat.tsx',
    'supabase/functions/make-server-1ccce916/chat.tsx',
  ];
  for (const ruta of arboles) {
    it(ruta, () => {
      const fuente = readFileSync(resolve(process.cwd(), ruta), 'utf8');
      const i = fuente.indexOf("'fin_inventario_ganado_movimientos'");
      expect(i).toBeGreaterThan(-1);
      const tramo = fuente.slice(Math.max(0, i - 300), i + 300);
      expect(tramo).toContain('leerMovimientosInventarioGanado');
      expect(tramo).not.toMatch(/\.catch\(\s*\(\s*\)\s*=>/);
    });
  }
});
