// El aviso automático de cobertura: dice desde cuándo hay datos y los huecos conocidos, sin costar una pregunta.
import { describe, expect, it, vi } from 'vitest';
import { CATALOGO_CONSULTA, convertirSqlSeguro } from '../utils/escoSql/consultaSegura.ts';
import { columnaFecha, textoCobertura } from '../utils/escoSql/cobertura.ts';

const rango = async () => [{ desde: '2026-04-02', hasta: '2026-12-19' }];

describe('aviso de cobertura de Esco SQL', () => {
  it('la pregunta que falló: comprar ganado desde movimientos avisa el rango y el hueco', async () => {
    const t = await textoCobertura("SELECT SUM(cabezas) FROM v_esco_ganado_movimientos WHERE tipo = 'compra'", new Set(), rango);
    expect(t).toContain('hay datos del 2026-04-02 al 2026-12-19');
    expect(t).toContain('usa v_esco_ganado_transacciones');
  });

  it('avisa cada vista una sola vez por pregunta', async () => {
    const ya = new Set<string>();
    const leer = vi.fn(rango);
    await textoCobertura('SELECT valor FROM v_esco_gastos', ya, leer);
    expect(await textoCobertura('SELECT nombre FROM v_esco_gastos', ya, leer)).toBe('');
    expect(leer).toHaveBeenCalledTimes(1);
    expect(await textoCobertura('SELECT registrado_por FROM v_esco_gastos', ya, leer)).toContain('desde abril de 2026');
  });

  it('un nombre de vista dentro de un texto no cuenta, y una vista vacía o un fallo no producen aviso', async () => {
    expect(await textoCobertura("SELECT 'v_esco_gastos' AS x FROM v_esco_lotes", new Set(), rango)).toBe('');
    expect(await textoCobertura('SELECT valor FROM v_esco_gastos', new Set(), async () => [{ desde: null, hasta: null }])).toBe('');
    expect(await textoCobertura('SELECT valor FROM v_esco_gastos', new Set(), async () => { throw new Error('tiempo'); })).toBe('');
  });

  it('una cancelación sí se propaga', async () => {
    await expect(textoCobertura('SELECT valor FROM v_esco_gastos', new Set(), async () => { throw new DOMException('x', 'AbortError'); })).rejects.toThrow();
  });

  it('la lectura del rango pasa el validador en todas las vistas con fecha', () => {
    for (const v of CATALOGO_CONSULTA.views) {
      const f = columnaFecha(v.name);
      if (!f) continue;
      expect(v.columns.map((c) => c.name), v.name).toContain(f);
      expect(() => convertirSqlSeguro(`SELECT MIN(${f}) AS desde, MAX(${f}) AS hasta FROM ${v.name}`)).not.toThrow();
    }
  });
});
