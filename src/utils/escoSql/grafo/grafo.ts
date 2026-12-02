// Orquestador del grafo de Esco SQL, fase F1 (diseño §4, §12):
//   1 interpretación → 2 resolución → 3 consulta SQL (bucle actual) → 5 respuesta con «Entendí».
// El paso 4 (verificación y reintentos) es F2 y no está aquí.
//
// Regla de diseño (lección de M6): ningún paso rechaza el turno. Si el paso 1 o el 2 fallan, el
// paso 3 corre igual que hoy, sin contexto extra.
import type { ClienteLLM } from '../../esco2/llm.ts';
import type { Aclaracion } from '../respuesta.ts';
import { responderPregunta, type EntradaPregunta, type ResultadoPregunta } from '../loop.ts';
import type { ListaVerificacion, Resolucion, ResolucionMetrica, ResolucionPendiente } from './contratos.ts';
import { eleccionAGlosario, resolverMetricas, SEMILLA_METRICAS, type EntradaGlosario } from './glosario.ts';
import { interpretar, CONFIG_INTERPRETACION } from './interpretacion.ts';
import { resolver, type OpcionElegirModelo } from './resolucion.ts';

const MAX_OPCIONES_CHIP = 3;
const LISTA_VACIA: ListaVerificacion = {
  version: 1, metricas: [], desgloses: [], terminos: [], partes: [], aclarar: null,
  periodo: { texto: '', desde: null, hasta_exclusivo: null, origen: 'no_aplica' },
  salida: { tipo: 'texto', forma: null, series_por: null },
};

/** Contexto que recibe el paso 3. Es guía, no plan: no fija consultas ni columnas. */
export function construirContextoPaso3(lista: ListaVerificacion, resoluciones: Resolucion[], metricas: ResolucionMetrica[]): string {
  const l: string[] = ['LO QUE DEBE CUBRIR LA RESPUESTA (interpretación previa; si contradice la pregunta, manda la pregunta)'];
  if (lista.metricas.length) l.push(`- Métricas: ${lista.metricas.map((m) => `${m.nombre} (${m.agregacion})`).join('; ')}.`);
  if (lista.desgloses.length) l.push(`- Desgloses obligatorios, todos en la misma respuesta: ${lista.desgloses.join(', ')}.`);
  if (lista.partes.length) l.push(`- Partes obligatorias: ${lista.partes.join('; ')}.`);
  if (lista.periodo.desde && lista.periodo.hasta_exclusivo) l.push(`- Período: ${lista.periodo.desde} a ${lista.periodo.hasta_exclusivo} (exclusivo)${lista.periodo.origen === 'defecto' ? ', elegido por defecto: dilo' : ''}.`);
  if (lista.salida.series_por) l.push(`- Una serie por cada ${lista.salida.series_por}: pivotea a lo ancho.`);
  for (const r of resoluciones) {
    const quien = `"${r.termino}"`;
    const como = (v: Resolucion['valores'][number]) => `${v.columna} '${v.valor}' (${v.vista})`;
    if (r.certeza === 'exacta' || r.certeza === 'glosario') {
      l.push(`- ${quien} = ${r.valores.map(como).join(' o ')}${r.certeza === 'glosario' ? ' (glosario de la finca)' : ''}.${r.rol === 'ejemplo' ? ' Es solo un ejemplo: entrega el desglose completo y señala dónde está.' : ''}`);
    } else if (r.certeza === 'candidatos') {
      l.push(`- ${quien}: candidatos ${r.valores.map(como).join(', ')}. Usa el que corresponda y di cuál usaste.${r.rol === 'ejemplo' ? ' Es solo un ejemplo: entrega el desglose completo y señala dónde está.' : ''}`);
    } else if (r.reales?.valores.length) {
      l.push(`- ${quien} no coincide por texto con ningún valor. Valores reales de ${r.reales.columna} (${r.reales.vista}): ${r.reales.valores.map((v) => `'${v}'`).join(', ')}. Elige el que significa lo mismo y di cuál usaste; si ninguno, dilo y pregunta con opciones de esa lista.${r.rol === 'ejemplo' ? ' Es solo un ejemplo: entrega el desglose completo.' : ''}`);
    } else if (r.dimension !== 'otro') {
      l.push(`- ${quien} no aparece en los catálogos: dilo en vez de responder "no hay registros" sin más.`);
    }
  }
  for (const m of metricas) {
    if (m.fuente_obligatoria === 'consultar_pyg') l.push(`- "${m.metrica}" se responde SOLO con consultar_pyg (P&G oficial). Nunca como ingresos menos gastos.`);
  }
  return l.length > 1 ? l.join('\n') : '';
}

function etiquetaPeriodo(lista: ListaVerificacion): string | null {
  if (lista.periodo.origen === 'no_aplica' || lista.periodo.origen === 'falta') return null;
  return lista.periodo.texto || (lista.periodo.desde && lista.periodo.hasta_exclusivo ? `${lista.periodo.desde} a ${lista.periodo.hasta_exclusivo}` : null);
}

/**
 * La línea «Entendí: …» la arma el CÓDIGO con la lista y las resoluciones, no el modelo: así muestra los
 * valores resueltos, que es lo que el usuario necesita para ver un error del paso 1 (diseño §5.5).
 */
export function construirEntendi(lista: ListaVerificacion, resoluciones: Resolucion[]): string {
  const partes: string[] = [];
  const metricas = lista.metricas.map((m) => m.nombre).join(' y ');
  const desgloses = lista.desgloses.length ? ` por ${lista.desgloses.join(', ')}` : '';
  if (metricas || desgloses) partes.push(`${metricas}${desgloses}`.trim());
  for (const r of resoluciones.filter((x) => x.rol === 'filtro')) {
    if (r.certeza === 'exacta' || r.certeza === 'glosario') partes.push([...new Set(r.valores.map((v) => v.valor))].slice(0, 2).join(' o '));
    else if (r.certeza === 'candidatos') partes.push(`${r.termino} (≈ ${r.valores[0].valor})`);
    else partes.push(`${r.termino} (sin coincidencia)`);
  }
  const periodo = etiquetaPeriodo(lista);
  if (periodo) partes.push(periodo);
  const linea = partes.filter(Boolean).join(' · ');
  return linea ? `Entendí: ${linea.length > 160 ? `${linea.slice(0, 157)}…` : linea}` : '';
}

/**
 * Si el paso 3 pidió aclarar y hay un filtro sin resolver, las opciones pasan a ser valores REALES
 * del catálogo (diseño §6, §7.2). Devuelve la aclaración y la pendiente que guardará la elección.
 */
export function chipsConValoresReales(aclaracion: Aclaracion | undefined, resoluciones: Resolucion[]): { aclaracion?: Aclaracion; pendiente?: ResolucionPendiente } {
  if (!aclaracion) return {};
  const r = resoluciones.find((x) => x.rol === 'filtro' && (x.certeza === 'ninguna' || (x.certeza === 'candidatos' && x.valores.length > 1)));
  if (!r) return { aclaracion };
  const fuente = r.certeza === 'candidatos'
    ? { vista: r.valores[0].vista, columna: r.valores[0].columna, valores: r.valores.filter((v) => v.vista === r.valores[0].vista && v.columna === r.valores[0].columna).map((v) => v.valor) }
    : r.reales;
  if (!fuente?.valores.length) return { aclaracion };
  // Si el modelo ya ofreció valores reales de esa columna, se respetan; si no, los primeros reales.
  const delModelo = aclaracion.opciones.filter((o) => fuente.valores.includes(o));
  const opciones = (delModelo.length ? delModelo : fuente.valores).slice(0, MAX_OPCIONES_CHIP);
  return {
    aclaracion: { pregunta: aclaracion.pregunta, opciones },
    pendiente: { termino: r.termino, dimension: r.dimension, vista: fuente.vista, columna: fuente.columna, opciones },
  };
}

export interface EntradaGrafo extends Omit<EntradaPregunta, 'contextoExtra'> {
  /** Glosario vigente (semilla + chips + pantalla). En producción lo lee la RPC de la 209. */
  glosario?: readonly EntradaGlosario[];
  /** Llamada del paso 1. Por defecto el mismo `llm` del paso 3. */
  llmInterpretacion?: ClienteLLM;
  elegirConModelo?: OpcionElegirModelo;
  /** Elección de un chip del turno anterior, con su pendiente guardada en el turno. */
  eleccion?: { pendiente: ResolucionPendiente; valor: string };
  /** Guarda una elección válida (RPC de la 209). Si falla, el turno sigue. */
  guardarGlosario?: (entrada: EntradaGlosario) => Promise<void>;
}

export interface ResultadoGrafo extends ResultadoPregunta {
  entendi: string;
  resolucion_pendiente?: ResolucionPendiente;
  grafo: {
    lista: ListaVerificacion | null;
    resoluciones: Resolucion[];
    metricas: ResolucionMetrica[];
    ms: { interpretacion: number; resolucion: number; consulta: number };
    glosario_guardado: boolean;
  };
}

export async function responderConGrafo(entrada: EntradaGrafo): Promise<ResultadoGrafo> {
  const reloj = entrada.ahora ?? Date.now;
  const inicio = reloj();
  let glosario: EntradaGlosario[] = [...(entrada.glosario ?? SEMILLA_METRICAS)];
  let glosarioGuardado = false;
  if (entrada.eleccion) {
    const e = eleccionAGlosario(entrada.eleccion.pendiente, entrada.eleccion.valor);
    if (e.ok) {
      glosario = [...glosario, e.entrada];
      try { await entrada.guardarGlosario?.(e.entrada); glosarioGuardado = Boolean(entrada.guardarGlosario); } catch { /* el turno sigue */ }
    }
  }

  // Paso 1. Un fallo del modelo deja la lista en null: el paso 3 corre como hoy.
  let lista: ListaVerificacion | null = null;
  let usoInterpretacion = { entrada: 0, salida: 0, costoUsd: 0 as number | null };
  let llamoInterpretacion = false;
  try {
    const r = await interpretar({ llm: entrada.llmInterpretacion ?? entrada.llm, pregunta: entrada.pregunta, historial: entrada.historial, hoy: entrada.hoy, config: CONFIG_INTERPRETACION });
    lista = r.lista; usoInterpretacion = r.uso; llamoInterpretacion = true;
  } catch { /* sin lista */ }
  const tInterpretacion = reloj();

  // Paso 2.
  let resoluciones: Resolucion[] = [];
  let usoResolucion = { entrada: 0, salida: 0, costoUsd: 0 as number | null, llamadas: 0 };
  if (lista) {
    try {
      const r = await resolver({ lista, ejecutarSql: entrada.ejecutarSql, glosario, elegirConModelo: entrada.elegirConModelo }, reloj);
      resoluciones = r.resoluciones; usoResolucion = r.uso;
    } catch { /* sin resoluciones */ }
  }
  const metricas = resolverMetricas(entrada.pregunta, lista?.metricas.map((m) => m.nombre) ?? [], glosario);
  const tResolucion = reloj();

  // Paso 3: el bucle actual con el contexto del grafo.
  const contexto = construirContextoPaso3(lista ?? LISTA_VACIA, resoluciones, metricas);
  const r = await responderPregunta({ ...entrada, contextoExtra: contexto || undefined });
  const tConsulta = reloj();

  // Paso 5: «Entendí», chips con valores reales y uso total.
  const chips = chipsConValoresReales(r.aclaracion, resoluciones);
  const sumar = (a: number | null, b: number | null) => (a === null || b === null ? null : a + b);
  const uso = {
    llamadas: r.uso.llamadas + (llamoInterpretacion ? 1 : 0) + usoResolucion.llamadas,
    entrada: r.uso.entrada + usoInterpretacion.entrada + usoResolucion.entrada,
    salida: r.uso.salida + usoInterpretacion.salida + usoResolucion.salida,
    costoUsd: sumar(sumar(r.uso.costoUsd, usoInterpretacion.costoUsd), usoResolucion.costoUsd),
  };
  return {
    ...r,
    aclaracion: chips.aclaracion,
    uso,
    ms: tConsulta - inicio,
    entendi: lista ? construirEntendi(lista, resoluciones) : '',
    resolucion_pendiente: chips.pendiente,
    grafo: { lista, resoluciones, metricas, ms: { interpretacion: tInterpretacion - inicio, resolucion: tResolucion - tInterpretacion, consulta: tConsulta - tResolucion }, glosario_guardado: glosarioGuardado },
  };
}
