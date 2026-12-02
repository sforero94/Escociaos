// Glosario de Esco SQL (diseño §7, migración 209). Dos tipos de entrada:
// - 'termino': cómo nombra el usuario un valor real del catálogo ("selección" → tarea 'Clasificación').
//   Entra por chips o por la pantalla de Gerencia; nunca se siembra con datos de la finca.
// - 'metrica': una métrica que exige una fuente oficial ("utilidad" → consultar_pyg). Se siembra.
import type { Dimension, ResolucionMetrica, ResolucionPendiente } from './contratos.ts';

export interface EntradaGlosario {
  tipo: 'termino' | 'metrica';
  dimension: string;
  termino: string;
  vista?: string;
  columna?: string;
  valor?: string;
  fuente_obligatoria?: 'consultar_pyg';
}

/** Minúsculas, sin tildes (la ñ queda como n), sin prefijo numérico ("1. "), solo letras, dígitos y "&", espacios colapsados. */
export function normalizarTermino(s: string): string {
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\s*\d+\s*[.)-]\s*/, '')
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();
}

/** Semilla de la migración 209: métricas que solo el P&G oficial puede responder. */
export const SEMILLA_METRICAS: readonly EntradaGlosario[] = [
  'utilidad', 'utilidades', 'pyg', 'p&g', 'p y g', 'p g', 'margen', 'estado de resultados', 'perdidas y ganancias', 'ganancias y perdidas',
].map((termino) => ({ tipo: 'metrica' as const, dimension: 'metrica', termino, fuente_obligatoria: 'consultar_pyg' as const }));

const contieneFrase = (texto: string, frase: string) => ` ${texto} `.includes(` ${frase} `);

/**
 * Las métricas que exigen una fuente oficial. Se revisa la pregunta original y los nombres de métrica
 * del paso 1: la sonda mostró que el paso 1 puede reescribir "PyG" como "ingresos menos gastos".
 */
export function resolverMetricas(pregunta: string, metricas: string[], glosario: readonly EntradaGlosario[]): ResolucionMetrica[] {
  const entradas = glosario.filter((g) => g.tipo === 'metrica' && g.fuente_obligatoria);
  const textos = [pregunta, ...metricas].map(normalizarTermino);
  const salida: ResolucionMetrica[] = [];
  for (const g of entradas) {
    const t = normalizarTermino(g.termino);
    if (t && textos.some((x) => contieneFrase(x, t)) && !salida.some((s) => s.metrica === g.termino)) {
      salida.push({ metrica: g.termino, fuente_obligatoria: g.fuente_obligatoria ?? null });
    }
  }
  return salida;
}

/** Busca un término del usuario en el glosario de términos, para la dimensión o su grupo. */
export function buscarTermino(termino: string, dimensiones: readonly string[], glosario: readonly EntradaGlosario[]): EntradaGlosario[] {
  const t = normalizarTermino(termino);
  return glosario.filter((g) => g.tipo === 'termino' && g.vista && g.columna && g.valor && normalizarTermino(g.termino) === t && dimensiones.includes(g.dimension));
}

export type ResultadoEleccion = { ok: true; entrada: EntradaGlosario } | { ok: false; motivo: 'sin_pendiente' | 'valor_no_ofrecido' };

/**
 * La elección de un chip se guarda solo si el valor estaba entre las opciones reales de la aclaración
 * pendiente. Un chip no puede guardar un valor inventado; la RPC de la 209 lo vuelve a validar contra
 * el catálogo vivo.
 */
export function eleccionAGlosario(pendiente: ResolucionPendiente | null | undefined, valor: string): ResultadoEleccion {
  if (!pendiente) return { ok: false, motivo: 'sin_pendiente' };
  if (!pendiente.opciones.includes(valor)) return { ok: false, motivo: 'valor_no_ofrecido' };
  return {
    ok: true,
    entrada: { tipo: 'termino', dimension: pendiente.dimension, termino: pendiente.termino, vista: pendiente.vista, columna: pendiente.columna, valor },
  };
}

export type { Dimension };
