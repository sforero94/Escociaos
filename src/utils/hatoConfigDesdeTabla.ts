// ARCHIVO: utils/hatoConfigDesdeTabla.ts
// DESCRIPCIÓN: Traduce las filas crudas de `hato_config` (clave/valor jsonb,
// migraciones 058 + 062) al `HatoConfig` tipado que consume el motor puro
// `calculosHato.ts` -- versión FRONTEND, usada por los hooks de
// `src/components/hato/hooks/` (S4). Deliberadamente NO importa desde
// `src/supabase/functions/server/hato-config-desde-tabla.ts`: ese archivo es
// Deno-side (importa `./calculos-hato.ts` con extensión explícita, y no está
// en la lista de módulos espejados por `regenerar-copias-importhato.py`),
// así que hacer que el bundle del cliente lo importe arrastraría la mitad
// del árbol de la edge function al bundle web sin necesidad. La lógica es
// intencionalmente la MISMA (misma regla dura: ninguna clave faltante cae a
// un default inventado) -- ver ese archivo para el razonamiento completo.
//
// Regla dura (CLAUDE.md, "no business constant lives in the engine"): si
// falta una clave o llega mal tipada, esto FALLA explícito listando TODAS
// las claves con problema de una vez -- nunca un fallback silencioso.

import type { HatoConfig } from './calculosHato.ts';

/** Una fila cruda de `hato_config`: `clave text`, `valor jsonb`. */
export interface FilaHatoConfig {
  clave: string;
  valor: unknown;
}

/** Las 10 claves numéricas que `HatoConfig` necesita, sembradas por 058 (9)
 * + 062 (`dias_espera_voluntaria_post_parto`). Espejo de la lista en
 * `hato-config-desde-tabla.ts` (Deno) -- si esa lista cambia, esta debe
 * cambiar en el mismo commit. */
const CLAVES_NUMERICAS: ReadonlyArray<
  Exclude<keyof HatoConfig, 'razas' | 'meses_secado_por_raza' | 'dias_ventana_vacia_por_raza'>
> = [
  'meses_gestacion_default',
  'umbral_partos_reemplazo',
  'ventana_proxima_secar_dias',
  'ventana_proximo_parir_dias',
  'dias_parto_proximo_alerta',
  'dias_servicio_sin_confirmacion',
  'dias_rechequeo_due',
  'dias_espera_voluntaria_post_parto',
];

function leerNumero(valor: unknown, clave: string, errores: string[]): number {
  if (typeof valor !== 'number' || !Number.isFinite(valor)) {
    errores.push(`hato_config.${clave} debería ser numérico, llegó: ${JSON.stringify(valor)}`);
    return 0;
  }
  return valor;
}

function leerRazas(valor: unknown, errores: string[]): string[] {
  if (!Array.isArray(valor) || !valor.every((v) => typeof v === 'string')) {
    errores.push(`hato_config.razas debería ser un arreglo de strings, llegó: ${JSON.stringify(valor)}`);
    return [];
  }
  return valor;
}

function leerMesesSecadoPorRaza(valor: unknown, errores: string[]): Record<string, number> {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    errores.push(`hato_config.meses_secado_por_raza debería ser un objeto, llegó: ${JSON.stringify(valor)}`);
    return { _default: 2 };
  }
  const mapa = valor as Record<string, unknown>;
  if (!('_default' in mapa) || typeof mapa._default !== 'number') {
    errores.push('hato_config.meses_secado_por_raza debe traer la clave "_default" (numérica) -- el motor la usa cuando la raza del animal es desconocida.');
  }
  const resultado: Record<string, number> = {};
  for (const [raza, meses] of Object.entries(mapa)) {
    if (typeof meses !== 'number') {
      errores.push(`hato_config.meses_secado_por_raza.${raza} debería ser numérico, llegó: ${JSON.stringify(meses)}`);
      continue;
    }
    resultado[raza] = meses;
  }
  return resultado;
}

/** `dias_ventana_vacia_por_raza` (migración 217) es OPCIONAL: sin la clave
 * el motor cae a `dias_espera_voluntaria_post_parto`. Si la clave existe,
 * se valida igual de estricto que el resto: objeto, con `_default`, y cada
 * valor un entero de días mayor que 0. */
function leerVentanaVaciaPorRaza(valor: unknown, errores: string[]): Record<string, number> | undefined {
  if (valor === undefined) return undefined;
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) {
    errores.push(`hato_config.dias_ventana_vacia_por_raza debería ser un objeto, llegó: ${JSON.stringify(valor)}`);
    return undefined;
  }
  const mapa = valor as Record<string, unknown>;
  if (!('_default' in mapa)) {
    errores.push('hato_config.dias_ventana_vacia_por_raza debe traer la clave "_default" -- el motor la usa para animales sin raza o con una raza fuera del mapa.');
  }
  const resultado: Record<string, number> = {};
  for (const [raza, dias] of Object.entries(mapa)) {
    if (typeof dias !== 'number' || !Number.isInteger(dias) || dias <= 0) {
      errores.push(`hato_config.dias_ventana_vacia_por_raza.${raza} debería ser un entero de días mayor que 0, llegó: ${JSON.stringify(dias)}`);
      continue;
    }
    resultado[raza] = dias;
  }
  return resultado;
}

/**
 * Construye `HatoConfig` a partir de las filas de `hato_config`. Lanza un
 * único `Error` que lista TODAS las claves faltantes/mal tipadas de una vez.
 */
export function construirHatoConfigDesdeFilas(filas: FilaHatoConfig[]): HatoConfig {
  const porClave = new Map<string, unknown>(filas.map((f) => [f.clave, f.valor]));
  const errores: string[] = [];

  const clavesFaltantes = ['razas', 'meses_secado_por_raza', ...CLAVES_NUMERICAS].filter((c) => !porClave.has(c));
  if (clavesFaltantes.length > 0) {
    throw new Error(
      `hato_config no trae ${clavesFaltantes.length} clave(s) requerida(s) por el motor: ${clavesFaltantes.join(', ')}. ` +
        'Verificar que las migraciones 058 y 062 se aplicaron en este entorno -- el motor nunca usa un default inventado en código.',
    );
  }

  const razas = leerRazas(porClave.get('razas'), errores);
  const mesesSecadoPorRaza = leerMesesSecadoPorRaza(porClave.get('meses_secado_por_raza'), errores);
  const ventanaVaciaPorRaza = leerVentanaVaciaPorRaza(porClave.get('dias_ventana_vacia_por_raza'), errores);

  const numeros = {} as Record<(typeof CLAVES_NUMERICAS)[number], number>;
  for (const clave of CLAVES_NUMERICAS) {
    numeros[clave] = leerNumero(porClave.get(clave), clave, errores);
  }

  if (errores.length > 0) {
    throw new Error(`hato_config tiene valores inválidos:\n- ${errores.join('\n- ')}`);
  }

  return {
    razas,
    meses_secado_por_raza: mesesSecadoPorRaza,
    ...numeros,
    ...(ventanaVaciaPorRaza ? { dias_ventana_vacia_por_raza: ventanaVaciaPorRaza } : {}),
  };
}
