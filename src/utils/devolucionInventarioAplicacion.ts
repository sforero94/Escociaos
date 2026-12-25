import type { Json } from '@/types/database';
import { formatNumber } from '@/utils/formatPuro';

export interface SalidaAplicacion {
  producto_id: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  created_at: string;
}

export interface AjusteProducto {
  producto_id: string;
  created_at: string;
}

export interface ProductoDevolucion {
  producto_id: string;
  nombre: string;
  unidad: string;
  cantidad: number;
}

/**
 * Anticipa lo que hará `fn_eliminar_aplicacion` (migración 222). La base decide; esto solo
 * permite mostrarlo antes de confirmar. Misma regla: una salida con un «Ajuste» posterior del
 * mismo producto no se devuelve, porque ese saldo ya viene de un conteo físico.
 *
 * Las fechas se comparan como texto a propósito: `Date` pierde los microsegundos de Postgres y
 * las dos listas llegan de PostgREST con el mismo formato y zona.
 */
export function anticiparDevolucion(salidas: SalidaAplicacion[], ajustes: AjusteProducto[]) {
  const vuelven = new Map<string, ProductoDevolucion>();
  const revisar = new Map<string, ProductoDevolucion>();
  for (const { producto_id, nombre, unidad, cantidad, created_at } of salidas) {
    const ajustadoDespues = ajustes.some((a) => a.producto_id === producto_id && a.created_at > created_at);
    const destino = ajustadoDespues ? revisar : vuelven;
    const previo = destino.get(producto_id)?.cantidad ?? 0;
    destino.set(producto_id, { producto_id, nombre, unidad, cantidad: previo + cantidad });
  }
  const ordenar = (m: Map<string, ProductoDevolucion>) =>
    [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  return { vuelven: ordenar(vuelven), revisar: ordenar(revisar) };
}

/** Sin decimales si es entero; hasta 3 si los tiene: 0,004 no puede verse como 0. */
export function formatearCantidadConUnidad(cantidad: number, unidad: string): string {
  const decimales = [0, 1, 2].find((d) => Math.abs(Number(cantidad.toFixed(d)) - cantidad) < 1e-9) ?? 3;
  return `${formatNumber(cantidad, decimales)} ${unidad.toLowerCase()}`;
}

function nombres(valor: Json | undefined): string[] {
  if (!Array.isArray(valor)) return [];
  const encontrados = valor.flatMap((v) =>
    v && typeof v === 'object' && !Array.isArray(v) && typeof v.nombre === 'string' ? [v.nombre] : []);
  return [...new Set(encontrados)];
}

/** Lee lo que la base dice que hizo. Es lo que se le informa a la persona, no lo anticipado. */
export function leerResultadoEliminacion(resultado: Json) {
  if (!resultado || typeof resultado !== 'object' || Array.isArray(resultado) ||
      typeof resultado.aplicacion_id !== 'string') {
    throw new Error('No se pudo leer la confirmación. Recarga la lista para ver si la aplicación se eliminó.');
  }
  return {
    aplicacionId: resultado.aplicacion_id,
    devueltos: nombres(resultado.devueltos),
    revisar: nombres(resultado.revisar_a_mano),
  };
}
