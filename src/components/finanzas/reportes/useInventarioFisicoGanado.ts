import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/utils/supabase/client';
import { fetchAll } from '@/utils/supabase/fetchAll';
import type { FincaNombre, GanMovimientoConciliable, PotreroFinca } from '@/utils/conciliacionGanado';

export interface InventarioFisicoGanado {
  movimientos: GanMovimientoConciliable[];
  potreros: PotreroFinca[];
  fincas: FincaNombre[];
}

/**
 * Lee el conteo físico del módulo Ganado (gan_movimientos confirmados, con su
 * potrero y finca) para la conciliación mensual. Solo lectura: las tablas gan_*
 * tienen SELECT para todo usuario autenticado.
 */
export function useInventarioFisicoGanado() {
  const [datos, setDatos] = useState<InventarioFisicoGanado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const recargar = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelado = false;
    const supabase = getSupabase();

    async function cargar() {
      setError(null);
      try {
        const [movRes, potrerosRes, fincasRes] = await Promise.all([
          fetchAll<GanMovimientoConciliable>((desde, hasta) =>
            (supabase.from('gan_movimientos') as any)
              .select(
                'id, tipo, estado, fecha, novillos_delta, toros_delta, potrero_origen_id, potrero_destino_id, grupo_id, transaccion_ganado_id, notas'
              )
              .eq('estado', 'confirmado')
              .order('id')
              .range(desde, hasta)
          ),
          (supabase.from('gan_potreros') as any).select('id, finca_id'),
          (supabase.from('gan_fincas') as any).select('id, nombre'),
        ]);
        if (cancelado) return;
        const err = potrerosRes.error ?? fincasRes.error;
        if (err) throw new Error(err.message);
        setDatos({
          movimientos: movRes.filas.map((m) => ({
            ...m,
            novillos_delta: Number(m.novillos_delta) || 0,
            toros_delta: Number(m.toros_delta) || 0,
          })),
          potreros: (potrerosRes.data ?? []) as PotreroFinca[],
          fincas: (fincasRes.data ?? []) as FincaNombre[],
        });
      } catch (e) {
        if (!cancelado) setError(e instanceof Error ? e.message : 'No se pudo leer el conteo físico de Ganado.');
      }
    }

    cargar();
    return () => {
      cancelado = true;
    };
  }, [nonce]);

  return { datos, error, recargar };
}
