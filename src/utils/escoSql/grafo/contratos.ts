// Contratos del grafo de Esco SQL (diseño: docs/esco2/esco-sql-grafo-interpretacion-diseno.md §5).
//
// Un solo módulo define cada tipo, su validador y el esquema JSON que ve el modelo. La lección de
// M6: un esquema escrito aparte del validador anunciaba valores que el servidor rechazaba. Aquí el
// esquema se arma con las mismas listas que usa el validador, y una prueba lo comprueba.
//
// Regla de diseño: ningún contrato es una puerta. Una lista inválida no rechaza el turno; el grafo
// sigue sin ella (comportamiento de hoy).

export const AGREGACIONES = ['suma', 'conteo', 'promedio', 'maximo', 'minimo', 'lista', 'ultimo', 'ninguna'] as const;
export const DIMENSIONES = [
  'tarea', 'tipo_tarea', 'lote', 'sublote', 'producto', 'plaga', 'negocio', 'categoria', 'persona', 'animal', 'aplicacion', 'otro',
] as const;
export const ORIGENES_PERIODO = ['pregunta', 'historial', 'defecto', 'falta', 'no_aplica'] as const;
export const TIPOS_SALIDA = ['texto', 'tabla', 'grafica', 'tarjeta'] as const;
export const FORMAS = ['bar', 'line', 'pie', 'area'] as const;
export const ROLES_TERMINO = ['filtro', 'ejemplo'] as const;

export type Agregacion = (typeof AGREGACIONES)[number];
export type Dimension = (typeof DIMENSIONES)[number];

export interface ListaVerificacion {
  version: 1;
  metricas: { nombre: string; agregacion: Agregacion }[];
  desgloses: string[];
  periodo: { texto: string; desde: string | null; hasta_exclusivo: string | null; origen: (typeof ORIGENES_PERIODO)[number] };
  terminos: { texto: string; rol: (typeof ROLES_TERMINO)[number]; dimension: Dimension }[];
  partes: string[];
  salida: { tipo: (typeof TIPOS_SALIDA)[number]; forma: (typeof FORMAS)[number] | null; series_por: string | null };
  aclarar: string | null;
}

export type Certeza = 'exacta' | 'glosario' | 'candidatos' | 'ninguna';

export interface ValorResuelto { vista: string; columna: string; valor: string; puntaje: number; origen: 'texto' | 'glosario' | 'modelo' }

export interface Resolucion {
  termino: string;
  rol: 'filtro' | 'ejemplo';
  dimension: Dimension;
  certeza: Certeza;
  valores: ValorResuelto[];
  /** Solo con certeza 'ninguna': valores reales de la columna (máx. 40). */
  reales?: { vista: string; columna: string; valores: string[] };
}

export interface ResolucionMetrica { metrica: string; fuente_obligatoria: 'consultar_pyg' | null }

/** Una aclaración pendiente: el término y la columna a la que apuntan las opciones reales. */
export interface ResolucionPendiente { termino: string; dimension: Dimension; vista: string; columna: string; opciones: string[] }

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown, max = 200): string | null => (typeof v === 'string' && v.trim().length > 0 ? v.trim().slice(0, max) : null);
const enLista = <T extends string>(lista: readonly T[], v: unknown): v is T => typeof v === 'string' && (lista as readonly string[]).includes(v);

/**
 * Normaliza la salida del paso 1. Tolerante: descarta lo que no entiende en vez de rechazar todo.
 * Devuelve null solo si no hay un objeto o no trae ni métricas ni términos ni desgloses.
 */
export function validarLista(bruto: unknown): ListaVerificacion | null {
  if (!esObjeto(bruto)) return null;
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const metricas = arr(bruto.metricas).flatMap((m) => {
    if (!esObjeto(m)) return [];
    const nombre = texto(m.nombre, 120);
    return nombre ? [{ nombre, agregacion: enLista(AGREGACIONES, m.agregacion) ? m.agregacion : 'ninguna' as Agregacion }] : [];
  }).slice(0, 8);
  const desgloses = arr(bruto.desgloses).flatMap((d) => { const t = texto(d, 80); return t ? [t] : []; }).slice(0, 6);
  const partes = arr(bruto.partes).flatMap((d) => { const t = texto(d, 160); return t ? [t] : []; }).slice(0, 6);
  const terminos = arr(bruto.terminos).flatMap((t) => {
    if (!esObjeto(t)) return [];
    const tx = texto(t.texto, 80);
    if (!tx) return [];
    return [{ texto: tx, rol: enLista(ROLES_TERMINO, t.rol) ? t.rol : 'filtro' as const, dimension: enLista(DIMENSIONES, t.dimension) ? t.dimension : 'otro' as Dimension }];
  }).slice(0, 8);
  const p = esObjeto(bruto.periodo) ? bruto.periodo : {};
  const fecha = (v: unknown) => (typeof v === 'string' && FECHA.test(v) ? v : null);
  const periodo = {
    texto: texto(p.texto, 120) ?? '',
    desde: fecha(p.desde),
    hasta_exclusivo: fecha(p.hasta_exclusivo),
    origen: enLista(ORIGENES_PERIODO, p.origen) ? p.origen : 'no_aplica' as const,
  };
  const s = esObjeto(bruto.salida) ? bruto.salida : {};
  const salida = {
    tipo: enLista(TIPOS_SALIDA, s.tipo) ? s.tipo : 'texto' as const,
    forma: enLista(FORMAS, s.forma) ? s.forma : null,
    series_por: texto(s.series_por, 60),
  };
  if (!metricas.length && !terminos.length && !desgloses.length) return null;
  return { version: 1, metricas, desgloses, periodo, terminos, partes, salida, aclarar: texto(bruto.aclarar, 160) };
}

/** Esquema JSON del paso 1, armado con las mismas listas que usa validarLista. */
export const ESQUEMA_LISTA = {
  type: 'object',
  additionalProperties: false,
  required: ['metricas', 'desgloses', 'periodo', 'terminos', 'partes', 'salida', 'aclarar'],
  properties: {
    metricas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['nombre', 'agregacion'], properties: { nombre: { type: 'string' }, agregacion: { enum: [...AGREGACIONES] } } } },
    desgloses: { type: 'array', items: { type: 'string' } },
    periodo: {
      type: 'object', additionalProperties: false, required: ['texto', 'desde', 'hasta_exclusivo', 'origen'],
      properties: { texto: { type: 'string' }, desde: { type: ['string', 'null'] }, hasta_exclusivo: { type: ['string', 'null'] }, origen: { enum: [...ORIGENES_PERIODO] } },
    },
    terminos: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['texto', 'rol', 'dimension'], properties: { texto: { type: 'string' }, rol: { enum: [...ROLES_TERMINO] }, dimension: { enum: [...DIMENSIONES] } } } },
    partes: { type: 'array', items: { type: 'string' } },
    salida: {
      type: 'object', additionalProperties: false, required: ['tipo', 'forma', 'series_por'],
      properties: { tipo: { enum: [...TIPOS_SALIDA] }, forma: { enum: [...FORMAS, null] }, series_por: { type: ['string', 'null'] } },
    },
    aclarar: { type: ['string', 'null'] },
  },
} as const;
