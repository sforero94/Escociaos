// Paso 2 del grafo: resuelve cada término de la lista contra los catálogos vivos y el glosario.
// Devuelve una resolución con nivel de certeza, nunca un valor único impuesto (diseño §5.2).
//
// Los catálogos se leen con `ejecutarSql`, la MISMA puerta segura del paso 3 (RLS del usuario):
// el paso 2 no abre otra vía a la base. Un catálogo que falla se trata como vacío: nunca tumba el turno.
//
// Límite conocido: la coincidencia de texto une variantes de escritura, no sinónimos semánticos
// ("selección" y "Clasificación" casi no comparten bigramas). Un sinónimo semántico sigue la ruta
// 'ninguna' → valores reales al paso 3 → chips → glosario. La elección por modelo es opcional y se mide.
import type { ClienteLLM, Esfuerzo } from '../../esco2/llm.ts';
import type { Dimension, ListaVerificacion, Resolucion, ValorResuelto } from './contratos.ts';
import { buscarTermino, normalizarTermino, type EntradaGlosario } from './glosario.ts';

interface FuenteCatalogo { vista: string; columna: string; fecha?: string }

/** Dónde vive cada dimensión. tarea y tipo_tarea se buscan juntas: el paso 1 no siempre acierta cuál es. */
export const FUENTES: Record<Exclude<Dimension, 'otro'>, FuenteCatalogo[]> = {
  tarea: [{ vista: 'v_esco_jornales', columna: 'tipo_tarea', fecha: 'fecha' }, { vista: 'v_esco_jornales', columna: 'tarea', fecha: 'fecha' }],
  tipo_tarea: [{ vista: 'v_esco_jornales', columna: 'tipo_tarea', fecha: 'fecha' }, { vista: 'v_esco_jornales', columna: 'tarea', fecha: 'fecha' }],
  lote: [{ vista: 'v_esco_jornales', columna: 'lote' }],
  persona: [{ vista: 'v_esco_jornales', columna: 'persona', fecha: 'fecha' }],
  sublote: [{ vista: 'v_esco_monitoreo', columna: 'sublote' }],
  plaga: [{ vista: 'v_esco_monitoreo', columna: 'plaga', fecha: 'ronda_inicio' }],
  producto: [{ vista: 'v_esco_inventario', columna: 'nombre' }, { vista: 'v_esco_aplicaciones_productos', columna: 'producto' }],
  negocio: [{ vista: 'v_esco_gastos', columna: 'negocio' }, { vista: 'v_esco_ingresos', columna: 'negocio' }],
  categoria: [
    { vista: 'v_esco_gastos', columna: 'categoria', fecha: 'fecha' },
    { vista: 'v_esco_gastos', columna: 'concepto', fecha: 'fecha' },
    { vista: 'v_esco_ingresos', columna: 'categoria', fecha: 'fecha' },
  ],
  animal: [{ vista: 'v_esco_hato', columna: 'nombre' }],
  aplicacion: [{ vista: 'v_esco_aplicaciones', columna: 'nombre_aplicacion', fecha: 'fecha_inicio_planeada' }],
};

const MAX_VALORES_CATALOGO = 300;
const MAX_REALES = 40;
const MAX_CANDIDATOS = 5;
const UMBRAL_DICE = 0.6;

export function sqlCatalogo(f: FuenteCatalogo, periodo?: { desde: string; hasta: string }): string {
  const filtroFecha = periodo && f.fecha ? ` AND ${f.fecha} >= '${periodo.desde}' AND ${f.fecha} < '${periodo.hasta}'` : '';
  return `SELECT DISTINCT ${f.columna} AS valor FROM ${f.vista} WHERE ${f.columna} IS NOT NULL${filtroFecha} ORDER BY valor LIMIT ${MAX_VALORES_CATALOGO}`;
}

function bigramas(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = s.replace(/\s+/g, ' ');
  for (let i = 0; i < t.length - 1; i++) { const b = t.slice(i, i + 2); m.set(b, (m.get(b) ?? 0) + 1); }
  return m;
}

/** Coeficiente de Dice sobre bigramas de caracteres. */
export function similitudDice(a: string, b: string): number {
  const x = bigramas(a); const y = bigramas(b);
  const total = [...x.values()].reduce((s, n) => s + n, 0) + [...y.values()].reduce((s, n) => s + n, 0);
  if (!total) return 0;
  let comun = 0;
  for (const [k, n] of x) comun += Math.min(n, y.get(k) ?? 0);
  return (2 * comun) / total;
}

/** Puntaje de 0 a 1 de un valor del catálogo contra el término normalizado. 1 = igualdad. */
export function puntuar(terminoNorm: string, valor: string): number {
  const v = normalizarTermino(valor);
  if (!terminoNorm || !v) return 0;
  if (v === terminoNorm) return 1;
  if ((terminoNorm.length >= 4 && v.includes(terminoNorm)) || (v.length >= 4 && terminoNorm.includes(v))) return 0.8;
  const tokensValor = new Set(v.split(' '));
  if (terminoNorm.split(' ').some((t) => t.length >= 5 && (tokensValor.has(t) || [...tokensValor].some((x) => x.length >= 5 && (x.startsWith(t) || t.startsWith(x)))))) return 0.6;
  const d = similitudDice(terminoNorm, v);
  return d >= UMBRAL_DICE ? Math.round(d * 100) / 100 : 0;
}

export type EjecutarCatalogo = (sql: string) => Promise<{ filas: Record<string, unknown>[] }>;

async function leerCatalogo(ejecutar: EjecutarCatalogo, sql: string, cache: Map<string, Promise<string[]>>): Promise<string[]> {
  if (!cache.has(sql)) {
    cache.set(sql, ejecutar(sql)
      .then((r) => r.filas.map((f) => f.valor).filter((v): v is string => typeof v === 'string' && v.trim().length > 0))
      .catch(() => []));
  }
  return cache.get(sql)!;
}

export interface OpcionElegirModelo { llm: ClienteLLM; config?: { modelo: string; esfuerzo: Esfuerzo } }

export interface EntradaResolucion {
  lista: ListaVerificacion;
  ejecutarSql: EjecutarCatalogo;
  glosario: readonly EntradaGlosario[];
  cache?: Map<string, Promise<string[]>>;
  /** Opción medida en F1: un modelo elige de los valores reales cuando el texto no coincide. */
  elegirConModelo?: OpcionElegirModelo;
}

export interface ResultadoResolucion {
  resoluciones: Resolucion[];
  uso: { entrada: number; salida: number; costoUsd: number | null; llamadas: number };
  ms: number;
}

const PROMPT_ELEGIR = `Eres el paso de RESOLUCIÓN de Esco, asistente de datos de una finca de aguacate Hass con hato y ganado. Para cada término del usuario recibes los valores REALES de una columna. Elige el valor que significa lo mismo en el trabajo de la finca (sinónimo, nombre coloquial, labor equivalente), o null si ninguno significa lo mismo. No elijas por parecido de letras. Responde SOLO un JSON {"<término>": "<valor exacto de la lista>" | null}.`;

export async function resolver(entrada: EntradaResolucion, ahora: () => number = Date.now): Promise<ResultadoResolucion> {
  const inicio = ahora();
  const cache = entrada.cache ?? new Map<string, Promise<string[]>>();
  const uso = { entrada: 0, salida: 0, costoUsd: 0 as number | null, llamadas: 0 };
  const { periodo } = entrada.lista;
  const rango = periodo.desde && periodo.hasta_exclusivo ? { desde: periodo.desde, hasta: periodo.hasta_exclusivo } : undefined;

  const resoluciones = await Promise.all(entrada.lista.terminos.map(async (t): Promise<Resolucion> => {
    const base = { termino: t.texto, rol: t.rol, dimension: t.dimension };
    if (t.dimension === 'otro') return { ...base, certeza: 'ninguna', valores: [] };
    const fuentes = FUENTES[t.dimension];
    const grupo = t.dimension === 'tarea' || t.dimension === 'tipo_tarea' ? ['tarea', 'tipo_tarea'] : [t.dimension];

    const delGlosario = buscarTermino(t.texto, grupo, entrada.glosario);
    if (delGlosario.length) {
      return { ...base, certeza: 'glosario', valores: delGlosario.map((g) => ({ vista: g.vista!, columna: g.columna!, valor: g.valor!, puntaje: 1, origen: 'glosario' as const })) };
    }

    const norm = normalizarTermino(t.texto);
    const catalogos = await Promise.all(fuentes.map(async (f) => ({ f, valores: await leerCatalogo(entrada.ejecutarSql, sqlCatalogo(f), cache) })));
    const puntuados: ValorResuelto[] = [];
    for (const { f, valores } of catalogos) {
      for (const valor of valores) {
        const puntaje = puntuar(norm, valor);
        if (puntaje > 0) puntuados.push({ vista: f.vista, columna: f.columna, valor, puntaje, origen: 'texto' });
      }
    }
    puntuados.sort((a, b) => b.puntaje - a.puntaje || a.valor.localeCompare(b.valor));
    const exactos = puntuados.filter((p) => p.puntaje === 1);
    if (exactos.length) return { ...base, certeza: 'exacta', valores: exactos.slice(0, MAX_CANDIDATOS) };
    if (puntuados.length) return { ...base, certeza: 'candidatos', valores: puntuados.slice(0, MAX_CANDIDATOS) };

    // Sin coincidencia de texto: valores reales de la primera fuente con datos (del período si aplica).
    for (const f of fuentes) {
      const valores = await leerCatalogo(entrada.ejecutarSql, sqlCatalogo(f, f.fecha ? rango : undefined), cache);
      if (valores.length) return { ...base, certeza: 'ninguna', valores: [], reales: { vista: f.vista, columna: f.columna, valores: valores.slice(0, MAX_REALES) } };
    }
    return { ...base, certeza: 'ninguna', valores: [] };
  }));

  const sinResolver = resoluciones.filter((r) => r.certeza === 'ninguna' && r.reales?.valores.length);
  if (entrada.elegirConModelo && sinResolver.length) {
    const { llm, config } = entrada.elegirConModelo;
    const consulta = Object.fromEntries(sinResolver.map((r) => [r.termino, r.reales!.valores]));
    try {
      const r = await llm.completar({
        modelo: config?.modelo ?? 'openai/gpt-6-luna', esfuerzo: config?.esfuerzo ?? 'none', maxTokens: 400,
        mensajes: [{ role: 'system', content: PROMPT_ELEGIR }, { role: 'user', content: JSON.stringify(consulta) }],
      });
      uso.llamadas++; uso.entrada += r.uso.entrada; uso.salida += r.uso.salida;
      uso.costoUsd = uso.costoUsd === null || r.uso.costoUsd === null ? null : uso.costoUsd + r.uso.costoUsd;
      const limpio = r.texto.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
      const elegido = JSON.parse(limpio) as Record<string, unknown>;
      for (const res of sinResolver) {
        const v = elegido[res.termino];
        // Solo se acepta un valor que esté en la lista real. Entra como candidato: la respuesta dice cuál usó.
        if (typeof v === 'string' && res.reales!.valores.includes(v)) {
          res.certeza = 'candidatos';
          res.valores = [{ vista: res.reales!.vista, columna: res.reales!.columna, valor: v, puntaje: 0.5, origen: 'modelo' }];
        }
      }
    } catch {
      // La elección por modelo es una ayuda: si falla, el término sigue en 'ninguna' con sus valores reales.
    }
  }
  return { resoluciones, uso, ms: ahora() - inicio };
}
