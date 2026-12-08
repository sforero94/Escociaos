// El JSON final contiene solo prosa y opciones; los visuales salen de mostrar_visual.
//
// El modelo no siempre devuelve SOLO el JSON: a veces escribe la respuesta en prosa y después el
// objeto, o lo envuelve en una cerca de código. Antes se hacía JSON.parse del texto entero, así que
// «prosa + JSON» fallaba y el usuario veía el JSON crudo (12 de 33 respuestas reales, 2026-11-10 →
// 2026-12-01) y perdía las sugerencias. Ahora se busca el objeto JSON que cierra la respuesta.
export interface Aclaracion { pregunta: string; opciones: string[] }
export interface RespuestaFinal { texto: string; sugerencias: string[]; aclaracion?: Aclaracion }

const limpiarTexto = (texto: string) => texto.replace(/```(?:chart|json)\b[\s\S]*?(?:```|$)/gi, '').trim();

function opciones(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return [...new Set(valor.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 100 && !/[\p{N}$€£\n`{}<>]/u.test(s)))].slice(0, 3);
}

/**
 * Una sugerencia es lo que el usuario enviaría con un toque, en su voz («Ver detalle por lote»).
 * Una oferta en la voz de Esco («¿Quieres el detalle por lote?») hace que, al pulsarla, el modelo
 * conteste «Sí, puedo…» sin hacer nada. Esas se descartan.
 */
const OFERTA_DE_ESCO = /^¿?\s*(quieres|quiere|quieren|deseas|desea|te\s|le\s|prefieres|necesitas|puedo|debo|hago|reviso|comparamos|revisamos|vemos|miramos|agrego|preparo|muestro)\b/i;

function sugerencias(valor: unknown): string[] {
  return opciones(Array.isArray(valor) ? valor.filter((s) => typeof s !== 'string' || !OFERTA_DE_ESCO.test(s.trim())) : valor);
}

/** Índice del `}` que cierra el objeto que abre en `inicio`, respetando cadenas JSON; -1 si no cierra. */
function cierreObjeto(s: string, inicio: number): number {
  let nivel = 0;
  let enCadena = false;
  for (let i = inicio; i < s.length; i++) {
    const c = s[i];
    if (enCadena) {
      if (c === '\\') i++;
      else if (c === '"') enCadena = false;
    } else if (c === '"') enCadena = true;
    else if (c === '{') nivel++;
    else if (c === '}' && --nivel === 0) return i;
  }
  return -1;
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** El objeto JSON del contrato (con texto, sugerencias o aclaracion) que más tarde termina en el texto. */
function objetoFinal(s: string): { valor: Record<string, unknown>; inicio: number; fin: number } | null {
  let mejor: { valor: Record<string, unknown>; inicio: number; fin: number } | null = null;
  for (let i = s.indexOf('{'); i >= 0; i = s.indexOf('{', i + 1)) {
    const fin = cierreObjeto(s, i);
    if (fin < 0) continue;
    try {
      const valor: unknown = JSON.parse(s.slice(i, fin + 1));
      if (esObjeto(valor) && ('texto' in valor || 'sugerencias' in valor || 'aclaracion' in valor) && (!mejor || fin > mejor.fin)) mejor = { valor, inicio: i, fin };
    } catch {
      // No es JSON válido desde aquí; se prueba el siguiente «{».
    }
  }
  return mejor;
}

/** Texto de un JSON cortado a la mitad ('{"texto":"…' sin cerrar): lo que alcanzó a escribirse. */
function textoDeJsonRoto(s: string): string {
  const m = /\{\s*"texto"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(s);
  if (!m) return '';
  const cuerpo = m[1].replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, '');
  try { return JSON.parse(`"${cuerpo}"`) as string; } catch { return ''; }
}

/** Quita la cerca de código que abría el objeto final (« ```json » al final de la prosa). */
const quitarCerca = (s: string) => s.replace(/```(?:json)?\s*$/i, '').trim();

export function leerRespuestaFinal(bruto: string): RespuestaFinal {
  const contenido = bruto.trim();
  const encontrado = objetoFinal(contenido);
  if (encontrado) {
    const r = encontrado.valor;
    // Prosa antes del objeto (sin la cerca que lo abría): solo se usa si el JSON no trae texto.
    const prosa = quitarCerca(contenido.slice(0, encontrado.inicio));
    const textoJson = typeof r.texto === 'string' ? limpiarTexto(r.texto) : '';
    const salida: RespuestaFinal = { texto: textoJson || limpiarTexto(prosa), sugerencias: sugerencias(r.sugerencias) };
    if (esObjeto(r.aclaracion)) {
      const a = r.aclaracion;
      if (typeof a.pregunta === 'string' && a.pregunta.trim().length > 0 && a.pregunta.length <= 160) salida.aclaracion = { pregunta: a.pregunta.trim(), opciones: opciones(a.opciones) };
    }
    // Una aclaración con el texto vacío: la pregunta ES la respuesta (si no, el usuario ve «No pude armar una respuesta»).
    if (!salida.texto && salida.aclaracion) salida.texto = salida.aclaracion.pregunta;
    return salida;
  }
  // Sin objeto válido. Un JSON roto nunca se muestra como prosa: se queda la prosa que lo precede
  // o, si no hay, el texto que alcanzó a escribirse dentro de "texto". El texto plano sigue permitido.
  const inicioJson = contenido.search(/(?:```(?:json)?\s*)?\{\s*"(?:texto|sugerencias|aclaracion|bloques)"/);
  if (inicioJson >= 0) return { texto: limpiarTexto(contenido.slice(0, inicioJson)) || limpiarTexto(textoDeJsonRoto(contenido.slice(inicioJson))), sugerencias: [] };
  return { texto: /^[{[]/.test(contenido) ? '' : limpiarTexto(contenido), sugerencias: [] };
}
