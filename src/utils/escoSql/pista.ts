// Esco SQL — pista de valores parecidos cuando un filtro por texto devuelve 0 filas.
//
// Por qué: las preguntas llegan muchas veces por dictado de voz («Grinch» por Drench) o con otra
// grafía («riego», «acaro»). Antes el prompt llevaba una regla larga («consulta los valores reales
// con SELECT DISTINCT…») y listas de valores de todas las columnas de categoría, y el modelo igual
// se quedaba en «no hay registros». Ahora la herramienta le da el dato justo cuando le sirve: si la
// consulta trae 0 filas y filtraba por un texto, la respuesta de consultar_sql agrega los valores
// que existen en esa columna y se parecen al texto. No cuesta tokens en las preguntas que no lo
// necesitan (guía de Anthropic: contexto mínimo, información just-in-time).
//
// La extracción es por expresión regular sobre el SQL ya validado: si no reconoce la forma, no hay
// pista, nunca un error. Los valores salen de la lista fija del prompt cuando existe y, si no, de un
// SELECT DISTINCT a la vista (una lectura más, con los permisos de quien pregunta).

import { CATALOGO_CONSULTA } from './consultaSegura.ts';
import { VALORES_ESCO } from './prompt.ts';

const CATALOGO = CATALOGO_CONSULTA.views;

export interface FiltroTexto { columna: string; texto: string }
export interface Sugerencia { vista: string; columna: string; texto: string; valores: string[] }

const MAX_FILTROS = 3;
const MAX_VALORES = 3;
const UMBRAL = 0.5;

/** minúsculas, sin tildes, sin comodines ni signos, sin prefijo numérico («1. »), espacios simples. */
export function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/^\s*\d+\s*[.)-]\s*/, '')
    .replace(/[%_]/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let previo = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, previo + (a[i - 1] === b[j - 1] ? 0 : 1));
      previo = temp;
    }
  }
  return fila[b.length];
}

/** 0–1. Contención = 0,9; si no, el mejor de la distancia de edición sobre la frase o sobre cada palabra. */
export function parecido(textoUsuario: string, valor: string): number {
  const a = normalizar(textoUsuario);
  const b = normalizar(valor);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length >= 3 && (b.includes(a) || a.includes(b))) return 0.9;
  const ratio = (x: string, y: string) => 1 - levenshtein(x, y) / Math.max(x.length, y.length);
  let mejor = ratio(a, b);
  for (const palabra of b.split(' ')) if (palabra.length >= 3) mejor = Math.max(mejor, ratio(a, palabra));
  return mejor;
}

/** Filtros `col = 'x'`, `col ILIKE/LIKE '%x%'` y `col IN ('x', 'y')`; la columna puede llevar alias. */
export function extraerFiltrosTexto(sql: string): FiltroTexto[] {
  const filtros: FiltroTexto[] = [];
  const agregar = (columna: string, texto: string) => {
    const t = texto.replace(/''/g, "'");
    if (!normalizar(t)) return;
    if (!filtros.some((f) => f.columna === columna && f.texto === t)) filtros.push({ columna, texto: t });
  };
  const col = String.raw`(?:\b[a-z_]\w*\.)?([a-z_]\w*)`;
  const lit = String.raw`'((?:[^']|'')*)'`;
  for (const m of sql.matchAll(new RegExp(String.raw`(?:btrim|lower|upper)?\(?\s*${col}\s*\)?\s*(?:=|(?:not\s+)?i?like)\s*(?:lower\(|upper\()?\s*${lit}`, 'gi'))) agregar(m[1].toLowerCase(), m[2]);
  for (const m of sql.matchAll(new RegExp(String.raw`${col}\s+in\s*\(([^()]*)\)`, 'gi'))) {
    for (const v of m[2].matchAll(/'((?:[^']|'')*)'/g)) agregar(m[1].toLowerCase(), v[1]);
  }
  return filtros.slice(0, MAX_FILTROS);
}

/** Vistas v_esco_* que nombra el SQL. */
export function vistasDelSql(sql: string): string[] {
  const nombres = new Set([...sql.matchAll(/\bv_esco_\w+/gi)].map((m) => m[0].toLowerCase()));
  return CATALOGO.map((v) => v.name).filter((n) => nombres.has(n));
}

function valoresFijos(vista: string, columna: string): readonly string[] | undefined {
  return VALORES_ESCO.find((v) => v.columna.split('/').map((s) => s.trim()).includes(`${vista}.${columna}`))?.valores;
}

/** Los valores más parecidos, de más a menos; vacío si ninguno pasa el umbral. */
export function masParecidos(texto: string, valores: readonly string[]): string[] {
  return valores
    .map((v) => ({ v, p: parecido(texto, v) }))
    .filter((x) => x.p >= UMBRAL && x.v !== texto)
    .sort((x, y) => y.p - x.p || x.v.localeCompare(y.v))
    .slice(0, MAX_VALORES)
    .map((x) => x.v);
}

const comillas = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Busca valores parecidos para cada filtro por texto del SQL. `leerDistintos` ejecuta un SELECT
 * DISTINCT; si falla, esa columna queda sin pista. Nunca lanza.
 */
export async function buscarSugerencias(
  sql: string,
  leerDistintos: (sql: string) => Promise<Record<string, unknown>[]>,
): Promise<Sugerencia[]> {
  const sugerencias: Sugerencia[] = [];
  const vistas = vistasDelSql(sql);
  for (const filtro of extraerFiltrosTexto(sql)) {
    const vista = vistas.find((v) => CATALOGO.find((c) => c.name === v)?.columns.some((c) => c.name === filtro.columna && c.type === 'text'));
    if (!vista) continue;
    let valores = valoresFijos(vista, filtro.columna);
    if (!valores) {
      try {
        const filas = await leerDistintos(`SELECT DISTINCT ${filtro.columna} AS valor FROM ${vista} WHERE ${filtro.columna} IS NOT NULL ORDER BY 1 LIMIT 500`);
        valores = filas.map((f) => f.valor).filter((v): v is string => typeof v === 'string');
      } catch {
        continue;
      }
    }
    const parecidos = masParecidos(filtro.texto, valores);
    if (parecidos.length) sugerencias.push({ vista, columna: filtro.columna, texto: filtro.texto, valores: parecidos });
  }
  return sugerencias;
}

export function textoPista(sugerencias: readonly Sugerencia[]): string {
  if (!sugerencias.length) return '';
  const lineas = sugerencias.map((s) => `- ${s.vista}.${s.columna} no tiene ${comillas(s.texto)}; existen: ${s.valores.map(comillas).join(', ')}`);
  return `\nPista: 0 filas. Valores parecidos que sí existen (la pregunta pudo venir por dictado de voz o con otra grafía):\n${lineas.join('\n')}\nSi uno es lo que pidió el usuario, repite la consulta con ese valor exacto y di en la respuesta qué entendiste. Si ninguno encaja o hay dos posibles, pregunta.`;
}
