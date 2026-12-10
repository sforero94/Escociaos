// Esco SQL — revisión antes de responder.
//
// Después de que el modelo entrega su respuesta final, una segunda llamada (sin herramientas) la
// compara con la pregunta y con las consultas que de verdad se ejecutaron. Si encuentra un problema
// concreto, el loop le devuelve al modelo la lista de problemas UNA vez, con dos consultas más, para
// que corrija. Nunca hay una segunda revisión.
//
// Por qué: en el set dev del 2026-12-10 (62 %), las fallas más comunes ya estaban prohibidas por las
// reglas del prompt y el modelo igual las cometía: recortaba la pregunta (respondía solo para Aguacate
// sin que se pidiera, daba categorías sin sus conceptos, cortaba «a la fecha» en un mes) y afirmaba
// cosas que ninguna consulta mostró («todo se recibió», «saldo 0»). Un revisor que solo mira eso es
// más fácil de cumplir que una regla más.
//
// Puro: arma los mensajes y lee el veredicto. Si el veredicto no se puede leer, se toma como
// aprobado: la revisión nunca bloquea una respuesta.

import type { MensajeLLM } from '../esco2/llm.ts';

export interface ConsultaRevisable {
  sql: string;
  proposito: string;
  n_filas: number | null;
  truncado: boolean;
  error: string | null;
  filas_muestra: Record<string, unknown>[];
}

export interface Veredicto {
  ok: boolean;
  problemas: string[];
}

/** Filas por consulta que ve el revisor: bastan para comprobar una cifra, no para rehacer el análisis. */
const FILAS_REVISOR = 8;
const MAX_CARACTERES_CONSULTA = 2500;
const MAX_PROBLEMAS = 4;
export const MAX_TOKENS_REVISION = 400;
/** Consultas adicionales que recibe el modelo si la revisión pide corregir. */
export const CONSULTAS_EXTRA_REVISION = 2;

const SISTEMA = `Eres el revisor de Esco, el asistente de datos de una finca. Recibes una pregunta, las consultas SQL que Esco ejecutó (con una muestra de sus filas) y la respuesta que Esco va a entregar. Decide si la respuesta se puede entregar.

Marca un problema SOLO si es uno de estos y lo puedes señalar con precisión:
1. ALCANCE: la respuesta recorta lo que se pidió. Ejemplos: responde para un solo negocio (Aguacate Hass) cuando la pregunta no nombró ninguno; cubre un período más corto que el pedido («de septiembre a la fecha» y solo trae septiembre); omite una métrica, dimensión o parte que la pregunta nombra (pidió por concepto y da solo categorías; pidió por finca y da el total).
2. SIN RESPALDO: afirma un hecho o una cifra que ninguna consulta mostró. Ejemplos: «todos los insumos se recibieron», «el saldo es 0» sin haber consultado el saldo, una cifra que no aparece en ninguna consulta ni se deriva de ellas.
3. CERO FALSO: presenta como 0 o 0 % algo que no tiene dato (cero filas, NULL, sin ejecución), en vez de decir «sin dato» o «sin ejecución».

NO marques problemas de estilo, de redacción, de formato ni de visuales. NO marques algo que la respuesta ya explica como límite («la vista no trae…», «no hay registro de…»). Si la respuesta es una pregunta de aclaración al usuario, apruébala. Ante la duda, aprueba.

Devuelve SOLO un objeto JSON: {"ok": true, "problemas": []} o {"ok": false, "problemas": ["…", "…"]}. Cada problema en una frase corta que diga qué falta o qué sobra y qué hacer (por ejemplo «No respondió para toda la finca: repite la consulta sin filtrar por negocio»). Máximo ${MAX_PROBLEMAS} problemas.`;

function textoConsultas(consultas: readonly ConsultaRevisable[]): string {
  if (!consultas.length) return 'Esco no ejecutó ninguna consulta.';
  return consultas
    .map((c, i) => {
      const estado = c.error
        ? `ERROR: ${c.error}`
        : `${c.n_filas ?? 0} fila(s)${c.truncado ? ', truncado a 500' : ''}`;
      let filas = JSON.stringify(c.filas_muestra.slice(0, FILAS_REVISOR));
      if (filas.length > MAX_CARACTERES_CONSULTA) filas = `${filas.slice(0, MAX_CARACTERES_CONSULTA)}…`;
      const muestra = c.error ? '' : `\nMuestra: ${filas}`;
      return `Consulta ${i + 1} (${c.proposito || 'sin propósito'}) → ${estado}\nSQL: ${c.sql}${muestra}`;
    })
    .join('\n\n');
}

export function mensajesRevision(entrada: {
  pregunta: string;
  hoy: string;
  /** Último intercambio previo, para entender seguimientos («¿y el año pasado?»). */
  contextoPrevio?: { usuario?: string; asistente?: string };
  respuesta: string;
  consultas: readonly ConsultaRevisable[];
}): MensajeLLM[] {
  const previo = entrada.contextoPrevio;
  const contexto = previo && (previo.usuario || previo.asistente)
    ? `Turno anterior (contexto para seguimientos):\nUsuario: ${previo.usuario ?? '—'}\nEsco: ${(previo.asistente ?? '—').slice(0, 1500)}\n\n`
    : '';
  const usuario = `Hoy es ${entrada.hoy}.\n\n${contexto}PREGUNTA:\n${entrada.pregunta}\n\nCONSULTAS EJECUTADAS:\n${textoConsultas(entrada.consultas)}\n\nRESPUESTA DE ESCO:\n${entrada.respuesta}`;
  return [
    { role: 'system', content: SISTEMA },
    { role: 'user', content: usuario },
  ];
}

/** Lee el veredicto. Cualquier cosa ilegible o sin problemas concretos cuenta como aprobada. */
export function leerVeredicto(bruto: string): Veredicto {
  const aprobado: Veredicto = { ok: true, problemas: [] };
  const inicio = bruto.indexOf('{');
  const fin = bruto.lastIndexOf('}');
  if (inicio < 0 || fin <= inicio) return aprobado;
  let valor: unknown;
  try {
    valor = JSON.parse(bruto.slice(inicio, fin + 1));
  } catch {
    return aprobado;
  }
  if (!valor || typeof valor !== 'object') return aprobado;
  const v = valor as { ok?: unknown; problemas?: unknown };
  const problemas = Array.isArray(v.problemas)
    ? v.problemas
        .filter((p): p is string => typeof p === 'string')
        .map((p) => p.trim())
        .filter((p) => p.length > 0)
        .slice(0, MAX_PROBLEMAS)
        .map((p) => p.slice(0, 300))
    : [];
  if (v.ok === false && problemas.length) return { ok: false, problemas };
  return aprobado;
}

/** Mensaje que el loop le devuelve a Esco cuando la revisión pide corregir. */
export function mensajeCorreccion(problemas: readonly string[], consultasDisponibles: number): string {
  const lista = problemas.map((p) => `- ${p}`).join('\n');
  const consultas = consultasDisponibles > 0
    ? `Tienes ${consultasDisponibles} consulta(s) más para completar lo que falte.`
    : 'No te quedan consultas: corrige con lo que ya obtuviste y di con claridad lo que no pudiste averiguar.';
  return `REVISIÓN INTERNA de tu respuesta (no la menciones al usuario):\n${lista}\n${consultas} Luego entrega de nuevo la respuesta COMPLETA, en el mismo formato final, sin decir que hubo una revisión. Si un problema no aplica, ignóralo y mantén lo que estaba bien.`;
}
