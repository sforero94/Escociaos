// Esco SQL — el loop. Sin extractor de intención, planificador, comparador ni cobertura.
//
// El modelo ve la pregunta, escribe un SELECT con la herramienta `consultar_sql`, la base
// lo valida y compila desde IR con la RLS del usuario (RPC segura, migración 194) y el modelo
// responde con las filas devueltas. Si Postgres devuelve un error, el modelo lo ve y puede
// corregir. Máximo MAX_CONSULTAS consultas por pregunta.
//
// Puro y probable: el modelo (`llm`) y la base (`ejecutarSql`) llegan inyectados.
//
// Protocolo de herramientas estándar (assistant.tool_calls + mensajes role 'tool'). Se probó
// primero emular el intercambio con turnos de texto y el modelo repetía la misma consulta.

import type { ClienteLLM, Esfuerzo, MensajeLLM } from '../esco2/llm.ts';
import { abreviarDineroEnTexto } from './formatoDinero.ts';
import { construirPrompt } from './prompt.ts';
import { construirBloque, MAX_BLOQUES, MAX_FILAS_SQL, type Bloque, type FuenteVisual } from './bloques.ts';
import { FORMATOS } from './formato.ts';
import { leerRespuestaFinal, type Aclaracion } from './respuesta.ts';
import { normalizarHistorialEfectivoSql, type MensajeHistorialSql } from './historial.ts';
export { MAX_HISTORIAL_SQL, textoHistorialSql } from './historial.ts';
export type { MensajeHistorialSql } from './historial.ts';
import { buscarSugerencias, textoPista } from './pista.ts';
import { CONSULTAS_EXTRA_REVISION, leerVeredicto, MAX_TOKENS_REVISION, mensajeCorreccion, mensajesRevision, type Veredicto } from './revision.ts';
import { filasReporte, HERRAMIENTA_CONSULTAR_PYG, leerArgumentosPyG, textoResultadoPyG, type ArgumentosPyG, type ReporteFlujoCaja, type ReportePyG } from './pyg.ts';
import { textoCobertura } from './cobertura.ts';

export const MAX_CONSULTAS = 4;
/** Tope de caracteres de filas que se le muestran al modelo por consulta (el resto se avisa). */
export const MAX_CARACTERES_RESULTADO = 12000;
/** Muestra del contexto del modelo y de consumidores internos anteriores; la traza HTTP la omite. */
export const FILAS_MUESTRA = 20;
const MAX_TOKENS = 1500;
/** Un proveedor que repite herramientas inválidas tampoco puede abrir un loop infinito. */
export const MAX_RONDAS_SQL = 10;

/** sol/low desde 2026-12-08: replay de 22 casos reales, 41 % (luna/none) → 67 %. Ver docs/esco2/esco-sql-modelo-sol-low-2026-12-08.md. */
export const CONFIG_SQL: { modelo: string; esfuerzo: Esfuerzo } = { modelo: 'openai/gpt-6-sol', esfuerzo: 'low' };

export interface ResultadoSql {
  filas: Record<string, unknown>[];
  n_filas: number;
  truncado: boolean;
}

/** Error de la base. `codigo` es el SQLSTATE cuando se conoce (42501 = no es Gerencia). */
export class ErrorSql extends Error {
  constructor(mensaje: string, readonly codigo?: string) {
    super(mensaje);
    this.name = 'ErrorSql';
  }
}

/** La base rechazó el acceso: no se reintenta ni se le muestra al modelo. */
export class ErrorAccesoSql extends ErrorSql {
  constructor(mensaje: string) {
    super(mensaje, '42501');
    this.name = 'ErrorAccesoSql';
  }
}

export interface ConsultaSql {
  sql: string;
  proposito: string;
  n_filas: number | null;
  truncado: boolean;
  error: string | null;
  /** Compatibilidad interna del loop; manejarSql la excluye del contrato HTTP. */
  filas_muestra: Record<string, unknown>[];
  ms: number;
}

export interface UsoSql {
  llamadas: number;
  entrada: number;
  salida: number;
  /** null si algún proveedor no reportó costo. */
  costoUsd: number | null;
}

export interface ResultadoPregunta {
  respuesta: string;
  texto: string;
  bloques: Bloque[];
  sugerencias: string[];
  aclaracion?: Aclaracion;
  consultas: ConsultaSql[];
  uso: UsoSql;
  ms: number;
  /** Solo si la revisión estaba activa y corrió: su veredicto sobre la primera respuesta. */
  revision?: Veredicto;
}

export type EventoProgresoSql =
  | { type: 'consulta_inicio'; consulta: number; proposito: string }
  | { type: 'consulta_fin'; consulta: number; ms: number; ok: boolean; n_filas: number | null };

export interface EntradaPregunta {
  pregunta: string;
  historial?: MensajeHistorialSql[];
  llm: ClienteLLM;
  ejecutarSql: (sql: string) => Promise<ResultadoSql>;
  /**
   * ESCO-180: P&G oficial. Si falta, la herramienta consultar_pyg no se ofrece y el prompt
   * manda a /finanzas/reportes en vez de calcular utilidad restando gastos de ingresos.
   */
  ejecutarPyg?: (args: ArgumentosPyG) => Promise<ReportePyG | ReporteFlujoCaja>;
  /** Fecha de hoy en Bogotá, AAAA-MM-DD. */
  hoy: string;
  config?: { modelo: string; esfuerzo: Esfuerzo };
  ahora?: () => number;
  /** Solo códigos cerrados, nunca especificaciones ni datos de la finca. */
  registrarRechazoVisual?: (motivo: string) => void;
  onEvento?: (evento: EventoProgresoSql) => void;
  /** Best effort: never starts another model or SQL call after cancellation. */
  signal?: AbortSignal;
  /**
   * Revisión antes de responder (revision.ts): una llamada más que compara la respuesta con la
   * pregunta y las consultas; si encuentra un problema, el modelo corrige una vez. Apagada por defecto.
   */
  revision?: boolean;
  /** Aviso de cobertura junto a cada resultado (cobertura.ts). Una lectura corta más por vista. */
  cobertura?: boolean;
}

const columnaVisual = {
  type: 'object', additionalProperties: false,
  properties: { columna: { type: 'string' }, etiqueta: { type: 'string' }, formato: { type: 'string', enum: FORMATOS } },
  required: ['columna', 'etiqueta', 'formato'],
};
export const HERRAMIENTA_MOSTRAR_VISUAL = {
  type: 'function', function: {
    name: 'mostrar_visual',
    description: 'Pide un visual con columnas de una consulta previa (consulta desde 1). Solo especificación: jamás escribas filas, datos ni valores. Hasta 4 visuales. Tarjeta: consulta agregada de una sola fila. Gráfica: hasta 60 puntos.',
    parameters: {
      type: 'object',
      oneOf: [
        { type: 'object', additionalProperties: false, properties: { tipo: { const: 'tabla' }, consulta: { type: 'integer', minimum: 1 }, titulo: { type: 'string' }, columnas: { type: 'array', items: columnaVisual, minItems: 1, maxItems: 12 } }, required: ['tipo', 'consulta', 'titulo', 'columnas'] },
        { type: 'object', additionalProperties: false, properties: { tipo: { const: 'grafica' }, consulta: { type: 'integer', minimum: 1 }, titulo: { type: 'string' }, forma: { enum: ['bar', 'line', 'pie', 'area'] }, x: { type: 'string' }, y: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 6 }, formato: { enum: FORMATOS } }, required: ['tipo', 'consulta', 'titulo', 'forma', 'x', 'y', 'formato'] },
        { type: 'object', additionalProperties: false, properties: { tipo: { const: 'tarjeta' }, consulta: { type: 'integer', minimum: 1 }, items: { type: 'array', items: columnaVisual, minItems: 1, maxItems: 8 } }, required: ['tipo', 'consulta', 'items'] },
      ],
    },
  },
} as const;

export const HERRAMIENTA_CONSULTAR_SQL = {
  type: 'function',
  function: {
    name: 'consultar_sql',
    description:
      'Consulta las vistas v_esco_* registradas con un SELECT o WITH. El parser y PostgreSQL validan una estructura limitada: sin tablas crudas ni funciones arbitrarias. Máximo 500 filas; un rechazo cerrado permite reformular.',
    parameters: {
      type: 'object',
      properties: {
        sql: { type: 'string', description: 'La consulta SQL, una sola sentencia.' },
        proposito: { type: 'string', description: 'En una frase corta: qué intentas averiguar con esta consulta.' },
      },
      required: ['sql', 'proposito'],
    },
  },
} as const;

function leerArgumentos(bruto: string): { sql: string; proposito: string } | null {
  try {
    const a = JSON.parse(bruto) as { sql?: unknown; proposito?: unknown };
    if (typeof a.sql !== 'string' || !a.sql.trim()) return null;
    return { sql: a.sql, proposito: typeof a.proposito === 'string' ? a.proposito : '' };
  } catch {
    return null;
  }
}

function textoResultado(n: number, r: ResultadoSql): string {
  const muestra = r.filas.slice(0, FILAS_MUESTRA);
  let cuerpo = JSON.stringify(muestra);
  let aviso = r.filas.length > FILAS_MUESTRA ? ` Solo ves las primeras ${FILAS_MUESTRA} filas; el servidor conserva todas para mostrar_visual. Agrega con SUM/COUNT/GROUP BY si necesitas un total.` : '';
  if (cuerpo.length > MAX_CARACTERES_RESULTADO) {
    // Recorta por filas completas para no entregar JSON cortado a la mitad.
    let acumulado = 1;
    let usadas = 0;
    for (const fila of muestra) {
      const largo = JSON.stringify(fila).length + 1;
      if (acumulado + largo > MAX_CARACTERES_RESULTADO) break;
      acumulado += largo;
      usadas++;
    }
    cuerpo = JSON.stringify(muestra.slice(0, usadas));
    aviso = ` Solo ves las primeras ${usadas} filas porque el resultado es largo; agrega la consulta (SUM/COUNT/GROUP BY) si necesitas el total.`;
  }
  const trunc = r.truncado ? ' El resultado fue TRUNCADO a 500 filas: no es el conjunto completo.' : '';
  return `Resultado de la consulta ${n}: ${r.n_filas} fila(s).${trunc}${aviso}\n${cuerpo}`;
}

export async function responderPregunta(entrada: EntradaPregunta): Promise<ResultadoPregunta> {
  const reloj = entrada.ahora ?? Date.now;
  const inicio = reloj();
  const config = entrada.config ?? CONFIG_SQL;
  const comprobarCancelacion = () => {
    if (entrada.signal?.aborted) throw new DOMException('Solicitud cancelada', 'AbortError');
  };
  const uso: UsoSql = { llamadas: 0, entrada: 0, salida: 0, costoUsd: 0 };
  const consultas: ConsultaSql[] = [];
  const fuentes: FuenteVisual[] = [];
  const bloques: Bloque[] = [];
  let rondas = 0;
  let numeroLlamada = 0;
  let limiteConsultas = MAX_CONSULTAS;
  let veredicto: Veredicto | undefined;
  const vistasCubiertas = new Set<string>();

  const mensajes: MensajeLLM[] = [{ role: 'system', content: construirPrompt(entrada.hoy, { pyg: Boolean(entrada.ejecutarPyg) }) }];
  const historialEfectivo = normalizarHistorialEfectivoSql(entrada.historial ?? []);
  for (const m of historialEfectivo) {
    mensajes.push({ role: m.rol === 'assistant' ? 'assistant' : 'user', content: m.texto });
  }
  mensajes.push({ role: 'user', content: entrada.pregunta });

  const registrarUso = (u: { entrada: number; salida: number; costoUsd: number | null }) => {
    uso.llamadas++;
    uso.entrada += u.entrada;
    uso.salida += u.salida;
    uso.costoUsd = uso.costoUsd === null || u.costoUsd === null ? null : uso.costoUsd + u.costoUsd;
  };

  // F1: el dinero del texto sale siempre en formato colombiano abreviado, lo escriba así el modelo o no.
  const terminar = (bruto: string): ResultadoPregunta => {
    const final = leerRespuestaFinal(bruto);
    const texto = abreviarDineroEnTexto(final.texto) || 'No pude armar una respuesta. Intenta reformular la pregunta.';
    return { ...final, texto, respuesta: texto, bloques, consultas, uso, ms: reloj() - inicio, ...(veredicto ? { revision: veredicto } : {}) };
  };

  /** Devuelve los problemas si la revisión pide corregir; null si aprueba, no aplica o falla. */
  const revisar = async (bruto: string): Promise<string[] | null> => {
    const final = leerRespuestaFinal(bruto);
    if (final.aclaracion || !final.texto.trim()) return null;
    const ultimoUsuario = [...historialEfectivo].reverse().find((m) => m.rol !== 'assistant');
    const ultimoAsistente = [...historialEfectivo].reverse().find((m) => m.rol === 'assistant');
    try {
      const r = await entrada.llm.completar({
        modelo: config.modelo,
        esfuerzo: config.esfuerzo,
        mensajes: mensajesRevision({
          pregunta: entrada.pregunta,
          hoy: entrada.hoy,
          contextoPrevio: historialEfectivo.length ? { usuario: ultimoUsuario?.texto, asistente: ultimoAsistente?.texto } : undefined,
          respuesta: final.texto,
          consultas,
        }),
        maxTokens: MAX_TOKENS_REVISION,
      });
      registrarUso(r.uso);
      veredicto = leerVeredicto(r.texto);
    } catch (e) {
      // La revisión nunca tumba una respuesta: si el proveedor falla, se entrega la que había.
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      return null;
    }
    return veredicto.ok ? null : veredicto.problemas;
  };

  while (true) {
    comprobarCancelacion();
    const puedeConsultar = consultas.length < limiteConsultas;
    const puedeUsarHerramientas = rondas < MAX_RONDAS_SQL;
    const herramientas: unknown[] = [];
    if (puedeUsarHerramientas) {
      if (puedeConsultar) herramientas.push(HERRAMIENTA_CONSULTAR_SQL);
      if (puedeConsultar && entrada.ejecutarPyg) herramientas.push(HERRAMIENTA_CONSULTAR_PYG);
      if (bloques.length < MAX_BLOQUES) herramientas.push(HERRAMIENTA_MOSTRAR_VISUAL);
    }
    const r = await entrada.llm.completar({
      modelo: config.modelo,
      esfuerzo: config.esfuerzo,
      mensajes,
      herramientas: herramientas.length ? herramientas : undefined,
      toolChoice: herramientas.length ? 'auto' : undefined,
      maxTokens: MAX_TOKENS,
    });
    registrarUso(r.uso);
    comprobarCancelacion();
    rondas++;

    const llamadas = r.llamadas;
    if (!llamadas.length || !puedeUsarHerramientas) {
      // Una sola revisión por pregunta, y solo si quedan rondas para corregir.
      if (entrada.revision && !veredicto && puedeUsarHerramientas && rondas < MAX_RONDAS_SQL) {
        const problemas = await revisar(r.texto);
        comprobarCancelacion();
        if (problemas) {
          limiteConsultas = Math.max(limiteConsultas, consultas.length + CONSULTAS_EXTRA_REVISION);
          mensajes.push({ role: 'assistant', content: r.texto ?? '' });
          mensajes.push({ role: 'user', content: mensajeCorreccion(problemas, limiteConsultas - consultas.length) });
          continue;
        }
      }
      return terminar(r.texto);
    }

    // Protocolo de herramientas de OpenAI: el turno del asistente lleva sus llamadas y cada una
    // recibe su mensaje 'tool'. Todas las llamadas deben quedar respondidas, aunque no se ejecuten.
    const ids = llamadas.map(() => `call_${++numeroLlamada}`);
    mensajes.push({
      role: 'assistant',
      content: r.texto ?? '',
      tool_calls: llamadas.map((l, i) => ({ id: ids[i], type: 'function' as const, function: { name: l.nombre, arguments: l.argumentos } })),
    });
    for (const [i, llamada] of llamadas.entries()) {
      comprobarCancelacion();
      const responder = (content: string) => mensajes.push({ role: 'tool', tool_call_id: ids[i], content });
      if (llamada.nombre === 'mostrar_visual') {
        let resultado: ReturnType<typeof construirBloque>;
        try { resultado = construirBloque(JSON.parse(llamada.argumentos), fuentes); }
        catch { resultado = { error: 'especificacion_invalida' }; }
        const motivo = bloques.length >= MAX_BLOQUES ? 'limite_bloques' : 'error' in resultado ? resultado.error : null;
        if (motivo) {
          entrada.registrarRechazoVisual?.(motivo);
          responder(`Visual descartado: ${motivo}. Continúa con texto o una especificación válida.`);
        } else if ('bloque' in resultado) {
          bloques.push(resultado.bloque);
          responder(`Visual ${bloques.length} preparado desde las filas de la consulta ${resultado.bloque.consulta}.`);
        }
        continue;
      }
      if (llamada.nombre === 'consultar_pyg' && entrada.ejecutarPyg) {
        if (consultas.length >= limiteConsultas) {
          responder(`No ejecutada: ya usaste las ${limiteConsultas} consultas permitidas.`);
          continue;
        }
        const n = consultas.length + 1;
        const args = leerArgumentosPyG(llamada.argumentos, entrada.hoy);
        const traza = `-- consultar_pyg ${args ? JSON.stringify(args) : llamada.argumentos.slice(0, 200)}`;
        const proposito = 'P&G oficial';
        entrada.onEvento?.({ type: 'consulta_inicio', consulta: n, proposito });
        if (!args) {
          consultas.push({ sql: traza, proposito, n_filas: null, truncado: false, error: 'argumentos inválidos', filas_muestra: [], ms: 0 });
          fuentes.push({ filas: [], n_filas: null, truncado: false, error: 'argumentos_invalidos' });
          entrada.onEvento?.({ type: 'consulta_fin', consulta: n, ms: 0, ok: false, n_filas: null });
          responder('Error: consultar_pyg necesita {vista: global|aguacate|ganado|hato, anio} válidos. Vuelve a intentar.');
          continue;
        }
        const inicioPyg = reloj();
        try {
          const resumen = await entrada.ejecutarPyg(args);
          comprobarCancelacion();
          const filas = filasReporte(resumen);
          fuentes.push({ filas, n_filas: filas.length, truncado: false });
          consultas.push({ sql: traza, proposito, n_filas: filas.length, truncado: false, error: null, filas_muestra: filas.slice(0, FILAS_MUESTRA), ms: reloj() - inicioPyg });
          entrada.onEvento?.({ type: 'consulta_fin', consulta: n, ms: reloj() - inicioPyg, ok: true, n_filas: filas.length });
          responder(textoResultadoPyG(n, resumen));
        } catch (e) {
          comprobarCancelacion();
          entrada.onEvento?.({ type: 'consulta_fin', consulta: n, ms: reloj() - inicioPyg, ok: false, n_filas: null });
          if (e instanceof ErrorAccesoSql || (e instanceof ErrorSql && e.codigo === '42501')) throw e;
          const mensaje = e instanceof Error ? e.message : String(e);
          fuentes.push({ filas: [], n_filas: null, truncado: false, error: 'consulta_fallida' });
          consultas.push({ sql: traza, proposito, n_filas: null, truncado: false, error: mensaje, filas_muestra: [], ms: reloj() - inicioPyg });
          responder(`Error al calcular el P&G: ${mensaje}\nNo calcules la utilidad restando gastos de ingresos: di que no pudiste obtener el P&G y remite a /finanzas/reportes.`);
        }
        continue;
      }
      if (llamada.nombre !== 'consultar_sql') { responder('Herramienta no admitida.'); continue; }
      if (consultas.length >= limiteConsultas) {
        responder(`No ejecutada: ya usaste las ${limiteConsultas} consultas permitidas.`);
        continue;
      }
      const n = consultas.length + 1;
      const args = leerArgumentos(llamada.argumentos);
      entrada.onEvento?.({ type: 'consulta_inicio', consulta: n, proposito: args?.proposito ?? '' });
      if (!args) {
        consultas.push({ sql: llamada.argumentos.slice(0, 500), proposito: '', n_filas: null, truncado: false, error: 'argumentos inválidos', filas_muestra: [], ms: 0 });
        fuentes.push({ filas: [], n_filas: null, truncado: false, error: 'argumentos_invalidos' });
        entrada.onEvento?.({ type: 'consulta_fin', consulta: n, ms: 0, ok: false, n_filas: null });
        responder('Error: la llamada a consultar_sql no traía {sql, proposito} válidos. Vuelve a intentar.');
        continue;
      }
      const inicioConsulta = reloj();
      try {
        const recibido = await entrada.ejecutarSql(args.sql);
        comprobarCancelacion();
        const res = { ...recibido, filas: recibido.filas.slice(0, MAX_FILAS_SQL), truncado: recibido.truncado || recibido.filas.length > MAX_FILAS_SQL };
        fuentes.push({ ...res });
        consultas.push({ sql: args.sql, proposito: args.proposito, n_filas: res.n_filas, truncado: res.truncado, error: null, filas_muestra: res.filas.slice(0, FILAS_MUESTRA), ms: reloj() - inicioConsulta });
        entrada.onEvento?.({ type: 'consulta_fin', consulta: n, ms: reloj() - inicioConsulta, ok: true, n_filas: res.n_filas });
        // 0 filas con un filtro por texto: la herramienta sugiere los valores parecidos que sí existen (pista.ts).
        let pista = '';
        if (!res.filas.length) {
          pista = textoPista(await buscarSugerencias(args.sql, async (sql) => (await entrada.ejecutarSql(sql)).filas));
          comprobarCancelacion();
        }
        // Aviso automático: desde y hasta cuándo hay datos, y los huecos conocidos de cada vista usada.
        const cobertura = entrada.cobertura
          ? await textoCobertura(args.sql, vistasCubiertas, async (sql) => (await entrada.ejecutarSql(sql)).filas)
          : '';
        comprobarCancelacion();
        responder(textoResultado(n, res) + pista + cobertura);
      } catch (e) {
        // Sin permiso (42501) o un error de PostgREST (PGRST*: la función no existe, etc.) no son
        // errores de la consulta: el modelo no puede arreglarlos, así que no se le muestran.
        comprobarCancelacion();
        entrada.onEvento?.({ type: 'consulta_fin', consulta: n, ms: reloj() - inicioConsulta, ok: false, n_filas: null });
        if (e instanceof ErrorAccesoSql || (e instanceof ErrorSql && (e.codigo === '42501' || e.codigo?.startsWith('PGRST')))) throw e;
        const mensaje = e instanceof Error ? e.message : String(e);
        fuentes.push({ filas: [], n_filas: null, truncado: false, error: 'consulta_fallida' });
        consultas.push({ sql: args.sql, proposito: args.proposito, n_filas: null, truncado: false, error: mensaje, filas_muestra: [], ms: reloj() - inicioConsulta });
        responder(`Error de Postgres en la consulta ${n}: ${mensaje}\nCorrige la consulta o, si no se puede, explica qué no pudiste averiguar.`);
      }
    }

    if (consultas.length >= limiteConsultas) {
      mensajes.push({
        role: 'user',
        content: `Ya usaste las ${limiteConsultas} consultas permitidas. Responde ahora con lo que obtuviste; si falta algo, dilo.`,
      });
    }
  }
}
