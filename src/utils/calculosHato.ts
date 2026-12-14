// ARCHIVO: utils/calculosHato.ts
// DESCRIPCIÓN: Motor de lógica pura del módulo Hato Lechero (S2 del plan
// docs/plan_hato_lechero_module.md — ver §6, §7.1, §7.3).
//
// Este archivo incorpora dos barridos de evidencia sobre las 8 planillas
// reales: un primer análisis de muestra y un segundo barrido adversarial de
// QA sobre las 45 hojas de chequeo COMPLETAS (fila por fila, no muestreo).
// El segundo barrido refutó cuantitativamente dos supuestos del primero
// (documentados en el sitio donde aplican: `calcularFechaSecar` y
// `calcularMesesPrenez`) y confirmó que ni la columna `TP` ni el número de
// chapeta (`numero`, incluso en el hato ACTUAL) son tan confiables como
// asumía el plan original -- ver `detectarColisionesChapeta` (Bloque 6).
//
// Módulo PURO: no importa el cliente de Supabase ni nada de React/Deno/
// navegador. No usa `Date.now()`/`new Date()` implícito en ningún cálculo de
// negocio -- toda función que depende de "hoy" recibe la fecha de referencia
// como parámetro (mismo patrón que `PriorizacionInput.fechaReferencia` en
// priorizacionMonitoreo.ts). Esto permite que S3 (import histórico) y S6
// (motor de alertas / edge function) reutilicen exactamente esta misma
// lógica sin reimplementarla -- y que sea determinístico en tests.
//
// Regla dura que gobierna TODO este archivo (evidencia real, no supuesto:
// 8 planillas .xlsx del hato 2019-2026 analizadas antes de escribir esto):
// una celda no interpretable JAMÁS descarta la fila. Todo parser devuelve
// `issues: ParseIssue[]` con el valor crudo intacto en vez de lanzar o
// devolver silenciosamente un resultado inventado -- mismo contrato de
// "ausencia de fila = no visto, nunca 0" que ya rige monitoreo/ganado.
// Cuando una heurística de recuperación SÍ logra interpretar un valor roto
// (ej. un año de 3 dígitos), el resultado se entrega junto con un issue que
// documenta qué se asumió -- "ambiguo -> revisión, nunca en silencio".
//
// `HatoConfig` refleja 1:1 las 9 claves sembradas por la migración
// 058_create_hato_config.sql. Ninguna de esas constantes de negocio vive
// hardcodeada en este archivo (plan §7.1/§7.3) -- todo umbral llega como
// parámetro. Construir un `HatoConfig` a partir de las filas de la tabla
// `hato_config` es responsabilidad del caller (hook/edge function), igual
// que `PriorizacionInput` es ensamblado por el caller en
// priorizacionMonitoreo.ts.

// ============================================================================
// Tipos compartidos
// ============================================================================

/** Un valor crudo que no se pudo interpretar limpiamente. `crudo` conserva el
 * valor tal cual venía en la planilla (nunca se descarta), `motivo` explica
 * en español qué falló o qué heurística de recuperación se aplicó. */
export interface ParseIssue {
  crudo: string;
  motivo: string;
}

/** Espejo 1:1 de las 9 claves sembradas en `hato_config`
 * (058_create_hato_config.sql). El motor de fechas y la derivación de estado
 * NUNCA usan un valor de negocio que no venga de aquí. */
export interface HatoConfig {
  /** Catálogo de razas conocidas (V6/H1). Informativo -- `meses_secado_por_raza`
   * es la tabla que realmente gobierna el cálculo. */
  razas: string[];
  /** Meses de secado antes del parto por raza (clave en minúsculas). Debe
   * incluir `_default`, usado cuando la raza del animal es desconocida o no
   * está en el catálogo. */
  meses_secado_por_raza: Record<string, number>;
  /** PP = fecha de servicio + este número de meses (B2). */
  meses_gestacion_default: number;
  /** Umbral de partos para el indicador "próxima a reemplazo" (A7/V9/H2). */
  umbral_partos_reemplazo: number;
  /** Ventana en días de la lista "próximas a secar" del tablero (E1). */
  ventana_proxima_secar_dias: number;
  /** Ventana en días de la lista "próximas a parir" del tablero (E1). */
  ventana_proximo_parir_dias: number;
  /** Ventana en días de la alerta `parto_proximo` (§7.3, distinta de la del tablero). */
  dias_parto_proximo_alerta: number;
  /** Días desde el servicio sin confirmación para disparar `servicio_sin_confirmacion` (§7.3). */
  dias_servicio_sin_confirmacion: number;
  /** Días desde el último chequeo para disparar `rechequeo_due` a nivel hato (§7.3). */
  dias_rechequeo_due: number;
  /** Días tras el parto durante los cuales una vaca vacía es NORMAL (período
   * de espera voluntario), no un problema (D-2, migración 062). Concepto
   * distinto de `dias_servicio_sin_confirmacion`: ese cuenta desde el
   * SERVICIO, este desde el PARTO. Tenerlos separados evita que cambiar uno
   * mueva en silencio la clasificación del otro.
   *
   * Desde la migración 217 es solo el RESPALDO: cuando existe
   * `dias_ventana_vacia_por_raza`, esa clave manda (decisión del dueño
   * 2026-12-14: «Reemplaza los 90 días»). */
  dias_espera_voluntaria_post_parto: number;
  /** Ventana vacía por raza (migración 217): días máximos entre un parto y
   * el siguiente servicio antes de que una vaca vacía sea "problema". Clave
   * en minúsculas, con `_default` para razas fuera del mapa y animales sin
   * raza. Opcional: sin la clave (217 sin aplicar) el motor cae a
   * `dias_espera_voluntaria_post_parto`. Dueño 2026-12-14: Normanda 3 meses,
   * el resto 2 meses, 1 mes = 30 días (90 y 60). */
  dias_ventana_vacia_por_raza?: Record<string, number>;
}

// ============================================================================
// Utilidades compartidas de fecha (ISO yyyy-mm-dd, comparables como texto)
// ============================================================================

/** Años plausibles para este hato -- el archivo más viejo es de 2019, el más
 * nuevo julio 2026. Usado para rechazar años estructuralmente "recuperables"
 * (2 o 3 dígitos) que igual caen fuera de cualquier rango razonable. */
const ANIO_MIN = 2015;
const ANIO_MAX = 2035;

function parsearIso(fechaIso: string): { anio: number; mes: number; dia: number } {
  const [anio, mes, dia] = fechaIso.split('-').map(Number);
  return { anio, mes, dia };
}

/** Suma (o resta, con `meses` negativo) meses calendario a una fecha ISO,
 * CLAMPANDO al último día del mes destino cuando este es más corto que el
 * día de origen (ej. 30 de mayo + 9 meses -> 28 de febrero, nunca rueda a
 * marzo). Esto replica el comportamiento de Excel/`EDATE` -- verificado
 * contra 1.124 filas reales con `F Servicio` y `PP` ambos presentes: un
 * `new Date(Date.UTC(...))` sin clamp (que hace roll-over, ej. 30/feb ->
 * 2/marzo) diverge del histórico real en exactamente los casos de fin de
 * mes (evidencia: CAPELA, `F Servicio=2020-05-30` -> `PP` real en la
 * planilla es `2021-02-28`, no `2021-03-02`). Sin este clamp, encadenar
 * `calcularFechaSecar` sobre un `PP` ya mal calculado compondría el error. */
function sumarMeses(fechaIso: string, meses: number): string {
  const { anio, mes, dia } = parsearIso(fechaIso);
  const totalMeses = mes - 1 + meses;
  const anioDestino = anio + Math.floor(totalMeses / 12);
  const mesDestino = ((totalMeses % 12) + 12) % 12; // 0-11
  const ultimoDiaMesDestino = new Date(Date.UTC(anioDestino, mesDestino + 1, 0)).getUTCDate();
  const diaClamped = Math.min(dia, ultimoDiaMesDestino);
  return `${anioDestino}-${String(mesDestino + 1).padStart(2, '0')}-${String(diaClamped).padStart(2, '0')}`;
}

/** Diferencia en días (hasta - desde). Las fechas ISO yyyy-mm-dd también se
 * pueden comparar como texto (`<`/`>`/`localeCompare`) para saber orden
 * cronológico sin parsear -- se usa esa propiedad en varios puntos de este
 * archivo (mismo truco que `ordenarPorFecha` en priorizacionMonitoreo.ts). */
function diferenciaDias(desde: string, hasta: string): number {
  const a = parsearIso(desde);
  const b = parsearIso(hasta);
  const ta = Date.UTC(a.anio, a.mes - 1, a.dia);
  const tb = Date.UTC(b.anio, b.mes - 1, b.dia);
  return Math.round((tb - ta) / 86400000);
}

/** Normaliza un año crudo de 2, 3 o 4 dígitos a un año de 4 dígitos.
 * Devuelve `anio: null` cuando la longitud no permite ninguna heurística
 * razonable -- mejor una fecha no reconocida (issue) que una inventada.
 * Cuando SÍ aplica una corrección, `nota` documenta qué se asumió: nunca se
 * aplica en silencio (evidencia real: `7/09/230`, `13/05/019`, `14/05/240`,
 * `21/06/240` en F Servicio -- doc S2 §4). */
function normalizarAnio(yStr: string): { anio: number | null; nota?: string } {
  if (yStr.length === 4) {
    return { anio: parseInt(yStr, 10) };
  }
  if (yStr.length === 2) {
    return { anio: 2000 + parseInt(yStr, 10) };
  }
  if (yStr.length === 3) {
    if (yStr.startsWith('0')) {
      // ej. '019' -> probablemente '2019' con el '2' inicial perdido.
      const corregido = 2000 + parseInt(yStr, 10);
      return {
        anio: corregido,
        nota: `año '${yStr}' interpretado como ${corregido} (posible dígito '2' inicial perdido) -- revisar`,
      };
    }
    if (yStr.endsWith('0')) {
      // ej. '230'/'240' -> probablemente '23'/'24' con un cero de más al final.
      const base = parseInt(yStr.slice(0, 2), 10);
      const corregido = 2000 + base;
      return {
        anio: corregido,
        nota: `año '${yStr}' interpretado como ${corregido} (posible cero de más al final) -- revisar`,
      };
    }
    return { anio: null };
  }
  return { anio: null };
}

function anioEnRango(anio: number | null): anio is number {
  return anio !== null && anio >= ANIO_MIN && anio <= ANIO_MAX;
}

function convertirRawATexto(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

// ============================================================================
// BLOQUE 1 — Parsers de planilla
// ============================================================================

// ----------------------------------------------------------------------------
// 1.a `parseFechasServicio` -- celda `F Servicio`: hasta 3 fechas, separadores
// `/`, `//`, `-`, espacio o ninguno (concatenadas), años rotos, meses
// inválidos, o texto que no es fecha en absoluto (evidencia: doc S2 §4).
// ----------------------------------------------------------------------------

export interface ResultadoFechasServicio {
  fechas: string[];
  issues: ParseIssue[];
}

/** Divide corridas de dígitos de 5-6 caracteres en año(4) + resto -- caso de
 * fechas concatenadas SIN separador donde el año de una fecha queda pegado
 * al día de la siguiente (ej. '30/05/202520/07/2025' -> runs ['30','05',
 * '202520','07','2025'] -> '202520' es '2025'+'20'). También recupera años
 * de 5 dígitos con un cero de más pegado al final (ej. '22/08/20220' ->
 * '2022'+'0', el '0' sobrante queda como resto sin fecha completa). */
function dividirCorridaLarga(numeros: string[]): string[] {
  const resultado: string[] = [];
  for (const n of numeros) {
    if (n.length === 5 || n.length === 6) {
      resultado.push(n.slice(0, 4), n.slice(4));
    } else {
      resultado.push(n);
    }
  }
  return resultado;
}

function normalizarFechaDDMMYYYY(
  dStr: string,
  mStr: string,
  yStr: string,
): { fecha: string | null; nota?: string } {
  if (mStr.length > 2) {
    return { fecha: null, nota: `mes fuera de rango (1-12): '${mStr}'` };
  }
  const mes = parseInt(mStr, 10);
  if (!(mes >= 1 && mes <= 12)) {
    return { fecha: null, nota: `mes fuera de rango (1-12): '${mStr}'` };
  }
  const dia = parseInt(dStr, 10);
  if (!(dia >= 1 && dia <= 31)) {
    return { fecha: null, nota: `día fuera de rango (1-31): '${dStr}'` };
  }
  const { anio, nota } = normalizarAnio(yStr);
  if (!anioEnRango(anio)) {
    return { fecha: null, nota: `año no reconocible: '${yStr}'` };
  }
  return {
    fecha: `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`,
    nota,
  };
}

/**
 * Parser de la celda `F Servicio`. Extrae TODAS las fechas día/mes/año que
 * pueda reconocer en el texto crudo, sin importar separador ni cantidad
 * (hasta 3 servicios reales observados). Un fragmento no interpretable
 * (mes inválido, año irrecuperable, texto que no es fecha en absoluto) va a
 * `issues` con el crudo intacto -- nunca se descarta la celda completa por
 * un fragmento roto.
 */
export function parseFechasServicio(raw: unknown): ResultadoFechasServicio {
  const crudo = convertirRawATexto(raw);
  if (crudo === '') return { fechas: [], issues: [] };

  // 'no serv'/'no servicio' es una AFIRMACIÓN EXPLÍCITA de ausencia (evidencia
  // QA: NONA, dos hojas distintas) -- a diferencia de 'ok'/'vacia'/'RECH' (un
  // código de OTRA columna filtrado por error, que sí amerita issue más
  // abajo), esto no es un dato ambiguo: no hubo servicio, punto. No se genera
  // issue, igual que una celda vacía.
  if (/^no\s*serv/i.test(crudo)) {
    return { fechas: [], issues: [] };
  }

  const numerosOriginales = crudo.match(/\d+/g);
  if (!numerosOriginales) {
    // Texto libre sin ningún dígito: 'ok', 'RECH', 'vacia', 'o+',
    // 'PREÑADA 70%...' cae aquí solo si además no tuviera dígitos -- los que
    // sí tienen dígitos (ver abajo) se manejan por la vía numérica.
    return { fechas: [], issues: [{ crudo, motivo: 'no contiene una fecha reconocible' }] };
  }

  const fragmentos = dividirCorridaLarga(numerosOriginales);
  const fechas: string[] = [];
  const issues: ParseIssue[] = [];

  let i = 0;
  while (i + 3 <= fragmentos.length) {
    const [d, m, y] = fragmentos.slice(i, i + 3);
    i += 3;
    const { fecha, nota } = normalizarFechaDDMMYYYY(d, m, y);
    if (fecha) {
      fechas.push(fecha);
      if (nota) issues.push({ crudo, motivo: nota });
    } else if (nota) {
      issues.push({ crudo, motivo: nota });
    }
  }
  if (i < fragmentos.length) {
    issues.push({
      crudo,
      motivo: `resto numérico sin fecha completa: ${fragmentos.slice(i).join('/')}`,
    });
  }
  if (crudo.includes('?')) {
    issues.push({ crudo, motivo: "contiene marcador de incertidumbre '?'" });
  }

  return { fechas, issues };
}

// ----------------------------------------------------------------------------
// 1.b `parseSX` -- 143 valores distintos observados, el plan documenta 5
// familias (doc S2 §5). Nunca inventa semántica para lo no definido (Mv,
// gem+, nombres de vaca mal digitados): esos van a `tipo: 'desconocido'`.
// ----------------------------------------------------------------------------

export type TipoSX =
  | 'ov' // parto, cria_destino='macho_vendido'
  | 'av' // parto, cria_destino='hembra_vendida'
  | 'a_n' // parto, cria_destino='retenida', numeroCria si se pudo leer
  | 'a_mas' // parto, cria_destino='muerta'
  | 'o_mas' // parto cria_destino='muerta', O 'sin parto -> aborto' (ambiguo, ver descomponerSX)
  | 'aborto' // aborto explícito (abort/aborto/ABORTO/AB)
  | 'vacia' // estado, no evento
  | 'vendida' // estado, no evento (la venta se registra por otro flujo)
  | 'cero' // '0' -- significado no definido en el plan, agrupado como estado
  | 'gemelar' // 'gem+' = parto GEMELAR (confirmado por el dueño, 2026-07-22)
  | 'etiqueta_hembra' // etiqueta impresa: sexo solamente, nunca destino ni parto nuevo
  | 'etiqueta_macho'
  | 'etiqueta_gemelar'
  | 'mv' // 'Mv' = "vacas de Martha" -- sin significado para el sistema (dueño, 2026-07-22)
  | 'desconocido' // código no reconocido (nombres de vaca, basura)
  | 'vacio'; // celda vacía -- no se checó/no aplica esta ronda, nunca "0"

export interface ResultadoSX {
  crudo: string;
  tipo: TipoSX;
  numeroCria?: number;
  raza?: string;
  incierto: boolean;
  issues: ParseIssue[];
}

/**
 * Parser de la celda `SX`. Reconoce las familias documentadas (OV/AV/A{n}/
 * A+/O+/aborto/vacia/vendida), los códigos definidos por el dueño en la
 * segunda ronda de decisiones 2026-07-22 (`gem+` = parto gemelar, `Mv` =
 * marca personal de Martha sin significado para el sistema), sufijos de raza
 * pegados al código (gir/hol/hlt) y marcadores de incertidumbre (`?`). Todo
 * lo demás (nombres de vaca mal digitados en la columna, basura) se preserva
 * como `tipo: 'desconocido'` con el crudo intacto -- nada se adivina.
 */
export function parseSX(raw: unknown): ResultadoSX {
  const crudo = convertirRawATexto(raw);
  if (crudo === '') {
    return { crudo, tipo: 'vacio', incierto: false, issues: [] };
  }

  const incierto = crudo.includes('?');
  let working = incierto ? crudo.replace(/\?/g, '').trim() : crudo;

  let raza: string | undefined;
  if (/gu?ir/i.test(working)) {
    raza = 'gyr';
    working = working.replace(/gu?ir/i, '').trim();
  } else if (/hlt|hol/i.test(working)) {
    raza = 'holstein';
    working = working.replace(/hlt|hol/i, '').trim();
  }

  const key = working.replace(/\s+/g, '').toLowerCase();
  const issues: ParseIssue[] = [];

  if (key === '') {
    // Solo quedaba la raza y/o el marcador de incertidumbre -- ningún código
    // de evento reconocible (ej. 'gir' solo).
    issues.push({
      crudo,
      motivo: `SX solo indica raza/incertidumbre sin código de evento reconocible${
        raza ? ` (raza detectada: ${raza})` : ''
      } -- revisar`,
    });
    return { crudo, tipo: 'desconocido', raza, incierto, issues };
  }

  // El PDF imprime sexo, no el código SX completo. Reconocer esa evidencia
  // no autoriza a inventar destino, chapeta ni un nuevo evento de parto.
  if (key === 'hembra') return { crudo, tipo: 'etiqueta_hembra', raza, incierto, issues };
  if (key === 'macho') return { crudo, tipo: 'etiqueta_macho', raza, incierto, issues };
  if (key === 'gemelar') return { crudo, tipo: 'etiqueta_gemelar', raza, incierto, issues };

  // 'ov'/'oc' (typo de teclado adyacente v/c) / 'o v' (ya sin espacios aquí)
  if (/^o[vc]$/.test(key)) {
    return { crudo, tipo: 'ov', raza, incierto, issues };
  }
  if (key === 'av') {
    return { crudo, tipo: 'av', raza, incierto, issues };
  }
  if (key === 'a+') {
    return { crudo, tipo: 'a_mas', raza, incierto, issues };
  }
  if (key === 'o+') {
    return { crudo, tipo: 'o_mas', raza, incierto, issues };
  }
  if (key === 'a') {
    issues.push({ crudo, motivo: "código 'A' (retenida) sin número de cría especificado -- revisar" });
    return { crudo, tipo: 'a_n', raza, incierto, issues };
  }
  const matchNumero = /^a(\d+)/.exec(key);
  if (matchNumero) {
    const numeroCria = parseInt(matchNumero[1], 10);
    const resto = key.slice(matchNumero[0].length);
    if (resto !== '') {
      const extra = /(\d+)/.exec(resto);
      if (extra) {
        issues.push({
          crudo,
          motivo: `se encontró un segundo número ('${extra[1]}') además del principal (${numeroCria}) -- posible ambigüedad de identidad de la cría, revisar`,
        });
      } else {
        issues.push({ crudo, motivo: `texto adicional sin interpretar tras el número de cría: '${resto}'` });
      }
    }
    return { crudo, tipo: 'a_n', numeroCria, raza, incierto, issues };
  }
  const matchAborto = /^(aborto|abort|ab)/.exec(key);
  if (matchAborto) {
    const resto = key.slice(matchAborto[0].length);
    if (resto !== '') {
      issues.push({
        crudo,
        motivo: `texto adicional tras 'abort': '${resto}' -- no se interpreta como fecha en este parser, revisar`,
      });
    }
    return { crudo, tipo: 'aborto', raza, incierto, issues };
  }
  if (key === 'vacia') {
    return { crudo, tipo: 'vacia', raza, incierto, issues };
  }
  if (key === 'vendida') {
    return { crudo, tipo: 'vendida', raza, incierto, issues };
  }
  if (key === '0') {
    issues.push({
      crudo,
      motivo: "SX='0' -- significado no definido en el diseño (plan §7.1 solo lo agrupa como 'estado, no evento'), revisar",
    });
    return { crudo, tipo: 'cero', raza, incierto, issues };
  }
  // 'Mv' y 'gem+' dejaron de ser preguntas abiertas: el dueño los definió el
  // 2026-07-22 (segunda ronda de decisiones, ver plan §8).
  if (key === 'mv') {
    // "Vacas de Martha" -- una marca personal de la dueña sin significado
    // para el sistema. Se reconoce (no cae al genérico 'desconocido' con
    // issue de revisión) y se ignora: ni evento ni estado. El crudo queda
    // intacto, como siempre.
    return { crudo, tipo: 'mv', raza, incierto, issues };
  }
  if (key === 'gem+') {
    // Parto GEMELAR, confirmado por el dueño. `descomponerSX` genera el
    // evento de parto con `datos.gemelar = true`.
    return { crudo, tipo: 'gemelar', raza, incierto, issues };
  }

  issues.push({ crudo, motivo: `código SX no reconocido: '${crudo}' -- no se inventa semántica, queda para revisión` });
  return { crudo, tipo: 'desconocido', raza, incierto, issues };
}

// ----------------------------------------------------------------------------
// 1.c `parseFechaChequeo` -- el título de la fila 1 manda, el nombre de hoja
// es respaldo/validación (regla de doc S2 §3).
// ----------------------------------------------------------------------------

const MESES: ReadonlyArray<{ nombre: string; num: number }> = [
  { nombre: 'enero', num: 1 },
  { nombre: 'febrero', num: 2 },
  { nombre: 'marzo', num: 3 },
  { nombre: 'abril', num: 4 },
  { nombre: 'mayo', num: 5 },
  { nombre: 'junio', num: 6 },
  { nombre: 'julio', num: 7 },
  { nombre: 'agosto', num: 8 },
  { nombre: 'septiembre', num: 9 },
  { nombre: 'octubre', num: 10 },
  { nombre: 'noviembre', num: 11 },
  { nombre: 'diciembre', num: 12 },
];

function normalizarTexto(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/** Busca un nombre de mes en español dentro del texto, tolerando prefijos
 * garabateados (ej. 'ASEPT' contiene 'sep', abreviatura de septiembre) y
 * abreviaturas de 3 letras (ej. 'jun' para junio). Solo substring, sin
 * `\b`: un garabato como 'ASEPT' no tiene frontera de palabra antes de
 * 'sep', así que exigir `\b` perdería el caso real que motiva esta regla
 * (doc S2 §3). */
function encontrarMes(texto: string): { num: number; nombre: string } | null {
  const norm = normalizarTexto(texto);
  for (const { nombre, num } of MESES) {
    const abrev = nombre.slice(0, 3);
    if (norm.includes(nombre) || norm.includes(abrev)) {
      return { num, nombre };
    }
  }
  return null;
}

function clasificarNumero(
  tok: string,
): { tipo: 'dia'; valor: number } | { tipo: 'anio'; valor: number; nota?: string } | null {
  if (tok.length <= 2) {
    const v = parseInt(tok, 10);
    if (v >= 1 && v <= 31) return { tipo: 'dia', valor: v };
    return null;
  }
  const r = normalizarAnio(tok);
  if (anioEnRango(r.anio)) {
    return { tipo: 'anio', valor: r.anio, nota: r.nota };
  }
  return null;
}

/** Busca la primera ventana de 4 dígitos consecutivos dentro de `texto` cuyo
 * valor cae en el rango de años plausible -- tolera basura intermedia (ej.
 * un dígito de más) entre el día y el año de un bloque pegado. */
function buscarAnioValido(texto: string): number | null {
  for (let i = 0; i + 4 <= texto.length; i++) {
    const anio = parseInt(texto.slice(i, i + 4), 10);
    if (anio >= ANIO_MIN && anio <= ANIO_MAX) return anio;
  }
  return null;
}

/** Intenta separar un bloque numérico pegado "día+año" (con basura suelta
 * entremedio, típicamente un carácter perdido) en un título garabateado, ej.
 * 'ENERO 1702024' -> día 17, año 2024 (evidencia real: `CHEQUEO VETE ENERO
 * 1702024`, doc S2 §3). Prueba día de 2 dígitos y de 1 dígito al inicio del
 * bloque y busca un año válido en lo que queda. */
function partirBloqueDiaAnio(bloque: string): { dia: number; anio: number } | null {
  for (const largoDia of [2, 1]) {
    const diaTxt = bloque.slice(0, largoDia);
    const dia = parseInt(diaTxt, 10);
    if (!(dia >= 1 && dia <= 31)) continue;
    const anio = buscarAnioValido(bloque.slice(largoDia));
    if (anio !== null) return { dia, anio };
  }
  return null;
}

function elegirDiaYAnio(tokens: string[]): {
  dia: number | null;
  anio: number | null;
  notaAnio?: string;
  extra: string[];
  bloquesPartidos: string[];
} {
  let dia: number | null = null;
  let anio: number | null = null;
  let notaAnio: string | undefined;
  const extra: string[] = [];
  const bloquesPartidos: string[] = [];

  for (const tok of tokens) {
    const c = clasificarNumero(tok);
    if (c?.tipo === 'dia') {
      if (dia === null) dia = c.valor;
      else extra.push(tok);
      continue;
    }
    if (c?.tipo === 'anio') {
      if (anio === null) {
        anio = c.valor;
        notaAnio = c.nota;
      } else extra.push(tok);
      continue;
    }
    if (tok.length >= 5) {
      const partido = partirBloqueDiaAnio(tok);
      if (partido && dia === null && anio === null) {
        dia = partido.dia;
        anio = partido.anio;
        bloquesPartidos.push(tok);
        continue;
      }
    }
    extra.push(tok);
  }

  return { dia, anio, notaAnio, extra, bloquesPartidos };
}

function extraerCandidata(texto: string): {
  mes: { num: number; nombre: string } | null;
  dia: number | null;
  anio: number | null;
  notaAnio?: string;
  extra: string[];
  bloquesPartidos: string[];
} {
  const mes = encontrarMes(texto);
  const numeros = texto.match(/\d+/g) ?? [];
  const { dia, anio, notaAnio, extra, bloquesPartidos } = elegirDiaYAnio(numeros);
  return { mes, dia, anio, notaAnio, extra, bloquesPartidos };
}

function construirIso(anio: number, mes: number, dia: number): string {
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

export interface ResultadoFechaChequeo {
  fecha: string | null;
  confianza: 'alta' | 'media' | 'baja';
  issues: ParseIssue[];
}

/**
 * Resuelve la fecha real de un chequeo a partir del título de su fila 1 y
 * del nombre de la hoja de Excel. Regla (doc S2 §3): el título manda; si le
 * falta el día, se completa con el nombre de hoja; si título y hoja
 * discrepan en mes o año, se marca un issue y se degrada la confianza --
 * pero el valor final siempre sale del título cuando este lo tiene completo.
 */
export function parseFechaChequeo(tituloR1: string, nombreHoja: string): ResultadoFechaChequeo {
  const issues: ParseIssue[] = [];
  const titulo = convertirRawATexto(tituloR1);
  const hoja = convertirRawATexto(nombreHoja);

  const t = extraerCandidata(titulo);
  const h = extraerCandidata(hoja);

  if (t.extra.length > 0) {
    issues.push({
      crudo: titulo,
      motivo: `valores numéricos adicionales sin usar en el título: ${t.extra.join(', ')} -- posible segunda fecha embebida, revisar`,
    });
  }
  if (t.notaAnio) {
    issues.push({ crudo: titulo, motivo: t.notaAnio });
  }

  let confianza: 'alta' | 'media' | 'baja' = 'alta';
  if (t.bloquesPartidos.length > 0) {
    for (const b of t.bloquesPartidos) {
      issues.push({
        crudo: titulo,
        motivo: `bloque numérico '${b}' sin separador se interpretó como día+año (posible carácter perdido) -- revisar`,
      });
    }
    confianza = 'media';
  }

  if (!t.mes) {
    // El título no tiene mes reconocible -- último recurso: nombre de hoja
    // completo (mejor que devolver null si la hoja SÍ es interpretable).
    if (h.mes && h.dia !== null && h.anio !== null) {
      issues.push({
        crudo: `${titulo} / ${hoja}`,
        motivo: 'el título no tiene mes reconocible; se usó el nombre de hoja completo -- revisar',
      });
      return { fecha: construirIso(h.anio, h.mes.num, h.dia), confianza: 'baja', issues };
    }
    issues.push({
      crudo: `${titulo} / ${hoja}`,
      motivo: 'no se pudo reconocer un mes ni en el título ni en el nombre de hoja',
    });
    return { fecha: null, confianza: 'baja', issues };
  }

  let dia = t.dia;
  let anio = t.anio;

  if (dia === null && h.dia !== null) {
    dia = h.dia;
    issues.push({
      crudo: `${titulo} / ${hoja}`,
      motivo: `día tomado del nombre de hoja (${h.dia}) -- el título no lo incluía`,
    });
    confianza = confianza === 'alta' ? 'media' : confianza;
  }
  if (anio === null && h.anio !== null) {
    anio = h.anio;
    issues.push({
      crudo: `${titulo} / ${hoja}`,
      motivo: `año tomado del nombre de hoja (${h.anio}) -- el título no lo incluía`,
    });
    confianza = confianza === 'alta' ? 'media' : confianza;
  }

  // Discrepancia mes/año entre título y hoja -- señal de hoja copiada/
  // duplicada, se marca aun si el título ya era autosuficiente (doc S2 §3).
  if (h.mes && h.mes.num !== t.mes.num) {
    issues.push({
      crudo: `${titulo} / ${hoja}`,
      motivo: `el nombre de hoja sugiere el mes ${h.mes.nombre} pero el título indica ${t.mes.nombre} -- revisar`,
    });
    confianza = 'baja';
  }
  if (h.anio !== null && anio !== null && h.anio !== anio) {
    issues.push({
      crudo: `${titulo} / ${hoja}`,
      motivo: `el nombre de hoja sugiere el año ${h.anio} pero la fecha resuelta usa ${anio} -- revisar`,
    });
    confianza = 'baja';
  }

  if (dia === null || anio === null) {
    issues.push({
      crudo: `${titulo} / ${hoja}`,
      motivo: 'no se pudo determinar día y/o año de chequeo, ni en el título ni en el nombre de hoja',
    });
    return { fecha: null, confianza: 'baja', issues };
  }

  return { fecha: construirIso(anio, t.mes.num, dia), confianza, issues };
}

// ----------------------------------------------------------------------------
// 1.d `parseValorNumerico` -- PL / #P2, tolerando `#VALUE!` y texto.
// ----------------------------------------------------------------------------

export interface ResultadoValorNumerico {
  valor: number | null;
  issues: ParseIssue[];
}

export interface OpcionesValorNumerico {
  /**
   * Acepta las dos formas manuscritas que aparecen en las celdas de LITROS y
   * en ninguna otra: fracciones de medio/cuarto (`1/2`, `3/4`, `6 1/2`,
   * `6-1/2`, `6½`) y decimales sin parte entera (`.5`, `,5`).
   *
   * Está detrás de una llave, y no abierto para todos, porque este mismo
   * parser lee `numero` (chapeta) y `#P2` (número de partos) en la planilla
   * de chequeo: ahí un `1/2` tiene que seguir siendo un error con issue, no
   * convertirse en 0,5 en silencio. Solo los dos sitios que leen litros
   * (`ocrPesaje.ts`, `pesajesLeche.ts`) lo activan.
   */
  fracciones?: boolean;
}

/** Denominadores admitidos en una fracción manuscrita. Deliberadamente solo
 * medios y cuartos -- es lo que se escribe en una planilla de ordeño. Con
 * cualquier denominador `6/2` (una fecha mal ubicada, p. ej.) se leería como
 * 3 litros sin que nadie se entere; acotado así, cae en el issue de "texto no
 * numérico" y alguien lo mira. */
const DENOMINADORES_FRACCION_VALIDOS = new Set([2, 4]);

/** Fracciones tipográficas que el modelo de visión puede emitir al transcribir
 * un "1/2" manuscrito. Mismas dos que `DENOMINADORES_FRACCION_VALIDOS`. */
const FRACCIONES_UNICODE: Record<string, number> = {
  '½': 0.5,
  '¼': 0.25,
  '¾': 0.75,
};

/** `6 1/2` / `6-1/2` / `1/2` -- parte entera opcional, luego `n/d`. */
const RE_FRACCION_ASCII = /^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/;
/** `6½` / `½` -- parte entera opcional pegada o separada del símbolo. */
const RE_FRACCION_UNICODE = /^(\d+)?\s*([½¼¾])$/;
/** `.5` / `-.5` -- decimal sin parte entera, que el regex estricto rechaza. */
const RE_DECIMAL_SIN_ENTERO = /^-?\.\d+$/;

/**
 * Interpreta las formas manuscritas de `opciones.fracciones`. Devuelve
 * `undefined` cuando el texto no es ninguna de ellas, para que el llamador
 * siga con el camino estricto de siempre -- nunca decide "no es un número",
 * esa sigue siendo decisión de `parseValorNumerico`.
 */
function parseFraccionManuscrita(normalizado: string): number | undefined {
  const unicode = normalizado.match(RE_FRACCION_UNICODE);
  if (unicode) {
    const entero = unicode[1] ? Number(unicode[1]) : 0;
    return entero + FRACCIONES_UNICODE[unicode[2]];
  }

  const ascii = normalizado.match(RE_FRACCION_ASCII);
  if (ascii) {
    const entero = ascii[1] ? Number(ascii[1]) : 0;
    const numerador = Number(ascii[2]);
    const denominador = Number(ascii[3]);
    // Un numerador >= denominador no es una fracción manuscrita de ordeño
    // ("6/2"); se deja caer al issue en vez de leerlo como 3 litros.
    if (!DENOMINADORES_FRACCION_VALIDOS.has(denominador) || numerador >= denominador) return undefined;
    return entero + numerador / denominador;
  }

  if (RE_DECIMAL_SIN_ENTERO.test(normalizado)) return Number(normalizado);

  return undefined;
}

/** Parser genérico para celdas numéricas de la planilla (`PL`, `#P2`, litros).
 * Nunca lanza: un error de fórmula de Excel (`#VALUE!`, `#N/A`, `#DIV/0!`) o
 * texto no numérico produce `valor: null` + issue, nunca `NaN` ni `0`. */
export function parseValorNumerico(raw: unknown, opciones?: OpcionesValorNumerico): ResultadoValorNumerico {
  if (raw === null || raw === undefined) return { valor: null, issues: [] };
  if (typeof raw === 'number') {
    if (Number.isFinite(raw)) return { valor: raw, issues: [] };
    return { valor: null, issues: [{ crudo: String(raw), motivo: 'valor numérico no finito' }] };
  }
  const crudo = String(raw).trim();
  if (crudo === '') return { valor: null, issues: [] };
  if (/^#(VALUE|N\/A|DIV\/0)!?$/i.test(crudo)) {
    return { valor: null, issues: [{ crudo, motivo: 'error de fórmula de Excel propagado (no se reinterpreta aquí)' }] };
  }
  const normalizado = crudo.replace(',', '.');
  if (/^-?\d+(\.\d+)?$/.test(normalizado)) {
    return { valor: Number(normalizado), issues: [] };
  }
  if (opciones?.fracciones) {
    const fraccion = parseFraccionManuscrita(normalizado);
    if (fraccion !== undefined) return { valor: fraccion, issues: [] };
  }
  return { valor: null, issues: [{ crudo, motivo: 'texto no numérico' }] };
}

// ----------------------------------------------------------------------------
// 1.e `parseEstado` -- celda `ESTADO`/`OBS`. Distingue "vacía normal" de
// "vacía problema" (decisión confirmada por el dueño, V14) y preserva la
// fecha heredada de Gen 1 cuando esta columna trae `SEC REAL`/`parto real`
// en vez de un código (doc S2 §2/§7, QA §2.10).
// ----------------------------------------------------------------------------

export type TipoEstado =
  | 'vacia_apta' // ok/0k -- vacía NORMAL y sana, esperando celo (V14, confirmado por el dueño)
  | 'vacia_problema' // rech/rechq/rec/r -- requiere rechequeo/revisión veterinaria
  | 'fecha_heredada' // el valor es una fecha -- residuo de SEC REAL/parto real de Gen 1
  | 'desconocido' // código no reconocido (ej. 'momia', '3m') -- no se inventa semántica
  | 'vacio'; // celda vacía -- no se checó, nunca "0"

export interface ResultadoEstado {
  crudo: string;
  tipo: TipoEstado;
  /** Solo presente cuando `tipo === 'fecha_heredada'`. */
  fecha?: string;
  incierto: boolean;
  issues: ParseIssue[];
}

/** Intenta leer `texto` como una fecha completa (día/mes/año, cualquier
 * separador, reutilizando la misma extracción numérica que `F Servicio`; o
 * ISO directo `yyyy-mm-dd`, forma en que a veces llega si el extractor de
 * origen ya serializó la celda como fecha). `null` si no hay ninguna fecha
 * completa reconocible -- nunca lanza. */
function intentarExtraerFechaHeredada(texto: string): string | null {
  const isoDirecto = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(texto);
  if (isoDirecto) {
    const anio = parseInt(isoDirecto[1], 10);
    const mes = parseInt(isoDirecto[2], 10);
    const dia = parseInt(isoDirecto[3], 10);
    if (anioEnRango(anio) && mes >= 1 && mes <= 12 && dia >= 1 && dia <= 31) {
      return construirIso(anio, mes, dia);
    }
    return null;
  }
  const numeros = texto.match(/\d+/g);
  if (!numeros) return null;
  const fragmentos = dividirCorridaLarga(numeros);
  if (fragmentos.length < 3) return null;
  const { fecha } = normalizarFechaDDMMYYYY(fragmentos[0], fragmentos[1], fragmentos[2]);
  return fecha;
}

/**
 * Parser de la celda `ESTADO`/`OBS`. `ok`/`0k` (y variantes) es un estado
 * SANO -- vacía normal esperando celo, NUNCA se trata como un problema; a
 * diferencia de `rech`/`rechq`/`rec`/`r` (a veces con `?`), que sí indica
 * que la vaca necesita rechequeo/revisión (V14, confirmado por el dueño).
 * `'ok rech'` (2 casos reales, ambas señales en una sola celda) resuelve a
 * `'vacia_problema'`: ante la duda, prevalece la señal más cautelosa, nunca
 * se oculta un "necesita revisión" detrás de un "ok".
 *
 * Esta es la MISMA posición de columna que en Gen 1 traía `SEC REAL`/
 * `parto real` (doc S2 §2) -- a veces el valor es una fecha en vez de un
 * código. Esa fecha documenta un evento de un ciclo reproductivo ANTERIOR:
 * la correspondencia con el SECAR/PP de la fila NO es consistente ni
 * siquiera dentro de una sola hoja (QA §2.10, 57%/43% de split contra ambas
 * proyecciones) -- se preserva como `tipo: 'fecha_heredada'` con un issue,
 * nunca se usa aquí para invalidar o confirmar el ciclo reproductivo vigente.
 */
export function parseEstado(raw: unknown): ResultadoEstado {
  const crudo = convertirRawATexto(raw);
  if (crudo === '') return { crudo, tipo: 'vacio', incierto: false, issues: [] };

  const incierto = crudo.includes('?');
  const sinIncertidumbre = incierto ? crudo.replace(/\?/g, '').trim() : crudo;

  const fechaHeredada = intentarExtraerFechaHeredada(sinIncertidumbre);
  if (fechaHeredada) {
    return {
      crudo,
      tipo: 'fecha_heredada',
      fecha: fechaHeredada,
      incierto,
      issues: [
        {
          crudo,
          motivo:
            'ESTADO/OBS trae una fecha en vez de un código -- residuo de la columna SEC REAL/parto real de Gen 1; documenta un ciclo reproductivo ANTERIOR, no se usa para validar el ciclo actual, revisar',
        },
      ],
    };
  }

  const key = sinIncertidumbre.replace(/\s+/g, '').toLowerCase();

  // 'rech' se revisa ANTES que 'ok': 'ok rech' combina ambas señales -- la
  // más cautelosa prevalece.
  if (/rech|^rec$|^r$/.test(key)) {
    return { crudo, tipo: 'vacia_problema', incierto, issues: [] };
  }
  if (key === 'ok' || key === '0k') {
    return { crudo, tipo: 'vacia_apta', incierto, issues: [] };
  }

  return {
    crudo,
    tipo: 'desconocido',
    incierto,
    issues: [
      { crudo, motivo: `código de ESTADO/OBS no reconocido: '${crudo}' -- no se inventa semántica, queda para revisión` },
    ],
  };
}

// ----------------------------------------------------------------------------
// 1.f `parseUltimaCria` -- celda `Última Cría`: normalmente UNA sola fecha, a
// diferencia de `F Servicio` (hasta 3 intentos de servicio reales). La celda
// llega como texto ya pasado por `valorFechaATexto` (serial de Excel ->
// `D/M/AAAA`, o el texto crudo tal cual si Excel nunca pudo tiparla como
// fecha) -- las mismas fuentes de ruido de F Servicio (años de 2-3 dígitos,
// separadores mixtos) aplican aquí, así que este parser REUTILIZA la misma
// recuperación día/mes/año (`dividirCorridaLarga`/`normalizarFechaDDMMYYYY`/
// `normalizarAnio`) en vez de escribir un segundo parser de fechas.
// ----------------------------------------------------------------------------

export interface ResultadoUltimaCria {
  fecha: string | null;
  issues: ParseIssue[];
}

/**
 * Parser de la celda `ultima_cria_raw` ("Última Cría"). Interpreta SOLO el
 * primer triplete día/mes/año reconocible -- a diferencia de `F Servicio`,
 * esta columna documenta un único nacimiento, no una cadena de intentos,
 * así que nunca se buscan fechas adicionales en el mismo valor; dígitos
 * sobrantes quedan como issue, nunca se inventa una segunda fecha que esta
 * columna no representa.
 *
 * `descomponerSX` usa el resultado (ya parseado por el caller, nunca el
 * texto crudo) para distinguir un parto YA registrado en un chequeo
 * anterior de uno genuinamente nuevo: "Última Cría" es un marcador de
 * ESTADO que permanece igual entre chequeos hasta el próximo nacimiento
 * real, no un evento nuevo por cada chequeo en que aparece (evidencia real:
 * ALINA #157, misma Última Cría en 3 chequeos consecutivos).
 */
export function parseUltimaCria(raw: unknown): ResultadoUltimaCria {
  const crudo = convertirRawATexto(raw);
  if (crudo === '') return { fecha: null, issues: [] };

  const numerosOriginales = crudo.match(/\d+/g);
  if (!numerosOriginales) {
    return { fecha: null, issues: [{ crudo, motivo: 'no contiene una fecha reconocible' }] };
  }

  const fragmentos = dividirCorridaLarga(numerosOriginales);
  if (fragmentos.length < 3) {
    return {
      fecha: null,
      issues: [{ crudo, motivo: `resto numérico sin fecha completa: ${fragmentos.join('/')}` }],
    };
  }

  const [d, m, y] = fragmentos;
  const { fecha, nota } = normalizarFechaDDMMYYYY(d, m, y);
  const issues: ParseIssue[] = [];
  if (nota) issues.push({ crudo, motivo: nota });
  if (fragmentos.length > 3) {
    issues.push({ crudo, motivo: `dígitos adicionales sin usar tras la fecha: ${fragmentos.slice(3).join('/')}` });
  }
  if (crudo.includes('?')) {
    issues.push({ crudo, motivo: "contiene marcador de incertidumbre '?'" });
  }
  if (!fecha) {
    if (!nota) issues.push({ crudo, motivo: 'no se pudo interpretar como fecha día/mes/año' });
    return { fecha: null, issues };
  }
  return { fecha, issues };
}

// ============================================================================
// BLOQUE 2 — Motor de fechas (todo parametrizado desde HatoConfig)
// ============================================================================

/** PP = fecha de servicio + meses de gestación (B2, plan §7.1). Verificado
 * contra 1.124 filas reales con `F Servicio` y `PP` ambos presentes: exacto
 * en 1.123/1.124 (99,9%). */
export function calcularPartoProbable(fechaServicio: string, config: HatoConfig): string {
  return sumarMeses(fechaServicio, config.meses_gestacion_default);
}

/** SECAR = fecha de servicio + (meses de gestación − meses de secado según
 * raza), en UN SOLO PASO desde `fechaServicio` -- NUNCA encadenando
 * `calcularFechaSecar(calcularPartoProbable(...))`. Un segundo barrido
 * cuantitativo sobre 1.156 filas reales (QA, corrige el análisis inicial de
 * S2) confirmó que la fuente deriva `SECAR` de forma INDEPENDIENTE de `PP`:
 * `F Servicio + 7 meses` acierta 1.149/1.156 (99,4%) contra 1.094/1.156
 * (94,6%) de encadenar "PP − 2 meses". Ambas fórmulas son algebraicamente
 * iguales ((Serv+9)−2 = Serv+7) SALVO cuando `F Servicio` cae en día 29-31:
 * `PP` (que sí es +9 meses) clampa al último día de su mes destino, y restar
 * 2 meses desde ese `PP` ya clampado pierde 1-6 días frente a derivar
 * directo (evidencia real: CAPELA, `F Servicio=2020-05-30` -> `SECAR` real
 * en la planilla es `2020-12-30`; encadenar vía `PP=2021-02-28` daría
 * `2020-12-28`, dos días antes). Usa `_default` cuando la raza es
 * desconocida o no está en `meses_secado_por_raza` (Jersey/Holstein=2,
 * Normanda=3 confirmado contra el histórico real). */
export function calcularFechaSecar(
  fechaServicio: string,
  raza: string | null | undefined,
  config: HatoConfig,
): string {
  const clave = raza?.trim().toLowerCase();
  const mesesSecado =
    clave && config.meses_secado_por_raza[clave] !== undefined
      ? config.meses_secado_por_raza[clave]
      : config.meses_secado_por_raza._default;
  return sumarMeses(fechaServicio, config.meses_gestacion_default - mesesSecado);
}

/**
 * Ventana vacía de un animal (migración 217): días máximos entre el parto y
 * el siguiente servicio antes de que una vaca vacía cuente como "problema".
 * Misma búsqueda que `calcularFechaSecar`: raza en minúsculas, luego
 * `_default`. Sin la clave `dias_ventana_vacia_por_raza` (217 sin aplicar)
 * devuelve `dias_espera_voluntaria_post_parto`, el umbral global anterior.
 */
export function diasVentanaVaciaParaRaza(
  raza: string | null | undefined,
  config: Pick<HatoConfig, 'dias_espera_voluntaria_post_parto' | 'dias_ventana_vacia_por_raza'>,
): number {
  const mapa = config.dias_ventana_vacia_por_raza;
  if (!mapa) return config.dias_espera_voluntaria_post_parto;
  const clave = raza?.trim().toLowerCase();
  return clave && mapa[clave] !== undefined ? mapa[clave] : mapa._default;
}

/** Meses de preñez transcurridos entre el servicio y una fecha de
 * referencia (típicamente la del chequeo), calculados por calendario
 * (meses completos, no aproximación por días/30). DELIBERADAMENTE no lee la
 * columna `TP` de la planilla, NI SIQUIERA COMO VALIDACIÓN CRUZADA: un
 * segundo barrido sobre las 45 hojas reconstruyendo
 * `F_Servicio + TP×30.44 días` mostró que TP converge, en 40+ de las 45
 * hojas (incluidas las de 2019), a la ventana 2026-06-17..2026-07-18 --
 * exactamente la fecha del último guardado del archivo (mtime). No es un
 * problema de unidad (meses vs. semanas, como sugería un análisis inicial
 * de S2): TP es una fórmula `TODAY()` de Excel congelada en el guardado más
 * reciente, sin relación con la fila ni con el chequeo que describe. */
export function calcularMesesPrenez(fechaServicio: string, fechaReferencia: string): number {
  const s = parsearIso(fechaServicio);
  const r = parsearIso(fechaReferencia);
  let meses = (r.anio - s.anio) * 12 + (r.mes - s.mes);
  if (r.dia < s.dia) meses -= 1;
  return Math.max(0, meses);
}

// ============================================================================
// BLOQUE 3 — Descomposición SX -> eventos (hato_eventos), plan §7.1
// ============================================================================

export type TipoEventoHato =
  | 'servicio'
  | 'celo'
  | 'confirmacion_prenez'
  | 'parto'
  | 'aborto'
  | 'secado_real'
  | 'venta'
  | 'muerte'
  | 'compra'
  | 'cambio_etapa'
  | 'rechequeo';

export type CriaDestino = 'retenida' | 'macho_vendido' | 'hembra_vendida' | 'muerta' | 'aborto';

/** Forma insertable en `hato_eventos` (sin `id`/`animal_id`/`created_at`,
 * que agrega el caller con acceso a la base). `toro_nombre` es texto libre:
 * resolverlo a `hato_toros.id` es responsabilidad del caller, este motor no
 * tiene acceso a la base para hacer ese lookup. `procedencia` documenta de
 * qué campo crudo salió el evento, para trazabilidad en el diff de revisión
 * (B0/V10). */
export interface EventoDerivado {
  tipo: TipoEventoHato;
  fecha: string;
  fecha_confianza: 'exacta' | 'aproximada' | 'desconocida';
  tipo_servicio?: 'monta' | 'inseminacion';
  toro_nombre?: string;
  cria_destino?: CriaDestino;
  datos?: Record<string, unknown>;
  sx_raw?: string;
  procedencia: string;
}

export interface InputDescomposicionSX {
  /** Fecha del chequeo -- ancla temporal para eventos SX sin fecha propia
   * (parto/aborto reportado en este chequeo, sin fecha exacta conocida). */
  chequeoFecha: string;
  /** Resultado de `parseSX` sobre la celda cruda de esta vaca en este chequeo. */
  sx: ResultadoSX;
  /** Fechas de servicio ya parseadas (`parseFechasServicio(...).fechas`), en
   * orden cronológico. Puede venir vacío. Soporta V7: cuando trae más de
   * una fecha, cada una se emite como su propio evento `servicio` en orden
   * -- es la representación real de "servicio que no cuajó -> re-servicio".
   * No se inventa un evento `celo` intermedio con una fecha que no viene en
   * la planilla; la cadena de servicios ya deja visible el patrón en la
   * timeline (A3). */
  fechasServicio: string[];
  /**
   * Fechas de servicio YA REGISTRADAS como evento `servicio` para este
   * animal, provenientes de chequeos ESTRICTAMENTE ANTERIORES a este --
   * responsabilidad del caller (este motor no tiene acceso a la base para
   * buscar los chequeos previos de un animal, mismo contrato que
   * `ultimaCriaAnterior`). `undefined`/vacío (default) preserva el
   * comportamiento anterior sin cambios -- compatibilidad hacia atrás con
   * todos los fixtures existentes.
   *
   * Root del bug que corrige (verificado en producción, misma forma que el
   * de `ultimaCria`/parto: CAMILA #154, 4 chequeos DISTINTOS con la MISMA
   * F Servicio '2022-08-26' y el mismo toro generaban 4 eventos `servicio`
   * en la base para un solo servicio real): mientras el resultado de un
   * servicio sigue sin confirmarse, la fuente re-copia la F Servicio
   * vigente VERBATIM en cada chequeo bimensual siguiente -- es un marcador
   * de ESTADO, igual que SX/Última Cría, no un evento nuevo por visita.
   *
   * Filtra `fechasServicio` contra ESTE conjunto ANTES de emitir --
   * cualquier fecha que ya aparezca aquí no genera un segundo evento. Nunca
   * deduplica fechas dentro del MISMO arreglo `fechasServicio` entre sí:
   * eso es V7 (una fila puede traer 2-3 intentos de servicio DISTINTOS en
   * una sola celda -- servicio que no cuajó -> re-servicio -- cada fecha es
   * un evento propio) y sigue sin tocarse, sea cual sea `fechasServicioConocidas`.
   */
  fechasServicioConocidas?: readonly string[];
  /**
   * Fechas de servicio del animal ya registradas A MANO (Telegram, ficha)
   * antes o el mismo día de este chequeo. Subconjunto de
   * `fechasServicioConocidas`: NO cambia qué se deduplica -- solo decide si
   * la supresión deja un `ParseIssue` para revisión humana.
   *
   * Root del bug que corrige (#259, verificado en producción): MONZA y
   * AMAPOLA fueron inseminadas por Telegram el mismo día de la visita del
   * veterinario, y el commit del chequeo derivó un SEGUNDO evento `servicio`
   * para cada una porque la ventana de deduplicación excluía el día de la
   * visita (ver `fusionarEventosManualesEnDedupe` en
   * `importHato/commitChequeo.ts`). Ensanchar esa ventana basta para no
   * duplicar el evento, pero la supresión de una fecha manual puede tapar
   * una discrepancia real entre lo que dice la planilla y lo que ya se
   * registró -- caso real MAGNIFICA #103, 2026-09-03: la planilla dice
   * Jericó/inseminación, Telegram dice Jersey/monta. Sin este conjunto la
   * versión de la planilla se descarta en silencio; con él, la supresión de
   * una fecha que también aparece aquí deja un issue nombrando la fecha y lo
   * que la planilla trajo (toro + tipo de servicio), para que un humano
   * decida cuál es correcto. La supresión contra una fecha conocida de un
   * chequeo ANTERIOR (caso CAMILA #154, `fechasServicioConocidas`) sigue
   * silenciosa a propósito -- eso es ruido esperado, no una discrepancia.
   *
   * `undefined`/vacío (default) preserva el comportamiento anterior sin
   * cambios -- compatibilidad hacia atrás con todos los fixtures existentes.
   */
  fechasServicioRegistradasAMano?: readonly string[];
  /** Fecha de parto real, si la planilla la trae explícita (columna `F
   * parto`/`SEC REAL` de Gen 1 -- Gen 2/3 no siempre la tienen, ver doc S2 §2). */
  fechaPartoReal?: string;
  toroNombre?: string;
  tipoServicio?: 'monta' | 'inseminacion';
  /**
   * Desambigua `o_mas` (plan §7.1: "O+ sin parto -> aborto"). El código SX
   * por sí solo no permite distinguir "parió y la cría murió" de "abortó
   * sin parto real" -- ambos se escriben igual en la planilla. Si el caller
   * no lo sabe (`undefined`), se asume parto (lectura mayoritaria de la
   * tabla del plan) pero SIEMPRE se deja un issue para revisión humana --
   * la ambigüedad nunca se resuelve en silencio.
   */
  huboPartoConfirmado?: boolean;
  /**
   * Última cría de ESTA fila, ya parseada a ISO por el caller
   * (`parseUltimaCria(...).fecha`) -- este motor no parsea texto crudo aquí,
   * solo compara fechas ya resueltas (mismo patrón que `sx`/`fechasServicio`).
   * `undefined`/`null` significa "la celda venía vacía o no se pudo
   * interpretar" -- ver la rama correspondiente en el switch de más abajo.
   */
  ultimaCria?: string | null;
  /**
   * Última cría YA CONOCIDA del animal antes de este chequeo -- la que trae
   * el chequeo cronológicamente anterior (o `undefined`/`null` si no hay
   * ninguno, ej. el primer chequeo del animal). Responsabilidad del caller:
   * este motor no tiene acceso a la base para buscar el chequeo anterior de
   * un animal. Junto con `ultimaCria`, decide si un SX que describe un parto
   * es un nacimiento YA registrado -- misma Última Cría que el chequeo
   * anterior, O una a `DIAS_MINIMOS_ENTRE_PARTOS` días o menos de distancia
   * (colapso de partos cercanos, decisión del dueño 2026-07-23) -- o uno
   * genuinamente nuevo. Ver `decidirEventoParto`/`agruparPartosPorProximidad`.
   * Para un análisis con el historial COMPLETO de un animal (no solo "la
   * lectura anterior"), un caller debe llamar `agruparPartosPorProximidad`
   * directamente en vez de invocar este motor fila por fila -- ver
   * `scripts/import-hato/load.ts::cargarEventos` y
   * `scripts/import-hato/recompute-partos-cercanos.ts`.
   */
  ultimaCriaAnterior?: string | null;
}

export interface ResultadoDescomposicionSX {
  eventos: EventoDerivado[];
  issues: ParseIssue[];
}

/** Tipos de `TipoSX` para los que `descomponerSX` puede generar un evento
 * `parto` (sujeto a la deduplicación/colapso de `decidirEventoParto`) --
 * expuesto para que callers que necesitan preseleccionar lecturas de "Última
 * Cría" ANTES de invocar `descomponerSX` (`agruparPartosPorProximidad`
 * necesita el historial completo del animal, no fila por fila) sepan qué
 * filas participan, sin re-derivar esta lista a mano en un segundo lugar.
 * `o_mas` se incluye porque, sin `huboPartoConfirmado` conocido (el caso de
 * Load y de la importación histórica: ningún caller de ese archivo puede
 * saberlo), este motor asume parto por default -- ver la rama `o_mas` de
 * `descomponerSX`. */
export function esTipoSxDeParto(tipo: TipoSX): boolean {
  return tipo === 'ov' || tipo === 'av' || tipo === 'a_n' || tipo === 'a_mas' || tipo === 'o_mas' || tipo === 'gemelar';
}

// ----------------------------------------------------------------------------
// Colapso de partos cercanos (decisión del dueño, 2026-07-23 -- confirmado
// contra producción, no hipotético). La deduplicación EXACTA de arriba
// (misma Última Cría carácter por carácter) no atrapa el caso real donde el
// veterinario re-estima la fecha de memoria en cada visita: el MISMO
// nacimiento queda registrado con lecturas LIGERAMENTE distintas entre
// chequeos consecutivos (evidencia real: GALLEGA #148, "2/12/2025" en el
// chequeo de 2025-11-25, luego "1/11/2025" en el de 2026-02-25 -- 31 días de
// diferencia entre las dos LECTURAS, un solo parto real).
//
// El intervalo real mínimo entre partos de una vaca es ~270+ días, así que
// cualquier par de lecturas de Última Cría a MENOS de
// `DIAS_MINIMOS_ENTRE_PARTOS` es inequívocamente el MISMO nacimiento, nunca
// dos genuinamente distintos. Es una constante TÉCNICA/de seguridad del
// motor -- mismo estilo y motivo que `HORAS_MINIMAS_REENVIO`/
// `DIAS_EXPIRACION_ALERTA` en `hatoAlertas.ts` -- NO un parámetro de negocio
// editable por Gerencia, así que NO vive en `hato_config`.
// ----------------------------------------------------------------------------

export const DIAS_MINIMOS_ENTRE_PARTOS = 60;

/** Una lectura de "Última Cría" ya parseada a ISO (`parseUltimaCria(...).fecha`,
 * nunca `null`), anclada a la fecha del chequeo en que se registró -- unidad
 * mínima que agrupa `agruparPartosPorProximidad`. */
export interface LecturaUltimaCria {
  chequeoFecha: string;
  ultimaCria: string;
}

/** Un cluster de lecturas de Última Cría que `agruparPartosPorProximidad`
 * determinó que representan el MISMO nacimiento real. `lecturas` conserva
 * TODOS los miembros del cluster (orden cronológico de llegada) para que el
 * caller pueda construir un mensaje de revisión citando cada lectura
 * colapsada -- nunca se descarta esa trazabilidad. `fechaEvento` es la
 * Última Cría del ÚLTIMO miembro (decisión del dueño: se asume que el
 * chequeo más reciente trae el dato más corregido/refinado, incluso cuando
 * esa fecha es, como valor calendario, "anterior" a una lectura previa del
 * mismo cluster -- ver el caso real GALLEGA en los tests). Un cluster de un
 * solo miembro (`lecturas.length === 1`) es el caso normal, sin colapso.
 */
export interface ClusterParto {
  lecturas: LecturaUltimaCria[];
  fechaEvento: string;
  fechaConfianza: 'exacta';
}

/**
 * Agrupa una secuencia CRONOLÓGICAMENTE ORDENADA de lecturas de "Última
 * Cría" de un MISMO animal (responsabilidad del caller: esta función no
 * ordena ni filtra por animal) en clusters de "mismo nacimiento real",
 * cuando dos lecturas caen a `umbralDias` (o menos) de distancia.
 *
 * Encadena contra el ÚLTIMO miembro del cluster ACTUALMENTE ABIERTO -- nunca
 * contra su primer miembro ni contra un valor fijo. Es lo que resuelve
 * correctamente la oscilación real A -> B -> A: B se agrupa con A por estar
 * a <= `umbralDias`; la segunda A se agrupa con B (no con la primera A) por
 * el mismo motivo, aunque numéricamente A2 == A1. Reabrir un cluster nuevo
 * solo porque una lectura "coincide" con un valor de varias lecturas atrás
 * partiría en dos un nacimiento real que la fuente reportó tres veces (ver
 * test de oscilación).
 *
 * Un exact-repeat (misma Última Cría carácter por carácter, el caso que
 * arregló `decidirEventoParto` antes de esta sesión) es simplemente el caso
 * degenerado de distancia 0 -- este mecanismo lo cubre sin un camino
 * separado, nunca dos mecanismos de deduplicación superpuestos.
 */
export function agruparPartosPorProximidad(
  lecturas: LecturaUltimaCria[],
  umbralDias: number = DIAS_MINIMOS_ENTRE_PARTOS,
): ClusterParto[] {
  const clusters: LecturaUltimaCria[][] = [];

  for (const lectura of lecturas) {
    const clusterActual = clusters.at(-1);
    const ultimoMiembro = clusterActual?.at(-1);
    if (ultimoMiembro && Math.abs(diferenciaDias(ultimoMiembro.ultimaCria, lectura.ultimaCria)) <= umbralDias) {
      clusterActual!.push(lectura);
    } else {
      clusters.push([lectura]);
    }
  }

  return clusters.map((miembros) => ({
    lecturas: miembros,
    fechaEvento: miembros.at(-1)!.ultimaCria,
    fechaConfianza: 'exacta' as const,
  }));
}

/** Decide, para las ramas de `descomponerSX` que describen un parto (OV/AV/
 * A{n}/A+/O+ confirmado como parto/gemelar -- NUNCA aborto, que no se
 * "arrastra" entre chequeos de la misma forma), si corresponde emitir un
 * evento nuevo y con qué fecha/confianza.
 *
 * Raíz del bug que corrige (verificado en producción, ALINA #157 y, para el
 * colapso por proximidad, GALLEGA #148): el SX de la planilla es un marcador
 * de ESTADO que la fuente deja igual en varios chequeos bimensuales
 * seguidos hasta el próximo parto real -- exactamente como `ultima_cria_raw`
 * permanece (aproximadamente) congelada en la misma fecha. Sin comparar
 * contra el valor anterior, cada chequeo con el mismo SX generaba un evento
 * `parto` nuevo, fechado al chequeo (nunca al nacimiento real); y sin
 * tolerancia de proximidad, un veterinario re-estimando la fecha de memoria
 * en cada visita (GALLEGA: "2/12/2025" y luego "1/11/2025", 31 días de
 * diferencia) seguía generando un duplicado, solo que ahora fechado a un
 * valor "exacto" pero incorrecto en vez de al chequeo.
 *
 * Tres casos:
 *   1. Sin `ultimaCria` interpretable -- no hay con qué verificar si este
 *      parto ya se registró antes ni su fecha real. Se conserva el
 *      comportamiento previo del motor (fecha del chequeo o
 *      `fechaPartoReal` si el caller la trae, confianza 'aproximada' salvo
 *      que sí venga `fechaPartoReal') pero SIEMPRE se deja un issue --
 *      "ambiguo -> revisión, nunca en silencio", la misma regla que rige
 *      todo este archivo.
 *   2. Sin `ultimaCriaAnterior` conocida (ej. primer chequeo del animal) --
 *      nada con qué comparar todavía; este es el primer miembro de un
 *      cluster potencial. Se emite, `fecha = ultimaCria`, confianza exacta.
 *   3. `ultimaCriaAnterior` conocida -- se agrupan ambas lecturas con
 *      `agruparPartosPorProximidad` (mismo mecanismo que usan los callers
 *      con el historial completo, aquí aplicado a un par):
 *        - Si caen en el MISMO cluster (idénticas, o a `DIAS_MINIMOS_ENTRE_PARTOS`
 *          días o menos una de otra) -- el mismo nacimiento que ya generó un
 *          evento en un chequeo previo. No se emite un segundo evento. Un
 *          colapso EXACTO no deja issue (comportamiento verificado en
 *          producción antes de esta sesión, ver el test "ALINA #157"); un
 *          colapso por PROXIMIDAD (distinto pero cercano) SÍ deja un issue
 *          -- el evento ya insertado para la lectura anterior sigue fechado
 *          a esa lectura, y este motor (llamado fila por fila, sin acceso a
 *          la BD) no puede corregirlo desde aquí; queda para revisión
 *          humana o para el recompute batch (`scripts/import-hato/recompute-partos-cercanos.ts`).
 *        - Si caen en clusters DISTINTOS -- nacimiento genuinamente nuevo:
 *          `fecha = ultimaCria`, `confianza = 'exacta'`.
 */
function decidirEventoParto(input: InputDescomposicionSX): {
  emitir: boolean;
  fecha: string;
  confianza: 'exacta' | 'aproximada';
  issue?: ParseIssue;
} {
  const fechaFallback = input.fechaPartoReal ?? input.chequeoFecha;
  const confianzaFallback: 'exacta' | 'aproximada' = input.fechaPartoReal ? 'exacta' : 'aproximada';

  if (input.ultimaCria === undefined || input.ultimaCria === null) {
    return {
      emitir: true,
      fecha: fechaFallback,
      confianza: confianzaFallback,
      issue: {
        crudo: input.sx.crudo,
        motivo:
          "SX indica un parto pero la celda 'Última Cría' está vacía o no se pudo interpretar -- no se puede verificar si este nacimiento ya se registró en un chequeo anterior ni conocer su fecha real; se usó la fecha del chequeo como aproximación, revisar",
      },
    };
  }

  if (input.ultimaCriaAnterior === undefined || input.ultimaCriaAnterior === null) {
    return { emitir: true, fecha: input.ultimaCria, confianza: 'exacta' };
  }

  const clusters = agruparPartosPorProximidad([
    { chequeoFecha: '(anterior)', ultimaCria: input.ultimaCriaAnterior },
    { chequeoFecha: input.chequeoFecha, ultimaCria: input.ultimaCria },
  ]);

  if (clusters.length === 1) {
    const esExacto = input.ultimaCria === input.ultimaCriaAnterior;
    return {
      emitir: false,
      fecha: fechaFallback,
      confianza: confianzaFallback,
      issue: esExacto
        ? undefined
        : {
            crudo: input.sx.crudo,
            motivo:
              `Última Cría '${input.ultimaCria}' está a ${Math.abs(diferenciaDias(input.ultimaCriaAnterior, input.ultimaCria))} día(s) de la lectura anterior conocida ('${input.ultimaCriaAnterior}') -- menos de ${DIAS_MINIMOS_ENTRE_PARTOS} días, es el MISMO nacimiento reportado con una fecha distinta (probable re-estimación del veterinario), no un parto nuevo; no se emite un segundo evento. El evento ya registrado para la lectura anterior sigue fechado a '${input.ultimaCriaAnterior}' -- este motor no puede corregirlo desde una fila nueva (no tiene acceso al evento ya insertado). Revisar si '${input.ultimaCria}' es el dato más confiable y, de ser así, corregir la fecha del evento existente manualmente (o vía el recompute batch).`,
          },
    };
  }

  return { emitir: true, fecha: input.ultimaCria, confianza: 'exacta' };
}

/**
 * Descompone el resultado de `parseSX` + las fechas de servicio de una
 * vaca en un chequeo dado en la lista de `hato_eventos` que corresponde
 * insertar, según la tabla de descomposición del plan §7.1. Devuelve los
 * eventos ordenados cronológicamente, cada uno con su `procedencia`.
 */
export function descomponerSX(input: InputDescomposicionSX): ResultadoDescomposicionSX {
  const eventos: EventoDerivado[] = [];
  const issues: ParseIssue[] = [...input.sx.issues];

  // Bug real de producción (CAMILA #154, ver `fechasServicioConocidas`): una
  // F Servicio sin confirmar se re-copia VERBATIM en cada chequeo siguiente
  // -- sin este filtro, cada chequeo donde la fecha sigue ahí generaba un
  // evento `servicio` NUEVO para el mismo servicio real. El filtro es SOLO
  // contra fechas conocidas de chequeos ANTERIORES (`fechasServicioConocidas`)
  // -- las fechas DENTRO de este mismo `fechasServicio` nunca se deduplican
  // entre sí (V7: varios intentos DISTINTOS en una sola celda son eventos
  // propios), por eso el índice `i` de `procedencia` sigue anclado a la
  // posición original en el arreglo, no a la posición tras filtrar.
  const fechasServicioConocidas = new Set(input.fechasServicioConocidas ?? []);
  // #259: subconjunto de `fechasServicioConocidas` que vino de un evento
  // MANUAL (Telegram/ficha), no de un chequeo anterior -- ver el
  // `fechasServicioRegistradasAMano` de `InputDescomposicionSX`. Suprimir
  // esa fecha en silencio tapa una posible discrepancia planilla/Telegram
  // (toro, tipo de servicio); suprimir una fecha de un chequeo anterior
  // (CAMILA #154) sigue sin dejar issue, es ruido esperado.
  const fechasServicioRegistradasAMano = new Set(input.fechasServicioRegistradasAMano ?? []);
  input.fechasServicio.forEach((fecha, i) => {
    if (fechasServicioConocidas.has(fecha)) {
      if (fechasServicioRegistradasAMano.has(fecha)) {
        issues.push({
          crudo: fecha,
          motivo:
            `La fecha de servicio '${fecha}' ya está registrada a mano (Telegram/ficha) para este animal -- ` +
            `la planilla trae Toro '${input.toroNombre ?? 'sin dato'}' / tipo de servicio '${input.tipoServicio ?? 'sin dato'}' ` +
            `para esa misma fecha, que puede no coincidir con lo ya registrado; no se creó un segundo evento, revisar cuál es correcto.`,
        });
      }
      return; // ya registrado (chequeo anterior o evento manual) -- no es un servicio nuevo
    }
    eventos.push({
      tipo: 'servicio',
      fecha,
      fecha_confianza: 'exacta',
      tipo_servicio: input.tipoServicio,
      toro_nombre: input.toroNombre,
      sx_raw: input.sx.crudo,
      procedencia: `fecha_servicio_raw[${i}]`,
    });
  });

  const fechaEvento = input.fechaPartoReal ?? input.chequeoFecha;
  const confianzaEvento: 'exacta' | 'aproximada' = input.fechaPartoReal ? 'exacta' : 'aproximada';

  switch (input.sx.tipo) {
    case 'ov': {
      const decision = decidirEventoParto(input);
      if (decision.issue) issues.push(decision.issue);
      if (decision.emitir) {
        eventos.push({
          tipo: 'parto',
          fecha: decision.fecha,
          fecha_confianza: decision.confianza,
          cria_destino: 'macho_vendido',
          sx_raw: input.sx.crudo,
          procedencia: 'sx_raw',
        });
      }
      break;
    }
    case 'av': {
      const decision = decidirEventoParto(input);
      if (decision.issue) issues.push(decision.issue);
      if (decision.emitir) {
        eventos.push({
          tipo: 'parto',
          fecha: decision.fecha,
          fecha_confianza: decision.confianza,
          cria_destino: 'hembra_vendida',
          sx_raw: input.sx.crudo,
          procedencia: 'sx_raw',
        });
      }
      break;
    }
    case 'a_n': {
      if (input.sx.numeroCria === undefined) {
        issues.push({
          crudo: input.sx.crudo,
          motivo: "código 'A' (retenida) sin número de cría -- no se puede dar de alta/emparejar el animal, revisar",
        });
      }
      const decision = decidirEventoParto(input);
      if (decision.issue) issues.push(decision.issue);
      if (decision.emitir) {
        eventos.push({
          tipo: 'parto',
          fecha: decision.fecha,
          fecha_confianza: decision.confianza,
          cria_destino: 'retenida',
          datos: input.sx.numeroCria !== undefined ? { numero_cria: input.sx.numeroCria } : undefined,
          sx_raw: input.sx.crudo,
          procedencia: 'sx_raw',
        });
      }
      break;
    }
    case 'a_mas': {
      const decision = decidirEventoParto(input);
      if (decision.issue) issues.push(decision.issue);
      if (decision.emitir) {
        eventos.push({
          tipo: 'parto',
          fecha: decision.fecha,
          fecha_confianza: decision.confianza,
          cria_destino: 'muerta',
          sx_raw: input.sx.crudo,
          procedencia: 'sx_raw',
        });
      }
      break;
    }
    case 'o_mas':
      if (input.huboPartoConfirmado === false) {
        // Aborto explícito -- NUNCA se deduplica contra Última Cría: un
        // aborto no deja un nacimiento que "Última Cría" pueda congelar
        // entre chequeos, cada reporte de aborto es un evento real propio.
        eventos.push({
          tipo: 'aborto',
          fecha: fechaEvento,
          fecha_confianza: confianzaEvento,
          sx_raw: input.sx.crudo,
          procedencia: 'sx_raw',
        });
      } else {
        if (input.huboPartoConfirmado === undefined) {
          issues.push({
            crudo: input.sx.crudo,
            motivo:
              "'O+'/'A+' es ambiguo entre parto con cría muerta y aborto sin parto (plan §7.1) -- se asumió parto por ser la lectura mayoritaria; confirmar con Martha si corresponde registrar aborto en su lugar",
          });
        }
        const decision = decidirEventoParto(input);
        if (decision.issue) issues.push(decision.issue);
        if (decision.emitir) {
          eventos.push({
            tipo: 'parto',
            fecha: decision.fecha,
            fecha_confianza: decision.confianza,
            cria_destino: 'muerta',
            sx_raw: input.sx.crudo,
            procedencia: 'sx_raw',
          });
        }
      }
      break;
    case 'aborto':
      // Aborto explícito -- mismo motivo que la rama de 'o_mas' arriba: nunca
      // se deduplica contra Última Cría, cada reporte es un evento propio.
      eventos.push({
        tipo: 'aborto',
        fecha: fechaEvento,
        fecha_confianza: confianzaEvento,
        sx_raw: input.sx.crudo,
        procedencia: 'sx_raw',
      });
      break;
    case 'vendida':
      issues.push({
        crudo: input.sx.crudo,
        motivo: "SX indica 'vendida' -- no se genera evento aquí (la venta se registra por el flujo de TransaccionGanadoForm/migración 059); confirmar que exista",
      });
      break;
    case 'gemelar': {
      // Parto gemelar (decisión del dueño, 2026-07-22). Se emite UN evento de
      // parto con la marca `gemelar` en `datos`, sujeto a la misma
      // deduplicación contra Última Cría que el resto de las ramas de parto.
      // El destino de las crías no está registrado en la planilla (TERNERAS
      // solo registra hembras, y no hay filas para este parto) -- se
      // documenta como issue en vez de inventar `cria_destino`, SIEMPRE
      // (incluso cuando el evento no se emite por ser un duplicado ya
      // registrado): es información sobre la fila, no sobre el evento.
      const decision = decidirEventoParto(input);
      if (decision.issue) issues.push(decision.issue);
      if (decision.emitir) {
        eventos.push({
          tipo: 'parto',
          fecha: decision.fecha,
          fecha_confianza: decision.confianza,
          datos: { gemelar: true },
          sx_raw: input.sx.crudo,
          procedencia: 'sx_raw',
        });
      }
      issues.push({
        crudo: input.sx.crudo,
        motivo:
          'parto GEMELAR (gem+, confirmado por el dueño 2026-07-22) -- el destino de las crías no quedó registrado en la planilla, no se asume',
      });
      break;
    }
    case 'etiqueta_hembra':
    case 'etiqueta_macho':
    case 'etiqueta_gemelar':
    case 'vacia':
    case 'cero':
    case 'mv':
    case 'desconocido':
    case 'vacio':
      // Estado, no evento (plan §7.1) -- o SX vacío/no reconocido/marca
      // personal ('Mv', sin significado para el sistema): no se inventa un
      // evento reproductivo sin evidencia real.
      break;
    default: {
      const _exhaustivo: never = input.sx.tipo;
      void _exhaustivo;
    }
  }

  eventos.sort((a, b) => a.fecha.localeCompare(b.fecha));

  return { eventos, issues };
}

// ----------------------------------------------------------------------------
// 3.b Sexo de la cría -- se DERIVA en lectura, nunca se persiste.
//
// POR QUÉ NO HAY COLUMNA: el sexo ya está contenido dos veces en lo que
// `hato_eventos` guarda de cada parto -- en `sx_raw` (la celda SX verbatim) y,
// de forma parcial, en `cria_destino`. Agregar una tercera copia obligaría a
// mantener sincronizados tres campos que salen del MISMO parser; una columna
// nueva solo puede desincronizarse. Derivar en lectura no puede.
//
// REGLA DEL DUEÑO (2026-07-29): en el código SX la LETRA define el sexo en
// toda la familia -- `A` = hembra, `O` = macho -- y `+` significa que la cría
// murió. La ambigüedad que `descomponerSX` documenta para `O+`/`A+` es si el
// evento fue parto o aborto, NUNCA cuál era el sexo.
// ----------------------------------------------------------------------------

export type SexoCria = 'hembra' | 'macho';

export interface InputSexoCria {
  /** `hato_eventos.sx_raw` del evento `parto` -- la celda SX de la planilla
   * verbatim. Fuente AUTORITATIVA: es la única que conserva la letra, y se
   * lee con el `parseSX` que ya existe (jamás un segundo intérprete de SX,
   * regla dura del módulo). */
  sxRaw?: string | null;
  /** `hato_eventos.cria_destino` -- respaldo cuando `sx_raw` falta o su tipo
   * no determina un sexo. Solo alcanza para 3 de sus 5 valores: la letra ya
   * se perdió en `'muerta'` (viene tanto de `A+` como de `O+`) y `'aborto'`
   * no tiene cría. */
  criaDestino?: CriaDestino | null;
}

/** Sexo que implica cada `TipoSX`, siguiendo la letra inicial. Los tipos que
 * no son un parto con cría identificable (aborto, gemelar -- dos crías, la
 * planilla no dice sus sexos --, estados, basura) no determinan sexo: `null`,
 * nunca un valor por defecto. */
function sexoDesdeTipoSX(tipo: TipoSX): SexoCria | null {
  switch (tipo) {
    case 'etiqueta_macho':
    case 'ov': // O = macho, vendido
    case 'o_mas': // O = macho, murió
      return 'macho';
    case 'etiqueta_hembra':
    case 'av': // A = hembra, vendida
    case 'a_n': // A = hembra, retenida (el número es la chapeta de la cría)
    case 'a_mas': // A = hembra, murió
      return 'hembra';
    case 'aborto':
    case 'gemelar':
    case 'etiqueta_gemelar':
    case 'vacia':
    case 'vendida':
    case 'cero':
    case 'mv':
    case 'desconocido':
    case 'vacio':
      return null;
    default: {
      const _exhaustivo: never = tipo;
      void _exhaustivo;
      return null;
    }
  }
}

/**
 * Sexo de la cría del último parto conocido, o `null` cuando el dato no es
 * determinable -- nunca se inventa (misma regla de "sin dato, nunca 0" del
 * resto del módulo: una cría sin sexo legible se imprime en blanco, no como
 * "macho por defecto").
 *
 * Orden de precedencia, no acumulativo: primero `sx_raw` vía `parseSX`
 * (conserva la letra, así que resuelve incluso los casos que `cria_destino`
 * ya no puede distinguir); si ese camino no determina nada, se cae a
 * `cria_destino`, que basta para `macho_vendido`/`hembra_vendida`/`retenida`
 * pero no para `muerta`. El respaldo es sólido porque esos tres valores solo
 * pueden provenir de una letra: `retenida` siempre viene de un código `A{n}`
 * (verificado contra los 333 partos de producción el 2026-07-29: 103/103
 * `retenida` con letra `A`, 27/27 `hembra_vendida` con `A`, 179/179
 * `macho_vendido` con `O`). `'muerta'` es el único que NO se puede resolver
 * así: recibe tanto `A+` como `O+` (16 con `O` y 7 con `A` en producción), de
 * modo que la letra ya se perdió y el sexo queda sin dato.
 */
export function derivarSexoCria(input: InputSexoCria): SexoCria | null {
  const sxRaw = input.sxRaw;
  if (sxRaw !== null && sxRaw !== undefined && String(sxRaw).trim() !== '') {
    const sexo = sexoDesdeTipoSX(parseSX(sxRaw).tipo);
    if (sexo) return sexo;
  }

  switch (input.criaDestino) {
    case 'macho_vendido':
      return 'macho';
    case 'hembra_vendida':
    case 'retenida':
      return 'hembra';
    // `'muerta'` viene de `A+` Y de `O+`: la letra ya se perdió. `'aborto'`
    // no tiene cría. Ninguno de los dos determina sexo.
    case 'muerta':
    case 'aborto':
    case null:
    case undefined:
      return null;
    default: {
      const _exhaustivo: never = input.criaDestino;
      void _exhaustivo;
      return null;
    }
  }
}

// ============================================================================
// BLOQUE 4 — Derivación de estado reproductivo (v_hato_estado_actual + config)
// ============================================================================

/** Evidencia detrás de una confirmación de preñez (`hato_eventos.datos.metodo`,
 * escrito por `hatoCicloManual.ts` desde S3). Es la ÚNICA diferencia entre
 * los estados "servida" y "confirmada" de D-D. */
export type MetodoConfirmacionPrenez = 'presuncion' | 'palpacion';

/** Motivo por el que una vaca necesita revisión humana, para la columna de
 * señales de la lista del hato (D-D, 2026-08-13: "el estado ya no absorbe
 * aborto/indeterminado — eso vive en una columna de alertas aparte que dice
 * qué pasó"). Nunca se mezcla con `estado`: el estado dice en qué punto del
 * ciclo está la vaca, la señal dice por qué ese dato puede no ser confiable.
 *
 * - `aborto`: el evento más reciente del animal es un aborto. El estado SÍ
 *   se conoce (queda vacía) -- la señal solo explica el porqué.
 * - `evento_posterior`: hay un evento más nuevo que los 4 que este motor
 *   sabe clasificar y NO es un aborto (celo, rechequeo, compra,
 *   cambio_etapa...). Ahí el estado es genuinamente desconocido. */
export interface SenalRevisionHato {
  tipo: 'aborto' | 'evento_posterior';
  fecha: string;
}

/** Subconjunto de columnas de `v_hato_estado_actual` (migración 056, ampliada
 * por 062/089/092/094) que este motor consume. La vista expone solo hechos --
 * todo el cálculo de fechas/umbrales vive aquí, nunca en la vista
 * (plan §7.1, brief S1 Decisión 3). */
export interface EstadoActualHatoRow {
  etapa: 'ternera' | 'novilla' | 'vaca' | 'toro';
  raza: string | null;
  estado: 'activa' | 'vendida' | 'muerta' | 'descartada';
  num_partos: number;
  ultimo_chequeo_fecha: string | null;
  ultimo_servicio_fecha: string | null;
  ultimo_parto_fecha: string | null;
  ultimo_secado_real_fecha: string | null;
  ultima_confirmacion_prenez_fecha: string | null;
  /** MAX(fecha) sobre TODO `hato_eventos` para este animal, cualquier tipo
   * (columna de la vista). Se usa solo como salvaguarda: si hay un evento
   * más reciente que los 4 que este motor sabe clasificar por separado
   * (servicio/confirmación/secado_real/parto), típicamente un aborto, venta
   * o muerte, no se proyecta un ciclo de preñez activo con datos que ese
   * evento puede haber invalidado -- ver `derivarEstadoReproductivo`. */
  ultimo_evento_fecha: string | null;
  /** `datos->>'metodo'` del ÚLTIMO `confirmacion_prenez` (columna de la
   * vista desde la migración 094). Decisión del dueño D-D (2026-08-13):
   * "servida = preñada por presunción, confirmada = palpada", así que este
   * campo es lo único que separa dos estados distintos a partir del MISMO
   * tipo de evento. `null` = confirmación sin método registrado
   * (importación histórica o marca anterior a S3) y se trata como
   * PRESUNCIÓN: afirmar que un veterinario palpó sin evidencia es la única
   * lectura de las dos que no se puede deshacer. */
  ultima_confirmacion_prenez_metodo: MetodoConfirmacionPrenez | null;
  /** MAX(fecha) de los eventos `aborto` del animal (columna de la vista
   * desde la migración 094). Permite tipificar el caso que antes caía en
   * `indeterminado` sin explicación: tras un aborto la vaca está VACÍA (eso
   * es un hecho biológico, no una suposición) y el motivo viaja en
   * `senal_revision`, no disfrazado dentro del `estado`. */
  ultimo_aborto_fecha: string | null;
  /** `tipo` de `parseEstado` sobre el `ESTADO`/`OBS` del último chequeo
   * cerrado (`'vacia_apta' | 'vacia_problema' | 'fecha_heredada' |
   * 'desconocido' | 'vacio'`), o `null` si no hay ninguna señal disponible
   * -- hoy `hato_chequeo_vacas` no tiene una columna normalizada para esto
   * (ver nota en `derivarEstadoReproductivo`), así que en la práctica este
   * campo llega `null` hasta que exista esa columna. Requerido (no
   * opcional) para que cada caller decida explícitamente "no tengo esta
   * señal" en vez de omitirlo por accidente. */
  ultimo_estado_chequeo: TipoEstado | null;
}

export type EstadoReproductivo =
  | 'cria'
  | 'novilla'
  | 'servida'
  | 'preñada'
  | 'proxima_a_secar'
  | 'seca'
  | 'parida_reciente'
  | 'vacia_por_servir'
  /** Hay un evento posterior al último que este motor sabe clasificar
   * (servicio/confirmación/secado_real/parto) -- probablemente aborto, venta
   * o muerte, pero `v_hato_estado_actual` no lo tipifica en una columna
   * propia. No se proyecta preñez con datos que ese evento pudo invalidar. */
  | 'indeterminado'
  | 'vendida'
  | 'muerta'
  | 'descartada';

export interface AlertasReproductivas {
  secado_due: boolean;
  rechequeo_due: boolean;
  servicio_sin_confirmacion: boolean;
  parto_proximo: boolean;
}

export interface EstadoReproductivoDerivado {
  estado: EstadoReproductivo;
  fecha_secar: string | null;
  fecha_probable_parto: string | null;
  dias_abiertos: number | null;
  /**
   * Días de preñez transcurridos (último servicio -> `fechaReferencia`).
   * Solo en preñez confirmada (`preñada`, `proxima_a_secar`); `null` en
   * cualquier otro estado (E3). Nunca 0 por ausencia de dato.
   */
  tiempo_prenez_dias: number | null;
  /**
   * Días desde el secado real (`ultimo_secado_real_fecha` -> `fechaReferencia`).
   * Solo en `seca`; `null` en cualquier otro estado (E3). El "tiempo vacía"
   * NO tiene campo propio: es `dias_abiertos` (mismo dato), que la UI muestra
   * según el estado.
   */
  tiempo_secada_dias: number | null;
  proxima_a_reemplazo: boolean;
  /**
   * Discriminador "¿esta vaca vacía es normal o es un problema?" (V14,
   * confirmado por el dueño). Solo tiene sentido para los estados
   * efectivamente "vacía" (`vacia_por_servir`, `parida_reciente`) -- en
   * cualquier otro estado (preñez activa, cría, terminal, indeterminado)
   * es `null` porque la pregunta no aplica. Dentro de esos dos estados:
   * `true`/`false` cuando hay señal (`ultimo_estado_chequeo`, o el tiempo
   * transcurrido sin nuevo servicio supera `dias_servicio_sin_confirmacion`
   * como proxy -- ver comentario en el cuerpo de la función); `null` cuando
   * no hay ninguna señal disponible -- nunca se adivina.
   */
  vacia_es_problema: boolean | null;
  /**
   * Motivo por el que este animal necesita una mirada humana (D-D). `null`
   * = nada que revisar. Es información SEPARADA de `estado` a propósito: el
   * vocabulario de 5 estados del dueño (vacía · servida · confirmada · por
   * secar · seca) describe el punto del ciclo, y meter "abortó" o "hay algo
   * raro" dentro de esa lista obligaría a mentir en uno de los dos ejes.
   */
  senal_revision: SenalRevisionHato | null;
  alertas: AlertasReproductivas;
}

const SIN_ALERTAS: AlertasReproductivas = {
  secado_due: false,
  rechequeo_due: false,
  servicio_sin_confirmacion: false,
  parto_proximo: false,
};

type EventoCiclo = 'servicio' | 'confirmacion' | 'secado_real' | 'parto';

/** Prioridad de avance del ciclo, usada SOLO para desempatar cuando dos
 * eventos de `hato_eventos` comparten la misma `fecha` (S3, marcas manuales
 * del ciclo -- ver docs/plan_hato_ciclo_manual_override.md §2.1). Dentro de
 * un mismo día la secuencia solo puede avanzar: no se sirve una vaca que
 * parió ese día, no se seca una que se confirmó ese día y luego se
 * re-sirvió. En empate gana el evento MÁS avanzado (`parto` > `secado_real`
 * > `confirmacion` > `servicio`), nunca "el insertado primero" (el orden
 * estable de `Array.prototype.sort` sobre los `candidatos.push(...)` de
 * abajo) y JAMÁS `created_at`: el commit de un chequeo borra y re-inserta
 * sus eventos derivados (migración 065), así que su `created_at` siempre es
 * el más nuevo y ganaría todos los empates contra una marca manual
 * anterior -- exactamente el bug que este desempate evita. */
const PRIORIDAD_EMPATE_CICLO: Record<EventoCiclo, number> = {
  servicio: 0,
  confirmacion: 1,
  secado_real: 2,
  parto: 3,
};

function calcularRechequeoDue(fila: EstadoActualHatoRow, config: HatoConfig, fechaReferencia: string): boolean {
  if (!fila.ultimo_chequeo_fecha) return false;
  return diferenciaDias(fila.ultimo_chequeo_fecha, fechaReferencia) >= config.dias_rechequeo_due;
}

/** Discrimina "vacía normal" (apta, esperando celo) de "vacía problema"
 * (V14, confirmado por el dueño): primero por la señal explícita de
 * `ultimo_estado_chequeo` (`vacia_apta` -> normal, `vacia_problema` ->
 * problema); si no hay señal, cae a la ventana vacía de su raza
 * (`diasVentanaVaciaParaRaza`, migración 217) sobre `diasSinProgreso` (días desde el último parto sin un nuevo
 * servicio): dentro del período de espera voluntario una vaca vacía es
 * NORMAL, pasado ese punto es un problema.
 *
 * Ese umbral tiene clave propia en `hato_config` desde la migración 062. La
 * primera versión de este motor reutilizaba `dias_servicio_sin_confirmacion`
 * como proxy, lo cual acoplaba dos conceptos distintos: cambiar el umbral de
 * "servicio sin confirmar" movía en silencio la clasificación de vacías.
 * Separarlos es justamente el punto de la clave nueva.
 *
 * Sin `ultimo_estado_chequeo` NI `diasSinProgreso` (nunca hubo parto que
 * ancle la cuenta), devuelve `null` -- nunca se adivina sin ninguna señal. */
function clasificarVaciaProblema(
  ultimoEstadoChequeo: TipoEstado | null,
  diasSinProgreso: number | null,
  raza: string | null | undefined,
  config: HatoConfig,
): boolean | null {
  if (ultimoEstadoChequeo === 'vacia_problema') return true;
  if (ultimoEstadoChequeo === 'vacia_apta') return false;
  if (diasSinProgreso !== null) {
    return diasSinProgreso >= diasVentanaVaciaParaRaza(raza, config);
  }
  return null;
}

/**
 * D-D (dueño, 2026-08-13): una confirmación de preñez vale como `preñada`
 * (etiqueta "Confirmada") SOLO si viene de una palpación. Una confirmación
 * por presunción deja a la vaca en `servida` -- que es exactamente lo que
 * el dueño quiso decir con "servida = preñada por presunción".
 *
 * `null` (confirmación sin método: importación histórica o marca anterior a
 * S3) se lee como presunción. Es la asimetría deliberada: dar por palpada
 * una vaca que nadie palpó lleva a secarla y dejar de ordeñarla con datos
 * que nadie verificó; el error contrario solo hace que se la vuelva a
 * revisar.
 */
function estadoDeConfirmacion(fila: EstadoActualHatoRow): EstadoReproductivo {
  return fila.ultima_confirmacion_prenez_metodo === 'palpacion' ? 'preñada' : 'servida';
}

/**
 * Deriva el estado reproductivo actual de un animal y las 4 alertas de
 * §7.3 (secado_due, rechequeo_due, servicio_sin_confirmacion, parto_proximo)
 * a partir de los hechos de `v_hato_estado_actual` + `HatoConfig`. Todos los
 * umbrales (ventanas, días, partos de reemplazo) salen de `config` -- ninguno
 * vive hardcodeado aquí.
 *
 * `vacia_es_problema` (V14, confirmado por el dueño): las vacías se
 * distinguen entre normales (aptas, esperando celo) y problema (necesitan
 * rechequeo) sin multiplicar los valores de `estado` -- ver el campo en
 * `EstadoReproductivoDerivado`.
 *
 * Nota de brecha real encontrada: la regla de `rechequeo_due` del plan §7.3
 * es "`rechq` en el último chequeo, O >60 días desde el último chequeo" --
 * pero `v_hato_estado_actual` (migración 056) no expone ninguna columna que
 * indique si el último chequeo pidió rechequeo explícito; solo trae
 * `ultimo_chequeo_fecha`. Esta función solo puede evaluar la segunda mitad
 * de la regla (días desde el último chequeo); la primera mitad ("rechq" en
 * el chequeo) requiere un campo normalizado que hoy no existe en la vista
 * (el mismo campo que necesitaría `ultimo_estado_chequeo` para dejar de
 * llegar `null` siempre, ver su comentario en `EstadoActualHatoRow`).
 */
export function derivarEstadoReproductivo(
  fila: EstadoActualHatoRow,
  config: HatoConfig,
  fechaReferencia: string,
): EstadoReproductivoDerivado {
  const proximaAReemplazo = fila.estado === 'activa' && fila.num_partos >= config.umbral_partos_reemplazo;

  if (fila.estado !== 'activa') {
    return {
      estado: fila.estado,
      fecha_secar: null,
      fecha_probable_parto: null,
      dias_abiertos: null,
      tiempo_prenez_dias: null,
      tiempo_secada_dias: null,
      proxima_a_reemplazo: false,
      vacia_es_problema: null,
      senal_revision: null,
      alertas: SIN_ALERTAS,
    };
  }

  const rechequeoDue = calcularRechequeoDue(fila, config, fechaReferencia);

  if (fila.etapa === 'ternera') {
    return {
      estado: 'cria',
      fecha_secar: null,
      fecha_probable_parto: null,
      dias_abiertos: null,
      tiempo_prenez_dias: null,
      tiempo_secada_dias: null,
      proxima_a_reemplazo: proximaAReemplazo,
      vacia_es_problema: null,
      senal_revision: null,
      alertas: { ...SIN_ALERTAS, rechequeo_due: rechequeoDue },
    };
  }

  // Se construyen los candidatos de "evento más reciente del ciclo" ANTES de
  // decidir si hay o no un servicio activo -- una vaca puede haber parido sin
  // que este motor conozca un servicio previo (importación incompleta, o
  // simplemente el primer parto de su vida productiva) y sigue siendo
  // "parida_reciente", no "vacía por servir" genérico, solo porque le falta
  // el dato de servicio. Antes esta función bifurcaba primero por
  // `!ultimo_servicio_fecha` y perdía ese caso -- corregido.
  const candidatos: Array<{ tipo: EventoCiclo; fecha: string }> = [];
  if (fila.ultimo_servicio_fecha) {
    candidatos.push({ tipo: 'servicio', fecha: fila.ultimo_servicio_fecha });
  }
  if (fila.ultima_confirmacion_prenez_fecha) {
    candidatos.push({ tipo: 'confirmacion', fecha: fila.ultima_confirmacion_prenez_fecha });
  }
  if (fila.ultimo_secado_real_fecha) {
    candidatos.push({ tipo: 'secado_real', fecha: fila.ultimo_secado_real_fecha });
  }
  if (fila.ultimo_parto_fecha) {
    candidatos.push({ tipo: 'parto', fecha: fila.ultimo_parto_fecha });
  }

  if (candidatos.length === 0) {
    // Nunca tuvo servicio, parto, secado real ni confirmación registrados.
    const esNovilla = fila.etapa === 'novilla';
    const estado: EstadoReproductivo = esNovilla ? 'novilla' : 'vacia_por_servir';
    return {
      estado,
      fecha_secar: null,
      fecha_probable_parto: null,
      dias_abiertos: null,
      tiempo_prenez_dias: null,
      tiempo_secada_dias: null,
      proxima_a_reemplazo: proximaAReemplazo,
      // Sin parto conocido no hay ancla de tiempo (`diasSinProgreso`) --
      // solo la señal explícita de `ultimo_estado_chequeo` puede decidir.
      // Una novilla nunca ha entrado al ciclo reproductivo: la pregunta
      // "¿normal o problema?" no aplica todavía.
      vacia_es_problema: esNovilla ? null : clasificarVaciaProblema(fila.ultimo_estado_chequeo, null, fila.raza, config),
      senal_revision: null,
      alertas: { ...SIN_ALERTAS, rechequeo_due: rechequeoDue },
    };
  }

  candidatos.sort((a, b) => {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? 1 : -1;
    return PRIORIDAD_EMPATE_CICLO[b.tipo] - PRIORIDAD_EMPATE_CICLO[a.tipo];
  });
  const masReciente = candidatos[0].tipo;

  // Salvaguarda: `ultimo_evento_fecha` es MAX sobre TODO `hato_eventos`
  // (cualquier tipo). Si hay un evento más reciente que el más nuevo de los 4
  // que este motor sabe clasificar, algo pasó que invalida el ciclo -- y
  // proyectar SECAR/PP desde el servicio viejo sería exactamente el error
  // real encontrado (QA, MONA: SX='aborto' con SECAR/PP de la fila cruda
  // todavía "vigentes" en la planilla). Nunca se asume que el ciclo sigue
  // activo cuando hay una señal de que no es así.
  //
  // Desde la migración 094 esa señal se puede TIPIFICAR en el caso más
  // frecuente. Si el evento más nuevo es un aborto, el estado no es
  // desconocido: la vaca quedó VACÍA -- eso es un hecho biológico, no una
  // suposición -- y el motivo viaja en `senal_revision`, que es justamente
  // lo que pide D-D ("el estado ya no absorbe aborto/indeterminado"). Solo
  // cuando el evento posterior NO es un aborto (celo, rechequeo, compra,
  // cambio_etapa...) el estado sigue siendo genuinamente `indeterminado`.
  if (fila.ultimo_evento_fecha && fila.ultimo_evento_fecha > candidatos[0].fecha) {
    const esAborto = fila.ultimo_aborto_fecha === fila.ultimo_evento_fecha;
    return {
      estado: esAborto ? 'vacia_por_servir' : 'indeterminado',
      fecha_secar: null,
      fecha_probable_parto: null,
      // `dias_abiertos` cuenta desde el ÚLTIMO PARTO, no desde cualquier fin
      // de gestación: un aborto no es un parto y no ancla ese contador.
      // Queda `null` -- nunca un número inventado desde otra fecha.
      dias_abiertos: null,
      tiempo_prenez_dias: null,
      tiempo_secada_dias: null,
      proxima_a_reemplazo: proximaAReemplazo,
      // Tras un aborto la vaca está vacía y la pregunta "¿normal o
      // problema?" sí aplica -- pero sin ancla de tiempo utilizable (ver
      // arriba) solo puede responderla la señal explícita del chequeo.
      vacia_es_problema: esAborto
        ? clasificarVaciaProblema(fila.ultimo_estado_chequeo, null, fila.raza, config)
        : null,
      senal_revision: {
        tipo: esAborto ? 'aborto' : 'evento_posterior',
        fecha: fila.ultimo_evento_fecha,
      },
      alertas: { ...SIN_ALERTAS, rechequeo_due: rechequeoDue },
    };
  }

  if (masReciente === 'parto') {
    // V14: "días abiertos" desde el último parto hasta hoy (sigue vacía) --
    // el mismo valor sirve de ancla temporal para `vacia_es_problema` cuando
    // no hay señal de `ultimo_estado_chequeo` (proxy: demasiado tiempo vacía
    // sin nuevo servicio).
    const diasAbiertos = diferenciaDias(fila.ultimo_parto_fecha as string, fechaReferencia);
    return {
      estado: 'parida_reciente',
      fecha_secar: null,
      fecha_probable_parto: null,
      dias_abiertos: diasAbiertos,
      tiempo_prenez_dias: null,
      tiempo_secada_dias: null,
      proxima_a_reemplazo: proximaAReemplazo,
      vacia_es_problema: clasificarVaciaProblema(fila.ultimo_estado_chequeo, diasAbiertos, fila.raza, config),
      senal_revision: null,
      alertas: { ...SIN_ALERTAS, rechequeo_due: rechequeoDue },
    };
  }

  if (!fila.ultimo_servicio_fecha) {
    // `masReciente` es 'confirmacion' o 'secado_real' sin ningún
    // `ultimo_servicio_fecha` que los ancle. Antes de S3 esto caía siempre a
    // 'indeterminado' -- pero eso rompía el objetivo entero de la sesión: el
    // efecto colateral buscado de D-5 es que la primera marca manual `seca`
    // desinfle el conteo de vacas en ordeño, y `indeterminado` clasifica
    // como `hato` (en ordeño) igual que antes de la marca (ver
    // docs/plan_hato_ciclo_manual_override.md §2.2). Sin ancla no hay desde
    // dónde proyectar PP/Secar -- eso sigue en `null`, nunca una fecha
    // inventada -- pero el ESTADO real (`seca`/`preñada`) sí se conoce y se
    // devuelve. `tiempo_secada_dias` sí se puede calcular en `seca` porque
    // `ultimo_secado_real_fecha` es un dato real, no una proyección.
    const estadoSinAncla: EstadoReproductivo =
      masReciente === 'secado_real' ? 'seca' : estadoDeConfirmacion(fila);
    const tiempoSecadaDiasSinAncla =
      estadoSinAncla === 'seca' && fila.ultimo_secado_real_fecha
        ? diferenciaDias(fila.ultimo_secado_real_fecha, fechaReferencia)
        : null;
    return {
      estado: estadoSinAncla,
      fecha_secar: null,
      fecha_probable_parto: null,
      dias_abiertos: null,
      tiempo_prenez_dias: null,
      tiempo_secada_dias: tiempoSecadaDiasSinAncla,
      proxima_a_reemplazo: proximaAReemplazo,
      // Ni preñez activa ni `seca` son un estado "vacía" (V14) -- la
      // pregunta "¿normal o problema?" no aplica aquí, igual que en la rama
      // con ancla más abajo.
      vacia_es_problema: null,
      senal_revision: null,
      // Sin ancla no hay `fecha_secar` que comparar, así que `secado_due` y
      // `parto_proximo` quedan en `false` (SIN_ALERTAS) -- no hay fecha
      // basura contra la que compararlas. `hatoAlertas.ts` además exige
      // `fila.ultimo_servicio_fecha` para emitir la alerta `secado_due`, así
      // que este caso nunca genera una alerta aunque `secado_due` cambiara.
      alertas: { ...SIN_ALERTAS, rechequeo_due: rechequeoDue },
    };
  }

  // 'servicio', 'confirmacion' o 'secado_real': ciclo de preñez activo,
  // proyectado siempre desde el ÚLTIMO servicio (el cálculo de PP/Secar
  // depende de raza+config, nunca se lee de la vista -- plan §7.1). SECAR se
  // deriva directo de `ultimo_servicio_fecha`, NUNCA encadenando sobre
  // `fechaProbableParto` -- ver el comentario de `calcularFechaSecar`.
  const fechaProbableParto = calcularPartoProbable(fila.ultimo_servicio_fecha, config);
  const fechaSecar = calcularFechaSecar(fila.ultimo_servicio_fecha, fila.raza, config);

  const diasHastaSecar = diferenciaDias(fechaReferencia, fechaSecar);
  const dentroVentanaSecar = diasHastaSecar <= config.ventana_proxima_secar_dias;
  const secadoDue = masReciente !== 'secado_real' && fechaReferencia >= fechaSecar;

  const diasHastaParto = diferenciaDias(fechaReferencia, fechaProbableParto);
  const partoProximo = diasHastaParto <= config.dias_parto_proximo_alerta;

  const diasDesdeServicio = diferenciaDias(fila.ultimo_servicio_fecha, fechaReferencia);
  const servicioSinConfirmacion =
    masReciente === 'servicio' && diasDesdeServicio >= config.dias_servicio_sin_confirmacion;

  let estado: EstadoReproductivo;
  if (masReciente === 'secado_real') {
    estado = 'seca';
  } else if (dentroVentanaSecar || secadoDue) {
    estado = 'proxima_a_secar';
  } else if (masReciente === 'confirmacion') {
    estado = estadoDeConfirmacion(fila);
  } else {
    estado = 'servida';
  }

  // V14 (confirmado por el dueño): días abiertos = días desde el último
  // parto hasta LA CONCEPCIÓN (el servicio que resultó en preñez), nunca
  // `null` solo porque hay una preñez activa -- antes esta rama devolvía
  // `null` incondicionalmente, lo cual perdía el dato justo en el caso en
  // que ya se conoce (servicio posterior al parto registrado). Solo se
  // ancla al `ultimo_servicio_fecha` cuando este es efectivamente POSTERIOR
  // al último parto conocido -- si el único servicio que la vista reporta
  // es anterior a ese parto (o no hay parto), no hay con qué anclar el
  // cierre del período abierto con los datos de esta fila (queda `null`,
  // nunca `0`).
  const diasAbiertos =
    fila.ultimo_parto_fecha && fila.ultimo_parto_fecha < fila.ultimo_servicio_fecha
      ? diferenciaDias(fila.ultimo_parto_fecha, fila.ultimo_servicio_fecha)
      : null;

  // E3: duraciones dinámicas por estado. Tiempo de preñez solo en preñez
  // confirmada (preñada/proxima_a_secar), anclado al último servicio (mismo
  // valor que `diasDesdeServicio`); tiempo secada solo en `seca`, desde el
  // secado real. `null` fuera de su estado -- nunca 0.
  const tiempoPrenezDias =
    estado === 'preñada' || estado === 'proxima_a_secar' ? diasDesdeServicio : null;
  const tiempoSecadaDias =
    estado === 'seca' && fila.ultimo_secado_real_fecha
      ? diferenciaDias(fila.ultimo_secado_real_fecha, fechaReferencia)
      : null;

  return {
    estado,
    fecha_secar: fechaSecar,
    fecha_probable_parto: fechaProbableParto,
    dias_abiertos: diasAbiertos,
    tiempo_prenez_dias: tiempoPrenezDias,
    tiempo_secada_dias: tiempoSecadaDias,
    proxima_a_reemplazo: proximaAReemplazo,
    // Preñez activa (confirmada o no) no es un estado "vacía" -- la
    // pregunta "¿normal o problema?" de V14 no aplica aquí; el riesgo de
    // "servicios repetidos sin concepción" ya lo cubre la alerta
    // `servicio_sin_confirmacion` de arriba, sin necesidad de duplicarlo.
    vacia_es_problema: null,
    senal_revision: null,
    alertas: {
      secado_due: secadoDue,
      rechequeo_due: rechequeoDue,
      servicio_sin_confirmacion: servicioSinConfirmacion,
      parto_proximo: partoProximo,
    },
  };
}

/**
 * Etiqueta legible de un `EstadoReproductivo`, en el vocabulario de CINCO
 * estados de D-D (Vacía · Servida · Confirmada · Por secar · Seca) más los
 * estados no-aplicables/terminales. Extraída de `hatoUi.ts::chipEstadoReproductivo`
 * (S8) para que exista UNA sola fuente del TEXTO -- el color/className sigue
 * viviendo en `hatoUi.ts` (browser-only), que ahora reusa esta función.
 *
 * Por qué vive acá y no solo en `hatoUi.ts`: la columna "Estado registrado"
 * de la planilla de chequeo (D-E, docs/plan_hato_telegram_estados_agosto_2026.md
 * N21-N23) imprime este mismo texto en el `.xlsx`/PDF (`exportarPlanillaChequeo*.ts`,
 * browser) y el endpoint de diff (Deno, `hato-chequeo-preview.ts`) necesita
 * calcular el MISMO texto para detectar cuándo lo impreso ya no coincide con
 * lo que el sistema cree HOY -- y el lado Deno no puede importar `hatoUi.ts`
 * (no es parte del trío espejado). Este archivo sí lo es, así que la etiqueta
 * viaja gratis a los tres lados sin duplicar el vocabulario.
 */
export function etiquetaEstadoReproductivo(estado: EstadoReproductivo): string {
  switch (estado) {
    case 'preñada':
      return 'Confirmada';
    case 'parida_reciente':
      return 'Vacía';
    case 'servida':
      return 'Servida';
    case 'proxima_a_secar':
      return 'Por secar';
    case 'seca':
      return 'Seca';
    case 'vacia_por_servir':
      return 'Vacía';
    case 'novilla':
      return 'Vacía';
    case 'cria':
      return 'Cría';
    case 'indeterminado':
      return '—';
    case 'vendida':
      return 'Vendida';
    case 'muerta':
      return 'Muerta';
    case 'descartada':
      return 'Descartada';
    default: {
      const _exhaustivo: never = estado;
      return String(_exhaustivo);
    }
  }
}

/**
 * Fecha del evento que ABRE el estado reproductivo de la planilla de
 * chequeo (issue #192). `N` en `Estado (N)` cuenta meses calendario
 * cumplidos desde esta fecha -- nunca desde un "último cambio" genérico.
 *
 * Mapeo (solo eventos reales de `v_hato_estado_actual`, nunca una fecha
 * inventada):
 *   servida            → último servicio
 *   preñada            → última confirmación por palpación (cae a servicio
 *                        si esa fecha falta)
 *   proxima_a_secar    → último servicio (no hay evento "entró a la ventana
 *                        de secar"; sigue siendo la misma preñez)
 *   seca               → último secado real
 *   parida_reciente    → último parto
 *   vacia_por_servir   → aborto si es el hecho que la dejó vacía; si no, parto
 *   novilla / cria / indeterminado / terminales → `null` (sin evento de
 *                        ciclo: la etiqueta sale sin `(N)`)
 */
export function fechaAperturaEstadoReproductivo(
  estado: EstadoReproductivo,
  fila: EstadoActualHatoRow,
): string | null {
  switch (estado) {
    case 'servida':
    case 'proxima_a_secar':
      return fila.ultimo_servicio_fecha;
    case 'preñada':
      return fila.ultima_confirmacion_prenez_fecha ?? fila.ultimo_servicio_fecha;
    case 'seca':
      return fila.ultimo_secado_real_fecha;
    case 'parida_reciente':
      return fila.ultimo_parto_fecha;
    case 'vacia_por_servir':
      if (
        fila.ultimo_aborto_fecha &&
        (!fila.ultimo_parto_fecha || fila.ultimo_aborto_fecha > fila.ultimo_parto_fecha)
      ) {
        return fila.ultimo_aborto_fecha;
      }
      return fila.ultimo_parto_fecha;
    case 'novilla':
    case 'cria':
    case 'indeterminado':
    case 'vendida':
    case 'muerta':
    case 'descartada':
      return null;
    default: {
      const _exhaustivo: never = estado;
      void _exhaustivo;
      return null;
    }
  }
}

/**
 * Meses calendario cumplidos (piso) desde el evento de apertura hasta
 * `fechaReferencia`. `null` cuando no hay fecha, o cuando la fecha de
 * apertura es POSTERIOR a la referencia -- nunca se inventa un 0 a partir
 * de un evento que todavía no había ocurrido.
 */
export function mesesEnEstadoReproductivo(
  fechaApertura: string | null,
  fechaReferencia: string | null,
): number | null {
  if (!fechaApertura || !fechaReferencia) return null;
  if (fechaApertura > fechaReferencia) return null;
  return calcularMesesPrenez(fechaApertura, fechaReferencia);
}

/**
 * Texto de planilla/pantalla de chequeo: `Servida (4)`, `Vacía (2)`. Si
 * falta la fecha de apertura, o el estado no tiene etiqueta de ciclo
 * (`—`), se devuelve la etiqueta pelada -- nunca un `(N)` inventado.
 */
export function textoEstadoReproductivoConMeses(
  estado: EstadoReproductivo,
  fechaApertura: string | null,
  fechaReferencia: string | null,
): string {
  const etiqueta = etiquetaEstadoReproductivo(estado);
  if (etiqueta === '—') return etiqueta;
  const meses = mesesEnEstadoReproductivo(fechaApertura, fechaReferencia);
  if (meses == null) return etiqueta;
  return `${etiqueta} (${meses})`;
}

// ============================================================================
// BLOQUE 5 — PL / productividad
// ============================================================================

/** Productividad del hato = litros totales de la quincena / vacas en
 * ordeño (D4/V4). Nunca `0` ni `NaN` cuando falta un dato -- `null` explícito
 * (mismo contrato de "ausencia de dato" que rige todo el módulo). */
export function calcularProductividad(
  litrosTotal: number | null | undefined,
  numVacasOrdeno: number | null | undefined,
): number | null {
  if (litrosTotal == null || numVacasOrdeno == null || numVacasOrdeno <= 0) return null;
  return litrosTotal / numVacasOrdeno;
}

// ============================================================================
// BLOQUE 6 — Detección de colisión de chapeta (soporte a S3 "Resolve")
// ============================================================================

export interface AnimalEnChequeo {
  numero: number;
  nombre: string;
}

export interface ColisionChapeta {
  numero: number;
  /** Nombres distintos vistos para este `numero`, ordenados alfabéticamente. */
  nombres: string[];
}

/**
 * Detecta números de chapeta (`numero`) que aparecen más de una vez con
 * NOMBRES DISTINTOS dentro del mismo chequeo -- NUNCA decide cuál de los dos
 * animales conserva el número: esa es una decisión de Martha (plan §7.4,
 * S3 "Resolve"), este motor solo detecta y reporta.
 *
 * Evidencia real (QA, segundo barrido sobre las 45 hojas completas): al
 * menos 9 números de chapeta están duplicados de forma CONCURRENTE entre dos
 * vacas activas en el mismo chequeo, y esto no es solo histórico -- `#162`
 * (ESMERALDA/VITROLA) y `#175` (MONA/MARGARITA) siguen duplicados en el
 * chequeo más reciente del hato (`CHEQUEO JULIO 2026`), el que la Épica F1
 * usará como "hato actual". El `UNIQUE(numero)` de `hato_animales` rechazará
 * la segunda fila de cada par si no se resuelve antes de cargar -- por eso
 * S3 necesita esta detección ANTES de poder ejecutar F1, no como un chequeo
 * posterior a un `INSERT` que ya falló.
 */
export function detectarColisionesChapeta(animales: AnimalEnChequeo[]): ColisionChapeta[] {
  const porNumero = new Map<number, Set<string>>();
  for (const a of animales) {
    const nombreNormalizado = a.nombre.trim();
    if (nombreNormalizado === '') continue;
    if (!porNumero.has(a.numero)) porNumero.set(a.numero, new Set());
    porNumero.get(a.numero)!.add(nombreNormalizado);
  }
  const colisiones: ColisionChapeta[] = [];
  for (const [numero, nombres] of porNumero) {
    if (nombres.size > 1) {
      colisiones.push({ numero, nombres: [...nombres].sort() });
    }
  }
  return colisiones.sort((a, b) => a.numero - b.numero);
}

// ============================================================================
// BLOQUE 7 — Producción de leche (S5): fecha de pesaje semanal, quincena
// ============================================================================

/** Día ISO-8601 de la semana (1=lunes … 7=domingo) de una fecha ISO
 * yyyy-mm-dd. Usa Date.UTC para no depender del huso horario del proceso
 * que ejecuta esto -- mismo motivo que `sumarMeses`/`diferenciaDias`. */
function diaIsoSemana(fechaIso: string): number {
  const { anio, mes, dia } = parsearIso(fechaIso);
  const dowJs = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0=domingo..6=sábado
  return dowJs === 0 ? 7 : dowJs;
}

/** Suma (o resta, con `dias` negativo) días calendario a una fecha ISO. */
function sumarDias(fechaIso: string, dias: number): string {
  const { anio, mes, dia } = parsearIso(fechaIso);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  d.setUTCDate(d.getUTCDate() + dias);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Fecha del último día de pesaje semanal (D1/V2) en o antes de
 * `fechaReferencia`: el día ISO de la semana configurado en
 * `hato_config.dia_pesaje_semanal` (migración 064 -- decisión del dueño:
 * miércoles/`iso=3`, pero esta función NUNCA asume ese valor, lo recibe
 * como parámetro, igual que el resto del motor lee sus umbrales de
 * `HatoConfig` en vez de tenerlos hardcodeados). Si `fechaReferencia` cae
 * exactamente en `diaPesajeIso`, se devuelve ella misma -- "el pesaje de
 * hoy" es un default válido. Nunca retrocede más de 6 días.
 */
export function calcularFechaUltimoDiaPesaje(fechaReferencia: string, diaPesajeIso: number): string {
  const hoy = diaIsoSemana(fechaReferencia);
  const retroceso = ((hoy - diaPesajeIso) + 7) % 7;
  return retroceso === 0 ? fechaReferencia : sumarDias(fechaReferencia, -retroceso);
}

export interface QuincenaResuelta {
  anio: number;
  mes: number;
  quincena: 1 | 2;
}

/**
 * Resuelve a qué quincena (V3/D2) pertenece una fecha ISO: días 1-15 →
 * quincena 1, 16-fin de mes → quincena 2. Espejo de
 * `UNIQUE(anio, mes, quincena)` en `hato_produccion_quincenal` (migración
 * 054, corregida sobre el `UNIQUE(anio, quincena)` original -- ver brief
 * S1 Decisión 4: ese índice solo permitía 2 filas por año, imposible para
 * un ciclo quincenal de 24/año).
 */
export function resolverQuincena(fechaIso: string): QuincenaResuelta {
  const { anio, mes, dia } = parsearIso(fechaIso);
  return { anio, mes, quincena: dia <= 15 ? 1 : 2 };
}

/**
 * Rango de fechas (inicio/fin) de una quincena ya resuelta -- para prellenar
 * `fecha_inicio`/`fecha_fin` en el formulario de producción quincenal.
 * Nunca asume 30 días: el fin de la segunda quincena es el último día real
 * del mes (28-31), calculado con el mismo truco de `Date.UTC(anio, mes, 0)`
 * que usa `sumarMeses` para el fin de mes de destino.
 */
export function rangoQuincena(anio: number, mes: number, quincena: 1 | 2): { fechaInicio: string; fechaFin: string } {
  const mm = String(mes).padStart(2, '0');
  if (quincena === 1) {
    return { fechaInicio: `${anio}-${mm}-01`, fechaFin: `${anio}-${mm}-15` };
  }
  const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return { fechaInicio: `${anio}-${mm}-16`, fechaFin: `${anio}-${mm}-${String(ultimoDia).padStart(2, '0')}` };
}

/**
 * Todas las fechas ISO de un mes en las que cae el día ISO de semana
 * `diaPesajeIso` (1=lunes…7=domingo), hasta `maxSemanas` (5 por defecto --
 * ningún mes gregoriano tiene una 6ª ocurrencia del mismo día de semana).
 * S5, D-9 (ronda agosto 2026): la planilla mensual de pesaje imprime
 * SIEMPRE 5 columnas de semana -- la de junio traía 4 y los meses de 5
 * miércoles se desbordaban. Un mes con solo 4 ocurrencias de ese día
 * (p. ej. agosto 2026, que solo tiene 4 miércoles) simplemente devuelve un
 * arreglo de 4 fechas -- nunca se inventa una 5ª. Nunca asume el día de la
 * semana: lo recibe como parámetro, igual que `calcularFechaUltimoDiaPesaje`
 * lee `hato_config.dia_pesaje_semanal` en vez de asumir miércoles.
 */
export function fechasPesajeMensuales(
  anio: number,
  mes: number,
  diaPesajeIso: number,
  maxSemanas = 5,
): string[] {
  const mm = String(mes).padStart(2, '0');
  const primerDiaIso = diaIsoSemana(`${anio}-${mm}-01`);
  const primeraOcurrencia = 1 + ((diaPesajeIso - primerDiaIso + 7) % 7);
  const ultimoDiaMes = new Date(Date.UTC(anio, mes, 0)).getUTCDate();

  const fechas: string[] = [];
  for (let dia = primeraOcurrencia; dia <= ultimoDiaMes && fechas.length < maxSemanas; dia += 7) {
    fechas.push(`${anio}-${mm}-${String(dia).padStart(2, '0')}`);
  }
  return fechas;
}

/**
 * Quincena inmediatamente anterior a `q` -- cruza mes y año correctamente
 * (la 1ª quincena de enero retrocede a la 2ª de diciembre del año
 * anterior). Usada por el atajo "quincena anterior" de la conversación de
 * Telegram `produccionQuincenal` (S5) para no obligar a Fernando a teclear
 * la quincena completa cuando registra la que acaba de cerrar.
 */
export function quincenaAnterior(q: QuincenaResuelta): QuincenaResuelta {
  if (q.quincena === 2) return { anio: q.anio, mes: q.mes, quincena: 1 };
  if (q.mes === 1) return { anio: q.anio - 1, mes: 12, quincena: 2 };
  return { anio: q.anio, mes: q.mes - 1, quincena: 2 };
}
