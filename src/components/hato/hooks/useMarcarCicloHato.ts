// ARCHIVO: components/hato/hooks/useMarcarCicloHato.ts
// DESCRIPCIÓN: T4a (S3, docs/plan_hato_ciclo_manual_override.md §3.4) --
// I/O de `MarcarCicloDialog`. Dos responsabilidades:
//   1. Cargar la `EstadoActualHatoRow` + `HatoConfig` de UN animal -- lo que
//      `validarMarcaCiclo`/`proyectarEstadoTrasMarca` (hatoCicloManual.ts)
//      necesitan para construir el "Estado actual → quedará" y las
//      advertencias ANTES de guardar. Fetch propio, independiente de
//      `useHatoAnimal`/`useHatoAnimales` (mismo criterio que
//      `useVentaAnimalesHato.ts`: cada hook trae solo lo que necesita).
//   2. Escribir la marca: UN solo `.insert([...])` de 1-2 eventos (§3.3,
//      atomicidad) con `created_by` explícito -- `hato_eventos` NO tiene
//      trigger de atribución (ninguna de 040/050/063/074 lo cubre).
//
// `getSupabase() as any`: `src/types/database.ts` (generado) no incluye
// las tablas hato_* -- mismo workaround que el resto del módulo.

import { useState, useCallback, useEffect } from 'react';
import { getSupabase } from '@/utils/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { construirHatoConfigDesdeFilas, type FilaHatoConfig } from '@/utils/hatoConfigDesdeTabla';
import type { EstadoActualHatoRow, HatoConfig } from '@/utils/calculosHato';
import { construirEventosMarcaCiclo, type InputMarcaCiclo } from '@/utils/hatoCicloManual';
import {
  CHAPETA_PROVISIONAL_DESDE,
  CLAVE_ETAPA_PREVIA,
  crearFichaCriaConReintento,
  debeCrearFichaCria,
  elegirToroDelServicio,
  partoPromueveAVaca,
  type FilaChapeta,
  type ServicioMadre,
} from '@/utils/hato/criaAutomatica';
import type { EstadoActualHatoViewRow, HatoAnimalRow } from '@/types/hato';

function filaDesdeVista(animal: HatoAnimalRow, vista: EstadoActualHatoViewRow | null): EstadoActualHatoRow {
  if (!vista) {
    return {
      etapa: animal.etapa,
      raza: animal.raza,
      estado: animal.estado,
      num_partos: 0,
      ultimo_chequeo_fecha: null,
      ultimo_servicio_fecha: null,
      ultimo_parto_fecha: null,
      ultimo_secado_real_fecha: null,
      ultima_confirmacion_prenez_fecha: null,
      ultimo_evento_fecha: null,
      ultima_confirmacion_prenez_metodo: null,
      ultimo_aborto_fecha: null,
      ultimo_estado_chequeo: null,
    };
  }
  return {
    etapa: vista.etapa,
    raza: vista.raza,
    estado: vista.estado,
    num_partos: vista.num_partos,
    ultimo_chequeo_fecha: vista.ultimo_chequeo_fecha,
    ultimo_servicio_fecha: vista.ultimo_servicio_fecha,
    ultimo_parto_fecha: vista.ultimo_parto_fecha,
    ultimo_secado_real_fecha: vista.ultimo_secado_real_fecha,
    ultima_confirmacion_prenez_fecha: vista.ultima_confirmacion_prenez_fecha,
    ultimo_evento_fecha: vista.ultimo_evento_fecha,
    ultima_confirmacion_prenez_metodo: vista.ultima_confirmacion_prenez_metodo,
    ultimo_aborto_fecha: vista.ultimo_aborto_fecha,
    ultimo_estado_chequeo: vista.ultimo_estado_chequeo,
  };
}

export interface ResultadoMarcarCiclo {
  ok: boolean;
  error?: string;
  /** ESCO-135: ficha de la ternera retenida creada junto con el parto. */
  criaCreada?: { id: string; numero: number };
  /** ESCO-135: el parto se guardó pero la ficha de la ternera NO. */
  avisoCria?: string;
  /** ESCO-204: la novilla pasó a vaca con este parto. */
  pasoAVaca?: boolean;
  /** ESCO-204: el parto se guardó pero la etapa sigue en novilla. */
  avisoEtapa?: string;
}

/**
 * Crea la ficha de la ternera retenida (ESCO-135): lee la finca de la madre
 * y sus servicios (para el toro padre, solo si no hay que adivinarlo), y
 * delega chapeta + reintento ante 23505 en `crearFichaCriaConReintento`.
 */
async function crearFichaTernera(
  supabase: any, // eslint-disable-line @typescript-eslint/no-explicit-any
  madreId: string,
  input: InputMarcaCiclo,
  createdBy: string | null,
): Promise<{ id: string; numero: number }> {
  const [madreRes, serviciosRes] = await Promise.all([
    supabase.from('hato_animales').select('finca_id').eq('id', madreId).maybeSingle(),
    supabase
      .from('hato_eventos')
      .select('fecha, toro_id')
      .eq('animal_id', madreId)
      .eq('tipo', 'servicio')
      .lt('fecha', input.fecha),
  ]);
  if (madreRes.error) throw new Error(`No se pudo leer la madre: ${madreRes.error.message}`);
  if (serviciosRes.error) throw new Error(`No se pudieron leer los servicios: ${serviciosRes.error.message}`);

  return crearFichaCriaConReintento(
    {
      leerChapetasActivas: async () => {
        const { data, error } = await supabase
          .from('hato_animales')
          .select('numero, estado')
          .eq('estado', 'activa')
          .lt('numero', CHAPETA_PROVISIONAL_DESDE);
        if (error) throw new Error(`No se pudieron leer las chapetas: ${error.message}`);
        return (data ?? []) as FilaChapeta[];
      },
      insertar: async (fila) => {
        const { data, error } = await supabase.from('hato_animales').insert(fila).select('id').single();
        if (error) return { error: { code: error.code, message: error.message } };
        return { id: data.id as string };
      },
    },
    {
      madreId,
      fincaId: (madreRes.data?.finca_id as string | null | undefined) ?? null,
      fechaParto: input.fecha,
      fechaPartoConfianza: input.fechaConfianza,
      padreToroId: elegirToroDelServicio((serviciosRes.data ?? []) as ServicioMadre[], input.fecha),
      createdBy,
      fuente: 'web',
    },
  );
}

export function useMarcarCicloHato(animalId: string | undefined) {
  const { user } = useAuth();
  const [fila, setFila] = useState<EstadoActualHatoRow | null>(null);
  const [config, setConfig] = useState<HatoConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    if (!animalId) {
      setFila(null);
      setConfig(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabase() as any; // eslint-disable-line @typescript-eslint/no-explicit-any
      const [
        { data: animal, error: animalError },
        { data: vista, error: vistaError },
        { data: configRows, error: configError },
      ] = await Promise.all([
        supabase.from('hato_animales').select('*').eq('id', animalId).maybeSingle(),
        supabase.from('v_hato_estado_actual').select('*').eq('animal_id', animalId).maybeSingle(),
        supabase.from('hato_config').select('clave, valor'),
      ]);
      if (animalError) throw animalError;
      if (vistaError) throw vistaError;
      if (configError) throw configError;
      if (!animal) throw new Error('No se encontró el animal solicitado.');

      setFila(filaDesdeVista(animal as HatoAnimalRow, (vista ?? null) as EstadoActualHatoViewRow | null));
      setConfig(construirHatoConfigDesdeFilas((configRows ?? []) as FilaHatoConfig[]));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error desconocido cargando el estado del animal');
    } finally {
      setLoading(false);
    }
  }, [animalId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const marcarCiclo = useCallback(
    async (input: InputMarcaCiclo): Promise<ResultadoMarcarCiclo> => {
      if (!animalId) return { ok: false, error: 'Falta el animal' };
      setGuardando(true);
      try {
        const supabase = getSupabase() as any; // eslint-disable-line @typescript-eslint/no-explicit-any

        // ESCO-135 -- ficha de la ternera retenida, ANTES del parto, para que
        // el parto nazca con `cria_id` en el mismo INSERT (sin un UPDATE
        // posterior que la traza de la 084 registraría como corrección). Si
        // la ficha falla, el parto se guarda igual y el fallo se devuelve en
        // `avisoCria` -- nunca en silencio.
        let cria: { id: string; numero: number } | null = null;
        let avisoCria: string | undefined;
        if (input.marca === 'parida' && debeCrearFichaCria(input.criaDestino)) {
          try {
            cria = await crearFichaTernera(supabase, animalId, input, user?.id ?? null);
          } catch (errCria) {
            avisoCria = errCria instanceof Error ? errCria.message : 'Error desconocido creando la ficha de la ternera';
          }
        }

        // ESCO-204 -- la novilla que pare pasa a vaca con este registro.
        const pasaAVaca = input.marca === 'parida' && partoPromueveAVaca(fila?.etapa);

        const eventos = construirEventosMarcaCiclo(input).map((evento) => ({
          ...evento,
          ...(evento.tipo === 'parto' && pasaAVaca
            ? { datos: { ...evento.datos, [CLAVE_ETAPA_PREVIA]: 'novilla' } }
            : {}),
          ...(evento.tipo === 'parto' && cria ? { cria_id: cria.id } : {}),
          animal_id: animalId,
          created_by: user?.id ?? null,
        }));
        // Un solo INSERT con N filas -- una sentencia, una transacción
        // (§3.3: nunca dos llamadas sueltas para esto).
        const { error: insertError } = await supabase.from('hato_eventos').insert(eventos);
        if (insertError) {
          if (cria) {
            // El parto no entró: la ficha recién creada quedaría huérfana.
            const { error: borrarError } = await supabase.from('hato_animales').delete().eq('id', cria.id);
            if (borrarError) {
              throw new Error(
                `No se pudo guardar el parto, y la ficha de la ternera #${cria.numero} quedó creada sin parto. Bórrala desde su hoja de vida. (${insertError.message})`,
              );
            }
          }
          throw insertError;
        }

        // Después del parto, y su fallo no lo tumba: se devuelve como aviso.
        let avisoEtapa: string | undefined;
        if (pasaAVaca) {
          const { error: etapaError } = await supabase
            .from('hato_animales')
            .update({ etapa: 'vaca' })
            .eq('id', animalId)
            .eq('etapa', 'novilla');
          if (etapaError) avisoEtapa = etapaError.message;
        }
        return {
          ok: true,
          criaCreada: cria ?? undefined,
          avisoCria,
          pasoAVaca: pasaAVaca && !avisoEtapa,
          avisoEtapa,
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Error desconocido registrando la marca del ciclo',
        };
      } finally {
        setGuardando(false);
      }
    },
    [animalId, fila?.etapa, user],
  );

  return { fila, config, loading, error, marcarCiclo, guardando, reload: cargar };
}
