import { readFileSync } from 'fs';
import { join } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  anticiparDevolucion, formatearCantidadConUnidad, leerResultadoEliminacion,
} from '@/utils/devolucionInventarioAplicacion';
import {
  guardarOperacionInventario, leerIntentoInventario, reintentarOperacionInventario,
} from '@/utils/guardadoInventario';

const salida = (producto_id: string, cantidad: number, created_at = '2026-01-10T10:00:00.5+00:00') => ({
  producto_id, nombre: `Producto ${producto_id}`, unidad: 'Litros', cantidad, created_at,
});

describe('anticiparDevolucion', () => {
  it('devuelve la salida sin ajuste y la que tiene un ajuste anterior', () => {
    const r = anticiparDevolucion(
      [salida('a', 2), salida('b', 3)],
      [{ producto_id: 'b', created_at: '2026-01-09T10:00:00+00:00' }],
    );
    expect(r.vuelven.map((p) => [p.producto_id, p.cantidad])).toEqual([['a', 2], ['b', 3]]);
    expect(r.revisar).toEqual([]);
  });

  it('un ajuste posterior del mismo producto lo manda a revisar, aun por microsegundos', () => {
    const r = anticiparDevolucion(
      [salida('a', 2, '2026-01-10T10:00:00.123456+00:00'), salida('b', 3)],
      [{ producto_id: 'a', created_at: '2026-01-10T10:00:00.123457+00:00' }],
    );
    expect(r.revisar.map((p) => p.producto_id)).toEqual(['a']);
    expect(r.vuelven.map((p) => p.producto_id)).toEqual(['b']);
  });

  it('suma las salidas del mismo producto y separa las de antes y después del ajuste', () => {
    const r = anticiparDevolucion(
      [salida('a', 1, '2026-01-01T00:00:00+00:00'), salida('a', 2, '2026-01-03T00:00:00+00:00'), salida('a', 4, '2026-01-04T00:00:00+00:00')],
      [{ producto_id: 'a', created_at: '2026-01-02T00:00:00+00:00' }],
    );
    expect(r.revisar[0].cantidad).toBe(1);
    expect(r.vuelven[0].cantidad).toBe(6);
  });
});

describe('formato y confirmación', () => {
  it('no esconde cantidades pequeñas ni agrega decimales de más', () => {
    expect(formatearCantidadConUnidad(0.04, 'Litros')).toBe('0,04 litros');
    expect(formatearCantidadConUnidad(0.004, 'Litros')).toBe('0,004 litros');
    expect(formatearCantidadConUnidad(4694, 'Kilos')).toBe('4.694 kilos');
    expect(formatearCantidadConUnidad(0.1 + 0.2, 'Kilos')).toBe('0,3 kilos');
  });

  it('informa lo que devolvió la base y rechaza una respuesta ilegible', () => {
    expect(leerResultadoEliminacion({
      aplicacion_id: 'x', devueltos: [{ nombre: 'A' }, { nombre: 'A' }], revisar_a_mano: [{ nombre: 'B' }],
    })).toEqual({ aplicacionId: 'x', devueltos: ['A'], revisar: ['B'] });
    expect(() => leerResultadoEliminacion(null)).toThrow('No se pudo leer');
  });
});

describe('envío a fn_eliminar_aplicacion', () => {
  beforeEach(() => {
    const valores = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => valores.get(k) ?? null,
      setItem: (k: string, v: string) => valores.set(k, v),
      removeItem: (k: string) => valores.delete(k),
    });
  });

  it('usa su propio RPC y un reintento conserva la misma solicitud', async () => {
    const rpc = vi.fn()
      .mockRejectedValueOnce(new TypeError('desconectado'))
      .mockResolvedValueOnce({ data: { aplicacion_id: 'app-1' }, error: null });
    await expect(guardarOperacionInventario({ rpc }, 'u', 'eliminar_aplicacion', { aplicacion_id: 'app-1' })).rejects.toThrow();
    await reintentarOperacionInventario({ rpc }, 'u', 'eliminar_aplicacion');
    expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
    expect(rpc.mock.calls[0]).toEqual(['fn_eliminar_aplicacion', { p_solicitud_id: expect.any(String), p_aplicacion_id: 'app-1' }]);
    expect(leerIntentoInventario('u', 'eliminar_aplicacion')).toBeNull();
  });

  it('una aplicación que ya no existe libera el intento', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: 'P0002', message: 'La aplicación ya no existe.' } });
    await expect(guardarOperacionInventario({ rpc }, 'u', 'eliminar_aplicacion', { aplicacion_id: 'app-1' })).rejects.toThrow('ya no existe');
    expect(leerIntentoInventario('u', 'eliminar_aplicacion')).toBeNull();
  });

  it('la lista no vuelve al borrado suelto, que no devolvía el inventario', () => {
    const lista = readFileSync(join(__dirname, '../components/aplicaciones/AplicacionesList.tsx'), 'utf8');
    expect(lista).not.toContain('.delete()');
  });
});
