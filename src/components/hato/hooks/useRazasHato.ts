// ARCHIVO: components/hato/hooks/useRazasHato.ts
// DESCRIPCIÓN: Lee `hato_config.razas` (la lista que Gerencia edita en
// Configuración → Hato) para el desplegable "Raza" de la ficha. Solo I/O --
// las opciones se arman en `utils/hato/razasHato.ts`.
//
// Se lee en vivo cada vez que se abre el diálogo, nunca como constante de
// código: si Gerencia agrega una raza, aparece en la siguiente apertura.
// RLS de `hato_config` (058): SELECT para authenticated, así que
// Administrador también la puede leer.

import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '@/utils/supabase/client';

export function useRazasHato(activo: boolean) {
  // `src/types/database.ts` (generado) no incluye las tablas hato_* -- mismo
  // workaround que el resto del módulo.
  const supabase = getSupabase() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

  const [razas, setRazas] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('hato_config')
        .select('valor')
        .eq('clave', 'razas')
        .maybeSingle();
      if (fetchError) throw fetchError;
      const valor = data?.valor;
      if (!Array.isArray(valor) || valor.some((r) => typeof r !== 'string')) {
        throw new Error('hato_config.razas no está configurada o no es una lista de textos');
      }
      setRazas(valor as string[]);
    } catch (err) {
      setRazas([]);
      setError(err instanceof Error ? err.message : 'No se pudieron cargar las razas del hato');
    } finally {
      setLoading(false);
    }
  }, [supabase]);

  useEffect(() => {
    if (activo) cargar();
  }, [activo, cargar]);

  return { razas, loading, error };
}
