// Paso 1 del grafo: convierte la pregunta (con su historial) en una lista de lo que la respuesta
// TIENE que contener. No consulta datos ni elige vistas, columnas o fuentes: eso es del paso 2.
//
// Sonda 2026-12-02 (16 casos × 2): luna / none, luna / low y sol / low fallaron los mismos casos;
// luna / none tardó 1,8 s de mediana. El razonamiento no mejora este paso.
import type { ClienteLLM, Esfuerzo, MensajeLLM } from '../../esco2/llm.ts';
import { ESQUEMA_LISTA, validarLista, type ListaVerificacion } from './contratos.ts';

export const CONFIG_INTERPRETACION: { modelo: string; esfuerzo: Esfuerzo } = { modelo: 'openai/gpt-6-luna', esfuerzo: 'none' };
const MAX_TOKENS = 1200;
const MAX_CARACTERES_HISTORIAL = 1500;

export function construirPromptInterpretacion(hoy: string): string {
  return `Eres el paso de INTERPRETACIÓN de Esco, asistente de datos de una finca de aguacate Hass con hato lechero, ganado de ceba y finanzas. Hoy es ${hoy} (Bogotá). No consultas datos: conviertes la pregunta (con su historial) en una lista de lo que la respuesta TIENE que contener.
Dominios: labores y jornales (tarea, tipo de tarea, lote, persona), aplicaciones (fumigación, fertilización, drench; productos), inventario, monitoreo (plagas, rondas, lotes, sublotes), producción (kg por lote y cosecha), clima, hato (vacas, eventos, pesajes, litros), finanzas (gastos, ingresos, ventas, P&G por negocio).
Reglas:
- Escribe la métrica con las palabras del usuario. No decidas cómo se calcula ni de dónde sale (no escribas "ingresos menos gastos" por una utilidad o un PyG).
- Cada nombre propio o categoría que filtre va en "terminos" con su dimensión, tal como lo escribió el usuario. Un ejemplo entre paréntesis o tras "como" / "por ejemplo" es rol "ejemplo", nunca "filtro".
- Un seguimiento ("¿y el año pasado?", "sí", "dale", o una sugerencia previa enviada tal cual) hereda métrica, desgloses, términos y período del turno anterior y cambia solo lo nuevo.
- Lista CADA desglose y CADA parte pedida (por lote Y por mes; ingresos Y gastos; una serie por negocio).
- Período: fechas AAAA-MM-DD, "hasta_exclusivo" es el día siguiente al último incluido. Si falta el período de una cifra de un lapso y no hay historial, origen "falta". Una serie "por mes" sin período usa el año en curso hasta hoy: origen "defecto". Una foto actual (inventario, estado del hato, última ronda) es "no_aplica".
- "aclarar" solo si falta algo que cambia la cifra y no hay lectura razonable; si no, null.
Responde SOLO un objeto JSON con este esquema, sin texto alrededor:
${JSON.stringify(ESQUEMA_LISTA)}`;
}

export interface EntradaInterpretacion {
  llm: ClienteLLM;
  pregunta: string;
  historial?: { rol: 'user' | 'assistant'; texto: string }[];
  hoy: string;
  config?: { modelo: string; esfuerzo: Esfuerzo };
}

export interface ResultadoInterpretacion {
  lista: ListaVerificacion | null;
  uso: { entrada: number; salida: number; costoUsd: number | null };
  ms: number;
}

/** Lee el primer objeto JSON del texto (tolera cercas de código). */
function leerJson(textoModelo: string): unknown {
  const limpio = textoModelo.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  try { return JSON.parse(limpio); } catch { /* sigue */ }
  const i = limpio.indexOf('{');
  const j = limpio.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(limpio.slice(i, j + 1)); } catch { /* sin JSON */ } }
  return null;
}

/** Nunca lanza por una salida mala del modelo: devuelve lista null y el grafo sigue sin ella. */
export async function interpretar(entrada: EntradaInterpretacion): Promise<ResultadoInterpretacion> {
  const config = entrada.config ?? CONFIG_INTERPRETACION;
  const mensajes: MensajeLLM[] = [{ role: 'system', content: construirPromptInterpretacion(entrada.hoy) }];
  for (const m of entrada.historial ?? []) mensajes.push({ role: m.rol, content: m.texto.slice(0, MAX_CARACTERES_HISTORIAL) });
  mensajes.push({ role: 'user', content: entrada.pregunta });
  const r = await entrada.llm.completar({ modelo: config.modelo, esfuerzo: config.esfuerzo, mensajes, maxTokens: MAX_TOKENS });
  return { lista: validarLista(leerJson(r.texto)), uso: { entrada: r.uso.entrada, salida: r.uso.salida, costoUsd: r.uso.costoUsd }, ms: r.ms };
}
