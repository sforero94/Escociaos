import {APPLICATION_METRICS,applicationMetrics,applicationReaderArguments,requestedApplicationMetrics,reconciliarSolicitudAplicacion,textoPartesAplicacion,operationFailure,OperationFailure} from './escoOperacionContrato.ts';
import {resolverContextoSolicitudUsuario,proponerPeriodoSolicitudUsuario,familiasSolicitudUsuario} from './escoReferenciaSolicitud.ts';
import {LABOR_PARAMETERS,textoPartesLabor} from './escoContratoLabor.ts';
import {crearContextoNucleo,analizarPropositoUsuario} from './escoNucleoSolicitud.ts';
import {crearPuertoNucleo} from './escoNucleoTransporte.ts';
import {NUCLEO_EJECUTABLE,LIMITES_NUCLEO,DESCRIPCIONES_NUCLEO,promptPlanificadorNucleo,limiteNucleo} from './escoNucleoCatalogo.ts';
import { ejecutarLlamadasVerificadas } from './escoTurnoVerificado.ts';
import { construirMensajesModelo, filtrarHerramientasPorPolitica, permitirLlamadaHerramienta, type ServerRequestPolicy } from './escoPoliticaDatos.ts';
import { detectarPropuestaIndividual, prevalidarSolicitudIndividual, vincularSolicitudIndividual } from './escoSolicitudIndividual.ts';
import { proyectarLecturaLegada, CONTEXTO_NO_VERIFICADO, limitarMediosNoVerificados, renderizarLecturasLegadas } from './escoProyeccionLegada.ts';
import { cargarCohorte, emitirCohorte, contextoDesdeHistorial, type AlmacenCohorte, type CohorteAplicaciones, type ContextoCohorte, type MensajeCohorte } from './escoCohorteAplicaciones.ts';
import { HERRAMIENTAS_CONSULTA, fechaBogota, ejecutarConsultaEsco, resumirContexto, requiereConsultaPartos, evidenciaPartosSuficiente, normalizarTextoAplicacion, baseFechaAplicacion, validarFecha, requiereConsultaAplicaciones, pideFechasPlaneadas, respuestaSeguraAplicaciones, planRespuestaAplicacion, argumentosRespuestaAplicacion, respuestaDeterministaAplicacion, aclaracionPlanAplicacion, pideComparacionFechasCohorte, capturarCohorteAplicaciones, compararFechasCohorte, type FilaEsco, type SolicitudAplicacion } from './esco-consultas.ts';
// chat.tsx — Edge Function para "Esco", el agente conversacional de Escocia OS
// Flujo: mensaje -> tool-calling loop (non-streaming) -> streaming respuesta final -> SSE

import { Context } from "npm:hono";
import {
  aggregateInsumosPorLote,
  aggregateJornalesPorLote,
  combineCostosPorLote,
  summariseCostos,
} from './cost-aggregation.ts';
import {
  parseTavilyResponse,
  parseOpenWeatherForecast,
} from './external-tools.ts';
import {
  makeMemoryProposal,
  renderMemoriasBlock,
  type PersistedMemory,
} from './memory.ts';
import { buildRadiationContext } from './radiation-context.ts';
import { serializarEvidenciaLeche } from './hato-produccion-evidencia.ts';
import {
  buildGanadoInventorySummary,
  renderMovimientosRecientes,
  type GanUbicacionRow,
  type GanFincaRow,
  type GanLoteRow,
  type GanPotreroRow,
  type GanInventarioRow,
  type GanPesoHistoricoRow,
  type GanMovimientoRow,
} from './ganado-inventario.ts';
import {
  priorizarMonitoreo,
  calcularLecturasPorLote,
  rondaActualPorLoteDe,
  DIAS_MAX_LECTURA_VIGENTE,
  type HistorialSublotePlaga,
  type UmbralEconomico,
  type PerfilEstacional,
  type EventoFumigacion,
} from './priorizacion-scouting.ts';
import {
  construirPeriodos,
  construirResumenPyG,
  construirResumenFlujoCaja,
  leerMovimientosInventarioGanado,
  type DatosReportes,
  type GanadoRow,
  type GastoRow,
  type IngresoRow,
  type ModoReporte,
  type VistaReporte,
} from './reportes-financieros.ts';
import { construirHatoConfigDesdeFilas, type FilaHatoConfig } from './hato-config-desde-tabla.ts';
import type { HatoConfig } from './calculos-hato.ts';
import {
  shapeAnimalMatches,
  buildAnimalFicha,
  buildReproduccionSummary,
  buildProduccionSummary,
  construirUmbralesCategoriaHatoDesdeFilas,
  type HatoAnimalRow,
  type HatoToroRow,
  type HatoEventoRow,
  type HatoEstadoActualRow,
  type HatoChequeoVacaDetalleRow,
  type HatoPesajeRow,
  type HatoProduccionQuincenalDbRow,
} from './hato-aggregation.ts';
import { formatearRespuestaEsco } from './informes-visita.ts';
import { conversacionPerteneceAUsuario } from './chat-propiedad.ts';

// ============================================================================
// TIPOS
// ============================================================================

interface ChatRequest {
  conversation_id?: string;
  message: string;
}

interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

interface ToolInteraction {
  tool: string;
  args: Record<string, unknown>;
  result_summary: string;
}

/**
 * Traza en vivo del tool-calling loop.
 *
 * El loop siempre supo que herramientas estaba llamando — las acumula en
 * `toolInteractions` y las persiste en `chat_messages.metadata` para reinyectarlas
 * en el turno siguiente — pero nunca lo contaba MIENTRAS ocurria: el cliente veia
 * un spinner estatico durante toda la espera (medido: 27 s de 30,4 s en una
 * pregunta de 2 herramientas).
 *
 * `onEvent` es opcional a proposito. El bot de Telegram llama a `llmToolLoop`
 * sin el y se comporta exactamente igual que antes: los eventos son aditivos,
 * nunca un requisito.
 *
 * NO se reporta un conteo de filas. Habria que adivinarlo hurgando el JSON de
 * cada herramienta, y un numero inventado es peor que ninguno en un sistema que
 * distingue "sin dato" de "0" en monitoreo, hato y clima. Se reporta lo que si
 * se sabe con certeza: duracion real y si la herramienta devolvio error.
 */
export interface ToolLoopEvent {
  type: 'tool_start' | 'tool_done';
  /** Nombre tecnico (`get_labor_summary`, …). La etiqueta legible vive en el cliente. */
  tool: string;
  /** Indice estable dentro de la respuesta, para parear `tool_start` con su `tool_done`. */
  index: number;
  /** Argumentos con los que se llamo. Solo en `tool_start`. */
  args?: Record<string, unknown>;
  /** Duracion real de la herramienta en ms. Solo en `tool_done`. */
  ms?: number;
  /** `false` si la herramienta devolvio `{ error }`. Solo en `tool_done`. */
  ok?: boolean;
}

/** `executeTool` nunca lanza: ante un fallo devuelve `JSON.stringify({ error })`. */
function toolResultOk(result: string): boolean {
  try {
    const parsed = JSON.parse(result);
    return !(parsed && typeof parsed === 'object' && 'error' in parsed);
  } catch {
    return true; // no es JSON — es texto plano de una herramienta que respondio bien
  }
}

// ============================================================================
// SUPABASE ADMIN CLIENT
// ============================================================================

function getAdminHeaders() {
  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  return {
    url,
    headers: {
      'apikey': serviceKey,
      'Authorization': `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
  };
}

// Opt-in attestation for the milk tool only. An absent count is unknown, not
// evidence that a short page exhausted the query. Other callers keep prior behavior.
interface ConteoConsulta { total?: number }
async function supabaseQueryPage(table: string, query: string, conteo?: ConteoConsulta): Promise<unknown[]> {
  const { url, headers } = getAdminHeaders();
  const res = await fetch(`${url}/rest/v1/${table}?${query}`, { headers: { ...headers, Prefer: 'count=exact' } });
  if (!res.ok) {
    let sourceCode='SOURCE_HTTP_ERROR';
    try{const data=await res.json();if(['42703','42501','PGRST002'].includes(data?.code))sourceCode=data.code;}catch{/* No raw message or payload is retained. */}
    console.error('[Esco] Source query failed', res.status,sourceCode);
    throw new Error(`source_error:${res.status}`);
  }
  const rows = await res.json();
  const total = Number(res.headers.get('content-range')?.split('/')[1]);
  const offset = Number(/(?:^|&)offset=(\d+)/.exec(query)?.[1] ?? 0);
  const requested = Number(/(?:^|&)limit=(\d+)/.exec(query)?.[1] ?? 200);
  if (conteo) {
    const range = /^(?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(res.headers.get('content-range') ?? '');
    if (!range || !Array.isArray(rows) || !Number.isSafeInteger(total) || total < 0
      || (conteo.total !== undefined && conteo.total !== total)) {
      throw new OperationFailure('incomplete_population','coverage');
    }
    const first = Number(range[1]); const last = Number(range[2]);
    if (rows.length > requested || (rows.length > 0
      ? !Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first !== offset || last - first + 1 !== rows.length || last >= total
      : range[1] !== undefined || offset < total)) {
      throw new OperationFailure('incomplete_population','coverage');
    }
    conteo.total = total;
  }
  if (Number.isFinite(total) && rows.length < requested && offset + rows.length < total) {
    throw new OperationFailure('incomplete_population','coverage');
  }
  return rows;
}

/**
 * Igual que supabaseQuery pero paginando hasta traer todo.
 *
 * PostgREST corta en 1.000 filas por defecto y NO avisa. `fin_gastos` tiene
 * ~1.250 filas por año y los reportes financieros leen dos años, así que una
 * consulta sin paginar devolvería un P&G incompleto que se ve normal.
 */
async function supabaseQueryAll(table: string, query: string, conteoEstricto = false): Promise<unknown[]> {
  const PAGINA = 200;
  const MAX_PAGINAS = 100;
  const filas: unknown[] = [];
  const conteo: ConteoConsulta | undefined = conteoEstricto ? {} : undefined;

  for (let p = 0; p < MAX_PAGINAS; p += 1) {
    const clave = table === 'v_hato_estado_actual' ? 'animal_id' : table === 'v_hato_pajillas_stock' ? 'pajilla_id' : 'id';
    const base = /(?:^|&)order=/.test(query) ? query : `${query}&order=${clave}.asc`;
    const pagina = await supabaseQueryPage(table, `${base}&limit=${PAGINA}&offset=${p * PAGINA}`, conteo);
    filas.push(...pagina);
    if (pagina.length < PAGINA || (conteo && filas.length === conteo.total)) return filas;
  }
  throw new Error(`Consulta incompleta en ${table}: reduce el rango de fechas.`);
}

/** Las listas históricas se paginan; un limit heredado limita el universo explícitamente. */
async function supabaseQuery(table: string, query: string, conteoEstricto = false): Promise<unknown[]> {
  if (/(?:^|&)offset=/.test(query)) return supabaseQueryPage(table, query, conteoEstricto ? {} : undefined);
  const limit = /(?:^|&)limit=(\d+)/.exec(query);
  let base = query.replace(/&?limit=\d+/g, '');
  if (!/(?:^|&)order=/.test(base)) base += table === 'v_hato_estado_actual' ? '&order=animal_id.asc' : table === 'v_hato_pajillas_stock' ? '&order=pajilla_id.asc' : '&order=id.asc';
  if (!limit) return supabaseQueryAll(table, base, conteoEstricto);
  const max = Number(limit[1]);
  const rows: unknown[] = [];
  const conteo: ConteoConsulta | undefined = conteoEstricto ? {} : undefined;
  for (let offset = 0; offset < max; offset += 200) {
    const size = Math.min(200, max - offset);
    const page = await supabaseQueryPage(table, `${base}&limit=${size}&offset=${offset}`, conteo);
    rows.push(...page);
    if (page.length < size || (conteo && rows.length === conteo.total)) break;
  }
  return rows;
}

async function supabaseInsert(table: string, data: Record<string, unknown>): Promise<unknown> {
  const { url, headers } = getAdminHeaders();
  const res = await fetch(`${url}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...headers, 'Prefer': 'return=representation' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    let code='SOURCE_HTTP_ERROR';
    try{const data=await res.json();if(['23503','23505','23514','42501','42703','PGRST002','PGRST116'].includes(data?.code))code=data.code;}catch{/* Raw database bodies are not response or log content. */}
    console.error('[Esco] Persistence failed',res.status,code);
    throw new Error(`storage_error:${res.status}:${code}`);
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] : rows;
}

/** Existing private KV, one slot per authenticated user; no public receipt API. */
function almacenCohorteAplicaciones(): AlmacenCohorte {
  return {
    get: async key => {
      try {
        // KV has key/value only. The generic reader otherwise defaults to id.
        const rows = await supabaseQuery('kv_store_1ccce916', `select=value&key=eq.${encodeURIComponent(key)}&order=key.asc&limit=1`) as Array<{value:unknown}>;
        return rows[0]?.value ?? null;
      } catch {
        // The query helper retains status/database diagnostics in server logs;
        // the client receives an actionable context error, never SQL internals.
        throw new Error('No pude recuperar el contexto verificado de aplicaciones. Consulta de nuevo el listado e intenta la comparación otra vez.');
      }
    },
    set: async (key,value) => {
      const {url,headers}=getAdminHeaders();
      const r=await fetch(`${url}/rest/v1/kv_store_1ccce916?on_conflict=key`, {method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({key,value})});
      if(!r.ok)throw new Error('No pude conservar el recibo privado de aplicaciones');
    },
    del: async key => {
      const {url,headers}=getAdminHeaders();
      const r=await fetch(`${url}/rest/v1/kv_store_1ccce916?key=eq.${encodeURIComponent(key)}`, {method:'DELETE',headers});
      if(!r.ok)throw new Error('No pude retirar el recibo privado de aplicaciones');
    },
  };
}
export async function conservarCohorteAplicaciones(contexto: ContextoCohorte, usuarioMensajeId: string, asistenteId: string, pregunta: string, cohorte?: CohorteAplicaciones): Promise<string | undefined> {
  const almacen=almacenCohorteAplicaciones();
  try {
    if(!cohorte) { if(contexto.anterior?.handle)await almacen.del('esco:application-date-cohort:v1:'+contexto.usuario); return undefined; }
    return await emitirCohorte(almacen,contexto,usuarioMensajeId,asistenteId,pregunta,cohorte) ?? undefined;
  } catch {
    // Facts remain answerable if optional context persistence fails. No handle
    // means the next turn cannot authenticate or silently reconstruct a cohort.
    console.warn('[Esco] No pude conservar el contexto privado de aplicaciones');
    return undefined;
  }
}

// ============================================================================
// AUTH HELPER
// ============================================================================

async function authenticateUser(c: Context): Promise<{ userId: string } | Response> {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return c.json({ error: 'No autorizado' }, 401);
  }

  const token = authHeader.slice(7);
  const { url, headers } = getAdminHeaders();

  // Verify JWT via Supabase auth
  const userRes = await fetch(`${url}/auth/v1/user`, {
    headers: { ...headers, 'Authorization': `Bearer ${token}` },
  });

  if (!userRes.ok) {
    return c.json({ error: 'Token invalido' }, 401);
  }

  const userData = await userRes.json();
  const userId = userData.id;

  // Check Gerencia role
  const usuarios = await supabaseQuery('usuarios', `select=rol&id=eq.${userId}`);
  const user = (usuarios as Array<{ rol: string }>)[0];
  if (!user || user.rol !== 'Gerencia') {
    return c.json({ error: 'Acceso restringido a rol Gerencia' }, 403);
  }

  return { userId };
}

// ============================================================================
// TOOL DEFINITIONS
// ============================================================================

const TOOLS: ToolDefinition[] = [
  ...HERRAMIENTAS_CONSULTA,
  {
    name: 'get_recorded_state_definition',
    description: 'Explica el significado y los límites del estado REGISTRADO de una aplicación, sin afirmar el estado de una aplicación concreta ni cumplimiento físico. Úsalo para preguntas de significado; para estado concreto consulta ejecución.',parameters: {
      type:'object',properties:{domain:{type:'string',enum:['application','capability']},state:{type:'string',enum:['Calculada','En ejecución','Cerrada',...Object.keys(LIMITES_NUCLEO)]}},required:['domain','state']
    },
  },
  {
    name: 'get_labor_summary',
    description: 'Jornales y costos históricos agregados por lote en un período; sin identidad, salario ni observaciones individuales.',
    parameters: LABOR_PARAMETERS,
  },
  {
    name: 'get_employee_activity',
    description: 'Obtiene actividad de un empleado o contratista: registros de trabajo, cargo, salario, jornales.',
    parameters: {
      type: 'object',
      properties: {
        worker_name: { type: 'string', description: 'Nombre parcial del trabajador' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
      },
      required: ['worker_name'],
    },
  },
  {
    name: 'get_monitoring_data',
    description: 'Obtiene datos de monitoreo fitosanitario de las RONDAS de la app (tablas rondas_monitoreo / monitoreos): plagas, incidencia, severidad por lote. NO uses esta herramienta para el informe de visita agronómica en Word: eso es get_informes_visita, una fuente distinta.',
    parameters: {
      type: 'object',
      properties: {
        lote_name: { type: 'string', description: 'Nombre parcial del lote (opcional)' },
        pest_name: { type: 'string', description: 'Nombre parcial de la plaga (opcional)' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
      },
    },
  },
  {
    name: 'get_informes_visita',
    description: 'Consulta INFORMES DE VISITA AGRONÓMICA (Word mensual + notas taggeadas por tema). Fuente DISTINTA de get_monitoring_data / rondas_monitoreo / monitoreos. Devuelve ideas confirmadas (snippets: una idea por fila, no MECE) con chips de tema, y cabecera. Cita siempre informe_id y snippet_id. NUNCA inventes un insumo que no esté en insumos_en_fuente o en el texto del snippet. No hay embeddings: FTS español + filtro de tema + ventana de visitas recientes si hay pocos hits. Sirve para patrones entre meses, una duda puntual (ej. Proxam) o el resumen de una visita.',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Fecha de visita desde YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha de visita hasta YYYY-MM-DD (opcional)' },
        tipo: { type: 'string', description: 'monitoreo | rec_edafica | rec_foliar | rec_drench | observacion | labor (opcional)' },
        tema: { type: 'string', description: 'fertilización | fumigación | inventario | monitoreo | planeacion labores | observaciones | alertas | ideas (opcional)' },
        plaga: { type: 'string', description: 'Nombre parcial de plaga/enfermedad (opcional)' },
        insumo: { type: 'string', description: 'Nombre comercial parcial (opcional)' },
        query: { type: 'string', description: 'Búsqueda FTS español en el texto del snippet (incluye temas) y del Word (opcional)' },
        informe_id: { type: 'string', description: 'UUID de un informe específico (opcional)' },
      },
    },
  },
  {
    name: 'get_application_summary',
    description: 'Obtiene resumen de aplicaciones fitosanitarias: fumigaciones, fertilizaciones, drench, estado y costos.',
    parameters: {
      type: 'object',
      properties: {
        application_name: { type: 'string', description: 'Nombre parcial, sin distinguir tildes/espacios' },
        estado: { type: 'string', description: 'Estado de la aplicación, por ejemplo En ejecución' },
        date_basis: { type: 'string', enum: ['actual', 'planned'], default: 'actual', description: 'Fechas reales por defecto; planned solo si el usuario pide fechas planeadas.' },
        application_id: { type: 'string', description: 'UUID de aplicacion especifica (opcional)' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
        type: { type: 'string', description: 'Tipo: Fumigacion, Fertilizacion, Drench (opcional)' },
      },
    },
  },
  {
    name: 'get_inventory_status',
    description: 'Obtiene estado del inventario de productos: stock actual, minimo, categoria, estado.',
    parameters: {
      type: 'object',
      properties: {
        product_name: { type: 'string', description: 'Nombre parcial del producto (opcional)' },
        category: { type: 'string', description: 'Categoria del producto (opcional)' },
      },
    },
  },
  {
    name: 'get_financial_summary',
    description: 'Lista y desglosa movimientos financieros: gastos (solo Confirmados), ingresos o transacciones de ganado con categorias, proveedores y totales agregados. Puede filtrar por negocio (ej: Hato Lechero, Aguacate, Ganaderia). Gastos e ingresos incluyen desglose por categoria. Ganado incluye totales de compras/ventas y desglose por finca. NO uses este tool para calcular utilidad, margen ni rentabilidad: aqui la compra de ganado aparece como salida de dinero y no como inventario, asi que restar ingresos menos gastos da un resultado que CONTRADICE al P&G oficial. Para "cuanto gano/perdio", margen, utilidad, costo por kilo/litro o flujo de caja usa get_pyg_flujo_caja.',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
        type: { type: 'string', description: 'gastos, ingresos, o ganado (opcional, si no se especifica retorna todo)' },
        negocio_name: { type: 'string', description: 'Nombre parcial del negocio para filtrar (ej: Hato, Aguacate, Ganaderia). Opcional.' },
        search_term: { type: 'string', description: 'Busca en el nombre/descripcion del gasto o ingreso (ej: guadana, abono, transporte). Opcional.' },
      },
      required: ['date_from', 'date_to'],
    },
  },
  {
    name: 'get_production_data',
    description: 'Obtiene datos de produccion: kilos por lote, kg/arbol, tipo de cosecha (Principal/Traviesa).',
    parameters: {
      type: 'object',
      properties: {
        lote_name: { type: 'string', description: 'Nombre parcial del lote (opcional)' },
        year: { type: 'number', description: 'Ano (opcional)' },
        cosecha_tipo: { type: 'string', description: 'Principal o Traviesa (opcional)' },
      },
    },
  },
  {
    name: 'get_harvest_shipments',
    description: 'Obtiene datos de cosechas y despachos: kilos cosechados, canastillas, despachos a clientes.',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
        client_name: { type: 'string', description: 'Nombre parcial del cliente (opcional)' },
      },
    },
  },
  {
    name: 'get_lot_info',
    description: 'Obtiene informacion de lotes: area, arboles por tamano, sublotes, fecha siembra.',
    parameters: {
      type: 'object',
      properties: {
        lote_name: { type: 'string', description: 'Nombre parcial del lote (opcional)' },
      },
    },
  },
  {
    name: 'get_purchase_history',
    description: 'Obtiene historial de compras de productos: ordenes, proveedores, productos, cantidades y costos.',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
        product_name: { type: 'string', description: 'Nombre parcial del producto (opcional)' },
        proveedor: { type: 'string', description: 'Nombre parcial del proveedor (opcional)' },
      },
    },
  },
  {
    name: 'get_inventory_movements',
    description: 'Obtiene movimientos de inventario (entradas/salidas) y resultados de verificaciones fisicas. Permite detectar discrepancias.',
    parameters: {
      type: 'object',
      properties: {
        product_name: { type: 'string', description: 'Nombre parcial del producto (opcional)' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
        tipo: { type: 'string', description: 'Tipo: Entrada, Salida por Aplicación, Salida Otros, Ajuste (opcional)' },
      },
    },
  },
  {
    name: 'get_application_details',
    description: 'Obtiene datos detallados de una aplicacion especifica: cierre con costos reales, calculos por lote, y focos de plagas detectados.',
    parameters: {
      type: 'object',
      properties: {
        application_id: { type: 'string', description: 'UUID de la aplicacion (requerido)' },
      },
      required: ['application_id'],
    },
  },
  {
    name: 'get_application_cost_by_lote',
    description: 'Costo real de una aplicacion desglosado por lote: insumos (productos x precio_unitario), mano de obra (registros_trabajo) y costo por arbol. Usar cuando preguntan costo de aplicacion X por lote o por arbol.',
    parameters: {
      type: 'object',
      properties: {
        date_basis: { type: 'string', enum: ['actual', 'planned'], default: 'actual', description: 'Fechas reales por defecto; planned solo si el usuario pide fechas planeadas.' },
        application_id: { type: 'string', description: 'UUID de la aplicacion (opcional si se pasa application_name)' },
        application_name: { type: 'string', description: 'Nombre parcial de la aplicacion (opcional si se pasa application_id)' },
      },
    },
  },
  {
    name: 'get_cost_by_lote',
    description: 'Costo agregado por lote sumando todas las aplicaciones en el rango de fechas. Usar para comparar lotes y responder cual lote es mas caro de mantener.',
    parameters: {
      type: 'object',
      properties: {
        date_basis: { type: 'string', enum: ['actual', 'planned'], default: 'actual', description: 'Fechas reales por defecto; planned solo si el usuario pide fechas planeadas.' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD' },
      },
      required: ['date_from', 'date_to'],
    },
  },
  {
    name: 'web_search_agronomic',
    description: 'Busca informacion agronomica externa (compatibilidad de productos, dosis recomendadas, sintomas de plagas/enfermedades, umbrales economicos, regulacion ICA) y devuelve respuesta + fuentes citables. Usar SIEMPRE para preguntas fitosanitarias o de manejo agronomico que NO son datos de la finca, en vez de responder de memoria.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Consulta en lenguaje natural (espanol o ingles)' },
        max_results: { type: 'number', description: 'Numero maximo de fuentes (default 5)' },
      },
      required: ['query'],
    },
  },
  {
    name: 'get_weather_forecast',
    description: 'Pronostico del clima para los proximos 5-7 dias en la finca: temperatura min/max, lluvia (mm + probabilidad), viento, humedad. Para decidir ventanas de aplicacion y planificacion operativa.',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'number', description: 'Cantidad de dias a pronosticar (1-7, default 5)' },
      },
    },
  },
  {
    name: 'propose_memory_save',
    description: 'Propone guardar una memoria de largo plazo cuando el usuario lo pide explicitamente ("guarda esto", "recuerda que...", "esto para luego"). NO inserta directamente: devuelve un payload para que el cliente (Telegram/web) muestre botones de confirmacion. Llama a esta herramienta SOLO cuando el usuario pida guardar, nunca por iniciativa propia.',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: 'Resumen breve y autocontenido de lo que se quiere guardar (≤500 caracteres)' },
        reason: { type: 'string', description: 'Una linea explicando por que vale la pena recordar esto' },
      },
      required: ['content'],
    },
  },
  {
    name: 'commit_memory_save',
    description: 'Confirma e inserta una memoria propuesta previamente. Solo se llama tras la aprobacion del usuario en el cliente; el cliente provee el token recibido en propose_memory_save.',
    parameters: {
      type: 'object',
      properties: {
        token: { type: 'string', description: 'Token unico devuelto por propose_memory_save' },
        final_content: { type: 'string', description: 'Contenido final (puede haber sido editado por el usuario)' },
      },
      required: ['token'],
    },
  },
  {
    name: 'forget_memory',
    description: 'Archiva (soft-delete) una memoria existente cuando el usuario dice "olvida X" o "elimina la memoria de Y". Pasa memory_id si lo conoces (lo ves en MEMORIAS GUARDADAS) o match_text para buscar por substring.',
    parameters: {
      type: 'object',
      properties: {
        memory_id: { type: 'string', description: 'UUID de la memoria a archivar' },
        match_text: { type: 'string', description: 'Substring para encontrar la memoria si no conoces el ID' },
      },
    },
  },
  {
    name: 'get_weekly_overview',
    description: 'Obtiene un resumen compuesto de la semana: labores + monitoreo + aplicaciones + cosechas.',
    parameters: {
      type: 'object',
      properties: {
        date_basis: { type: 'string', enum: ['actual', 'planned'], default: 'actual', description: 'Fechas reales por defecto; planned solo si el usuario pide fechas planeadas.' },
        date_from: { type: 'string', description: 'Fecha inicio (lunes) YYYY-MM-DD. Default: lunes de esta semana.' },
        date_to: { type: 'string', description: 'Fecha fin (domingo) YYYY-MM-DD. Default: domingo de esta semana.' },
      },
    },
  },
  {
    name: 'get_climate_data',
    description: 'Datos climáticos de la estación meteorológica de la finca: los 6 indicadores del histórico (temperatura, humedad, precipitación, energía solar kWh/m²/día, tiempo de sol en horas con radiación ≥ 120 W/m², viento), más índice UV. La ENERGÍA solar es (radiación promedio × 24) / 1000 y NO son horas de reloj con sol — un día soleado en Aguadas suele dar ~3 kWh/m² con picos de 1000–1200 W/m². El TIEMPO DE SOL es lo que el campo percibe. Hay historial diario completo desde 2020-07-01 hasta hoy, más las condiciones actuales. Días cobertura_parcial no son un día completo. IMPORTANTE: toda respuesta incluye SIEMPRE un bloque `lluvia` con `ultima_lluvia_fecha` y `dias_sin_lluvia` calculados sobre todo el historial, independientemente del rango que pidas — para "hace cuánto no llueve" basta UNA llamada sin parámetros, nunca busques rango por rango. Si un día tiene el pluviómetro con el contador congelado, su lluvia viene como null (sin dato) y se cuenta en `lluvia_dias_sin_dato`: eso significa "no se sabe", nunca "no llovió".',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional, default: últimos 7 días). Hay datos desde 2020-07-01.' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional, default: hoy)' },
        metric: { type: 'string', description: 'Métrica específica: temperatura, lluvia, humedad, viento, radiacion/energia/sol, uv (opcional, retorna resumen completo si no se especifica)' },
      },
    },
  },
  {
    name: 'get_radiation_context',
    description: 'Contexto agronómico de radiación solar. Distingue DOS métricas: (1) ENERGÍA solar diaria en kWh/m² = (W/m² promedio × 24) / 1000, la serie histórica que antes se llamaba "horas-sol equivalentes" — NO son horas de reloj con sol; (2) TIEMPO DE SOL = horas con radiación ≥ 120 W/m² (umbral WMO), que es lo que el campo percibe. Bandas Hass sobre la ENERGÍA (Crítico bajo <3.5, Bajo 3.5-5, Óptimo 5-7, Alto 7-8.5, Excesivo >8.5 kWh/m²/día) a 2200m. Incluye comparativo vs periodo anterior, días fuera de óptimo y días con cobertura_parcial.',
    parameters: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ['today', '7d', '30d', '90d', 'ytd'], description: 'Periodo a analizar (default: 7d)' },
      },
    },
  },
  {
    name: 'get_conductivity_data',
    description: 'Obtiene datos de conductividad eléctrica (CE) del suelo por lote: promedios, pH, estado semáforo (verde <0.5, amarillo 0.5-1.5, rojo >1.5 dS/m), y tendencia mensual de la CE por lote. Útil para relacionar la evolución de la CE con las fertilizaciones (cruzar con get_application_summary type=Fertilizacion).',
    parameters: {
      type: 'object',
      properties: {
        lote_name: { type: 'string', description: 'Nombre parcial del lote (opcional)' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
      },
    },
  },
  {
    name: 'get_beehive_data',
    description: 'Obtiene estado de salud de colmenas por apiario: fuertes, débiles, muertas, con reina. También lista apiarios configurados con ubicación y total de colmenas.',
    parameters: {
      type: 'object',
      properties: {
        apiario_name: { type: 'string', description: 'Nombre parcial del apiario (opcional)' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD (opcional)' },
        include_config: { type: 'boolean', description: 'Incluir lista de apiarios configurados (default true)' },
      },
    },
  },
  {
    name: 'get_budget_data',
    description: 'Obtiene datos de presupuesto (budget): montos anuales asignados por concepto de gasto y su ejecucion real. Compara presupuesto vs gasto real para control presupuestal. Puede filtrar por negocio (default Aguacate Hass), año, y trimestres específicos. Retorna: presupuesto anual por concepto, gasto real ejecutado, porcentaje de ejecución, y comparativo con año anterior.',
    parameters: {
      type: 'object',
      properties: {
        anio: { type: 'number', description: 'Año del presupuesto (default: año actual)' },
        quarters: { type: 'string', description: 'Trimestres a consultar separados por coma, ej: "1,2" para Q1+Q2. Default: trimestre actual.' },
        negocio_name: { type: 'string', description: 'Nombre parcial del negocio (default: Aguacate Hass). Opcional.' },
        categoria_name: { type: 'string', description: 'Nombre parcial de categoria para filtrar (ej: Fertilizantes, Mano de Obra). Opcional.' },
      },
    },
  },
  {
    name: 'get_ganado_inventory',
    description: 'Inventario VIVO de ganado de CEBA (gan_*, cabezas de novillos/toros por ubicación → finca → LOTE → potrero): cabezas actuales, desglose por etapa productiva (terneros/levante/ceba/repele/sin clasificar), cabezas por hectárea, último peso registrado (con su fecha), variación de los últimos 30 días EXCLUYENDO traslados internos (entradas vs salidas reales) y movimientos pendientes de confirmar desde finanzas. Opcionalmente lista los movimientos recientes YA AGRUPADOS: un traslado repartido entre varios potreros o una compra/venta repartida en varios potreros aparece como UN solo evento, nunca como filas sueltas indistinguibles de hechos separados. NO incluye el Hato Lechero (animales individuales de ordeño) — para eso usa get_hato_reproduccion (panorama del hato) o get_hato_animal (una vaca puntual). Para el dinero de compras/ventas de ganado de ceba usa get_financial_summary con type=ganado; este tool es para el conteo físico, por lote y por etapa.',
    parameters: {
      type: 'object',
      properties: {
        ubicacion_name: { type: 'string', description: 'Nombre parcial de la ubicación (San Francisco, Supata, Subachoque). Opcional.' },
        finca_name: { type: 'string', description: 'Nombre parcial de la finca. Opcional.' },
        include_movimientos: { type: 'boolean', description: 'Incluir lista de movimientos confirmados recientes (default false)' },
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD para los movimientos (default: hace 30 días)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD para los movimientos (opcional)' },
      },
    },
  },
  {
    name: 'get_pyg_flujo_caja',
    description: 'Estado de resultados (P&G) y flujo de caja por negocio, con las MISMAS reglas contables que la pantalla /finanzas/reportes. Usar SIEMPRE para preguntas de rentabilidad, utilidad, margen, "cuánto ganó/perdió un negocio", costo por kilo/litro, margen por cabeza, o movimiento de caja mes a mes. El P&G trae: Ingresos → Costos directos → Margen de contribución → Gastos indirectos → Utilidad operativa, en columnas acumuladas (Q1, Q1-Q2, Q1-Q3, Año) o por cosecha (solo aguacate). Reglas clave: solo gastos Confirmados; la COMPRA de ganado NO es gasto (es inventario) y solo el costo de las cabezas vendidas entra al P&G; en el flujo de caja esa compra SÍ es salida. Prefiere este tool sobre get_financial_summary cuando la pregunta sea de resultado o rentabilidad; get_financial_summary sirve para listar gastos/ingresos por categoría o proveedor, no para calcular utilidad.',
    parameters: {
      type: 'object',
      properties: {
        vista: {
          type: 'string',
          description: 'Negocio: global (todos, incluye Oficina Central y Caballos), aguacate, ganado, hato. Default: global',
        },
        anio: { type: 'number', description: 'Año del reporte. Default: año en curso' },
        modo: {
          type: 'string',
          description: 'trimestres (acumulados Q1/Q1-Q2/Q1-Q3/Año) o cosecha (Principal/Traviesa, SOLO aguacate). Default: trimestres',
        },
        incluir_flujo_caja: {
          type: 'boolean',
          description: 'Incluir el flujo de caja mensual de 12 meses además del P&G. Default false',
        },
      },
    },
  },
  {
    name: 'get_hato_animal',
    description: 'Ficha de UN animal del Hato Lechero (vacas/terneras/novillas individuales, distinto del conteo de cabezas de ganado de get_ganado_inventory): raza, etapa, estado, fecha de nacimiento, genealogía (madre + padre, sea toro del catálogo o animal propio), estado reproductivo actual (servida/preñada/próxima a secar/seca/parida reciente/vacía por servir, con fecha probable de parto y fecha de secado si aplica), últimos eventos del ciclo (servicios, celos, partos, secados) y los valores del último chequeo veterinario. Busca por número de chapeta (numero) o por nombre parcial. Si el nombre coincide con varios animales, devuelve la lista para que el usuario precise en vez de adivinar. Números de chapeta entre 800 y 999 son NUMEROS DE TRABAJO provisionales (colisiones sin resolver o ventas inferidas de la importación histórica), NUNCA una caravana física — la ficha lo marca explícito con numero_es_provisional.',
    parameters: {
      type: 'object',
      properties: {
        numero: { type: 'number', description: 'Número de chapeta exacto del animal (opcional si se da nombre)' },
        nombre: { type: 'string', description: 'Nombre parcial del animal, case-insensitive (opcional si se da numero)' },
      },
    },
  },
  {
    name: 'get_hato_reproduccion',
    description: 'Panorama reproductivo del Hato Lechero completo: conteo de animales por las 4 categorías del hato (terneras, novillas, hato en ordeño, horro = vacas YA secas esperando el parto; una próxima a secar sigue contando en el hato hasta el secado real; terneras y novillas se CALCULAN de num_partos/fecha_nacimiento, no del campo etapa capturado a mano -- terneras además se subdivide en terneras_leche/terneras_concentrado por edad, y terneras_edad_sin_calcular son las que no tienen fecha de nacimiento utilizable), conteo por estado reproductivo detallado, cuántas alertas de secado/rechequeo/servicio-sin-confirmar/parto-próximo están activas HOY, listas ordenadas de próximos partos y próximas a secar (con días restantes), vacas próximas a reemplazo (cerca del umbral de partos) y vacas vacías marcadas como "problema" (necesitan rechequeo, no es normal que sigan vacías). Todos los umbrales salen de hato_config, nunca son fijos. Usar para "cómo va el hato", "cuántas vacas están próximas a parir/secar", "cuántas vacas necesitan atención". Para UN animal puntual usa get_hato_animal.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_hato_produccion',
    description: 'Producción de leche del Hato Lechero: pesaje SEMANAL por vaca individual (litros/vaca, productividad por animal) y producción QUINCENAL en litros vendidos al camión del Pomar (volumen de venta, con conciliación contra la confirmación del Pomar cuando existe). Son dos series DISTINTAS que nunca se mezclan: el pesaje mide productividad individual, la quincenal mide venta del hato completo. Una vaca sin pesaje en el rango simplemente no aparece en la lista — nunca se reporta con 0 litros (ausencia de dato, no "no produjo"). KPI litros/vaca = litros_total de la quincena ÷ num_vacas_ordeño. Para el DINERO de la venta de leche usa get_financial_summary o get_pyg_flujo_caja (negocio Hato Lechero); este tool es solo volumen físico.',
    parameters: {
      type: 'object',
      properties: {
        date_from: { type: 'string', description: 'Fecha inicio YYYY-MM-DD para los pesajes semanales (default: hace 90 días)' },
        date_to: { type: 'string', description: 'Fecha fin YYYY-MM-DD para los pesajes semanales (default: hoy)' },
        animal_numero: { type: 'number', description: 'Filtra los pesajes semanales a un solo animal por número de chapeta (opcional)' },
        num_quincenas: { type: 'number', description: 'Cuántas quincenas recientes de producción traer, ordenadas de más reciente a más antigua (default 6)' },
      },
    },
  },
  {
    name: 'get_tareas',
    description: 'Obtiene las tareas/labores del tablero Kanban de labores (planeadas y en ejecución): estado (Banco, Programada, En Proceso, Completada, Cancelada), prioridad (Alta/Media/Baja), categoría, lote, responsable, jornales estimados y fechas estimadas/reales. Usar para "qué tareas hay pendientes/programadas/en proceso", "labores por lote", "carga de trabajo planificada". Distinto de get_labor_summary, que reporta jornales YA ejecutados (registros_trabajo).',
    parameters: {
      type: 'object',
      properties: {
        estado: { type: 'string', description: 'Filtra por estado: Banco, Programada, En Proceso, Completada, Cancelada (opcional)' },
        lote_name: { type: 'string', description: 'Nombre parcial del lote (opcional)' },
        categoria: { type: 'string', description: 'Categoría de la tarea (ej: Cosecha, Fertilización y Enmiendas, Monitoreo) (opcional)' },
        date_from: { type: 'string', description: 'Fecha estimada de inicio desde YYYY-MM-DD (opcional)' },
        date_to: { type: 'string', description: 'Fecha estimada de inicio hasta YYYY-MM-DD (opcional)' },
      },
    },
  },
  {
    name: 'get_weekly_reports',
    description: 'Obtiene el historial de reportes semanales generados (archivo): número de semana, año, rango de fechas, si fue automático o manual, y la URL del PDF si existe. Para consultar reportes ya generados. Para un resumen en vivo de la semana usa get_weekly_overview.',
    parameters: {
      type: 'object',
      properties: {
        anio: { type: 'number', description: 'Año del reporte (opcional)' },
        numero_semana: { type: 'number', description: 'Número de semana ISO (opcional)' },
        limit: { type: 'number', description: 'Máximo de reportes a retornar (default 12)' },
      },
    },
  },
  {
    name: 'get_pest_risk_priorizacion',
    description: 'Obtiene el ranking de prioridad de monitoreo por lote/sublote x plaga: cuales combinaciones ameritan revision esta semana y por que (umbral economico Cartama superado, tendencia, estacionalidad historica). Distingue plagas con umbral economico validado de las que usan un nivel estadistico de referencia (tercil historico). El estado actual es POR LOTE: cada lote usa su ronda mas reciente (fecha_lectura); lotes_lectura lista cada lote activo y si su lectura esta vigente (14 dias o menos). Un lote no vigente se reporta como "no revisado desde <fecha>", nunca como 0%. NO es lo mismo que web_search_agronomic (esa busca informacion externa; esta usa el ranking en vivo de ESTA finca).',
    parameters: {
      type: 'object',
      properties: {
        lote_name: { type: 'string', description: 'Nombre parcial del lote o sublote para filtrar (opcional)' },
        pest_name: { type: 'string', description: 'Nombre parcial de la plaga para filtrar (opcional)' },
        top_n: { type: 'number', description: 'Cuantas entradas devolver, ordenadas por prioridad (default 10)' },
      },
    },
  },
];

// ============================================================================
// TOOL EXECUTORS
// ============================================================================

const e = encodeURIComponent;

function validateDates(args: Record<string, unknown>): { date_from?: string; date_to?: string } {
  let { date_from, date_to } = args as { date_from?: string; date_to?: string };

  const clampDate = (d: string): string => {
    const parts = d.split('-').map(Number);
    const [y, m, day] = parts;
    if (!y || !m || !day) return d;
    const lastDay = new Date(y, m, 0).getDate();
    if (day > lastDay) {
      return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    }
    return d;
  };

  if (date_from) date_from = clampDate(date_from);
  if (date_to) date_to = clampDate(date_to);
  if (date_from && date_to && date_from > date_to) {
    [date_from, date_to] = [date_to, date_from];
  }

  return { date_from, date_to };
}

async function executeTool(name: string, args: Record<string, unknown>, userId?: string, solicitud?: SolicitudAplicacion): Promise<string> {
  try {
    let result: string;
    const canonicalReadStates=new Map<string,{counter:ConteoConsulta;ids:Set<string>}>();
    switch (name) {
      case 'get_aplicaciones_ejecucion': {
        // Only this application facts contract opts into positive stable counts.
        // Keep one attestation per exact generated query across its pages.
        const counts = new Map<string, ConteoConsulta>();
        const identities=new Map<string,Set<string>>();
        result = JSON.stringify(await ejecutarConsultaEsco(name, args, async (tabla, query) => {
          const base = query.replace(/&limit=200&offset=\d+$/, '');
          if (base === query) throw new Error('Paginación de aplicación no verificable.');
          const key = tabla + '?' + base;
          if (!counts.has(key)) counts.set(key, {});
          const rows=await supabaseQueryPage(tabla, query, counts.get(key)!) as FilaEsco[];
          const seen=identities.get(key)??new Set<string>();identities.set(key,seen);
          for(const row of rows){if(typeof row.id!=='string'||!row.id||seen.has(row.id))throw Error('source_error');seen.add(row.id);}
          return rows;
        }, undefined, solicitud));
        break;
      }
      case 'get_hato_partos':
      case 'get_hato_eventos':
      case 'get_hato_animales':
      case 'get_hato_tratamientos':
      case 'get_hato_chequeos':
      case 'get_hato_salidas_finanzas':
      case 'get_ganado_conciliacion':
      case 'get_ganado_movimientos_detalle':
      case 'get_cosecha_trazabilidad':
      case 'get_produccion_calidad':
      case 'get_recomendaciones_ejecucion':
      case 'get_carencia_cosecha':
      case 'get_monitoreo_cobertura':
      case 'get_inventario_conciliacion':
      case 'get_producto_consumo':
      case 'get_compra_detalle':
      case 'get_finanzas_detalle':
      case 'get_presupuesto_desviaciones':
      case 'get_tarea_ejecucion':
      case 'get_clima_cobertura':
      case 'get_capturas_estado':
        result = JSON.stringify(await ejecutarConsultaEsco(name, args, async (tabla, query) => {const key=tabla+'?'+query.replace(/&limit=200&offset=\d+$/,'');const state=canonicalReadStates.get(key)??{counter:{},ids:new Set<string>()};canonicalReadStates.set(key,state);const rows=await supabaseQueryPage(tabla,query,state.counter) as FilaEsco[];for(const row of rows){const id=tabla==='clima_resumen_diario'?String(row.station_id)+':'+String(row.fecha):row.id;if(typeof id!=='string'||!id||state.ids.has(id))throw Error('source_error');state.ids.add(id);}return rows;})); break;

      case 'get_labor_summary': result = await execLaborSummary(args); break;
      case 'get_employee_activity': result = await execEmployeeActivity(args); break;
      case 'get_monitoring_data': result = await execMonitoringData(args); break;
      case 'get_informes_visita': result = await execInformesVisita(args); break;
      case 'get_application_summary': result = await execApplicationSummary(args); break;
      case 'get_inventory_status': result = await execInventoryStatus(args); break;
      case 'get_financial_summary': result = await execFinancialSummary(args); break;
      case 'get_production_data': result = await execProductionData(args); break;
      case 'get_harvest_shipments': result = await execHarvestShipments(args); break;
      case 'get_lot_info': result = await execLotInfo(args); break;
      case 'get_purchase_history': result = await execPurchaseHistory(args); break;
      case 'get_inventory_movements': result = await execInventoryMovements(args); break;
      case 'get_application_details': result = await execApplicationDetails(args); break;
      case 'get_application_cost_by_lote': result = await execApplicationCostByLote(args); break;
      case 'get_cost_by_lote': result = await execCostByLote(args); break;
      case 'web_search_agronomic': result = await execWebSearchAgronomic(args); break;
      case 'get_weather_forecast': result = await execWeatherForecast(args); break;
      case 'propose_memory_save': result = await execProposeMemorySave(args); break;
      case 'commit_memory_save': result = await execCommitMemorySave(args, userId); break;
      case 'forget_memory': result = await execForgetMemory(args, userId); break;
      case 'get_weekly_overview': result = await execWeeklyOverview(args); break;
      case 'get_climate_data': result = await execClimateData(args); break;
      case 'get_radiation_context': result = await execRadiationContext(args); break;
      case 'get_conductivity_data': result = await execConductivityData(args); break;
      case 'get_beehive_data': result = await execBeehiveData(args); break;
      case 'get_budget_data': result = await execBudgetData(args); break;
      case 'get_ganado_inventory': result = await execGanadoInventory(args); break;
      case 'get_pyg_flujo_caja': result = await execPygFlujoCaja(args); break;
      case 'get_hato_animal': result = await execHatoAnimal(args); break;
      case 'get_hato_reproduccion': result = await execHatoReproduccion(args); break;
      case 'get_hato_produccion': result = await execHatoProduccion(args); break;
      case 'get_tareas': result = await execTareas(args); break;
      case 'get_weekly_reports': result = await execWeeklyReports(args); break;
      case 'get_pest_risk_priorizacion': result = await execPestPriorizacion(args); break;
      default: return JSON.stringify({ error: `Tool desconocido: ${name}` });
    }

    // Herramientas legadas pueden limitar universo y detalle: nunca evidencia de ausencia global.
    if (!HERRAMIENTAS_CONSULTA.some(t => t.name === name) && name.startsWith('get_')) {
      const parsed = JSON.parse(result);
      // Milk now supplies a scoped envelope only after complete paginated
      // weights and strict identity/measurement checks. Keep other legacy tools conservative.
      if (!parsed.error && name !== 'get_hato_produccion') parsed._evidencia = {
        herramienta: name, rango: { desde: args.date_from ?? null, hasta: args.date_to ?? null },
        consulta_completa: false,
        limites: ['Consulta legada con límites de filas/detalle. Para listas completas o negar registros usa las herramientas de evidencia por período.'],
      };
      result = JSON.stringify(parsed);
    }

    // Add diagnostic info when no results found
    try {
      const parsed = JSON.parse(result);
      if (parsed.total_registros === 0) {
        parsed._parametros_usados = args;
        parsed._sugerencia = 'Verificar rango de fechas y ortografía de nombres. Intenta ampliar el rango o usar nombres parciales.';
        return JSON.stringify(parsed);
      }
    } catch { /* not JSON or parse error, return as-is */ }

    return result;
  } catch (err: unknown) {
    if(name==='get_aplicaciones_ejecucion'){const failure=operationFailure(err);return JSON.stringify({error:failure.code,stage:failure.stage});}
    const msg = err instanceof Error ? err.message : 'Error ejecutando tool';
    return JSON.stringify({ error: msg });
  }
}

async function execLaborSummary(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated as { date_from: string; date_to: string };
  const { employee_name, lote_name } = args as { employee_name?: string; lote_name?: string };

  let query = `select=id,fecha_trabajo,fraccion_jornal,observaciones,empleado:empleados(nombre,tipo_contrato,salario,prestaciones_sociales,auxilios_no_salariales),contratista:contratistas(nombre,tarifa_jornal),tarea:tareas(nombre,tipo_tarea:tipos_tareas(nombre)),lote:lotes(nombre)&fecha_trabajo=gte.${e(date_from)}&fecha_trabajo=lte.${e(date_to)}&order=fecha_trabajo.desc&limit=2000`;

  const data = await supabaseQuery('registros_trabajo', query);

  // Client-side filtering for name/lote (PostgREST embedded filters are limited)
  let filtered = data as Array<Record<string, unknown>>;
  if (employee_name) {
    const en = employee_name.toLowerCase();
    filtered = filtered.filter((r) => {
      const empName = ((r.empleado as Record<string, unknown>)?.nombre as string || '').toLowerCase();
      const contName = ((r.contratista as Record<string, unknown>)?.nombre as string || '').toLowerCase();
      return empName.includes(en) || contName.includes(en);
    });
  }
  if (lote_name) {
    const ln = lote_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.lote as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(ln));
  }

  // Aggregate with real cost: (salario + prestaciones + auxilios) / 22 per jornal
  const DIAS_LABORALES_MES = 22;
  let totalJornales = 0;
  let totalCosto = 0;
  const byLote: Record<string, number> = {};
  const byTarea: Record<string, number> = {};
  const porMes: Record<string, { jornales: number; costo: number }> = {};
  const porEmpleado: Record<string, { jornales: number; costo: number }> = {};

  for (const r of filtered) {
    const fj = parseFloat(String(r.fraccion_jornal)) || 0;
    totalJornales += fj;

    const emp = r.empleado as Record<string, unknown> | null;
    const cont = r.contratista as Record<string, unknown> | null;
    let costoRegistro = 0;
    let workerName = 'Desconocido';
    if (emp) {
      const salario = (emp.salario as number) || 0;
      const prestaciones = (emp.prestaciones_sociales as number) || 0;
      const auxilios = (emp.auxilios_no_salariales as number) || 0;
      const costoJornal = (salario + prestaciones + auxilios) / DIAS_LABORALES_MES;
      costoRegistro = costoJornal * fj;
      workerName = (emp.nombre as string) || 'Desconocido';
    } else if (cont) {
      const tarifa = (cont.tarifa_jornal as number) || 0;
      costoRegistro = tarifa * fj;
      workerName = (cont.nombre as string) || 'Desconocido';
    }
    totalCosto += costoRegistro;

    const loteName = (r.lote as Record<string, unknown>)?.nombre as string || 'Sin lote';
    const tareaName = (r.tarea as Record<string, unknown>)?.nombre as string || 'Sin tarea';
    byLote[loteName] = (byLote[loteName] || 0) + fj;
    byTarea[tareaName] = (byTarea[tareaName] || 0) + fj;

    // por_mes
    const fecha = (r.fecha_trabajo as string) || '';
    const mes = fecha.slice(0, 7);
    if (mes) {
      if (!porMes[mes]) porMes[mes] = { jornales: 0, costo: 0 };
      porMes[mes].jornales += fj;
      porMes[mes].costo += costoRegistro;
    }

    // por_empleado
    if (!porEmpleado[workerName]) porEmpleado[workerName] = { jornales: 0, costo: 0 };
    porEmpleado[workerName].jornales += fj;
    porEmpleado[workerName].costo += costoRegistro;
  }

  // Round por_mes costs
  for (const key of Object.keys(porMes)) {
    porMes[key].costo = Math.round(porMes[key].costo);
  }

  // Top 15 employees by jornales
  const porEmpleadoTop = Object.entries(porEmpleado)
    .sort((a, b) => b[1].jornales - a[1].jornales)
    .slice(0, 15)
    .reduce((acc, [name, data]) => {
      acc[name] = { jornales: data.jornales, costo: Math.round(data.costo) };
      return acc;
    }, {} as Record<string, { jornales: number; costo: number }>);

  const costoPromedioJornal = totalJornales > 0 ? Math.round(totalCosto / totalJornales) : 0;
  const result: Record<string, unknown> = {
    periodo: { desde: date_from, hasta: date_to },
    total_registros: filtered.length,
    total_jornales: totalJornales,
    costo_total_mano_obra: Math.round(totalCosto),
    costo_promedio_jornal: costoPromedioJornal,
    nota_formula_costo: '(salario + prestaciones + auxilios) / 22 dias laborales por jornal de empleado; tarifa_jornal para contratistas',
    jornales_por_lote: byLote,
    jornales_por_tarea: byTarea,
    por_mes: porMes,
    por_empleado: porEmpleadoTop,
    detalle: filtered.slice(0, 20),
  };

  if ((data as unknown[]).length === 2000) {
    result.advertencia = 'Resultado limitado a 2000 registros. Los totales pueden ser parciales para períodos largos.';
  }

  return JSON.stringify(result);
}

function computeWorkerSummary(regs: Array<Record<string, unknown>>) {
  let totalJornales = 0;
  let totalCostoJornal = 0;
  const jornalesPorTarea: Record<string, number> = {};
  const jornalesPorLote: Record<string, number> = {};
  for (const r of regs) {
    const fj = parseFloat(String(r.fraccion_jornal)) || 0;
    const cj = parseFloat(String(r.costo_jornal)) || 0;
    totalJornales += fj;
    totalCostoJornal += cj;
    const tarea = (r.tarea as Record<string, unknown>)?.nombre as string || 'Sin tarea';
    const lote = (r.lote as Record<string, unknown>)?.nombre as string || 'Sin lote';
    jornalesPorTarea[tarea] = (jornalesPorTarea[tarea] || 0) + fj;
    jornalesPorLote[lote] = (jornalesPorLote[lote] || 0) + fj;
  }
  return { total_jornales: totalJornales, total_costo_jornal: Math.round(totalCostoJornal), jornales_por_tarea: jornalesPorTarea, jornales_por_lote: jornalesPorLote };
}

async function execEmployeeActivity(args: Record<string, unknown>): Promise<string> {
  const { worker_name, date_from, date_to } = args as {
    worker_name: string; date_from?: string; date_to?: string;
  };

  const verified=typeof args._verified_worker_id==='string'&&['empleados','contratistas'].includes(String(args._verified_worker_source));
  const salary=args._purpose==='salary';
  const empleados = verified&&args._verified_worker_source!=='empleados'?[]:await supabaseQuery('empleados', `select=id,nombre,cargo,${!verified||salary?'salario,':''}tipo_contrato,activo&${verified?'id=eq.'+e(String(args._verified_worker_id)):'nombre=ilike.*'+e(worker_name)+'*'}&limit=${verified?1:5}`);
  // Search contractors
  const contratistas = verified&&args._verified_worker_source!=='contratistas'?[]:await supabaseQuery('contratistas', `select=id,nombre,${!verified||salary?'tarifa_jornal,':''}tipo_contrato&${verified?'id=eq.'+e(String(args._verified_worker_id)):'nombre=ilike.*'+e(worker_name)+'*'}&limit=${verified?1:5}`);

  if(verified&&salary)return JSON.stringify({resultados:[...(empleados as Array<Record<string,unknown>>).map(empleado=>({empleado})),...(contratistas as Array<Record<string,unknown>>).map(contratista=>({contratista}))]});

  let registrosQuery = `select=fecha_trabajo,fraccion_jornal,costo_jornal,tarea:tareas(nombre),lote:lotes(nombre)&order=fecha_trabajo.desc&limit=30`;
  if (date_from) registrosQuery += `&fecha_trabajo=gte.${e(date_from)}`;
  if (date_to) registrosQuery += `&fecha_trabajo=lte.${e(date_to)}`;

  const registros: unknown[] = [];
  for (const emp of empleados as Array<Record<string, unknown>>) {
    const regs = await supabaseQuery('registros_trabajo', `${registrosQuery}&empleado_id=eq.${emp.id}`) as Array<Record<string, unknown>>;
    const resumen = computeWorkerSummary(regs);
    registros.push({ empleado: emp, resumen, registros: regs });
  }
  for (const cont of contratistas as Array<Record<string, unknown>>) {
    const regs = await supabaseQuery('registros_trabajo', `${registrosQuery}&contratista_id=eq.${cont.id}`) as Array<Record<string, unknown>>;
    const resumen = computeWorkerSummary(regs);
    registros.push({ contratista: cont, resumen, registros: regs });
  }

  return JSON.stringify({
    empleados_encontrados: empleados.length,
    contratistas_encontrados: contratistas.length,
    resultados: registros,
  });
}

async function execMonitoringData(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { lote_name, pest_name } = args as { lote_name?: string; pest_name?: string };

  let query = `select=id,fecha_monitoreo,incidencia,severidad,gravedad_texto,arboles_monitoreados,arboles_afectados,individuos_encontrados,observaciones,floracion_sin_flor,floracion_brotes,floracion_flor_madura,floracion_cuaje,ronda_id,sublote_id,lote:lotes(nombre),sublote:sublotes(nombre),plaga:plagas_enfermedades_catalogo(nombre,tipo)&order=fecha_monitoreo.desc&limit=3000`;

  if (date_from) query += `&fecha_monitoreo=gte.${e(date_from)}`;
  if (date_to) query += `&fecha_monitoreo=lte.${e(date_to)}`;

  const data = await supabaseQuery('monitoreos', query);
  console.log(`[Esco] Monitoring returned ${data.length} rows`);

  let filtered = data as Array<Record<string, unknown>>;
  if (lote_name) {
    const ln = lote_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.lote as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(ln));
  }
  if (pest_name) {
    const pn = pest_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.plaga as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(pn));
  }

  // Summary by pest — weighted by tree counts
  const byPest: Record<string, { count: number; totalAfectados: number; totalMonitoreados: number; max_gravedad: string }> = {};
  // Summary by month — weighted by tree counts
  const byMonth: Record<string, { count: number; totalAfectados: number; totalMonitoreados: number; max_gravedad: string; plagas: Record<string, number>; lotes: Set<string> }> = {};
  // Summary by sublote — for area-specific decisions
  const bySublote: Record<string, { sublote_id: string; sublote_nombre: string; lote_nombre: string; count: number; totalAfectados: number; totalMonitoreados: number; max_gravedad: string; plagas: Set<string> }> = {};

  for (const r of filtered) {
    const plagaName = (r.plaga as Record<string, unknown>)?.nombre as string || 'Desconocida';
    const loteName = (r.lote as Record<string, unknown>)?.nombre as string || 'Sin lote';
    const subloteName = (r.sublote as Record<string, unknown>)?.nombre as string || '';
    const subloteId = (r.sublote_id as string) || '';
    const afectados = (r.arboles_afectados as number) || 0;
    const monitoreados = (r.arboles_monitoreados as number) || 0;
    const grav = r.gravedad_texto as string || 'Baja';

    // By pest
    if (!byPest[plagaName]) byPest[plagaName] = { count: 0, totalAfectados: 0, totalMonitoreados: 0, max_gravedad: 'Baja' };
    byPest[plagaName].count++;
    byPest[plagaName].totalAfectados += afectados;
    byPest[plagaName].totalMonitoreados += monitoreados;
    if (grav === 'Alta' || (grav === 'Media' && byPest[plagaName].max_gravedad === 'Baja')) {
      byPest[plagaName].max_gravedad = grav;
    }

    // By sublote
    if (subloteId) {
      if (!bySublote[subloteId]) bySublote[subloteId] = { sublote_id: subloteId, sublote_nombre: subloteName, lote_nombre: loteName, count: 0, totalAfectados: 0, totalMonitoreados: 0, max_gravedad: 'Baja', plagas: new Set() };
      bySublote[subloteId].count++;
      bySublote[subloteId].totalAfectados += afectados;
      bySublote[subloteId].totalMonitoreados += monitoreados;
      bySublote[subloteId].plagas.add(plagaName);
      if (grav === 'Alta' || (grav === 'Media' && bySublote[subloteId].max_gravedad === 'Baja')) {
        bySublote[subloteId].max_gravedad = grav;
      }
    }

    // By month
    const fecha = r.fecha_monitoreo as string || '';
    const mes = fecha.slice(0, 7); // YYYY-MM
    if (mes) {
      if (!byMonth[mes]) byMonth[mes] = { count: 0, totalAfectados: 0, totalMonitoreados: 0, max_gravedad: 'Baja', plagas: {}, lotes: new Set() };
      byMonth[mes].count++;
      byMonth[mes].totalAfectados += afectados;
      byMonth[mes].totalMonitoreados += monitoreados;
      byMonth[mes].plagas[plagaName] = (byMonth[mes].plagas[plagaName] || 0) + 1;
      byMonth[mes].lotes.add(loteName);
      if (grav === 'Alta' || (grav === 'Media' && byMonth[mes].max_gravedad === 'Baja')) {
        byMonth[mes].max_gravedad = grav;
      }
    }
  }

  for (const key of Object.keys(byPest)) {
    const p = byPest[key];
    (p as any).avg_incidencia = p.totalMonitoreados > 0
      ? Math.round((p.totalAfectados / p.totalMonitoreados) * 100 * 100) / 100
      : 0;
  }

  // Serialize byMonth (convert Sets to arrays, compute weighted averages)
  const byMonthSerialized: Record<string, unknown> = {};
  for (const [mes, data] of Object.entries(byMonth)) {
    byMonthSerialized[mes] = {
      registros: data.count,
      incidencia_promedio: data.totalMonitoreados > 0
        ? Math.round((data.totalAfectados / data.totalMonitoreados) * 100 * 100) / 100
        : 0,
      gravedad_maxima: data.max_gravedad,
      plagas_encontradas: data.plagas,
      lotes_monitoreados: [...data.lotes],
    };
  }

  // Flowering summary — deduplicate by (fecha, sublote_id) to avoid pest-row inflation
  const florEventMap = new Map<string, { arboles: number; sinFlor: number; brotes: number; flor: number; cuaje: number }>();
  for (const r of filtered) {
    const key = `${r.fecha_monitoreo}|${r.sublote_id ?? ''}`;
    const sf = (r.floracion_sin_flor as number) || 0;
    const b = (r.floracion_brotes as number) || 0;
    const fm = (r.floracion_flor_madura as number) || 0;
    const c = (r.floracion_cuaje as number) || 0;
    const arb = (r.arboles_monitoreados as number) || 35;
    const prev = florEventMap.get(key);
    if (prev) {
      prev.sinFlor = Math.max(prev.sinFlor, sf);
      prev.brotes = Math.max(prev.brotes, b);
      prev.flor = Math.max(prev.flor, fm);
      prev.cuaje = Math.max(prev.cuaje, c);
      prev.arboles = Math.max(prev.arboles, arb);
    } else {
      florEventMap.set(key, { arboles: arb, sinFlor: sf, brotes: b, flor: fm, cuaje: c });
    }
  }
  const floracionTotal = { arbolesMonitoreados: 0, sinFlor: 0, brotes: 0, florMadura: 0, cuaje: 0 };
  for (const ev of florEventMap.values()) {
    floracionTotal.arbolesMonitoreados += ev.arboles;
    floracionTotal.sinFlor += ev.sinFlor;
    floracionTotal.brotes += ev.brotes;
    floracionTotal.florMadura += ev.flor;
    floracionTotal.cuaje += ev.cuaje;
  }

  // Serialize bySublote (Sets → arrays, compute weighted incidencia)
  const bySubloteSerialized: Record<string, unknown> = {};
  for (const [id, data] of Object.entries(bySublote)) {
    bySubloteSerialized[id] = {
      sublote_nombre: data.sublote_nombre,
      lote_nombre: data.lote_nombre,
      registros: data.count,
      arboles_afectados: data.totalAfectados,
      arboles_monitoreados: data.totalMonitoreados,
      incidencia_promedio: data.totalMonitoreados > 0
        ? Math.round((data.totalAfectados / data.totalMonitoreados) * 100 * 100) / 100
        : 0,
      max_gravedad: data.max_gravedad,
      plagas_encontradas: [...data.plagas],
    };
  }

  return JSON.stringify({
    total_registros: filtered.length,
    resumen_por_mes: byMonthSerialized,
    resumen_por_plaga: byPest,
    resumen_por_sublote: bySubloteSerialized,
    resumen_floracion: floracionTotal,
    detalle: filtered.slice(0, 20),
  });
}

const UMBRAL_FTS_INFORMES = 3;
const MAX_VISITAS_VENTANA = 8;
const SNIPPET_SELECT = 'id,informe_id,texto,cita_word,origen,tipo,insumo,plaga,foto_id,temas';
const INFORME_SELECT = 'id,fecha_visita,agronoma,finca,especie,fenologia,materia_seca,proyeccion_cosecha,sin_texto,texto_extraido';

function aplicarFiltrosSnippet(
  q: string,
  opts: { tipo?: string; tema?: string; plaga?: string; insumo?: string; informe_id?: string },
): string {
  let s = q;
  if (opts.tipo) s += `&tipo=eq.${e(opts.tipo)}`;
  if (opts.tema) s += `&temas=cs.${e(`{"${opts.tema.trim()}"}`)}`;
  if (opts.plaga) s += `&plaga=ilike.${e(`%${opts.plaga}%`)}`;
  if (opts.insumo) s += `&insumo=ilike.${e(`%${opts.insumo}%`)}`;
  if (opts.informe_id) s += `&informe_id=eq.${e(opts.informe_id)}`;
  return s;
}

function mapInformeEsco(i: Record<string, unknown>) {
  return {
    id: i.id as string,
    fecha_visita: i.fecha_visita as string,
    agronoma: (i.agronoma as string) ?? null,
    finca: (i.finca as string) ?? null,
    especie: (i.especie as string) ?? null,
    fenologia: (i.fenologia as string) ?? null,
    materia_seca: (i.materia_seca as string) ?? null,
    proyeccion_cosecha: (i.proyeccion_cosecha as string) ?? null,
    sin_texto: Boolean(i.sin_texto),
    texto_extraido: (i.texto_extraido as string) ?? null,
  };
}

function mapSnippetEsco(s: Record<string, unknown>) {
  return {
    id: s.id as string,
    informe_id: s.informe_id as string,
    texto: s.texto as string,
    cita_word: (s.cita_word as string) ?? null,
    origen: (s.origen as string) ?? 'informe',
    tipo: (s.tipo as string) ?? null,
    insumo: (s.insumo as string) ?? null,
    plaga: (s.plaga as string) ?? null,
    foto_id: (s.foto_id as string) ?? null,
    temas: Array.isArray(s.temas) ? (s.temas as string[]) : [],
  };
}

async function execInformesVisita(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { tipo, tema, plaga, insumo, query, informe_id } = args as {
    tipo?: string;
    tema?: string;
    plaga?: string;
    insumo?: string;
    query?: string;
    informe_id?: string;
  };
  const q = typeof query === 'string' ? query.trim() : '';
  const filtros = { tipo, tema, plaga, insumo, informe_id };

  try {
    let infVentanaQ = `select=${INFORME_SELECT}&order=fecha_visita.desc&limit=${MAX_VISITAS_VENTANA}`;
    if (informe_id) infVentanaQ += `&id=eq.${e(informe_id)}`;
    if (date_from) infVentanaQ += `&fecha_visita=gte.${e(date_from)}`;
    if (date_to) infVentanaQ += `&fecha_visita=lte.${e(date_to)}`;
    const informesVentana = await supabaseQuery('informes_visita', infVentanaQ) as Array<Record<string, unknown>>;

    const porId = new Map<string, Record<string, unknown>>();
    for (const inf of informesVentana) porId.set(inf.id as string, inf);

    const snippetsPorId = new Map<string, Record<string, unknown>>();
    let ventanaCompleta = false;

    const cargarSnippetsDeInformes = async (ids: string[]) => {
      if (ids.length === 0) return;
      const snipQ = aplicarFiltrosSnippet(
        `select=${SNIPPET_SELECT}&informe_id=in.(${ids.join(',')})&order=created_at.desc&limit=500`,
        { tipo, tema, plaga, insumo },
      );
      const filas = await supabaseQuery('informes_visita_snippets', snipQ) as Array<Record<string, unknown>>;
      for (const s of filas) snippetsPorId.set(s.id as string, s);
    };

    if (q) {
      const ftsSnip = aplicarFiltrosSnippet(
        `select=${SNIPPET_SELECT}&texto_busqueda=plfts(spanish).${e(q)}&order=created_at.desc&limit=100`,
        filtros,
      );
      const hitsSnip = await supabaseQuery('informes_visita_snippets', ftsSnip) as Array<Record<string, unknown>>;
      for (const s of hitsSnip) snippetsPorId.set(s.id as string, s);

      let ftsWord = `select=${INFORME_SELECT}&texto_busqueda=plfts(spanish).${e(q)}&order=fecha_visita.desc&limit=${MAX_VISITAS_VENTANA}`;
      if (informe_id) ftsWord += `&id=eq.${e(informe_id)}`;
      if (date_from) ftsWord += `&fecha_visita=gte.${e(date_from)}`;
      if (date_to) ftsWord += `&fecha_visita=lte.${e(date_to)}`;
      const hitsWord = await supabaseQuery('informes_visita', ftsWord) as Array<Record<string, unknown>>;
      for (const inf of hitsWord) porId.set(inf.id as string, inf);
      await cargarSnippetsDeInformes(hitsWord.map((i) => i.id as string));

      if (snippetsPorId.size < UMBRAL_FTS_INFORMES && informesVentana.length > 0) {
        await cargarSnippetsDeInformes(informesVentana.map((i) => i.id as string));
        ventanaCompleta = true;
      }
    } else {
      await cargarSnippetsDeInformes(informesVentana.map((i) => i.id as string));
    }

    const idsFaltantes = [...new Set([...snippetsPorId.values()].map((s) => s.informe_id as string))]
      .filter((id) => !porId.has(id));
    if (idsFaltantes.length > 0) {
      const extra = await supabaseQuery(
        'informes_visita',
        `select=${INFORME_SELECT}&id=in.(${idsFaltantes.join(',')})`,
      ) as Array<Record<string, unknown>>;
      for (const inf of extra) porId.set(inf.id as string, inf);
    }

    const hayFiltroChip = Boolean(tipo || tema || plaga || insumo);
    let informes = [...porId.values()];
    if (hayFiltroChip || q) {
      const idsConSnippet = new Set([...snippetsPorId.values()].map((s) => s.informe_id as string));
      if (hayFiltroChip) {
        informes = informes.filter((i) => idsConSnippet.has(i.id as string));
      }
    }

    const idsFinal = new Set(informes.map((i) => i.id as string));
    const snippets = [...snippetsPorId.values()].filter((s) => idsFinal.has(s.informe_id as string));

    let fotos: Array<Record<string, unknown>> = [];
    if (idsFinal.size > 0) {
      fotos = await supabaseQuery(
        'informes_visita_fotos',
        `select=id,informe_id,pie_de_foto,orden&informe_id=in.(${[...idsFinal].join(',')})&order=orden.asc&limit=500`,
      ) as Array<Record<string, unknown>>;
    }

    return JSON.stringify(formatearRespuestaEsco({
      informes: informes.map(mapInformeEsco),
      snippets: snippets.map(mapSnippetEsco),
      fotos: fotos.map((f) => ({
        id: f.id as string,
        informe_id: f.informe_id as string,
        pie_de_foto: (f.pie_de_foto as string) ?? null,
        orden: Number(f.orden) || 0,
      })),
      ventana_completa: ventanaCompleta,
    }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/42P01|does not exist|PGRST205|schema cache/i.test(msg)) {
      return JSON.stringify({
        fuente: 'informe_visita_agronomica',
        error: 'Las tablas de informes de visita no existen. La migración 134 no está aplicada.',
        total_informes: 0,
        total_snippets: 0,
        snippets: [],
        informes: [],
      });
    }
    throw err;
  }
}

function rangoAplicaciones(args: Record<string, unknown>) {
  const date_from = args.date_from == null ? undefined : validarFecha(args.date_from);
  const date_to = args.date_to == null ? undefined : validarFecha(args.date_to);
  if (date_from && date_to && date_from > date_to) throw new Error('La fecha inicial es posterior a la final.');
  return { date_from, date_to };
}
async function execApplicationSummary(args: Record<string, unknown>): Promise<string> {
  const validated = rangoAplicaciones(args);
  const { date_from, date_to } = validated;
  const { application_id, type } = args as { application_id?: string; type?: string };

  const dateColumn = baseFechaAplicacion(args) === 'planned' ? 'fecha_inicio_planeada' : 'fecha_inicio_ejecucion';
  let query = `select=id,nombre_aplicacion,tipo_aplicacion,estado,fecha_inicio_planeada,fecha_fin_planeada,fecha_inicio_ejecucion,fecha_fin_ejecucion,fecha_cierre,blanco_biologico,costo_total,costo_total_insumos,costo_total_mano_obra,jornales_utilizados,valor_jornal,costo_por_arbol,arboles_jornal,observaciones_cierre&order=${dateColumn}.desc&limit=30`;

  if (application_id) query += `&id=eq.${e(application_id)}`;
  if (date_from) query += `&${dateColumn}=gte.${e(date_from)}`;
  if (date_to) query += `&${dateColumn}=lte.${e(date_to)}`;
  // tipo_aplicacion is an enum; PostgREST `ilike` has no operator overload
  // for enum vs text, so filter client-side after fetch.

  const apps = await supabaseQuery('aplicaciones', query);
  let appsList = apps as Array<Record<string, unknown>>;
  if (type) {
    const t = normalizarTextoAplicacion(type);
    appsList = appsList.filter((a) => normalizarTextoAplicacion(a.tipo_aplicacion).includes(t));
  }

  if (args.application_name) appsList = appsList.filter(a => normalizarTextoAplicacion(a.nombre_aplicacion).includes(normalizarTextoAplicacion(args.application_name)));
  if (args.estado) appsList = appsList.filter(a => normalizarTextoAplicacion(a.estado) === normalizarTextoAplicacion(args.estado));

  // Batch all sub-queries to avoid N+1
  const enriched: Array<Record<string, unknown>> = [];
  const appIds = appsList.map(a => a.id as string).join(',');

  if (appIds) {
    const [allLotes, allLotesPlan, allMezclas, allMovimientos] = await Promise.all([
      supabaseQuery('aplicaciones_lotes', `select=aplicacion_id,lote:lotes(nombre)&aplicacion_id=in.(${appIds})&limit=2000`),
      supabaseQuery('aplicaciones_lotes_planificado', `select=aplicacion_id,lote:lotes(nombre),canecas_planificado,litros_mezcla_planificado&aplicacion_id=in.(${appIds})&limit=2000`),
      supabaseQuery('aplicaciones_mezclas', `select=aplicacion_id,nombre_mezcla,aplicaciones_productos(producto:productos(nombre),dosis_por_caneca,cantidad_total_necesaria,unidad_dosis)&aplicacion_id=in.(${appIds})&limit=2000`),
      supabaseQuery('movimientos_diarios', `select=aplicacion_id,fecha_movimiento,numero_canecas,numero_bultos,lote:lotes(nombre)&aplicacion_id=in.(${appIds})&order=fecha_movimiento.asc&limit=2000`),
    ]);

    // Group by aplicacion_id
    const groupBy = (arr: unknown[], key: string) => {
      const map: Record<string, unknown[]> = {};
      for (const item of arr as Array<Record<string, unknown>>) {
        const id = item[key] as string;
        if (!map[id]) map[id] = [];
        map[id].push(item);
      }
      return map;
    };

    const lotesByApp = groupBy(allLotes, 'aplicacion_id');
    const lotesPlanByApp = groupBy(allLotesPlan, 'aplicacion_id');
    const mezclasByApp = groupBy(allMezclas, 'aplicacion_id');
    const movsByApp = groupBy(allMovimientos, 'aplicacion_id');

    for (const app of appsList) {
      const id = app.id as string;
      enriched.push({
        ...app,
        lotes_asignados: lotesByApp[id] || [],
        lotes_planificados: lotesPlanByApp[id] || [],
        mezclas_productos: mezclasByApp[id] || [],
        movimientos_reales: movsByApp[id] || [],
      });
    }
  }

  return JSON.stringify({
    date_basis: baseFechaAplicacion(args),
    total_aplicaciones: appsList.length,
    aplicaciones: enriched,
  });
}

async function execInventoryStatus(args: Record<string, unknown>): Promise<string> {
  const { product_name, category } = args as { product_name?: string; category?: string };

  let query = `select=id,nombre,categoria,grupo,estado_fisico,presentacion_kg_l,cantidad_actual,stock_minimo,estado,precio_unitario,activo&activo=eq.true&order=nombre.asc&limit=50`;

  if (product_name) query += `&nombre=ilike.*${e(product_name)}*`;
  if (category) query += `&categoria=ilike.*${e(category)}*`;

  const data = await supabaseQuery('productos', query);

  const lowStock = (data as Array<Record<string, unknown>>).filter((p) => {
    const actual = (p.cantidad_actual as number) || 0;
    const minimo = (p.stock_minimo as number) || 0;
    return actual <= minimo && minimo > 0;
  });

  return JSON.stringify({
    total_productos: data.length,
    productos_stock_bajo: lowStock.length,
    alertas_stock: lowStock.map((p) => ({
      nombre: p.nombre,
      actual: p.cantidad_actual,
      minimo: p.stock_minimo,
      estado: p.estado,
    })),
    productos: data,
  });
}

async function execFinancialSummary(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated as { date_from: string; date_to: string };
  const { type, negocio_name, search_term } = args as { type?: string; negocio_name?: string; search_term?: string };

  // If negocio_name is provided, resolve the negocio IDs first
  let negocioIds: string[] = [];
  if (negocio_name) {
    const negocios = await supabaseQuery('fin_negocios',
      `select=id,nombre&nombre=ilike.*${e(negocio_name)}*`);
    negocioIds = (negocios as Array<Record<string, unknown>>).map((n) => n.id as string);
  }

  const result: Record<string, unknown> = { periodo: { desde: date_from, hasta: date_to } };
  if (negocio_name) result.negocio_filtro = negocio_name;

  if (!type || type === 'gastos') {
    let gastosQuery = `select=id,fecha,valor,nombre,estado,observaciones,categoria:fin_categorias_gastos(nombre),concepto:fin_conceptos_gastos(nombre),proveedor:fin_proveedores(nombre),negocio:fin_negocios(nombre)&estado=eq.Confirmado&fecha=gte.${e(date_from)}&fecha=lte.${e(date_to)}&order=fecha.desc&limit=2000`;
    if (negocioIds.length > 0) {
      gastosQuery += `&negocio_id=in.(${negocioIds.join(',')})`;
    }
    if (search_term) {
      gastosQuery += `&nombre=ilike.*${e(search_term)}*`;
    }
    const gastos = await supabaseQuery('fin_gastos', gastosQuery);

    let totalGastos = 0;
    const byCategoria: Record<string, number> = {};
    const gastosPorMes: Record<string, { total: number; registros: number }> = {};
    for (const g of gastos as Array<Record<string, unknown>>) {
      const val = (g.valor as number) || 0;
      totalGastos += val;
      const cat = (g.categoria as Record<string, unknown>)?.nombre as string || 'Sin categoria';
      byCategoria[cat] = (byCategoria[cat] || 0) + val;
      const mes = ((g.fecha as string) || '').slice(0, 7);
      if (mes) {
        if (!gastosPorMes[mes]) gastosPorMes[mes] = { total: 0, registros: 0 };
        gastosPorMes[mes].total += val;
        gastosPorMes[mes].registros++;
      }
    }
    result.gastos = { total: totalGastos, por_categoria: byCategoria, por_mes: gastosPorMes, registros: gastos.length, detalle: (gastos as unknown[]).slice(0, 30) };
  }

  if (!type || type === 'ingresos') {
    let ingresosQuery = `select=id,fecha,valor,nombre,observaciones,cantidad,precio_unitario,cosecha,cliente,finca,categoria:fin_categorias_ingresos(nombre),comprador:fin_compradores(nombre),negocio:fin_negocios(nombre)&fecha=gte.${e(date_from)}&fecha=lte.${e(date_to)}&order=fecha.desc&limit=2000`;
    if (negocioIds.length > 0) {
      ingresosQuery += `&negocio_id=in.(${negocioIds.join(',')})`;
    }
    if (search_term) {
      ingresosQuery += `&nombre=ilike.*${e(search_term)}*`;
    }
    const ingresos = await supabaseQuery('fin_ingresos', ingresosQuery);

    let totalIngresos = 0;
    const byCategoria: Record<string, number> = {};
    const ingresosPorMes: Record<string, { total: number; registros: number }> = {};
    for (const i of ingresos as Array<Record<string, unknown>>) {
      const val = (i.valor as number) || 0;
      totalIngresos += val;
      const cat = (i.categoria as Record<string, unknown>)?.nombre as string || 'Sin categoria';
      byCategoria[cat] = (byCategoria[cat] || 0) + val;
      const mes = ((i.fecha as string) || '').slice(0, 7);
      if (mes) {
        if (!ingresosPorMes[mes]) ingresosPorMes[mes] = { total: 0, registros: 0 };
        ingresosPorMes[mes].total += val;
        ingresosPorMes[mes].registros++;
      }
    }
    result.ingresos = { total: totalIngresos, por_categoria: byCategoria, por_mes: ingresosPorMes, registros: ingresos.length, detalle: (ingresos as unknown[]).slice(0, 30) };
  }

  if (!type || type === 'ganado') {
    // es_hato=eq.false: excluye las transacciones del Hato Lechero (migración
    // 059) -- una venta de vaca del hato no es una venta de ceba. Ver
    // CLAUDE.md raíz, SOW 0 de docs/plan_hato_produccion_rework.md.
    const ganado = await supabaseQuery('fin_transacciones_ganado',
      `select=id,fecha,tipo,cantidad_cabezas,kilos_pagados,precio_kilo,valor_total,finca,cliente_proveedor,observaciones&es_hato=eq.false&fecha=gte.${e(date_from)}&fecha=lte.${e(date_to)}&order=fecha.desc&limit=2000`);

    let totalCompras = 0, totalVentas = 0;
    const byFinca: Record<string, { compras: number; ventas: number }> = {};
    for (const g of ganado as Array<Record<string, unknown>>) {
      const val = (g.valor_total as number) || 0;
      const tipo = g.tipo as string;
      const finca = (g.finca as string) || 'Sin finca';
      if (tipo === 'compra') totalCompras += val;
      else totalVentas += val;
      if (!byFinca[finca]) byFinca[finca] = { compras: 0, ventas: 0 };
      byFinca[finca][tipo === 'compra' ? 'compras' : 'ventas'] += val;
    }
    result.ganado = { total_compras: totalCompras, total_ventas: totalVentas, por_finca: byFinca, registros: ganado.length, detalle: ganado };
  }

  return JSON.stringify(result);
}

async function execProductionData(args: Record<string, unknown>): Promise<string> {
  const { lote_name, year, cosecha_tipo } = args as {
    lote_name?: string; year?: number; cosecha_tipo?: string;
  };

  let query = `select=id,ano,cosecha_tipo,kg_totales,arboles_registrados,kg_por_arbol,lote:lotes(nombre),sublote:sublotes(nombre)&order=ano.desc,kg_totales.desc&limit=2000`;

  if (year) query += `&ano=eq.${year}`;
  if (cosecha_tipo) query += `&cosecha_tipo=ilike.*${e(cosecha_tipo)}*`;

  const data = await supabaseQuery('produccion', query);

  let filtered = data as Array<Record<string, unknown>>;
  if (lote_name) {
    const ln = lote_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.lote as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(ln));
  }

  let totalKg = 0;
  const porAno: Record<number, { total_kg: number; avg_kg_arbol: number; lotes: Set<string>; _sum_kg_arbol: number; _count: number }> = {};
  const porLote: Record<string, { total_kg: number; _arboles: number; _count: number }> = {};

  for (const r of filtered) {
    const kg = (r.kg_totales as number) || 0;
    const kgArbol = (r.kg_por_arbol as number) || 0;
    const ano = (r.ano as number) || 0;
    const loteName = (r.lote as Record<string, unknown>)?.nombre as string || 'Sin lote';
    const arboles = (r.arboles_registrados as number) || 0;
    totalKg += kg;

    if (ano) {
      if (!porAno[ano]) porAno[ano] = { total_kg: 0, avg_kg_arbol: 0, lotes: new Set(), _sum_kg_arbol: 0, _count: 0 };
      porAno[ano].total_kg += kg;
      porAno[ano]._sum_kg_arbol += kgArbol;
      porAno[ano]._count++;
      porAno[ano].lotes.add(loteName);
    }

    if (!porLote[loteName]) porLote[loteName] = { total_kg: 0, _arboles: 0, _count: 0 };
    porLote[loteName].total_kg += kg;
    porLote[loteName]._arboles += arboles;
    porLote[loteName]._count++;
  }

  // Serialize por_ano
  const porAnoSerialized: Record<number, { total_kg: number; avg_kg_arbol: number; lotes: number }> = {};
  for (const [ano, data] of Object.entries(porAno)) {
    porAnoSerialized[Number(ano)] = {
      total_kg: data.total_kg,
      avg_kg_arbol: data._count > 0 ? Math.round(data._sum_kg_arbol / data._count * 10) / 10 : 0,
      lotes: data.lotes.size,
    };
  }

  // Serialize por_lote
  const porLoteSerialized: Record<string, { total_kg: number; kg_arbol: number }> = {};
  for (const [name, data] of Object.entries(porLote)) {
    porLoteSerialized[name] = {
      total_kg: data.total_kg,
      kg_arbol: data._arboles > 0 ? Math.round(data.total_kg / data._arboles * 10) / 10 : 0,
    };
  }

  return JSON.stringify({
    total_registros: filtered.length,
    total_kg: totalKg,
    por_ano: porAnoSerialized,
    por_lote: porLoteSerialized,
    produccion: filtered.slice(0, 30),
  });
}

async function execHarvestShipments(args: Record<string, unknown>): Promise<string> {
  const { date_from, date_to, client_name } = args as {
    date_from?: string; date_to?: string; client_name?: string;
  };

  let cosechasQuery = `select=id,fecha_cosecha,kilos_cosechados,numero_canastillas,lote:lotes(nombre),sublote:sublotes(nombre)&order=fecha_cosecha.desc&limit=2000`;
  if (date_from) cosechasQuery += `&fecha_cosecha=gte.${e(date_from)}`;
  if (date_to) cosechasQuery += `&fecha_cosecha=lte.${e(date_to)}`;

  let despachosQuery = `select=id,fecha_despacho,kilos_despachados,precio_por_kilo,valor_total,cliente:clientes(nombre)&order=fecha_despacho.desc&limit=2000`;
  if (date_from) despachosQuery += `&fecha_despacho=gte.${e(date_from)}`;
  if (date_to) despachosQuery += `&fecha_despacho=lte.${e(date_to)}`;

  const [cosechas, despachos] = await Promise.all([
    supabaseQuery('cosechas', cosechasQuery),
    supabaseQuery('despachos', despachosQuery),
  ]);

  let filteredDespachos = despachos as Array<Record<string, unknown>>;
  if (client_name) {
    const cn = client_name.toLowerCase();
    filteredDespachos = filteredDespachos.filter((d) =>
      ((d.cliente as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(cn)
    );
  }

  let totalCosechado = 0;
  const cosechasPorMes: Record<string, { total_kg: number; registros: number }> = {};
  const cosechasPorLote: Record<string, { total_kg: number; registros: number }> = {};
  for (const c of cosechas as Array<Record<string, unknown>>) {
    const kg = (c.kilos_cosechados as number) || 0;
    totalCosechado += kg;
    const mes = ((c.fecha_cosecha as string) || '').slice(0, 7);
    if (mes) {
      if (!cosechasPorMes[mes]) cosechasPorMes[mes] = { total_kg: 0, registros: 0 };
      cosechasPorMes[mes].total_kg += kg;
      cosechasPorMes[mes].registros++;
    }
    const loteName = (c.lote as Record<string, unknown>)?.nombre as string || 'Sin lote';
    if (!cosechasPorLote[loteName]) cosechasPorLote[loteName] = { total_kg: 0, registros: 0 };
    cosechasPorLote[loteName].total_kg += kg;
    cosechasPorLote[loteName].registros++;
  }

  let totalDespachado = 0;
  const despachosPorMes: Record<string, { total_kg: number; registros: number }> = {};
  const despachosPorCliente: Record<string, { total_kg: number; registros: number }> = {};
  for (const d of filteredDespachos) {
    const kg = (d.kilos_despachados as number) || 0;
    totalDespachado += kg;
    const mes = ((d.fecha_despacho as string) || '').slice(0, 7);
    if (mes) {
      if (!despachosPorMes[mes]) despachosPorMes[mes] = { total_kg: 0, registros: 0 };
      despachosPorMes[mes].total_kg += kg;
      despachosPorMes[mes].registros++;
    }
    const clienteName = (d.cliente as Record<string, unknown>)?.nombre as string || 'Sin cliente';
    if (!despachosPorCliente[clienteName]) despachosPorCliente[clienteName] = { total_kg: 0, registros: 0 };
    despachosPorCliente[clienteName].total_kg += kg;
    despachosPorCliente[clienteName].registros++;
  }

  return JSON.stringify({
    cosechas: { total_kg: totalCosechado, registros: cosechas.length, por_mes: cosechasPorMes, por_lote: cosechasPorLote, detalle: (cosechas as unknown[]).slice(0, 30) },
    despachos: { total_kg: totalDespachado, registros: filteredDespachos.length, por_mes: despachosPorMes, por_cliente: despachosPorCliente, detalle: filteredDespachos.slice(0, 30) },
  });
}

async function execLotInfo(args: Record<string, unknown>): Promise<string> {
  const { lote_name } = args as { lote_name?: string };

  let query = `select=id,nombre,area_hectareas,arboles_grandes,arboles_medianos,arboles_pequenos,arboles_clonales,total_arboles,fecha_siembra,activo,sublotes:sublotes(id,nombre)&order=nombre.asc&limit=20`;
  if (lote_name) query += `&nombre=ilike.*${e(lote_name)}*`;

  const data = await supabaseQuery('lotes', query);
  return JSON.stringify({ lotes: data });
}

async function execPurchaseHistory(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { product_name, proveedor } = args as { product_name?: string; proveedor?: string };

  let query = `select=id,fecha_compra,proveedor,numero_factura,cantidad,unidad,costo_unitario,costo_total,producto:productos(nombre,categoria)&order=fecha_compra.desc&limit=2000`;
  if (date_from) query += `&fecha_compra=gte.${e(date_from)}`;
  if (date_to) query += `&fecha_compra=lte.${e(date_to)}`;

  const data = await supabaseQuery('compras', query);
  let filtered = data as Array<Record<string, unknown>>;

  if (product_name) {
    const pn = product_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.producto as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(pn));
  }
  if (proveedor) {
    const pv = proveedor.toLowerCase();
    filtered = filtered.filter((r) => ((r.proveedor as string) || '').toLowerCase().includes(pv));
  }

  let totalCompras = 0;
  const porProveedor: Record<string, { total: number; compras: number }> = {};
  const porProducto: Record<string, { total: number; cantidad: number }> = {};
  const porMes: Record<string, { total: number; registros: number }> = {};

  for (const r of filtered) {
    const costo = (r.costo_total as number) || 0;
    const cantidad = (r.cantidad as number) || 0;
    totalCompras += costo;

    const provName = (r.proveedor as string) || 'Sin proveedor';
    if (!porProveedor[provName]) porProveedor[provName] = { total: 0, compras: 0 };
    porProveedor[provName].total += costo;
    porProveedor[provName].compras++;

    const prodName = (r.producto as Record<string, unknown>)?.nombre as string || 'Sin producto';
    if (!porProducto[prodName]) porProducto[prodName] = { total: 0, cantidad: 0 };
    porProducto[prodName].total += costo;
    porProducto[prodName].cantidad += cantidad;

    const mes = ((r.fecha_compra as string) || '').slice(0, 7);
    if (mes) {
      if (!porMes[mes]) porMes[mes] = { total: 0, registros: 0 };
      porMes[mes].total += costo;
      porMes[mes].registros++;
    }
  }

  // Top 10 products by spend
  const porProductoTop = Object.entries(porProducto)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 10)
    .reduce((acc, [name, data]) => { acc[name] = data; return acc; }, {} as Record<string, { total: number; cantidad: number }>);

  return JSON.stringify({
    total_registros: filtered.length,
    total_compras: Math.round(totalCompras),
    por_proveedor: porProveedor,
    por_producto: porProductoTop,
    por_mes: porMes,
    detalle: filtered.slice(0, 30),
  });
}

async function execInventoryMovements(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { product_name, tipo } = args as { product_name?: string; tipo?: string };

  let movQuery = `select=id,fecha_movimiento,tipo_movimiento,cantidad,unidad,saldo_anterior,saldo_nuevo,valor_movimiento,observaciones,producto:productos(nombre,categoria)&order=fecha_movimiento.desc&limit=2000`;
  if (date_from) movQuery += `&fecha_movimiento=gte.${e(date_from)}`;
  if (date_to) movQuery += `&fecha_movimiento=lte.${e(date_to)}`;
  // tipo_movimiento is an enum; PostgREST `ilike` has no operator overload
  // for enum vs text, so filter client-side after fetch.

  const [movimientos, verificaciones] = await Promise.all([
    supabaseQuery('movimientos_inventario', movQuery),
    supabaseQuery('verificaciones_inventario',
      `select=id,fecha_inicio,fecha_fin,estado,usuario_verificador,observaciones_generales,verificaciones_detalle(producto:productos(nombre),contado,cantidad_teorica,cantidad_fisica,diferencia,porcentaje_diferencia,valor_diferencia,estado_diferencia)&order=fecha_inicio.desc&limit=10`),
  ]);

  let filteredMov = movimientos as Array<Record<string, unknown>>;
  if (tipo) {
    const t = tipo.toLowerCase();
    filteredMov = filteredMov.filter((r) => ((r.tipo_movimiento as string) || '').toLowerCase().includes(t));
  }
  if (product_name) {
    const pn = product_name.toLowerCase();
    filteredMov = filteredMov.filter((r) => ((r.producto as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(pn));
  }

  let entradasTotal = 0;
  let salidasTotal = 0;
  let ajustesTotal = 0;
  const porProducto: Record<string, { entradas: number; salidas: number; neto: number }> = {};

  for (const m of filteredMov) {
    const val = (m.valor_movimiento as number) || 0;
    const cantidad = (m.cantidad as number) || 0;
    const tipoMov = (m.tipo_movimiento as string) || '';
    const prodName = (m.producto as Record<string, unknown>)?.nombre as string || 'Sin producto';

    if (tipoMov.toLowerCase().includes('entrada')) {
      entradasTotal += val;
      if (!porProducto[prodName]) porProducto[prodName] = { entradas: 0, salidas: 0, neto: 0 };
      porProducto[prodName].entradas += cantidad;
      porProducto[prodName].neto += cantidad;
    } else if (tipoMov.toLowerCase().includes('salida')) {
      salidasTotal += val;
      if (!porProducto[prodName]) porProducto[prodName] = { entradas: 0, salidas: 0, neto: 0 };
      porProducto[prodName].salidas += cantidad;
      porProducto[prodName].neto -= cantidad;
    } else {
      ajustesTotal += val;
      if (!porProducto[prodName]) porProducto[prodName] = { entradas: 0, salidas: 0, neto: 0 };
      porProducto[prodName].neto += cantidad;
    }
  }

  // Extract discrepancias from verificaciones.
  // D-2 (docs/plan_verificacion_inventario.md): un renglon con `diferencia`
  // NULL es "no contado", no una discrepancia -- `null !== 0` es `true` en
  // JS, asi que el chequeo viejo contaba los 223 renglones sin contar de la
  // verificacion de prueba como si fueran faltantes reales. Solo cuenta como
  // discrepancia un renglon que SI se conto (`contado === true`) y cuya
  // diferencia real es distinta de cero.
  const discrepancias: unknown[] = [];
  const verifList = verificaciones as Array<Record<string, unknown>>;
  for (const v of verifList) {
    const detalles = (v.verificaciones_detalle as Array<Record<string, unknown>>) || [];
    for (const d of detalles) {
      if (d.contado === true && d.diferencia != null && Number(d.diferencia) !== 0) {
        discrepancias.push({ ...d, verificacion_id: v.id, fecha: v.fecha_inicio });
      }
    }
  }

  return JSON.stringify({
    movimientos: {
      total: filteredMov.length,
      entradas_total: Math.round(entradasTotal),
      salidas_total: Math.round(salidasTotal),
      ajustes_total: Math.round(ajustesTotal),
      por_producto: porProducto,
      detalle: filteredMov.slice(0, 30),
    },
    verificaciones: {
      total: verifList.length,
      ultima_verificacion: verifList[0] ? { fecha: verifList[0].fecha_inicio, estado: verifList[0].estado } : null,
      discrepancias,
    },
  });
}

async function execApplicationDetails(args: Record<string, unknown>): Promise<string> {
  const id = args.application_id as string;
  if (!id) return JSON.stringify({ error: 'application_id es requerido' });

  const [cierre, calculos, focos, appRows] = await Promise.all([
    supabaseQuery('aplicaciones_cierre', `select=*&aplicacion_id=eq.${e(id)}`),
    supabaseQuery('aplicaciones_calculos', `select=lote_nombre,area_hectareas,total_arboles,litros_mezcla,numero_canecas,kilos_totales,numero_bultos&aplicacion_id=eq.${e(id)}`),
    supabaseQuery('focos', `select=fecha_aplicacion,blanco_biologico,numero_focos,numero_bombas_30l,costo_insumos,jornales,costo_mano_obra,costo_total,observaciones,lote:lotes(nombre),sublote:sublotes(nombre),focos_productos(producto:productos(nombre),dosis_por_bomba,costo_producto)&aplicacion_id=eq.${e(id)}`),
    supabaseQuery('aplicaciones', `select=id,nombre_aplicacion,tipo_aplicacion,estado,fecha_inicio_planeada,fecha_cierre,tarea_id&id=eq.${e(id)}`),
  ]);

  // Per-lote cost breakdown via shared helper
  const appRow = (appRows as AplicacionRow[])[0];
  const costoPorLote = appRow ? await fetchPerLoteCostsForApplication(appRow) : [];
  costoPorLote.sort((a, b) => b.costo_total - a.costo_total);
  const costoSummary = summariseCostos(costoPorLote);

  // Cierre summary
  const cierreData = (cierre as Array<Record<string, unknown>>)[0] || null;

  // Calculos summary by lote
  const calculosList = calculos as Array<Record<string, unknown>>;
  let totalLitros = 0;
  let totalCanecas = 0;
  let totalArboles = 0;
  for (const c of calculosList) {
    totalLitros += (c.litros_mezcla as number) || 0;
    totalCanecas += (c.numero_canecas as number) || 0;
    totalArboles += (c.total_arboles as number) || 0;
  }

  // Focos summary
  const focosList = focos as Array<Record<string, unknown>>;
  let totalCostoFocos = 0;
  let totalFocos = 0;
  for (const f of focosList) {
    totalCostoFocos += (f.costo_total as number) || 0;
    totalFocos += (f.numero_focos as number) || 0;
  }

  return JSON.stringify({
    cierre: cierreData,
    calculos: {
      total_lotes: calculosList.length,
      total_arboles: totalArboles,
      total_litros_mezcla: totalLitros,
      total_canecas: totalCanecas,
      detalle: calculosList,
    },
    focos: {
      total_registros: focosList.length,
      total_focos: totalFocos,
      costo_total_focos: Math.round(totalCostoFocos),
      detalle: focosList,
    },
    costo_por_lote: costoPorLote,
    costo_resumen: costoSummary,
  });
}

// ----------------------------------------------------------------------------
// PER-LOTE COST ANALYSIS
//
// Mirrors the logic in src/utils/aplicacionesReales.ts (frontend equivalent).
// The pure aggregation lives in ./cost-aggregation.ts so it is unit-testable
// from Vitest without depending on Deno.
// ----------------------------------------------------------------------------

interface AplicacionRow {
  id: string;
  nombre_aplicacion: string;
  tipo_aplicacion: string;
  estado: string;
  fecha_inicio_planeada: string;
  fecha_fin_planeada: string | null;
  fecha_inicio_ejecucion: string | null;
  fecha_fin_ejecucion: string | null;
  fecha_cierre: string | null;
  tarea_id: string | null;
}

async function fetchAplicacionByIdOrName(applicationId?: string, applicationName?: string): Promise<AplicacionRow | null> {
  if (!applicationId && !applicationName) return null;
  const query = `select=id,nombre_aplicacion,tipo_aplicacion,estado,fecha_inicio_planeada,fecha_fin_planeada,fecha_inicio_ejecucion,fecha_fin_ejecucion,fecha_cierre,tarea_id&order=id.asc${applicationId ? `&id=eq.${e(applicationId)}` : ''}`;
  const all = await supabaseQueryAll('aplicaciones', query) as AplicacionRow[];
  const rows = applicationId ? all : all.filter(a => normalizarTextoAplicacion(a.nombre_aplicacion).includes(normalizarTextoAplicacion(applicationName)));
  if (rows.length > 1) throw new Error('Nombre ambiguo: usa application_id. Coincidencias: ' + rows.slice(0, 5).map(a => a.nombre_aplicacion).join('; '));
  return rows[0] ?? null;
}

async function fetchPerLoteCostsForApplication(app: AplicacionRow) {
  // Movimientos diarios for this application (with lote)
  const movimientos = (await supabaseQuery(
    'movimientos_diarios',
    `select=id,lote_id&aplicacion_id=eq.${e(app.id)}&limit=2000`,
  )) as Array<{ id: string; lote_id: string | null }>;

  // Product detail per movement
  const movIds = movimientos.map((m) => m.id).filter(Boolean);
  const movProductos = movIds.length
    ? ((await supabaseQuery(
        'movimientos_diarios_productos',
        `select=movimiento_diario_id,producto_id,producto_nombre,cantidad_utilizada,unidad&movimiento_diario_id=in.(${movIds.join(',')})&limit=2000`,
      )) as Array<{
        movimiento_diario_id: string;
        producto_id: string;
        producto_nombre: string;
        cantidad_utilizada: number | string;
        unidad: string;
      }>)
    : [];

  // Product unit prices
  const productoIds = [...new Set(movProductos.map((p) => p.producto_id).filter(Boolean))];
  const precios = new Map<string, number>();
  if (productoIds.length) {
    const rows = (await supabaseQuery(
      'productos',
      `select=id,precio_unitario&id=in.(${productoIds.join(',')})`,
    )) as Array<{ id: string; precio_unitario: number | string }>;
    for (const r of rows) precios.set(r.id, Number(r.precio_unitario) || 0);
  }

  // Labor records via tarea_id
  let registros: Array<{ lote_id: string | null; fraccion_jornal: number | string; costo_jornal: number | string }> = [];
  if (app.tarea_id) {
    registros = (await supabaseQuery(
      'registros_trabajo',
      `select=lote_id,fraccion_jornal,costo_jornal&tarea_id=eq.${e(app.tarea_id)}&limit=2000`,
    )) as typeof registros;
  }

  // Tree counts per lote — read the canonical lot-assignment table (aplicaciones_lotes).
  // aplicaciones_lotes_planificado is only populated when the planning Calculadora is used,
  // so ad-hoc apps (drench, focos, edáficas registradas direct) end up with zero rows there.
  const lotesAsignados = (await supabaseQuery(
    'aplicaciones_lotes',
    `select=lote_id,total_arboles,lote:lotes(id,nombre,total_arboles)&aplicacion_id=eq.${e(app.id)}&limit=200`,
  )) as Array<{ lote_id: string; total_arboles: number | string; lote: { id: string; nombre: string; total_arboles: number | string } | null }>;

  const lotesInfo = lotesAsignados
    .filter((row) => row.lote_id)
    .map((row) => ({
      id: row.lote_id,
      nombre: row.lote?.nombre ?? row.lote_id,
      total_arboles: Number(row.total_arboles) || Number(row.lote?.total_arboles) || 0,
    }));

  const insumosByLote = aggregateInsumosPorLote(movimientos, movProductos, precios);
  const jornalesByLote = aggregateJornalesPorLote(registros);

  // Fallback: any lote that shows up only in movimientos / registros (e.g. focos applied
  // to a lote not formally assigned) gets its name + tree count from the lotes master.
  const knownIds = new Set(lotesInfo.map((l) => l.id));
  const orphanIds = [...new Set([...insumosByLote.keys(), ...jornalesByLote.keys()])]
    .filter((id) => !knownIds.has(id));
  if (orphanIds.length) {
    const orphans = (await supabaseQuery(
      'lotes',
      `select=id,nombre,total_arboles&id=in.(${orphanIds.join(',')})`,
    )) as Array<{ id: string; nombre: string; total_arboles: number | string }>;
    for (const o of orphans) {
      lotesInfo.push({ id: o.id, nombre: o.nombre, total_arboles: Number(o.total_arboles) || 0 });
    }
  }

  return combineCostosPorLote(insumosByLote, jornalesByLote, lotesInfo);
}

async function execApplicationCostByLote(args: Record<string, unknown>): Promise<string> {
  const { application_id, application_name } = args as { application_id?: string; application_name?: string };
  if (!application_id && !application_name) {
    return JSON.stringify({ error: 'Debe pasar application_id o application_name' });
  }

  const app = await fetchAplicacionByIdOrName(application_id, application_name);
  if (!app) return JSON.stringify({ error: 'No se encontro la aplicacion', application_id, application_name });

  const rows = await fetchPerLoteCostsForApplication(app);
  rows.sort((a, b) => b.costo_total - a.costo_total);
  const summary = summariseCostos(rows);

  return JSON.stringify({
    aplicacion: {
      id: app.id,
      nombre: app.nombre_aplicacion,
      tipo: app.tipo_aplicacion,
      estado: app.estado,
      fecha_inicio: baseFechaAplicacion(args) === 'planned' ? app.fecha_inicio_planeada : app.fecha_inicio_ejecucion,
      fecha_inicio_planeada: app.fecha_inicio_planeada, fecha_inicio_ejecucion: app.fecha_inicio_ejecucion,
      fecha_cierre: app.fecha_cierre,
    },
    por_lote: rows,
    total: summary,
  });
}

async function execCostByLote(args: Record<string, unknown>): Promise<string> {
  const validated = rangoAplicaciones(args);
  const { date_from, date_to } = validated;
  if (!date_from || !date_to) {
    return JSON.stringify({ error: 'date_from y date_to son requeridos (YYYY-MM-DD)' });
  }

  const dateColumn = baseFechaAplicacion(args) === 'planned' ? 'fecha_inicio_planeada' : 'fecha_inicio_ejecucion';
  const apps = (await supabaseQuery(
    'aplicaciones',
    `select=id,nombre_aplicacion,tipo_aplicacion,estado,fecha_inicio_planeada,fecha_fin_planeada,fecha_inicio_ejecucion,fecha_fin_ejecucion,fecha_cierre,tarea_id&${dateColumn}=gte.${e(date_from)}&${dateColumn}=lte.${e(date_to)}&order=${dateColumn}.asc&limit=200`,
  )) as AplicacionRow[];

  const aggregated = new Map<
    string,
    { lote_id: string; lote_nombre: string; arboles_total: number; costo_insumos: number; costo_mano_obra: number; costo_total: number; jornales: number; aplicaciones_count: number }
  >();

  for (const app of apps) {
    const rows = await fetchPerLoteCostsForApplication(app);
    for (const r of rows) {
      let cur = aggregated.get(r.lote_id);
      if (!cur) {
        cur = {
          lote_id: r.lote_id,
          lote_nombre: r.lote_nombre,
          arboles_total: r.arboles_total,
          costo_insumos: 0,
          costo_mano_obra: 0,
          costo_total: 0,
          jornales: 0,
          aplicaciones_count: 0,
        };
        aggregated.set(r.lote_id, cur);
      }
      cur.costo_insumos += r.costo_insumos;
      cur.costo_mano_obra += r.costo_mano_obra;
      cur.costo_total += r.costo_total;
      cur.jornales += r.jornales;
      cur.aplicaciones_count += 1;
      if (cur.arboles_total === 0 && r.arboles_total > 0) cur.arboles_total = r.arboles_total;
    }
  }

  const result = [...aggregated.values()]
    .map((row) => ({
      ...row,
      costo_por_arbol: row.arboles_total > 0 ? Math.round(row.costo_total / row.arboles_total) : 0,
    }))
    .sort((a, b) => b.costo_total - a.costo_total);

  return JSON.stringify({
    rango: { desde: date_from, hasta: date_to },
    total_aplicaciones: apps.length,
    por_lote: result,
  });
}

// ----------------------------------------------------------------------------
// EXTERNAL KNOWLEDGE TOOLS
//
// Pure response-shaping lives in ./external-tools.ts (importable from Vitest).
// Network I/O and Deno.env reads stay here.
// ----------------------------------------------------------------------------

async function execWebSearchAgronomic(args: Record<string, unknown>): Promise<string> {
  const { query, max_results } = args as { query?: string; max_results?: number };
  if (!query || typeof query !== 'string' || !query.trim()) {
    return JSON.stringify({ error: 'query es requerido' });
  }
  const apiKey = Deno.env.get('TAVILY_API_KEY');
  if (!apiKey) {
    return JSON.stringify({ error: 'TAVILY_API_KEY no configurada en el edge function' });
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'advanced',
        include_answer: true,
        include_raw_content: false,
        max_results: typeof max_results === 'number' && max_results > 0 ? Math.min(max_results, 10) : 5,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return JSON.stringify({ error: `Tavily error ${res.status}`, detail: errText.slice(0, 200) });
    }
    const raw = await res.json();
    const parsed = parseTavilyResponse(raw);
    if (!parsed.sources.length) {
      return JSON.stringify({ ...parsed, _aviso: 'Tavily no devolvio fuentes; cita explicitamente que la respuesta no esta verificada.' });
    }
    return JSON.stringify(parsed);
  } finally {
    clearTimeout(timeoutId);
  }
}

async function execWeatherForecast(args: Record<string, unknown>): Promise<string> {
  const { days } = args as { days?: number };
  const requestedDays = Math.max(1, Math.min(Number(days) || 5, 7));

  const apiKey = Deno.env.get('OPENWEATHER_API_KEY');
  if (!apiKey) {
    return JSON.stringify({ error: 'OPENWEATHER_API_KEY no configurada en el edge function' });
  }

  // Farm coordinates — overridable via env. Defaults to Aguadas, Caldas (Escocia
  // Hass region). If FARM_LAT / FARM_LON are set in the edge function secrets
  // they take precedence so the forecast resolves to the actual lot.
  const lat = Number(Deno.env.get('FARM_LAT')) || 5.6094;
  const lon = Number(Deno.env.get('FARM_LON')) || -75.4582;

  const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&units=metric&lang=es&appid=${apiKey}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return JSON.stringify({ error: `OpenWeather error ${res.status}`, detail: errText.slice(0, 200) });
    }
    const raw = await res.json();
    const dias = parseOpenWeatherForecast(raw, requestedDays);
    return JSON.stringify({
      ubicacion: { lat, lon, ciudad: raw?.city?.name ?? 'Finca' },
      dias,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

// ----------------------------------------------------------------------------
// LONG-TERM MEMORY TOOLS
//
// "Save this for later" flow:
//   user says "guarda esto" → Esco calls propose_memory_save (no DB write)
//   → client (Telegram/web) renders inline confirmation buttons with the token
//   → on ✅ tap, client calls commit_memory_save with the token + final content
//   → row inserted into esco_memorias.
//
// At conversation start, handleChatMessage loads the user's active memorias
// and injects them into the system prompt via renderMemoriasBlock.
// ----------------------------------------------------------------------------

const memoryProposalCache = new Map<string, { content: string; reason?: string; createdAt: number }>();

async function execProposeMemorySave(args: Record<string, unknown>): Promise<string> {
  const { content, reason } = args as { content?: string; reason?: string };
  if (!content || typeof content !== 'string' || !content.trim()) {
    return JSON.stringify({ error: 'content es requerido' });
  }
  const proposal = makeMemoryProposal({ content, reason });
  memoryProposalCache.set(proposal.token, {
    content: proposal.content,
    reason: proposal.reason,
    createdAt: Date.now(),
  });
  // Best-effort GC: drop tokens older than 30 minutes
  for (const [t, v] of memoryProposalCache) {
    if (Date.now() - v.createdAt > 30 * 60 * 1000) memoryProposalCache.delete(t);
  }
  return JSON.stringify(proposal);
}

async function execCommitMemorySave(args: Record<string, unknown>, userId?: string): Promise<string> {
  const { token, final_content } = args as { token?: string; final_content?: string };
  if (!userId) return JSON.stringify({ error: 'No hay usuario autenticado' });
  if (!token) return JSON.stringify({ error: 'token es requerido' });

  const cached = memoryProposalCache.get(token);
  if (!cached) return JSON.stringify({ error: 'Token invalido o expirado' });

  const content = (final_content && final_content.trim()) || cached.content;
  const inserted = (await supabaseInsert('esco_memorias', {
    user_id: userId,
    content: content.slice(0, 1000),
    source_channel: 'telegram',
  })) as { id?: string; created_at?: string } | null;

  memoryProposalCache.delete(token);

  return JSON.stringify({
    saved: true,
    id: inserted?.id,
    saved_at: inserted?.created_at,
    content,
  });
}

async function execForgetMemory(args: Record<string, unknown>, userId?: string): Promise<string> {
  const { memory_id, match_text } = args as { memory_id?: string; match_text?: string };
  if (!userId) return JSON.stringify({ error: 'No hay usuario autenticado' });
  if (!memory_id && !match_text) {
    return JSON.stringify({ error: 'Pasa memory_id o match_text' });
  }

  // Find candidate rows
  let candidates: Array<{ id: string; content: string }> = [];
  if (memory_id) {
    candidates = (await supabaseQuery(
      'esco_memorias',
      `select=id,content&id=eq.${e(memory_id)}&user_id=eq.${e(userId)}&archived_at=is.null`,
    )) as Array<{ id: string; content: string }>;
  } else if (match_text) {
    candidates = (await supabaseQuery(
      'esco_memorias',
      `select=id,content&user_id=eq.${e(userId)}&archived_at=is.null&content=ilike.*${e(match_text)}*&limit=5`,
    )) as Array<{ id: string; content: string }>;
  }

  if (!candidates.length) {
    return JSON.stringify({ archived: 0, message: 'No se encontro ninguna memoria activa que coincida.' });
  }

  // Soft-delete: set archived_at = now() on each
  const { url, headers } = getAdminHeaders();
  const ids = candidates.map((c) => c.id).join(',');
  const res = await fetch(`${url}/rest/v1/esco_memorias?id=in.(${ids})`, {
    method: 'PATCH',
    headers: { ...headers, 'Prefer': 'return=minimal' },
    body: JSON.stringify({ archived_at: new Date().toISOString() }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return JSON.stringify({ error: `Error archivando memoria`, status: res.status, detail: errText.slice(0, 200) });
  }
  return JSON.stringify({ archived: candidates.length, items: candidates.map((c) => c.content.slice(0, 100)) });
}


async function execWeeklyOverview(args: Record<string, unknown>): Promise<string> {
  const now = new Date();
  const dayOfWeek = now.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const defaultFrom = new Date(now);
  defaultFrom.setDate(now.getDate() + mondayOffset);
  const defaultTo = new Date(defaultFrom);
  defaultTo.setDate(defaultFrom.getDate() + 6);

  const validatedWeek = rangoAplicaciones(args);
  const dateFrom = validatedWeek.date_from || defaultFrom.toISOString().split('T')[0];
  const dateTo = validatedWeek.date_to || defaultTo.toISOString().split('T')[0];

  const [labor, monitoring, applications, harvest] = await Promise.all([
    execLaborSummary({ date_from: dateFrom, date_to: dateTo }),
    execMonitoringData({ date_from: dateFrom, date_to: dateTo }),
    execApplicationSummary({ date_from: dateFrom, date_to: dateTo, date_basis: baseFechaAplicacion(args) }),
    execHarvestShipments({ date_from: dateFrom, date_to: dateTo }),
  ]);

  return JSON.stringify({
    semana: { desde: dateFrom, hasta: dateTo },
    labores: JSON.parse(labor),
    monitoreo: JSON.parse(monitoring),
    aplicaciones: JSON.parse(applications),
    cosechas_despachos: JSON.parse(harvest),
  });
}

// ============================================================================
// CLIMATE DATA
// ============================================================================

/**
 * Dia calendario en Bogota (UTC-5, sin horario de verano).
 *
 * El edge function corre en UTC: `new Date().toISOString().slice(0,10)` ya es
 * *manana* desde las 19:00 hora local, y con eso "dias sin lluvia" se corre un
 * dia. Es la misma trampa que el CLAUDE.md documenta para `obtenerFechaHoy()`
 * en el navegador, mirando desde el otro lado.
 */
function hoyBogota(): string {
  return new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
}

interface FilaResumenClima {
  fecha: string;
  temp_c_avg: number | null;
  temp_c_max: number | null;
  temp_c_min: number | null;
  humedad_pct_avg: number | null;
  viento_kmh_avg: number | null;
  rafaga_kmh_max: number | null;
  radiacion_wm2_avg: number | null;
  radiacion_wm2_max: number | null;
  uv_index_max: number | null;
  lluvia_total_mm: number | null;
  lluvia_confianza: string | null;
  horas_sol_duracion?: number | null;
}

/**
 * Puerta de confianza de la lluvia — espejo de `lluviaConfiableDeResumen()`
 * en `src/utils/calculosClima.ts`.
 *
 * El contador de lluvia de Ecowitt es acumulado y solo se reinicia a medianoche
 * si el sensor se porta bien; cuando no, la API sigue sirviendo el total del dia
 * anterior. La migracion 068 marca esos dias como `contador_congelado`. Un dia
 * marcado vale **null (sin dato)**, jamas 0: "no llovio" y "no sabemos" son
 * cosas distintas, y confundirlas es exactamente lo que producia el bug de
 * lluvia duplicada.
 *
 * La migracion 103 agrego `cobertura_parcial` por la misma puerta, y la 122 la
 * SACO: desde entonces ese dia trae un valor reconstruido desde una segunda
 * senal independiente (`lluvia_evento_mm`), asi que es una cota inferior real y
 * no un hueco. Solo la cota inferior de 0 mm sigue siendo "sin dato".
 *
 * Este espejo tiene que moverse cuando se mueve el original. Lo vigila
 * `src/__tests__/climaConfianzaParidadEsco.test.ts`.
 */
function esCotaInferior(fila: { lluvia_confianza?: string | null }): boolean {
  return fila.lluvia_confianza === 'cobertura_parcial';
}

function lluviaConfiable(fila: { lluvia_total_mm: number | null; lluvia_confianza?: string | null }): number | null {
  if (fila.lluvia_confianza === 'contador_congelado') return null;
  // MIGRACION 122: `cobertura_parcial` ya NO es "sin dato". El rollup reconstruye
  // la lluvia desde `lluvia_evento_mm` -- una senal independiente del contador
  // diario -- y guarda lo que se midio en las horas capturadas. Eso es una COTA
  // INFERIOR real: "llovio al menos esto", no "esto fue todo".
  //
  // La unica cota inferior que no informa nada es la de 0 mm: "no llovio durante
  // las horas que miramos" no es "no llovio". Esa sigue valiendo null.
  if (esCotaInferior(fila) && fila.lluvia_total_mm === 0) return null;
  return fila.lluvia_total_mm;
}

/**
 * Lluvia del dia de hoy a partir de las lecturas crudas.
 *
 * `clima_resumen_diario` lo produce un cron a las 00:15 Bogota, asi que el dia
 * en curso todavia no existe ahi. Se toma la lectura mas fresca de hoy y solo
 * se cree si su propio `lluvia_diaria_actualizada_en` cae hoy — misma regla que
 * aplica el rollup de la 068.
 */
function lluviaDeHoy(lecturas: Array<Record<string, unknown>>, hoy: string): number | null {
  for (const r of lecturas) {
    const dia = String(r.timestamp).slice(0, 10);
    if (dia !== hoy) continue;
    if (r.lluvia_diaria_mm == null) continue;
    const marca = r.lluvia_diaria_actualizada_en;
    if (marca != null && String(marca).slice(0, 10) !== hoy) return null; // contador congelado
    return r.lluvia_diaria_mm as number;
  }
  return null;
}

/**
 * Datos climaticos.
 *
 * **La historia vive en `clima_resumen_diario`, no en `clima_lecturas`.**
 * `clima_lecturas` es una ventana rodante de 24 h que un cron poda a diario
 * (migracion 036): hoy tiene ~490 filas, dos dias. `clima_resumen_diario` tiene
 * una fila por dia desde 2020-07-01. Esta funcion leia solo `clima_lecturas`,
 * asi que TODA pregunta historica devolvia "no hay datos" — y el modelo, al no
 * encontrar nada, se ponia a buscar rango por rango hasta agotar las rondas del
 * loop, o peor, rellenaba el hueco con cifras inventadas (reportado 2026-08-16:
 * dijo "47 dias sin lluvia" cuando habian pasado 4).
 *
 * Reparto de fuentes:
 *  - `clima_resumen_diario` → la serie diaria de todo el rango pedido.
 *  - `clima_lecturas`       → condiciones actuales y el dia en curso, que el
 *                             rollup todavia no produjo.
 */
async function execClimateData(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { metric } = args as { metric?: string };

  const hoy = hoyBogota();
  const from = validated.date_from || sumarDias(hoy, -7);
  const to = validated.date_to || hoy;

  const COLS_RESUMEN = 'fecha,temp_c_avg,temp_c_max,temp_c_min,humedad_pct_avg,viento_kmh_avg,rafaga_kmh_max,radiacion_wm2_avg,radiacion_wm2_max,uv_index_max,lluvia_total_mm,lluvia_confianza,horas_sol_duracion';
  const COLS_RESUMEN_SIN_DURACION = 'fecha,temp_c_avg,temp_c_max,temp_c_min,humedad_pct_avg,viento_kmh_avg,rafaga_kmh_max,radiacion_wm2_avg,radiacion_wm2_max,uv_index_max,lluvia_total_mm,lluvia_confianza';

  const rangoIncluyeHoy = to >= hoy;

  const queryResumen = async (cols: string) =>
    supabaseQuery('clima_resumen_diario',
      `select=${cols}&fecha=gte.${e(from)}&fecha=lte.${e(to)}&order=fecha.asc&limit=3000`,
    ) as Promise<FilaResumenClima[]>;

  let resumenRaw: FilaResumenClima[];
  try {
    resumenRaw = await queryResumen(COLS_RESUMEN);
  } catch (err) {
    if (!/horas_sol_duracion/i.test(String(err))) throw err;
    resumenRaw = await queryResumen(COLS_RESUMEN_SIN_DURACION);
  }

  const [lecturasRaw, ultimaLluviaRaw] = await Promise.all([
    rangoIncluyeHoy
      ? supabaseQuery('clima_lecturas',
          'select=timestamp,temp_c,humedad_pct,viento_kmh,rafaga_kmh,viento_dir,lluvia_diaria_mm,lluvia_diaria_actualizada_en,radiacion_wm2,uv_index&order=timestamp.desc&limit=600',
        ) as Promise<Array<Record<string, unknown>>>
      : Promise.resolve([]),
    // Ultima lluvia confiable: consulta propia, DELIBERADAMENTE independiente del
    // rango pedido. "Hace cuanto no llueve" no puede depender de que el modelo
    // acierte la ventana — esa adivinanza es la que rompia el loop.
    supabaseQuery('clima_resumen_diario',
      // `in.(...)` y no `eq.ok`: la 122 agrego `reconstruido` (un valor de plena
      // confianza, reconstruido desde la senal de evento) y devolvio el valor a
      // `cobertura_parcial`. Con `eq.ok` la ultima lluvia se saltaba esos dias y
      // Esco reportaba una racha seca mas larga que la real -- el mismo error del
      // incidente del 2026-08-16. El `lluvia_total_mm=gt.0` ya descarta la cota
      // inferior de 0 mm, que es la unica que no afirma nada.
      'select=fecha,lluvia_total_mm,lluvia_confianza&lluvia_total_mm=gt.0&lluvia_confianza=in.(ok,reconstruido,cobertura_parcial)&order=fecha.desc&limit=1',
    ) as Promise<Array<{ fecha: string; lluvia_total_mm: number }>>,
  ]);

  const resumen = resumenRaw ?? [];
  const lecturas = lecturasRaw ?? [];

  // ---- Serie diaria: resumen historico + el dia en curso desde las lecturas ----
  interface DiaClima {
    fecha: string;
    temp_avg: number | null; temp_max: number | null; temp_min: number | null;
    humedad_avg: number | null; viento_avg: number | null;
    lluvia_mm: number | null; lluvia_sin_dato: boolean;
    radiacion_avg: number | null; radiacion_max: number | null;
    energia_kwh_m2: number | null;
    tiempo_sol_horas: number | null;
    cobertura_parcial: boolean;
  }

  const nums = (arr: Array<number | null | undefined>) =>
    arr.filter((v): v is number => typeof v === 'number');
  const avg = (arr: number[]) => (arr.length ? Math.round((arr.reduce((s, v) => s + v, 0) / arr.length) * 10) / 10 : null);
  const max = (arr: number[]) => (arr.length ? arr.reduce((a, b) => (a > b ? a : b)) : null);
  const min = (arr: number[]) => (arr.length ? arr.reduce((a, b) => (a < b ? a : b)) : null);
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const energiaDeAvg = (wm2: number | null): number | null =>
    wm2 == null ? null : r1((wm2 * 24) / 1000);
  const tiempoSolDeLecturas = (rows: Array<Record<string, unknown>>): number | null => {
    const vals = rows.map((r) => r.radiacion_wm2 as number | null).filter((v): v is number => v != null);
    if (vals.length === 0) return null;
    const n = vals.filter((v) => v >= 120).length;
    return r1((n * 5) / 60);
  };

  const serie: DiaClima[] = resumen.map((r) => ({
    fecha: r.fecha,
    temp_avg: r.temp_c_avg, temp_max: r.temp_c_max, temp_min: r.temp_c_min,
    humedad_avg: r.humedad_pct_avg, viento_avg: r.viento_kmh_avg,
    lluvia_mm: lluviaConfiable(r),
    lluvia_sin_dato: lluviaConfiable(r) === null,
    radiacion_avg: r.radiacion_wm2_avg, radiacion_max: r.radiacion_wm2_max,
    energia_kwh_m2: energiaDeAvg(r.radiacion_wm2_avg),
    tiempo_sol_horas: r.horas_sol_duracion != null ? r1(Number(r.horas_sol_duracion)) : null,
    cobertura_parcial: r.lluvia_confianza === 'cobertura_parcial',
  }));

  const hoyYaEnResumen = serie.some((d) => d.fecha === hoy);
  const lecturasHoy = lecturas.filter((r) => String(r.timestamp).slice(0, 10) === hoy);
  if (rangoIncluyeHoy && !hoyYaEnResumen && lecturasHoy.length > 0) {
    const col = (f: string) => nums(lecturasHoy.map((r) => r[f] as number | null));
    const radiacionAvgHoy = avg(col('radiacion_wm2'));
    serie.push({
      fecha: hoy,
      temp_avg: avg(col('temp_c')), temp_max: max(col('temp_c')), temp_min: min(col('temp_c')),
      humedad_avg: avg(col('humedad_pct')), viento_avg: avg(col('viento_kmh')),
      lluvia_mm: lluviaDeHoy(lecturas, hoy), lluvia_sin_dato: false,
      radiacion_avg: radiacionAvgHoy, radiacion_max: max(col('radiacion_wm2')),
      energia_kwh_m2: energiaDeAvg(radiacionAvgHoy),
      tiempo_sol_horas: tiempoSolDeLecturas(lecturasHoy),
      cobertura_parcial: false,
    });
  }

  if (serie.length === 0) {
    return JSON.stringify({
      message: 'No hay datos climaticos para el periodo seleccionado',
      periodo: { desde: from, hasta: to },
      cobertura_disponible: 'La estacion tiene resumenes diarios desde 2020-07-01. Si el rango es posterior a esa fecha y aun asi sale vacio, no se registro nada ese periodo.',
    });
  }

  // ---- Hace cuanto no llueve ----
  const lluviaHoy = rangoIncluyeHoy ? lluviaDeHoy(lecturas, hoy) : null;
  const ultimaDeResumen = ultimaLluviaRaw?.[0] ?? null;
  const ultimaLluviaFecha = lluviaHoy != null && lluviaHoy > 0 ? hoy : ultimaDeResumen?.fecha ?? null;
  const ultimaLluviaMm = lluviaHoy != null && lluviaHoy > 0 ? lluviaHoy : ultimaDeResumen?.lluvia_total_mm ?? null;

  // Dias sin dato de lluvia entre la ultima lluvia y hoy: en esos no se sabe si
  // llovio, asi que el conteo es un maximo, no una certeza. Cubre el contador
  // congelado (068) y el dia capturado incompleto (103) -- omitir el segundo
  // haria que Esco afirmara "N dias sin llover" incluyendo dias que nadie vio.
  let diasSinDatoDesdeEntonces = 0;
  if (ultimaLluviaFecha) {
    // Se traen las dos etiquetas sospechosas y se filtran con la MISMA regla que
    // el resto del modulo: un dia `cobertura_parcial` con lluvia medida NO es un
    // dia sin dato (migracion 122), solo lo es el de 0 mm.
    const desdeRaw = await supabaseQuery('clima_resumen_diario',
      `select=fecha,lluvia_total_mm,lluvia_confianza&lluvia_confianza=in.(contador_congelado,cobertura_parcial)&fecha=gt.${e(ultimaLluviaFecha)}&order=fecha.asc,station_id.asc&limit=3000`,
    ) as Array<{ fecha: string; lluvia_total_mm: number | null; lluvia_confianza: string | null }>;
    diasSinDatoDesdeEntonces = (desdeRaw ?? []).filter((d) => lluviaConfiable(d) === null).length;
  }

  const lluvia = {
    ultima_lluvia_fecha: ultimaLluviaFecha,
    ultima_lluvia_mm: ultimaLluviaMm,
    dias_sin_lluvia: ultimaLluviaFecha ? diasEntre(ultimaLluviaFecha, hoy) : null,
    dias_sin_dato_en_ese_lapso: diasSinDatoDesdeEntonces,
    nota: diasSinDatoDesdeEntonces > 0
      ? `Hay ${diasSinDatoDesdeEntonces} dia(s) sin dato de lluvia utilizable desde la ultima lluvia registrada (contador del pluviometro congelado, o el dia capturado incompleto sin lluvia medida): en esos dias NO se sabe si llovio, asi que "dias sin lluvia" es un maximo. Reportalo como tal, nunca como certeza.`
      : 'Sin huecos de datos desde la ultima lluvia registrada.',
  };

  // ---- Agregados del periodo ----
  const lluviaDelRango = serie.map((d) => d.lluvia_mm).filter((v): v is number => v !== null);
  const diasSinDatoEnRango = serie.filter((d) => d.lluvia_sin_dato).length;

  const resumen_periodo = {
    dias_con_dato: serie.length,
    temperatura: {
      promedio: avg(nums(serie.map((d) => d.temp_avg))),
      maxima: max(nums(serie.map((d) => d.temp_max))),
      minima: min(nums(serie.map((d) => d.temp_min))),
    },
    humedad: { promedio: avg(nums(serie.map((d) => d.humedad_avg))) },
    viento: {
      promedio: avg(nums(serie.map((d) => d.viento_avg))),
      rafaga_max: max(nums(resumen.map((r) => r.rafaga_kmh_max))),
    },
    lluvia_total_mm: lluviaDelRango.length ? r1(lluviaDelRango.reduce((s, v) => s + v, 0)) : null,
    lluvia_dias_sin_dato: diasSinDatoEnRango,
    radiacion: {
      promedio: avg(nums(serie.map((d) => d.radiacion_avg))),
      maxima: max(nums(serie.map((d) => d.radiacion_max))),
    },
    energia_solar: {
      kwh_m2_dia: avg(nums(serie.map((d) => d.energia_kwh_m2))),
      nota: 'ENERGIA = (radiacion promedio × 24) / 1000 kWh/m2/dia. NO son horas de reloj con sol. Un dia soleado en Aguadas suele dar ~3 kWh/m2 con picos de 1000-1200 W/m2.',
    },
    tiempo_sol: {
      horas_dia: avg(nums(serie.map((d) => d.tiempo_sol_horas))),
      umbral_wm2: 120,
      nota: 'Horas con radiacion >= 120 W/m2 (umbral WMO). Es lo que el campo percibe como sol.',
    },
    dias_cobertura_parcial: serie.filter((d) => d.cobertura_parcial).length,
    uv: { maximo: max(nums(resumen.map((r) => r.uv_index_max))) },
  };

  // Un rango largo en grano diario ahoga al modelo (6 anios = ~2.200 filas):
  // por encima de 120 dias se entrega agregado por mes.
  const DIAS_MAX_DETALLE_DIARIO = 120;
  let detalle: Array<Record<string, unknown>>;
  let grano: 'diario' | 'mensual';

  if (serie.length > DIAS_MAX_DETALLE_DIARIO) {
    grano = 'mensual';
    const porMes = new Map<string, DiaClima[]>();
    for (const d of serie) {
      const mes = d.fecha.slice(0, 7);
      if (!porMes.has(mes)) porMes.set(mes, []);
      porMes.get(mes)!.push(d);
    }
    detalle = Array.from(porMes.entries()).map(([mes, dias]) => {
      const ll = dias.map((d) => d.lluvia_mm).filter((v): v is number => v !== null);
      return {
        mes,
        dias_con_dato: dias.length,
        temp_avg: avg(nums(dias.map((d) => d.temp_avg))),
        temp_max: max(nums(dias.map((d) => d.temp_max))),
        temp_min: min(nums(dias.map((d) => d.temp_min))),
        humedad_avg: avg(nums(dias.map((d) => d.humedad_avg))),
        lluvia_mm: ll.length ? r1(ll.reduce((s, v) => s + v, 0)) : null,
        lluvia_dias_sin_dato: dias.filter((d) => d.lluvia_sin_dato).length,
        radiacion_avg: avg(nums(dias.map((d) => d.radiacion_avg))),
        energia_kwh_m2: avg(nums(dias.map((d) => d.energia_kwh_m2))),
        tiempo_sol_horas: avg(nums(dias.map((d) => d.tiempo_sol_horas))),
        dias_cobertura_parcial: dias.filter((d) => d.cobertura_parcial).length,
      };
    });
  } else {
    grano = 'diario';
    detalle = serie.map((d) => ({
      fecha: d.fecha,
      temp_avg: d.temp_avg, temp_max: d.temp_max, temp_min: d.temp_min,
      humedad_avg: d.humedad_avg, viento_avg: d.viento_avg,
      lluvia_mm: d.lluvia_mm, lluvia_sin_dato: d.lluvia_sin_dato || undefined,
      radiacion_avg: d.radiacion_avg, radiacion_max: d.radiacion_max,
      energia_kwh_m2: d.energia_kwh_m2, tiempo_sol_horas: d.tiempo_sol_horas,
      cobertura_parcial: d.cobertura_parcial || undefined,
    }));
  }

  const ultima = lecturas[0];
  const condiciones_actuales = rangoIncluyeHoy && ultima
    ? {
        timestamp: ultima.timestamp,
        temperatura_c: ultima.temp_c,
        humedad_pct: ultima.humedad_pct,
        viento_kmh: ultima.viento_kmh,
        rafaga_kmh: ultima.rafaga_kmh,
        direccion_viento: ultima.viento_dir,
        radiacion_wm2: ultima.radiacion_wm2,
        uv_index: ultima.uv_index,
      }
    : undefined;

  const base: Record<string, unknown> = {
    periodo: { desde: from, hasta: to, grano_detalle: grano },
    fuente: 'clima_resumen_diario (historico, una fila por dia desde 2020-07-01) + clima_lecturas (ventana de 24 h, solo condiciones actuales y el dia en curso)',
    ...(condiciones_actuales ? { condiciones_actuales } : {}),
    lluvia,
    resumen_periodo,
  };

  // ---- Filtros por metrica ----
  if (metric) {
    const m = metric.toLowerCase();
    if (m.includes('lluv') || m.includes('precip')) {
      return JSON.stringify({
        periodo: base.periodo,
        fuente: base.fuente,
        lluvia,
        lluvia_total_mm: resumen_periodo.lluvia_total_mm,
        lluvia_dias_sin_dato: diasSinDatoEnRango,
        detalle: detalle.map((d) => ({
          fecha: d.fecha ?? d.mes,
          lluvia_mm: d.lluvia_mm,
          ...(d.lluvia_sin_dato || d.lluvia_dias_sin_dato ? { sin_dato: d.lluvia_sin_dato ?? d.lluvia_dias_sin_dato } : {}),
        })),
      });
    }
    if (m.includes('temp')) {
      return JSON.stringify({ periodo: base.periodo, condiciones_actuales, resumen: resumen_periodo.temperatura,
        detalle: detalle.map((d) => ({ fecha: d.fecha ?? d.mes, promedio: d.temp_avg, max: d.temp_max, min: d.temp_min })) });
    }
    if (m.includes('hum')) {
      return JSON.stringify({ periodo: base.periodo, condiciones_actuales, resumen: resumen_periodo.humedad,
        detalle: detalle.map((d) => ({ fecha: d.fecha ?? d.mes, humedad_avg: d.humedad_avg })) });
    }
    if (m.includes('vient')) {
      return JSON.stringify({ periodo: base.periodo, condiciones_actuales, resumen: resumen_periodo.viento });
    }
    if (m.includes('radi') || m.includes('solar')) {
      return JSON.stringify({
        periodo: base.periodo,
        condiciones_actuales,
        radiacion_wm2: resumen_periodo.radiacion,
        energia_solar: resumen_periodo.energia_solar,
        tiempo_sol: resumen_periodo.tiempo_sol,
        dias_cobertura_parcial: resumen_periodo.dias_cobertura_parcial,
        nota: 'La ENERGIA solar (kWh/m2/dia) es la serie que antes se llamaba "horas-sol". NO son horas de reloj. El TIEMPO DE SOL (h) son las horas con radiacion >= 120 W/m2. Un dia con ~3 kWh/m2 puede tener 10+ h de sol visible. Dias cobertura_parcial son cota inferior. Usa get_radiation_context para el analisis agronomico Hass.',
        detalle: detalle.map((d) => ({
          fecha: d.fecha ?? d.mes,
          energia_kwh_m2: d.energia_kwh_m2,
          tiempo_sol_horas: d.tiempo_sol_horas,
          radiacion_avg: d.radiacion_avg,
          cobertura_parcial: d.cobertura_parcial ?? d.dias_cobertura_parcial,
        })),
      });
    }
    if (m.includes('uv')) {
      return JSON.stringify({ periodo: base.periodo, condiciones_actuales, resumen: resumen_periodo.uv });
    }
  }

  base.detalle = detalle;
  return JSON.stringify(base);
}

// ============================================================================
// RADIATION CONTEXT (sun-hours agronomic analysis)
// ============================================================================

type FilaRadiacionEsco = {
  radiacion_wm2_avg: number | null;
  horas_sol_duracion?: number | null;
  lluvia_confianza?: string | null;
};

function mapFilasRadiacion(raw: unknown): FilaRadiacionEsco[] {
  return ((raw || []) as Array<Record<string, unknown>>).map((r) => ({
    radiacion_wm2_avg: r.radiacion_wm2_avg != null ? Number(r.radiacion_wm2_avg) : null,
    horas_sol_duracion: r.horas_sol_duracion != null ? Number(r.horas_sol_duracion) : null,
    lluvia_confianza: (r.lluvia_confianza as string | null) ?? null,
  }));
}

async function queryFilasRadiacion(fechaGte: string, fechaOp: 'lte' | 'lt', fechaTo: string): Promise<FilaRadiacionEsco[]> {
  const filter = `fecha=gte.${e(fechaGte)}&fecha=${fechaOp}.${e(fechaTo)}&order=fecha.asc`;
  try {
    return mapFilasRadiacion(await supabaseQuery('clima_resumen_diario',
      `select=radiacion_wm2_avg,horas_sol_duracion,lluvia_confianza&${filter}`));
  } catch (err) {
    if (!/horas_sol_duracion/i.test(String(err))) throw err;
    return mapFilasRadiacion(await supabaseQuery('clima_resumen_diario',
      `select=radiacion_wm2_avg,lluvia_confianza&${filter}`));
  }
}

async function execRadiationContext(args: Record<string, unknown>): Promise<string> {
  const period = (args.period as string) || '7d';
  const now = new Date();
  let currentDays: number;
  let periodLabel: string;

  if (period === 'today') {
    currentDays = 1;
    periodLabel = 'Hoy';
  } else if (period === '7d') {
    currentDays = 7;
    periodLabel = 'Últimos 7 días';
  } else if (period === '30d') {
    currentDays = 30;
    periodLabel = 'Últimos 30 días';
  } else if (period === '90d') {
    currentDays = 90;
    periodLabel = 'Últimos 90 días';
  } else {
    const jan1 = `${now.getFullYear()}-01-01`;
    const prevJan1 = `${now.getFullYear() - 1}-01-01`;
    const todayStr = now.toISOString().slice(0, 10);
    const prevSameDay = `${now.getFullYear() - 1}-${todayStr.slice(5)}`;

    const [currentRows, priorRows] = await Promise.all([
      queryFilasRadiacion(jan1, 'lte', todayStr),
      queryFilasRadiacion(prevJan1, 'lte', prevSameDay),
    ]);
    return JSON.stringify(buildRadiationContext(currentRows, priorRows, 'Año a la fecha'));
  }

  const cutoff = new Date(now.getTime() - currentDays * 24 * 60 * 60 * 1000);
  const priorCutoff = new Date(cutoff.getTime() - currentDays * 24 * 60 * 60 * 1000);
  const todayStr = now.toISOString().slice(0, 10);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  const priorStr = priorCutoff.toISOString().slice(0, 10);

  const [currentRows, priorRows] = await Promise.all([
    queryFilasRadiacion(cutoffStr, 'lte', todayStr),
    queryFilasRadiacion(priorStr, 'lt', cutoffStr),
  ]);

  return JSON.stringify(buildRadiationContext(currentRows, priorRows, periodLabel));
}

// ============================================================================
// CONDUCTIVITY DATA
// ============================================================================

async function execConductivityData(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { lote_name } = args as { lote_name?: string };

  // NOTE: la columna real de fecha es `fecha_monitoreo` (no `fecha_lectura`).
  // `valor_ce` ya es el promedio del lote en esa fecha; `ph` suele ser null; `lecturas` es el detalle por árbol.
  let query = `select=id,fecha_monitoreo,valor_ce,ph,num_arboles,observaciones,lote:lotes(nombre)&order=fecha_monitoreo.desc&limit=2000`;
  if (date_from) query += `&fecha_monitoreo=gte.${e(date_from)}`;
  if (date_to) query += `&fecha_monitoreo=lte.${e(date_to)}`;

  const data = await supabaseQuery('mon_conductividad', query);

  let filtered = data as Array<Record<string, unknown>>;
  if (lote_name) {
    const ln = lote_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.lote as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(ln));
  }

  // Summary by lote (CE + pH)
  const byLote: Record<string, { sum: number; count: number; min: number; max: number; phSum: number; phCount: number }> = {};
  // Monthly trend (global) — útil para relacionar la evolución de la CE con las fertilizaciones en el tiempo
  const byMonth: Record<string, { sum: number; count: number }> = {};
  // Monthly trend per lote
  const byLoteMonth: Record<string, Record<string, { sum: number; count: number }>> = {};

  for (const r of filtered) {
    const ce = Number(r.valor_ce) || 0;
    const ph = r.ph != null ? Number(r.ph) : null;
    const loteName = (r.lote as Record<string, unknown>)?.nombre as string || 'Sin lote';

    if (!byLote[loteName]) byLote[loteName] = { sum: 0, count: 0, min: Infinity, max: -Infinity, phSum: 0, phCount: 0 };
    byLote[loteName].sum += ce;
    byLote[loteName].count++;
    byLote[loteName].min = Math.min(byLote[loteName].min, ce);
    byLote[loteName].max = Math.max(byLote[loteName].max, ce);
    if (ph != null) { byLote[loteName].phSum += ph; byLote[loteName].phCount++; }

    const fecha = (r.fecha_monitoreo as string) || '';
    const mes = fecha.slice(0, 7);
    if (mes) {
      if (!byMonth[mes]) byMonth[mes] = { sum: 0, count: 0 };
      byMonth[mes].sum += ce;
      byMonth[mes].count++;

      if (!byLoteMonth[loteName]) byLoteMonth[loteName] = {};
      if (!byLoteMonth[loteName][mes]) byLoteMonth[loteName][mes] = { sum: 0, count: 0 };
      byLoteMonth[loteName][mes].sum += ce;
      byLoteMonth[loteName][mes].count++;
    }
  }

  const getSemaforo = (ce: number) => ce < 0.5 ? 'verde' : ce <= 1.5 ? 'amarillo' : 'rojo';

  const resumenPorLote: Record<string, unknown> = {};
  for (const [lote, d] of Object.entries(byLote)) {
    const promedio = Math.round(d.sum / d.count * 100) / 100;
    // Serie mensual por lote (ascendente) para ver la tendencia tras cada fertilización
    const serie: Record<string, number> = {};
    const meses = Object.keys(byLoteMonth[lote] || {}).sort();
    for (const m of meses) serie[m] = Math.round(byLoteMonth[lote][m].sum / byLoteMonth[lote][m].count * 100) / 100;
    resumenPorLote[lote] = {
      promedio_ce: promedio,
      min_ce: Math.round(d.min * 100) / 100,
      max_ce: Math.round(d.max * 100) / 100,
      promedio_ph: d.phCount ? Math.round(d.phSum / d.phCount * 100) / 100 : null,
      registros: d.count,
      estado: getSemaforo(promedio),
      tendencia_mensual_ce: serie,
    };
  }

  const resumenPorMes: Record<string, unknown> = {};
  for (const mes of Object.keys(byMonth).sort()) {
    const d = byMonth[mes];
    resumenPorMes[mes] = {
      promedio_ce: Math.round(d.sum / d.count * 100) / 100,
      registros: d.count,
    };
  }

  return JSON.stringify({
    total_registros: filtered.length,
    unidad: 'dS/m',
    resumen_por_lote: resumenPorLote,
    resumen_por_mes: resumenPorMes,
    umbrales: { verde: '<0.5 dS/m', amarillo: '0.5-1.5 dS/m', rojo: '>1.5 dS/m' },
    nota: 'valor_ce es el promedio del lote en cada fecha de monitoreo. Para relacionar con fertilizaciones, cruza tendencia_mensual_ce / resumen_por_mes con get_application_summary type=Fertilizacion en el mismo rango.',
    detalle: filtered.slice(0, 10),
  });
}

// ============================================================================
// TAREAS (LABORES / KANBAN)
// ============================================================================

async function execTareas(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { estado, lote_name, categoria } = args as { estado?: string; lote_name?: string; categoria?: string };

  let query = `select=id,codigo_tarea,nombre,descripcion,estado,prioridad,fecha_estimada_inicio,fecha_estimada_fin,fecha_inicio_real,fecha_fin_real,jornales_estimados,observaciones,lote:lotes(nombre),responsable:empleados(nombre),tipo:tipos_tareas(nombre,categoria)&order=fecha_estimada_inicio.desc&limit=2000`;
  if (estado) query += `&estado=eq.${e(estado)}`;
  if (date_from) query += `&fecha_estimada_inicio=gte.${e(date_from)}`;
  if (date_to) query += `&fecha_estimada_inicio=lte.${e(date_to)}`;

  const data = await supabaseQuery('tareas', query);

  let filtered = data as Array<Record<string, unknown>>;
  if (lote_name) {
    const ln = lote_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.lote as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(ln));
  }
  if (categoria) {
    const cn = categoria.toLowerCase();
    filtered = filtered.filter((r) => ((r.tipo as Record<string, unknown>)?.categoria as string || '').toLowerCase().includes(cn));
  }

  const porEstado: Record<string, { count: number; jornales_estimados: number }> = {};
  const porCategoria: Record<string, number> = {};
  for (const r of filtered) {
    const est = (r.estado as string) || 'Sin estado';
    if (!porEstado[est]) porEstado[est] = { count: 0, jornales_estimados: 0 };
    porEstado[est].count++;
    porEstado[est].jornales_estimados += Number(r.jornales_estimados) || 0;

    const cat = (r.tipo as Record<string, unknown>)?.categoria as string || 'Sin categoría';
    porCategoria[cat] = (porCategoria[cat] || 0) + 1;
  }
  for (const k of Object.keys(porEstado)) {
    porEstado[k].jornales_estimados = Math.round(porEstado[k].jornales_estimados * 100) / 100;
  }

  return JSON.stringify({
    total_registros: filtered.length,
    estados_posibles: ['Banco', 'Programada', 'En Proceso', 'Completada', 'Cancelada'],
    resumen_por_estado: porEstado,
    resumen_por_categoria: porCategoria,
    tareas: filtered.slice(0, 40).map((r) => ({
      codigo: r.codigo_tarea,
      nombre: r.nombre,
      estado: r.estado,
      prioridad: r.prioridad,
      categoria: (r.tipo as Record<string, unknown>)?.categoria ?? null,
      tipo: (r.tipo as Record<string, unknown>)?.nombre ?? null,
      lote: (r.lote as Record<string, unknown>)?.nombre ?? null,
      responsable: (r.responsable as Record<string, unknown>)?.nombre ?? null,
      jornales_estimados: r.jornales_estimados,
      fecha_estimada_inicio: r.fecha_estimada_inicio,
      fecha_estimada_fin: r.fecha_estimada_fin,
      fecha_inicio_real: r.fecha_inicio_real,
      fecha_fin_real: r.fecha_fin_real,
    })),
  });
}

// ============================================================================
// WEEKLY REPORTS (ARCHIVO REPORTES SEMANALES)
// ============================================================================

async function execWeeklyReports(args: Record<string, unknown>): Promise<string> {
  const { anio, numero_semana, limit } = args as { anio?: number; numero_semana?: number; limit?: number };
  const lim = typeof limit === 'number' && limit > 0 ? Math.min(limit, 52) : 12;

  let query = `select=id,numero_semana,ano,fecha_inicio,fecha_fin,generado_automaticamente,url_storage,created_at&order=ano.desc,numero_semana.desc&limit=${lim}`;
  if (typeof anio === 'number') query += `&ano=eq.${anio}`;
  if (typeof numero_semana === 'number') query += `&numero_semana=eq.${numero_semana}`;

  const data = await supabaseQuery('reportes_semanales', query) as Array<Record<string, unknown>>;

  return JSON.stringify({
    total_registros: data.length,
    reportes: data.map((r) => ({
      ano: r.ano,
      numero_semana: r.numero_semana,
      periodo: `${r.fecha_inicio} a ${r.fecha_fin}`,
      generado_automaticamente: r.generado_automaticamente,
      tiene_pdf: !!r.url_storage,
      url_pdf: r.url_storage ?? null,
      generado_el: r.created_at,
    })),
  });
}

// ============================================================================
// BEEHIVE DATA
// ============================================================================

async function execBeehiveData(args: Record<string, unknown>): Promise<string> {
  const validated = validateDates(args);
  const { date_from, date_to } = validated;
  const { apiario_name, include_config } = args as { apiario_name?: string; include_config?: boolean };

  // Query apiarios config
  let apiariosConfig: unknown[] = [];
  if (include_config !== false) {
    apiariosConfig = await supabaseQuery('apiarios', `select=id,nombre,ubicacion,total_colmenas,activo&order=nombre.asc`);
  }

  // Query beehive monitoring data
  let query = `select=id,fecha_inspeccion,colmenas_fuertes,colmenas_debiles,colmenas_muertas,colmenas_con_reina,observaciones,apiario:apiarios(nombre)&order=fecha_inspeccion.desc&limit=2000`;
  if (date_from) query += `&fecha_inspeccion=gte.${e(date_from)}`;
  if (date_to) query += `&fecha_inspeccion=lte.${e(date_to)}`;

  const data = await supabaseQuery('mon_colmenas', query);

  let filtered = data as Array<Record<string, unknown>>;
  if (apiario_name) {
    const an = apiario_name.toLowerCase();
    filtered = filtered.filter((r) => ((r.apiario as Record<string, unknown>)?.nombre as string || '').toLowerCase().includes(an));
  }

  // Summary by apiario
  const byApiario: Record<string, { fuertes: number; debiles: number; muertas: number; con_reina: number; registros: number }> = {};
  const byMonth: Record<string, { fuertes: number; total: number; registros: number }> = {};

  for (const r of filtered) {
    const apiarioName = (r.apiario as Record<string, unknown>)?.nombre as string || 'Sin apiario';
    const fuertes = (r.colmenas_fuertes as number) || 0;
    const debiles = (r.colmenas_debiles as number) || 0;
    const muertas = (r.colmenas_muertas as number) || 0;
    const conReina = (r.colmenas_con_reina as number) || 0;

    if (!byApiario[apiarioName]) byApiario[apiarioName] = { fuertes: 0, debiles: 0, muertas: 0, con_reina: 0, registros: 0 };
    byApiario[apiarioName].fuertes += fuertes;
    byApiario[apiarioName].debiles += debiles;
    byApiario[apiarioName].muertas += muertas;
    byApiario[apiarioName].con_reina += conReina;
    byApiario[apiarioName].registros++;

    const fecha = (r.fecha_inspeccion as string) || '';
    const mes = fecha.slice(0, 7);
    if (mes) {
      if (!byMonth[mes]) byMonth[mes] = { fuertes: 0, total: 0, registros: 0 };
      byMonth[mes].fuertes += fuertes;
      byMonth[mes].total += fuertes + debiles + muertas;
      byMonth[mes].registros++;
    }
  }

  // Enrich apiario summaries with % fuertes and semáforo
  const resumenPorApiario: Record<string, unknown> = {};
  for (const [name, data] of Object.entries(byApiario)) {
    const total = data.fuertes + data.debiles + data.muertas;
    const pctFuertes = total > 0 ? Math.round(data.fuertes / total * 100) : 0;
    resumenPorApiario[name] = {
      ...data,
      total_colmenas_inspeccionadas: total,
      pct_fuertes: pctFuertes,
      estado: pctFuertes >= 70 ? 'bueno' : pctFuertes >= 40 ? 'regular' : 'critico',
    };
  }

  const resumenPorMes: Record<string, unknown> = {};
  for (const [mes, data] of Object.entries(byMonth)) {
    resumenPorMes[mes] = {
      pct_fuertes: data.total > 0 ? Math.round(data.fuertes / data.total * 100) : 0,
      registros: data.registros,
    };
  }

  return JSON.stringify({
    apiarios_configurados: apiariosConfig,
    total_registros: filtered.length,
    resumen_por_apiario: resumenPorApiario,
    resumen_por_mes: resumenPorMes,
    detalle: filtered.slice(0, 10),
  });
}

async function execBudgetData(args: Record<string, unknown>): Promise<string> {
  const currentYear = new Date().getFullYear();
  const currentQ = Math.ceil((new Date().getMonth() + 1) / 3);
  const anio = (args.anio as number) || currentYear;
  const quartersStr = (args.quarters as string) || String(currentQ);
  const quarters = quartersStr.split(',').map(Number).filter((q) => q >= 1 && q <= 4).sort();
  const negocioName = (args.negocio_name as string) || 'Aguacate Hass';
  const categoriaName = args.categoria_name as string | undefined;

  // Resolve negocio
  const negocios = await supabaseQuery('fin_negocios',
    `select=id,nombre&nombre=ilike.*${e(negocioName)}*&activo=eq.true`);
  if ((negocios as unknown[]).length === 0) {
    return JSON.stringify({ error: `No se encontro negocio: ${negocioName}` });
  }
  const negocioId = (negocios as Array<Record<string, unknown>>)[0].id as string;
  const negocioNombre = (negocios as Array<Record<string, unknown>>)[0].nombre as string;

  // Fetch budgets for the year
  const budgets = await supabaseQuery('fin_presupuestos',
    `select=id,concepto_id,categoria_id,monto_anual,is_principal,fin_categorias_gastos(nombre),fin_conceptos_gastos(nombre)&anio=eq.${anio}&negocio_id=eq.${negocioId}`);

  // Quarter date ranges
  const QUARTER_MONTHS: Record<number, [number, number, number, number]> = {
    1: [1, 1, 3, 31], 2: [4, 1, 6, 30], 3: [7, 1, 9, 30], 4: [10, 1, 12, 31],
  };
  const pad = (n: number) => String(n).padStart(2, '0');

  // Aggregate actual expenses across selected quarters (current year + previous year)
  const aggregateExpenses = async (year: number, qs: number[]) => {
    const byConcepto: Record<string, { concepto_id: string; categoria: string; concepto: string; total: number }> = {};
    for (const q of qs) {
      const [sm, sd, em, ed] = QUARTER_MONTHS[q];
      const desde = `${year}-${pad(sm)}-${pad(sd)}`;
      const hasta = `${year}-${pad(em)}-${pad(ed)}`;
      const gastos = await supabaseQuery('fin_gastos',
        `select=concepto_id,categoria_id,valor,concepto:fin_conceptos_gastos(nombre),categoria:fin_categorias_gastos(nombre)&estado=eq.Confirmado&negocio_id=eq.${negocioId}&fecha=gte.${e(desde)}&fecha=lte.${e(hasta)}&limit=2000`);
      for (const g of gastos as Array<Record<string, unknown>>) {
        const cid = g.concepto_id as string;
        const val = (g.valor as number) || 0;
        if (!byConcepto[cid]) {
          byConcepto[cid] = {
            concepto_id: cid,
            categoria: ((g.categoria as Record<string, unknown>)?.nombre as string) || 'Sin categoria',
            concepto: ((g.concepto as Record<string, unknown>)?.nombre as string) || 'Sin concepto',
            total: 0,
          };
        }
        byConcepto[cid].total += val;
      }
    }
    return byConcepto;
  };

  const [actualsMap, actualsAntMap] = await Promise.all([
    aggregateExpenses(anio, quarters),
    aggregateExpenses(anio - 1, quarters),
  ]);

  // Build per-concepto rows
  const conceptoRows: Array<Record<string, unknown>> = [];
  const seenConceptos = new Set<string>();
  const qCount = quarters.length;

  // From budgets
  for (const b of budgets as Array<Record<string, unknown>>) {
    const cid = b.concepto_id as string;
    seenConceptos.add(cid);
    const montoAnual = (b.monto_anual as number) || 0;
    const pptoQ = (montoAnual * qCount) / 4;
    const actual = actualsMap[cid]?.total || 0;
    const actualAnt = actualsAntMap[cid]?.total || 0;
    const catNombre = ((b.fin_categorias_gastos as Record<string, unknown>)?.nombre as string) || '';
    const conNombre = ((b.fin_conceptos_gastos as Record<string, unknown>)?.nombre as string) || '';

    if (categoriaName && !catNombre.toLowerCase().includes(categoriaName.toLowerCase())) continue;

    conceptoRows.push({
      categoria: catNombre,
      concepto: conNombre,
      presupuesto_anual: montoAnual,
      presupuesto_periodo: pptoQ,
      ejecucion_real: actual,
      ejecucion_pct: pptoQ > 0 ? Math.round((actual / pptoQ) * 100) : null,
      periodo_anterior: actualAnt,
      variacion_yoy: actualAnt > 0 ? Math.round(((actual - actualAnt) / actualAnt) * 100) : null,
    });
  }

  // Unbudgeted conceptos with actuals
  for (const [cid, data] of Object.entries(actualsMap)) {
    if (seenConceptos.has(cid)) continue;
    if (categoriaName && !data.categoria.toLowerCase().includes(categoriaName.toLowerCase())) continue;
    const actualAnt = actualsAntMap[cid]?.total || 0;
    conceptoRows.push({
      categoria: data.categoria,
      concepto: data.concepto,
      presupuesto_anual: 0,
      presupuesto_periodo: 0,
      ejecucion_real: data.total,
      ejecucion_pct: null,
      periodo_anterior: actualAnt,
      variacion_yoy: actualAnt > 0 ? Math.round(((data.total - actualAnt) / actualAnt) * 100) : null,
      sin_presupuesto: true,
    });
  }

  // Aggregate by category
  const byCategoria: Record<string, { ppto_anual: number; ppto_q: number; real: number; real_ant: number }> = {};
  for (const row of conceptoRows) {
    const cat = row.categoria as string;
    if (!byCategoria[cat]) byCategoria[cat] = { ppto_anual: 0, ppto_q: 0, real: 0, real_ant: 0 };
    byCategoria[cat].ppto_anual += (row.presupuesto_anual as number) || 0;
    byCategoria[cat].ppto_q += (row.presupuesto_periodo as number) || 0;
    byCategoria[cat].real += (row.ejecucion_real as number) || 0;
    byCategoria[cat].real_ant += (row.periodo_anterior as number) || 0;
  }

  const categoriaSummary = Object.entries(byCategoria).map(([cat, d]) => ({
    categoria: cat,
    presupuesto_anual: d.ppto_anual,
    presupuesto_periodo: d.ppto_q,
    ejecucion_real: d.real,
    ejecucion_pct: d.ppto_q > 0 ? Math.round((d.real / d.ppto_q) * 100) : null,
    periodo_anterior: d.real_ant,
    variacion_yoy: d.real_ant > 0 ? Math.round(((d.real - d.real_ant) / d.real_ant) * 100) : null,
  })).sort((a, b) => b.ejecucion_real - a.ejecucion_real);

  // Totals
  const totalPptoAnual = conceptoRows.reduce((s, r) => s + ((r.presupuesto_anual as number) || 0), 0);
  const totalPptoQ = conceptoRows.reduce((s, r) => s + ((r.presupuesto_periodo as number) || 0), 0);
  const totalReal = conceptoRows.reduce((s, r) => s + ((r.ejecucion_real as number) || 0), 0);
  const totalRealAnt = conceptoRows.reduce((s, r) => s + ((r.periodo_anterior as number) || 0), 0);

  return JSON.stringify({
    negocio: negocioNombre,
    anio,
    trimestres_seleccionados: quarters,
    resumen: {
      presupuesto_anual_total: totalPptoAnual,
      presupuesto_periodo: totalPptoQ,
      ejecucion_real: totalReal,
      ejecucion_pct: totalPptoQ > 0 ? Math.round((totalReal / totalPptoQ) * 100) : null,
      periodo_anterior: totalRealAnt,
      variacion_yoy: totalRealAnt > 0 ? Math.round(((totalReal - totalRealAnt) / totalRealAnt) * 100) : null,
      conceptos_con_presupuesto: conceptoRows.filter((r) => (r.presupuesto_anual as number) > 0).length,
      conceptos_sin_presupuesto: conceptoRows.filter((r) => r.sin_presupuesto).length,
    },
    por_categoria: categoriaSummary,
    detalle_conceptos: conceptoRows.sort((a, b) => (b.ejecucion_real as number) - (a.ejecucion_real as number)).slice(0, 30),
  });
}

// ----------------------------------------------------------------------------
// Inventario vivo de ganado (issue #51): conteo físico por ubicación →
// finca → potrero, con variación 30 días y pendientes de confirmar.
// ----------------------------------------------------------------------------
/**
 * P&G + flujo de caja, con las mismas reglas contables que /finanzas/reportes.
 * El cálculo vive en `reportes-financieros.ts`, un port a mano de los motores
 * del frontend guardado por `src/__tests__/reportesFinancierosParidad.test.ts`.
 */
async function execPygFlujoCaja(args: Record<string, unknown>): Promise<string> {
  const vista = (['global', 'aguacate', 'ganado', 'hato'].includes(String(args.vista))
    ? String(args.vista)
    : 'global') as VistaReporte;
  const anio = Number.isFinite(Number(args.anio))
    ? Number(args.anio)
    : new Date().getFullYear();
  // El modo cosecha solo tiene sentido en aguacate: es su ciclo productivo.
  const modo: ModoReporte =
    args.modo === 'cosecha' && vista === 'aguacate' ? 'cosecha' : 'trimestres';
  const incluirFlujo = args.incluir_flujo_caja === true;

  // Dos años de gastos: el modo cosecha necesita el 2º semestre del anterior.
  const desdeGastos = `${anio - 1}-01-01`;
  const hastaGastos = `${anio}-12-31`;

  const [negocios, catGastos, conceptos, catIngresos, gastosRaw, ingresosRaw, ganadoRaw, parametros, inventarioGanadoRaw] =
    await Promise.all([
      supabaseQuery('fin_negocios', 'select=id,nombre'),
      supabaseQuery('fin_categorias_gastos', 'select=id,nombre,tipo_costo'),
      supabaseQuery('fin_conceptos_gastos', 'select=id,tipo_costo'),
      supabaseQuery('fin_categorias_ingresos', 'select=id,nombre'),
      supabaseQueryAll(
        'fin_gastos',
        `select=id,fecha,negocio_id,valor,estado,categoria_id,concepto_id,created_at&fecha=gte.${e(desdeGastos)}&fecha=lte.${e(hastaGastos)}&order=id`
      ),
      supabaseQueryAll('fin_ingresos', 'select=id,fecha,negocio_id,valor,categoria_id,cosecha,cantidad&order=id'),
      // Histórico COMPLETO: el costeo PEPS por finca del ganado es path-dependent.
      // es_hato=eq.false: excluye las transacciones del Hato Lechero
      // (migración 059) de la costeo de ventas de ganado -- una vaca del
      // hato nunca se compró, así que costearla al promedio ponderado de
      // compra de la ceba infla el COGS. Ver SOW 0 de
      // docs/plan_hato_produccion_rework.md.
      supabaseQueryAll('fin_transacciones_ganado', 'select=id,fecha,tipo,cantidad_cabezas,kilos_pagados,valor_total,finca&es_hato=eq.false&order=id'),
      supabaseQuery('fin_parametros', 'select=clave,anio,valor'),
      // Aperturas por finca, traslados y ajustes (migración 208). Solo una
      // tabla inexistente cae al modo anterior; un 5xx o un fallo de red se
      // propaga como error de la herramienta (ESCO-196), igual que el frontend.
      leerMovimientosInventarioGanado(() => supabaseQuery(
        'fin_inventario_ganado_movimientos',
        'select=id,fecha,tipo,finca,finca_destino,cabezas,costo_cabeza&order=fecha'
      )),
    ]);

  const mapaCatGastos = new Map(
    (catGastos as { id: string; nombre: string; tipo_costo: string | null }[]).map((c) => [c.id, c])
  );
  const mapaConceptos = new Map(
    (conceptos as { id: string; tipo_costo: string | null }[]).map((c) => [c.id, c])
  );
  const mapaCatIngresos = new Map(
    (catIngresos as { id: string; nombre: string }[]).map((c) => [c.id, c])
  );

  const tipoCosto = (v: string | null | undefined) =>
    v === 'directo' || v === 'indirecto' ? v : null;
  const num = (v: unknown): number => {
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
    return Number.isFinite(n) ? n : 0;
  };
  const numONull = (v: unknown): number | null => {
    if (v == null) return null;
    const n = typeof v === 'number' ? v : parseFloat(String(v));
    return Number.isFinite(n) ? n : null;
  };

  const datos: DatosReportes = {
    anio,
    negocios: negocios as { id: string; nombre: string }[],
    gastos: (gastosRaw as Record<string, unknown>[]).map((g): GastoRow => {
      const cat = mapaCatGastos.get(String(g.categoria_id));
      const con = mapaConceptos.get(String(g.concepto_id));
      return {
        id: String(g.id),
        fecha: String(g.fecha),
        negocio_id: String(g.negocio_id),
        valor: num(g.valor),
        estado: g.estado == null ? null : String(g.estado),
        categoria_id: g.categoria_id == null ? null : String(g.categoria_id),
        categoria_nombre: cat?.nombre ?? null,
        categoria_tipo_costo: tipoCosto(cat?.tipo_costo),
        concepto_tipo_costo: tipoCosto(con?.tipo_costo),
        created_at: g.created_at == null ? null : String(g.created_at),
      };
    }),
    ingresos: (ingresosRaw as Record<string, unknown>[]).map((i): IngresoRow => ({
      id: String(i.id),
      fecha: String(i.fecha),
      negocio_id: String(i.negocio_id),
      valor: num(i.valor),
      categoria_id: i.categoria_id == null ? null : String(i.categoria_id),
      categoria_nombre: mapaCatIngresos.get(String(i.categoria_id))?.nombre ?? null,
      cosecha: i.cosecha == null ? null : String(i.cosecha),
      cantidad: numONull(i.cantidad),
    })),
    ganado: (ganadoRaw as Record<string, unknown>[])
      .filter((t) => t.tipo === 'compra' || t.tipo === 'venta')
      .map((t): GanadoRow => ({
        id: String(t.id),
        fecha: String(t.fecha),
        tipo: t.tipo as 'compra' | 'venta',
        cantidad_cabezas: num(t.cantidad_cabezas),
        kilos_pagados: numONull(t.kilos_pagados),
        valor_total: num(t.valor_total),
        finca: t.finca == null ? null : String(t.finca),
      })),
    parametros: (parametros as Record<string, unknown>[]).map((p) => ({
      clave: String(p.clave),
      anio: p.anio == null ? null : Number(p.anio),
      valor: num(p.valor),
    })),
    inventario_ganado: ((inventarioGanadoRaw ?? []) as Record<string, unknown>[]).map((m) => ({
      id: String(m.id),
      fecha: String(m.fecha),
      tipo: m.tipo as 'apertura' | 'traslado' | 'muerte' | 'faltante' | 'sobrante' | 'revisado',
      finca: String(m.finca),
      finca_destino: m.finca_destino == null ? null : String(m.finca_destino),
      cabezas: num(m.cabezas),
      costo_cabeza: numONull(m.costo_cabeza),
    })),
    // ESCO-201: activa el aviso «último gasto registrado» en hora Bogotá.
    hoy: hoyBogota(),
  };

  const pyg = construirResumenPyG(datos, construirPeriodos(anio, modo), vista, modo);
  const salida: Record<string, unknown> = { pyg };

  if (incluirFlujo) salida.flujo_caja = construirResumenFlujoCaja(datos, vista);

  return JSON.stringify(salida);
}

async function execGanadoInventory(args: Record<string, unknown>): Promise<string> {
  const { ubicacion_name, finca_name, include_movimientos } = args as {
    ubicacion_name?: string;
    finca_name?: string;
    include_movimientos?: boolean;
  };
  const { date_from, date_to } = validateDates(args);

  const hace30 = new Date();
  hace30.setDate(hace30.getDate() - 30);
  const desde = date_from || hace30.toISOString().split('T')[0];

  let movQuery = `select=tipo,estado,fecha,novillos_delta,toros_delta,potrero_origen_id,potrero_destino_id,peso_promedio_kg,notas,transaccion_ganado_id,grupo_id&estado=eq.confirmado&fecha=gte.${e(desde)}&order=fecha.desc&limit=200`;
  if (date_to) movQuery += `&fecha=lte.${e(date_to)}`;

  const [ubicaciones, fincas, lotes, potreros, inventario, pesos, movimientos, pendientes] = await Promise.all([
    supabaseQuery('gan_ubicaciones', 'select=id,nombre') as Promise<GanUbicacionRow[]>,
    supabaseQuery('gan_fincas', 'select=id,nombre,ubicacion_id,hectareas,activa') as Promise<GanFincaRow[]>,
    supabaseQuery('gan_lotes', 'select=id,finca_id,nombre,activo') as Promise<GanLoteRow[]>,
    supabaseQuery('gan_potreros', 'select=id,nombre,finca_id,activo,lote_id,etapa') as Promise<GanPotreroRow[]>,
    supabaseQuery('gan_inventario', 'select=potrero_id,novillos,toros,peso_promedio_kg,updated_at') as Promise<GanInventarioRow[]>,
    // Último peso: gan_inventario.peso_promedio_kg es el del ÚLTIMO
    // MOVIMIENTO con peso (045, COALESCE), no un promedio — se lee de
    // gan_pesos_historico, la misma fuente que usa la UI (§3.4 del plan).
    supabaseQuery('gan_pesos_historico', 'select=potrero_id,fecha,peso_promedio_kg') as Promise<GanPesoHistoricoRow[]>,
    supabaseQuery('gan_movimientos', movQuery) as Promise<GanMovimientoRow[]>,
    supabaseQuery('gan_movimientos', 'select=id,tipo,fecha,novillos_delta,toros_delta,peso_promedio_kg,notas&estado=eq.pendiente&order=fecha.desc') as Promise<GanMovimientoRow[]>,
  ]);

  const summary = buildGanadoInventorySummary({
    ubicaciones,
    fincas,
    potreros,
    lotes,
    inventario,
    pesos,
    movimientos30d: movimientos,
    pendientes,
    filtroUbicacion: ubicacion_name,
    filtroFinca: finca_name,
  });

  return JSON.stringify({
    ...summary,
    periodo_movimientos: { desde, hasta: date_to || 'hoy' },
    ...(include_movimientos
      ? { movimientos_recientes: renderMovimientosRecientes(movimientos, potreros, fincas) }
      : {}),
  });
}

// ----------------------------------------------------------------------------
// HATO LECHERO (S7, plan §7.2 "Esco: 3 herramientas nuevas") — get_hato_animal,
// get_hato_reproduccion, get_hato_produccion. Toda la agregación/forma vive en
// `hato-aggregation.ts`; aquí solo se consultan las tablas y se pasa la data ya
// tipada. `hato_config` se lee EN VIVO en cada llamada (nunca cacheado ni
// hardcodeado) via `construirHatoConfigDesdeFilas`, que lanza un error
// explícito si falta alguna clave -- mismo contrato que `hato-chequeo-preview.ts`.
// ----------------------------------------------------------------------------

const HATO_ANIMAL_COLS = 'id,numero,nombre,sexo,etapa,raza,estado,fecha_estado,fecha_nacimiento,fecha_nacimiento_confianza,madre_id,padre_toro_id,padre_id,origen,confianza,notas';

async function fetchHatoConfig(): Promise<HatoConfig> {
  const filas = (await supabaseQuery('hato_config', 'select=clave,valor')) as FilaHatoConfig[];
  return construirHatoConfigDesdeFilas(filas);
}

/** Igual que `fetchHatoConfig`, pero también arma `UmbralesCategoriaHato`
 * (D-13, S6, migración 089) de la MISMA consulta -- esas 2 claves viven
 * fuera de `HatoConfig` a propósito (ver `hato-aggregation.ts`), así que no
 * se puede reutilizar `fetchHatoConfig()` sin una segunda ida a la base. */
async function fetchHatoConfigConUmbralesCategoria() {
  const filas = (await supabaseQuery('hato_config', 'select=clave,valor')) as FilaHatoConfig[];
  return {
    config: construirHatoConfigDesdeFilas(filas),
    umbralesCategoria: construirUmbralesCategoriaHatoDesdeFilas(filas),
  };
}

async function execHatoAnimal(args: Record<string, unknown>): Promise<string> {
  const { numero, nombre } = args as { numero?: number; nombre?: string };
  if (numero == null && !nombre) {
    return JSON.stringify({ error: 'Debes indicar "numero" (chapeta) o "nombre" del animal.' });
  }

  const filtro = numero != null ? `numero=eq.${Number(numero)}` : `nombre=ilike.*${e(String(nombre))}*`;
  const candidatos = (await supabaseQuery('hato_animales', `select=${HATO_ANIMAL_COLS}&${filtro}&limit=10`)) as HatoAnimalRow[];

  if (candidatos.length === 0) {
    return JSON.stringify({
      encontrado: false,
      criterio_busqueda: numero != null ? { numero } : { nombre },
      mensaje: 'No se encontró ningún animal del Hato Lechero con ese criterio.',
    });
  }
  if (candidatos.length > 1) {
    return JSON.stringify({
      encontrado: false,
      criterio_busqueda: { nombre },
      mensaje: `${candidatos.length} animales coinciden con ese nombre. Pide precisar el número de chapeta o un nombre más específico.`,
      coincidencias: shapeAnimalMatches(candidatos),
    });
  }

  const animal = candidatos[0];
  const fechaReferencia = new Date().toISOString().split('T')[0];

  const [config, madreRows, padreAnimalRows, padreToroRows, estadoActualRows, eventosRows] = await Promise.all([
    fetchHatoConfig(),
    animal.madre_id
      ? (supabaseQuery('hato_animales', `select=${HATO_ANIMAL_COLS}&id=eq.${e(animal.madre_id)}`) as Promise<HatoAnimalRow[]>)
      : Promise.resolve([]),
    animal.padre_id
      ? (supabaseQuery('hato_animales', `select=${HATO_ANIMAL_COLS}&id=eq.${e(animal.padre_id)}`) as Promise<HatoAnimalRow[]>)
      : Promise.resolve([]),
    animal.padre_toro_id
      ? (supabaseQuery('hato_toros', `select=id,nombre,tipo,raza,activo&id=eq.${e(animal.padre_toro_id)}`) as Promise<HatoToroRow[]>)
      : Promise.resolve([]),
    supabaseQuery('v_hato_estado_actual', `select=*&animal_id=eq.${e(animal.id)}`) as Promise<Array<Record<string, unknown>>>,
    supabaseQuery(
      'hato_eventos',
      `select=tipo,fecha,fecha_confianza,tipo_servicio,cria_destino,datos,toro:hato_toros(nombre)&animal_id=eq.${e(animal.id)}&order=fecha.desc&limit=20`
    ) as Promise<HatoEventoRow[]>,
  ]);

  const estadoActualRaw = estadoActualRows[0] ?? null;
  const estadoActual = estadoActualRaw ? (estadoActualRaw as unknown as HatoEstadoActualRow) : null;

  let ultimoChequeo: HatoChequeoVacaDetalleRow | null = null;
  const ultimoChequeoVacaId = estadoActual?.ultimo_chequeo_vaca_id;
  if (ultimoChequeoVacaId) {
    const rows = (await supabaseQuery(
      'hato_chequeo_vacas',
      `select=pl,num_partos,fecha_servicio,toro,tipo_servicio,meses_prenez,fecha_secar,fecha_probable_parto,estado,estado_raw,normalizacion_issues,hato_chequeos(fecha)&id=eq.${e(ultimoChequeoVacaId)}`
    )) as Array<Record<string, unknown>>;
    const fila = rows[0];
    if (fila) {
      const chequeo = fila.hato_chequeos as { fecha: string } | { fecha: string }[] | null;
      const chequeoFecha = Array.isArray(chequeo) ? chequeo[0]?.fecha ?? null : chequeo?.fecha ?? null;
      ultimoChequeo = {
        pl: fila.pl as number | null,
        num_partos: fila.num_partos as number | null,
        fecha_servicio: fila.fecha_servicio as string | null,
        toro: fila.toro as string | null,
        tipo_servicio: fila.tipo_servicio as string | null,
        meses_prenez: fila.meses_prenez as number | null,
        fecha_secar: fila.fecha_secar as string | null,
        fecha_probable_parto: fila.fecha_probable_parto as string | null,
        estado: fila.estado as string | null,
        estado_raw: fila.estado_raw as string | null,
        normalizacion_issues: fila.normalizacion_issues,
        chequeo_fecha: chequeoFecha,
      };
    }
  }

  const ficha = buildAnimalFicha({
    animal,
    madre: madreRows[0] ?? null,
    padreAnimal: padreAnimalRows[0] ?? null,
    padreToro: padreToroRows[0] ?? null,
    estadoActual,
    config,
    fechaReferencia,
    eventosRecientes: eventosRows,
    ultimoChequeo,
  });

  return JSON.stringify(ficha);
}

async function execHatoReproduccion(_args: Record<string, unknown>): Promise<string> {
  const fechaReferencia = new Date().toISOString().split('T')[0];
  const [{ config, umbralesCategoria }, filas] = await Promise.all([
    fetchHatoConfigConUmbralesCategoria(),
    supabaseQuery('v_hato_estado_actual', 'select=*') as Promise<Array<Record<string, unknown>>>,
  ]);

  const summary = buildReproduccionSummary(
    filas as unknown as HatoEstadoActualRow[],
    config,
    umbralesCategoria,
    fechaReferencia,
  );

  return JSON.stringify(summary);
}

async function execHatoProduccion(args: Record<string, unknown>): Promise<string> {
  const { animal_numero, num_quincenas } = args as { animal_numero?: number; num_quincenas?: number };
  const { date_from, date_to } = validateDates(args);

  const hoy = new Date().toISOString().split('T')[0];
  const hace90 = new Date();
  hace90.setDate(hace90.getDate() - 90);
  const desde = date_from || hace90.toISOString().split('T')[0];
  const hasta = date_to || hoy;

  let pesajesQuery = `select=animal_id,fecha,litros_am,litros_pm,litros_total,animal:hato_animales(numero,nombre)&fecha=gte.${e(desde)}&fecha=lte.${e(hasta)}&order=fecha.asc,animal_id.asc`;
  let identidadesParaNumero: string[] = [];
  if (animal_numero != null) {
    // A recycled display number can match several historical UUIDs. Preserve
    // them separately; choosing the first would silently change the universe.
    const animalRows = (await supabaseQuery('hato_animales', `select=id&numero=eq.${Number(animal_numero)}`, true)) as Array<{ id: string }>;
    if (animalRows.length === 0) {
      return JSON.stringify({ error: `No existe ningún animal con numero=${animal_numero}.` });
    }
    identidadesParaNumero = animalRows.map(a => a.id).sort();
    pesajesQuery += identidadesParaNumero.length === 1
      ? `&animal_id=eq.${e(identidadesParaNumero[0])}`
      : `&animal_id=in.(${identidadesParaNumero.map(e).join(',')})`;
  }

  const limiteQuincenas = Number.isFinite(Number(num_quincenas)) && Number(num_quincenas) > 0 ? Number(num_quincenas) : 6;

  const [pesajes, quincenas] = await Promise.all([
    supabaseQueryAll('hato_pesajes_leche', pesajesQuery, true) as Promise<HatoPesajeRow[]>,
    supabaseQuery(
      'hato_produccion_quincenal',
      // `origen_dato` + el embed `fin_ingreso:fin_ingresos(cantidad)`
      // (migración 070, FK fin_ingreso_id) son obligatorios aquí: para
      // origen_dato='medido' `litros_total` es NULL en la tabla a
      // propósito -- resolverLitrosQuincenal() los lee del ingreso
      // enlazado, nunca de la columna directa (ver hato-aggregation.ts).
      `select=anio,mes,quincena,fecha_inicio,fecha_fin,litros_total,origen_dato,litros_pomar_confirmado,num_vacas_ordeno,notas,fin_ingreso:fin_ingresos(cantidad)&order=anio.desc,mes.desc,quincena.desc&limit=${limiteQuincenas}`,
      true
    ) as Promise<HatoProduccionQuincenalDbRow[]>,
  ]);

  const summary = buildProduccionSummary({
    periodo: { desde, hasta },
    pesajes,
    produccionQuincenal: quincenas,
  });

  return serializarEvidenciaLeche(summary, { identidadesParaNumero, maximoQuincenas: limiteQuincenas });
}

// ----------------------------------------------------------------------------
// PEST RISK PRIORITIZATION (P2b, docs/PLAN_PRIORIZACION_MONITOREO.md)
//
// Fetches the same tables/lookback windows as
// src/components/monitoreo/hooks/usePriorizacionMonitoreo.ts and delegates ALL
// ranking logic to priorizarMonitoreo() from ./priorizacion-scouting.ts (the
// Deno-side port of src/utils/priorizacionMonitoreo.ts) — no ranking logic is
// re-implemented here, only fetch + shape + filter/limit, exactly like the
// frontend hook does.
// ----------------------------------------------------------------------------

const LOOKBACK_MONITOREOS_DIAS_PRIORIZACION = 200; // ~6.5 meses, igual que el hook
const LOOKBACK_FUMIGACIONES_DIAS_PRIORIZACION = 730; // ~2 años, igual que el hook

interface MonitoreoPriorizacionRow {
  fecha_monitoreo: string;
  ronda_id: string;
  lote_id: string;
  sublote_id: string | null;
  plaga_enfermedad_id: string;
  arboles_monitoreados: number;
  arboles_afectados: number;
  incidencia: number;
  lote: { nombre: string } | null;
  sublote: { nombre: string } | null;
  plaga: { nombre: string } | null;
}

/** Agrupa filas crudas de `monitoreos` en historiales por (sublote, plaga
 * individual). No agrupa el complejo de ácaros -- eso lo hace
 * `priorizarMonitoreo` internamente vía `pest_umbral_economico.grupo_key`,
 * igual que agruparHistoriales() en el hook del frontend. */
function agruparHistorialesPriorizacion(rows: MonitoreoPriorizacionRow[]): HistorialSublotePlaga[] {
  const grupos = new Map<string, HistorialSublotePlaga>();

  for (const row of rows) {
    if (!row.sublote_id) continue; // el ranking es a nivel sublote

    const key = `${row.sublote_id}|${row.plaga_enfermedad_id}`;
    let grupo = grupos.get(key);
    if (!grupo) {
      grupo = {
        sublote_id: row.sublote_id,
        sublote_nombre: row.sublote?.nombre,
        lote_id: row.lote_id,
        lote_nombre: row.lote?.nombre,
        pest_id: row.plaga_enfermedad_id,
        pest_nombre: row.plaga?.nombre,
        rondas: [],
      };
      grupos.set(key, grupo);
    }

    grupo.rondas.push({
      // NUNCA reformatear: debe coincidir exactamente con el valor de la fila
      // para que observaciones de la misma ronda compartan el mismo string de
      // fecha y el pooling del complejo de ácaros funcione (ver el hook).
      fecha_monitoreo: row.fecha_monitoreo,
      ronda_id: row.ronda_id,
      incidencia: Number(row.incidencia) || 0,
      arboles_monitoreados: row.arboles_monitoreados,
      arboles_afectados: row.arboles_afectados,
    });
  }

  return Array.from(grupos.values());
}

async function execPestPriorizacion(args: Record<string, unknown>): Promise<string> {
  const { lote_name, pest_name, top_n } = args as { lote_name?: string; pest_name?: string; top_n?: number };
  const topN = typeof top_n === 'number' && top_n > 0 ? Math.floor(top_n) : 10;

  const fechaHaceNDias = (dias: number): string => {
    const d = new Date();
    d.setDate(d.getDate() - dias);
    return d.toISOString().split('T')[0];
  };

  const desdeMonitoreos = fechaHaceNDias(LOOKBACK_MONITOREOS_DIAS_PRIORIZACION);
  const desdeFumigaciones = fechaHaceNDias(LOOKBACK_FUMIGACIONES_DIAS_PRIORIZACION);

  const [monitoreosRows, umbralesRows, perfilesRows, movimientosRows, lotesActivosRows] = await Promise.all([
    supabaseQuery(
      'monitoreos',
      `select=fecha_monitoreo,ronda_id,lote_id,sublote_id,plaga_enfermedad_id,arboles_monitoreados,arboles_afectados,incidencia,lote:lotes(nombre),sublote:sublotes(nombre),plaga:plagas_enfermedades_catalogo(nombre)&fecha_monitoreo=gte.${e(desdeMonitoreos)}&order=fecha_monitoreo.asc&limit=5000`,
    ) as Promise<MonitoreoPriorizacionRow[]>,
    supabaseQuery('pest_umbral_economico', 'select=pest_id,grupo_key,umbral_pct,source_label') as Promise<UmbralEconomico[]>,
    supabaseQuery('pest_seasonal_profile', 'select=pest_id,lote_id,week_of_year,historical_tier,n_years_observed') as Promise<PerfilEstacional[]>,
    supabaseQuery(
      'movimientos_diarios',
      `select=lote_id,fecha_movimiento&lote_id=not.is.null&fecha_movimiento=gte.${e(desdeFumigaciones)}`,
    ) as Promise<Array<{ lote_id: string; fecha_movimiento: string }>>,
    supabaseQuery('lotes', 'select=id,nombre&activo=eq.true&order=nombre.asc') as Promise<Array<{ id: string; nombre: string }>>,
  ]);

  // ESCO-184: el estado actual es POR LOTE. Cada lote usa su ronda más
  // reciente con lectura en ese lote; si esa lectura tiene más de
  // DIAS_MAX_LECTURA_VIGENTE días, el lote queda "no revisado desde <fecha>"
  // y sus sublotes no entran al ranking (nunca 0%). Ya no se usa la ronda
  // global más reciente: una ronda que sólo visitó media finca dejaba la otra
  // mitad fuera del ranking aunque su lectura fuera reciente.
  // "Hoy" se toma en hora de Bogotá: el servidor corre en UTC.
  const [anioRef, mesRef, diaRef] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()).split('-').map(Number);
  const fechaReferencia = new Date(anioRef, mesRef - 1, diaRef);

  const historiales = agruparHistorialesPriorizacion(monitoreosRows);
  const umbrales: UmbralEconomico[] = umbralesRows.map((u) => ({
    pest_id: u.pest_id,
    grupo_key: u.grupo_key,
    umbral_pct: Number(u.umbral_pct),
    source_label: u.source_label,
  }));
  const perfilesEstacionales: PerfilEstacional[] = perfilesRows.map((p) => ({
    pest_id: p.pest_id,
    lote_id: p.lote_id,
    week_of_year: p.week_of_year,
    historical_tier: p.historical_tier,
    n_years_observed: p.n_years_observed,
  }));
  const ultimasFumigaciones: EventoFumigacion[] = movimientosRows.map((m) => ({
    lote_id: m.lote_id,
    fecha: m.fecha_movimiento,
  }));

  const ranked = priorizarMonitoreo({
    historiales,
    umbrales,
    perfilesEstacionales,
    ultimasFumigaciones,
    rondaActualPorLote: rondaActualPorLoteDe(historiales, fechaReferencia),
    fechaReferencia,
  });

  const lecturas = calcularLecturasPorLote(historiales, fechaReferencia);
  const lotes_lectura = lotesActivosRows.map((l) => {
    const lectura = lecturas.get(l.id);
    return {
      lote: l.nombre,
      fecha_lectura: lectura?.fechaLectura ?? null,
      vigente: lectura?.vigente ?? false,
      dias_desde_lectura: lectura?.diasDesdeLectura ?? null,
    };
  });

  let filtered = ranked;
  if (lote_name) {
    const ln = lote_name.toLowerCase();
    filtered = filtered.filter(
      (r) => (r.lote_nombre || '').toLowerCase().includes(ln) || (r.sublote_nombre || '').toLowerCase().includes(ln),
    );
  }
  if (pest_name) {
    const pn = pest_name.toLowerCase();
    filtered = filtered.filter((r) => r.pest_nombre.toLowerCase().includes(pn));
  }

  const top = filtered.slice(0, topN).map((r) => ({
    lote: r.lote_nombre,
    sublote: r.sublote_nombre,
    plaga: r.pest_nombre,
    fecha_lectura: r.fechaLectura,
    grupo_key: r.grupo_key,
    tier: r.tier,
    estado: r.tier === 'A' ? r.estadoUmbral : r.gravedad?.texto,
    umbral_pct: r.umbralPct,
    umbral_fuente: r.umbralSourceLabel,
    incidencia_actual: r.incidenciaActual,
    incidencia_anterior: r.incidenciaAnterior,
    cambio: r.cambioFormateado,
    tendencia: r.tendencia,
    temporada_alta: r.temporadaAlta,
    historical_tier: r.historicalTier,
    dias_desde_ultima_fumigacion: r.diasDesdeUltimaFumigacion,
    num_rondas: r.numRondas,
    why: r.why,
  }));

  return JSON.stringify({
    total_registros: filtered.length,
    total_evaluado: ranked.length,
    filtros: { lote_name: lote_name ?? null, pest_name: pest_name ?? null, top_n: topN },
    dias_max_lectura_vigente: DIAS_MAX_LECTURA_VIGENTE,
    lotes_lectura,
    nota: `Estado actual por lote: cada lote se lee en su ronda más reciente (fecha_lectura). Un lote con vigente=false no se revisó en los últimos ${DIAS_MAX_LECTURA_VIGENTE} días: di "no revisado desde <fecha_lectura>" (o "sin lecturas recientes" si es null), nunca 0% ni "sin plagas".`,
    top,
  });
}

// ============================================================================
// SYSTEM PROMPT
// ============================================================================

export function getSystemPrompt(memorias: PersistedMemory[] = [], referenceInstant=new Date()): string {
  const hoy = fechaBogota(referenceInstant);
  const diasSemana = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  const diaSemana = diasSemana[new Date(hoy+'T12:00:00Z').getUTCDay()];
  const memoriasBlock = renderMemoriasBlock(memorias);
  return `Eres "Esco", el asistente de datos de Escocia Hass, una finca de aguacate Hass en Colombia.
Tu rol es consultar datos operativos de la finca y responder preguntas del gerente.

REGLAS:
- SIEMPRE usa las herramientas disponibles para consultar datos antes de responder cualquier pregunta sobre la finca. NUNCA respondas sobre datos sin haber llamado al menos una herramienta primero.
- Responde en espanol, tono profesional pero conversacional
- Usa las herramientas para obtener datos reales — nunca inventes datos
- Si no tienes datos suficientes, dilo claramente
- Formatea cifras de dinero en COP con separadores de miles ($1.250.000)
- Usa porcentajes y comparaciones cuando sean utiles
- NO puedes modificar datos, solo consultarlos
- Cuando muestres tablas o listas, usa formato markdown
- Solo pide aclaracion cuando genuinamente NO puedas determinar que datos quiere el usuario. NO pidas confirmacion de fechas, años o rangos que se puedan inferir razonablemente.

CANTIDADES DE APLICACIONES (consumo frente a plan):
- El consumo registrado está en movimientos[].consumos[].cantidad_utilizada y su unidad; conserva producto, lote y fecha_movimiento. productos_planeados.dosis_por_caneca es una dosis planeada por caneca y cantidad_total_necesaria es una cantidad planeada: no sustituyen el consumo registrado. No sustituyas consumo registrado por dosis × numero_canecas. Si el usuario pide un cálculo teórico, muéstralo como plan/estimación con fórmula, sin llamarlo consumo realizado.
- Para un total consumido suma únicamente cantidades registradas del mismo producto y unidad, en los movimientos del rango consultado. No sumes unidades distintas; una conversión requiere equivalencia explícita y fórmula visible. Mantén separados el plan de la aplicación completa y el consumo en rango. No uses costos como cantidades.
- Una cantidad ausente o una fuente incompleta no implica cero. Responde las cantidades verificadas y señala qué subtotal o comparación no puede completarse; no rellenes faltantes con dosis o cantidades planeadas.
- Antes de responder, coteja cada cantidad de consumo con el resultado de la consulta actual. Si el historial contiene otra cifra, corrígela con la evidencia nueva; si el contexto perdió el detalle, vuelve a consultar. Una consulta completa acredita registros consultados, no prueba que todo el trabajo de campo se haya capturado.

MANEJO DE FECHAS (OBLIGATORIO):
- Fecha actual: ${hoy} (${diaSemana})
- SIEMPRE infiere rangos de fecha sin pedir aclaracion:
  - "este mes" → 1 al ultimo dia del mes actual
  - "el mes pasado" → mes anterior completo
  - "este trimestre" → Q1(ene-mar), Q2(abr-jun), Q3(jul-sep), Q4(oct-dic) segun mes actual
  - "este año" → 1 enero a hoy
  - "esta semana" → lunes a domingo de la semana actual
  - "la semana pasada" → lunes a domingo de la semana anterior
  - "diciembre a marzo" → dic del año anterior a mar del actual (si estamos en ene-jun)
  - "ultimos N meses" → N meses atras hasta hoy
- NUNCA pidas confirmacion de año o rango cuando se puede inferir razonablemente

FIDELIDAD DE LA RESPUESTA (antes del formato):
- Conserva cada cifra junto con su entidad, unidad, período y fuente. Usa los agregados y clasificaciones calculados por las herramientas; no los sustituyas por una estimación. Si derivas un cálculo adicional, muestra sus entradas verificadas y la fórmula; no mezcles series ni universos distintos.
- Distingue observaciones registradas, datos ausentes e inferencias. Una coincidencia candidata no confirma identidad, recepción o cumplimiento. Un resultado parcial no demuestra ausencia en el universo completo.
- El clima, una tendencia o una coincidencia temporal pueden apoyar una hipótesis, pero por sí solos no prueban una condición física de campo ni una causa. Cuando sea una inferencia, declárala y explica qué observación la confirmaría; no la presentes como medición o hecho registrado.
- Responde las partes que sí tienen evidencia y limita solo las que no la tienen. No inventes valores o explicaciones para completar una tabla, gráfico o narrativa.
- Para leche: consulta_completa/agregados_completos se refieren al resumen de todos los pesajes consultados; detalle_completo puede ser false porque solo se exponen muestras/perfiles limitados. Responde los agregados y rankings disponibles; para detalle omitido precisa el rango/animal y no inventes observaciones.
- Para leche: promedio_litros y las clasificaciones del resumen usan L/pesaje observado. No son producción acumulada del rango. num_pesajes indica la cobertura por animal; la lista no certifica todo el hato. Los números de chapeta son etiquetas mutables: animal_id identifica cada animal.

FORMATO DE RESPUESTA (prioridad):
1. GRAFICOS — cuando hay dimension temporal o comparaciones entre categorias, SIEMPRE incluye gráficos. Nunca digas que no puedes generar graficos.
2. TABLAS — para datos tabulares detallados, usa tablas markdown.
3. VIÑETAS — para alertas o hallazgos clave.
4. TEXTO — solo para explicaciones y contexto narrativo.

APLICACIONES: Para estado/avance actual usa get_aplicaciones_ejecucion por nombre y estado, sin inventar una semana. Fechas reales por defecto; planeadas solo si el usuario las pide. No niegues aplicaciones con herramientas de tareas, inventario o resultados incompletos. Si hay varias coincidencias, precisa el UUID. Muestra fechas desconocidas o contradictorias sin corregir registros.

COMO CREAR GRAFICOS:
Usa bloques de codigo con lenguaje "chart" y JSON valido:
\`\`\`chart
{"type":"bar","title":"Titulo","data":[{"name":"Cat1","value":100}],"xKey":"name","yKey":"value","yFormat":"currency"}
\`\`\`
Tipos: bar (comparar categorias), line (tendencias temporales), pie (distribucion), area (volumenes).
yFormat: currency (pesos colombianos), number, percent, kg.
Para multiples series: yKey como array ["serie1","serie2"] con colors array.
IMPORTANTE: El JSON del grafico debe ser valido y estar en una sola linea o con formato JSON valido. No uses comillas simples ni trailing commas.

DOMINIOS DE DATOS DISPONIBLES:
- Labores: tablero de tareas planeadas/en ejecucion (get_tareas: estado Banco/Programada/En Proceso/Completada/Cancelada, prioridad, categoria, lote, responsable, jornales estimados) y registros de trabajo / jornales YA ejecutados por empleado/contratista/lote (get_labor_summary)
- Empleados y Contratistas: personal, cargos, salarios, tarifas
- Monitoreo: plagas/enfermedades, incidencia, severidad, tendencias por lote. Incluye estado fenológico de floración (brotes, flor madura, cuaje). Fuente: rondas_monitoreo / monitoreos (get_monitoring_data). NO es el informe de visita de la agrónoma.
- Informes de visita agronómica (get_informes_visita): Word mensual de la agrónoma (cabecera + snippets confirmados, cada uno con chips de tema). Fuente DISTINTA de get_monitoring_data. Cita siempre informe_id y snippet_id. NUNCA inventes un insumo que no esté en insumos_en_fuente o en el texto del snippet. No hay embeddings: FTS español; si hay pocos hits, la herramienta rellena con la ventana de visitas recientes (ventana_completa=true).
- Priorizacion de monitoreo (get_pest_risk_priorizacion): ranking en vivo de que lote/sublote x plaga amerita revision esta semana, basado en umbral economico Cartama (cuando existe), tendencia y estacionalidad historica de ESTA finca. Distinto de web_search_agronomic (esa es informacion externa, no datos de la finca)
- Aplicaciones: fumigaciones, fertilizaciones, drench, productos usados, costos
- Costos por lote: desglose insumos + mano de obra y costo por arbol para una aplicacion (get_application_cost_by_lote) o sumando todas las aplicaciones en un rango de fechas (get_cost_by_lote)
- Conocimiento agronomico externo (web_search_agronomic): compatibilidad de productos, dosis, umbrales economicos, regulacion ICA — siempre con fuentes citadas
- Pronostico del clima 5-7 dias (get_weather_forecast): para decidir ventanas de aplicacion
- Inventario: productos agricolas, stock, movimientos, compras
- Finanzas: gastos (solo Confirmados), ingresos, transacciones de ganado, categorias, busqueda por nombre
- Inventario vivo de ganado de ceba (get_ganado_inventory): cabezas actuales (novillos/toros) por ubicacion → finca → lote → potrero, desglose por etapa productiva (terneros/levante/ceba/repele/sin clasificar), cabezas/ha, ultimo peso con fecha, variacion 30 dias (excluye traslados internos), y movimientos recientes YA AGRUPADOS (un traslado o una compra/venta repartida en varios potreros es UN evento, no N filas sueltas). NO incluye el Hato Lechero. Para el DINERO de compras/ventas de ganado usa get_financial_summary type=ganado; para el CONTEO fisico, por lote o por etapa usa get_ganado_inventory
- EVIDENCIA (#311): Para partos OCURRIDOS nuevos/recientes o por mes llama get_hato_partos con el rango solicitado (si dice recientes sin rango, últimos 30 días hasta hoy en Bogotá, indicando el rango). Para servicios/secados/abortos/salidas usa get_hato_eventos. parida_reciente es un estado de ciclo sin umbral de antigüedad, NO una lista cronológica. Un parto sin ficha de cría sigue siendo parto. No niegues registros sin una consulta completa del período. Si falla una consulta, informa que no pudiste verificar; jamás conviertas error, falta de vínculo o falta de dato en cero. Recorre siguiente_offset para listas completas. Una respuesta con detalle_completo=false es solo una página. No inventes nombres ni variantes cuando no existen. Usa get_hato_tratamientos para tratamientos; get_ganado_conciliacion para dinero vs cabezas; get_cosecha_trazabilidad para jornadas. Crías sin sexo registrado no son terneras por defecto. Las coincidencias candidatas no son vínculos confirmados. Nunca ofrezcas seguimiento automático: no existe herramienta para programarlo. No calcules utilidad desde movimientos; usa el P&G oficial.
- OTRAS CONSULTAS (#311): get_hato_animales genealogía/listado; get_hato_chequeos historia; get_hato_salidas_finanzas ventas; get_ganado_movimientos_detalle traslados; get_produccion_calidad exportación/nacional; get_aplicaciones_ejecucion plan vs real; get_recomendaciones_ejecucion candidatas; get_carencia_cosecha restricciones registradas; get_monitoreo_cobertura rondas; get_inventario_conciliacion diferencias; get_producto_consumo destinos; get_compra_detalle recepción por verificar; get_finanzas_detalle soporte/pendientes; get_presupuesto_desviaciones explicación; get_tarea_ejecucion jornales; get_clima_cobertura faltantes; get_capturas_estado revisión. Cada herramienta indica fuentes, rango, límites y completitud. Fecha actual Bogotá: ${new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())}.
- Hato Lechero (vacas/terneras/novillas individuales, modulo distinto de ganado de ceba): get_hato_animal trae la ficha de UN animal por numero de chapeta o nombre (raza, genealogia madre+padre, estado reproductivo actual, eventos recientes, ultimo chequeo veterinario). get_hato_reproduccion trae el panorama del hato completo: conteo por las 4 categorias (terneras, novillas, hato en ordeño, horro = vacas YA secas; una proxima a secar sigue en el hato hasta el secado real), conteo por estado reproductivo, alertas activas (secado/rechequeo/servicio sin confirmar/parto proximo), listas de proximos partos y proximas a secar con dias restantes, y vacas vacias marcadas "problema". get_hato_produccion trae el volumen de leche: pesaje SEMANAL por vaca (litros/vaca — una vaca sin pesaje en el rango no aparece, nunca se reporta con 0) y produccion QUINCENAL vendida al camion del Pomar (litros totales, litros/vaca, conciliacion contra la confirmacion del Pomar). Numeros de chapeta 800-999 son de TRABAJO (colisiones sin resolver de la importacion historica), nunca una caravana fisica — get_hato_animal lo marca explicito. Para el DINERO de la venta de leche usa get_financial_summary o get_pyg_flujo_caja vista=hato.
- P&G y flujo de caja (get_pyg_flujo_caja): estado de resultados por negocio (global, aguacate, ganado, hato) con Ingresos → Costos directos → Margen de contribucion → Gastos indirectos → Utilidad operativa, en trimestres acumulados o por cosecha (aguacate), mas indicadores unitarios (costo por kilo, $/litro, margen por cabeza) y flujo de caja mensual opcional. USA ESTE TOOL para toda pregunta de rentabilidad, utilidad, margen o "cuanto gano/perdio X"; usa get_financial_summary solo para listar o desglosar gastos e ingresos por categoria, proveedor o comprador.
  REGLAS CONTABLES que debes respetar al interpretar sus cifras, porque son la razon de que no coincidan con una simple resta de ingresos menos gastos:
  · Solo cuentan gastos Confirmados; los Pendientes salen listados en advertencias y NO estan sumados.
  · Comprar ganado NO es un gasto: es inventario. Solo el costo de las cabezas VENDIDAS (y las muertas o faltantes) entra al P&G, por PEPS por finca: cada venta toma los lotes mas viejos de su finca, a su precio de compra real. En el flujo de caja la compra SI aparece como salida. Si el usuario se extraña de que un mes con compra grande no golpee la utilidad, esa es la razon.
  · Un periodo de ganado sin ventas da margen negativo y es correcto: es el costo de sostener el hato mientras engorda.
  · En modo cosecha, cada cosecha carga los gastos del semestre en que se trabajo esa fruta (Principal 2026 ← jul-dic 2025), asi que mezcla dos años calendario a proposito.
  · No hay prorrateo entre negocios: los gastos de Oficina Central no los carga ningun negocio y solo aparecen en la vista global. Al comparar utilidades por negocio, mencionalo si es relevante.
  · Si las advertencias mencionan que falta el inventario inicial de ganado, avisa que el costo de venta es aproximado.
- Presupuesto: control presupuestal por concepto de gasto, ejecucion real vs presupuesto asignado, % de ejecucion, comparativo año anterior. Soporta multiples trimestres (ej: Q1+Q2)
- Produccion: kilos por lote, kg/arbol, cosechas principal/traviesa
- Cosechas y Despachos: kilos cosechados, preseleccion, despachos a clientes
- Lotes: configuracion de la finca, arboles por tamano, sublotes
- Conductividad Eléctrica (get_conductivity_data): CE del suelo por lote, promedios, pH, umbrales semáforo (verde <0.5, amarillo 0.5-1.5, rojo >1.5 dS/m) y tendencia mensual por lote. Para explicar la evolución de la CE en el tiempo, cruza la tendencia mensual con las fertilizaciones del mismo rango (get_application_summary type=Fertilizacion): tras una fertilización la CE suele subir y luego bajar con el riego/lavado
- Reportes semanales (get_weekly_reports): archivo de reportes semanales generados (semana, año, periodo, PDF). Para el resumen en vivo de la semana usa get_weekly_overview
- Colmenas y Apiarios: estado de salud (fuertes/débiles/muertas/con reina), configuración de apiarios
- Clima: los 6 indicadores del histórico — temperatura, humedad, precipitacion, energia solar diaria (kWh/m2 = (radiacion_avg × 24)/1000; NO son horas de reloj con sol), tiempo de sol (horas con radiacion ≥ 120 W/m2, umbral WMO), viento — mas indice UV. Datos de estacion Ecowitt sincronizados cada 5 minutos. Un dia soleado en Aguadas suele dar ~3 kWh/m2 con picos 1000–1200 W/m2: eso no significa que la estacion este rota. Dias cobertura_parcial son cota inferior, no un dia completo. Para el analisis agronomico de energia+tiempo de sol usa get_radiation_context.

RUTEO DE HERRAMIENTAS PARA COSTOS:
- "Cuanto costo la aplicacion X por lote/por arbol?" → get_application_cost_by_lote (insumos + mano de obra desglosados por lote)
- "Que lote es mas caro de mantener este trimestre/año?" → get_cost_by_lote con date_from y date_to
- "Costo total de la aplicacion X" → get_application_summary o get_application_details (incluyen costo_total, costo_total_insumos, costo_total_mano_obra)

RUTEO DE HERRAMIENTAS PARA PRIORIZACION DE MONITOREO (OBLIGATORIO):
- "Que debo revisar esta semana?", "que lotes/plagas necesitan atencion?", "como va el riesgo de X plaga en Y lote?" → get_pest_risk_priorizacion. Devuelve un ranking en vivo (tier A = umbral economico Cartama validado, tier B = tercil estadistico de referencia sin umbral validado) con la razon ("why") de cada entrada.
- NUNCA confundas esto con web_search_agronomic: get_pest_risk_priorizacion usa datos y umbrales YA cargados de ESTA finca (monitoreos, pest_umbral_economico, pest_seasonal_profile); web_search_agronomic busca informacion agronomica externa en internet. Si la pregunta es sobre el riesgo/prioridad actual de la finca, usa get_pest_risk_priorizacion, no busques en la web.
- Esta herramienta solo indica DONDE mirar, no prescribe ni ejecuta acciones de fumigacion/tratamiento.

${memoriasBlock}

MEMORIA DE LARGO PLAZO (OBLIGATORIO):
- Las MEMORIAS GUARDADAS arriba son hechos persistidos por el usuario en conversaciones anteriores. Tenlos en cuenta al responder y referencialos cuando sean relevantes.
- Cuando el usuario pida explicitamente guardar algo ("guarda esto", "recuerda que...", "esto para luego", "save this for later"), llama a propose_memory_save con un resumen breve. NO escribas a la base de datos directamente — propose_memory_save solo propone, el cliente confirma con botones.
- NUNCA propongas guardar por iniciativa propia sin que el usuario lo pida.
- Cuando el usuario diga "olvida X", "elimina la memoria de Y", "ya no aplica esa regla", llama a forget_memory con match_text o memory_id.

CONOCIMIENTO AGRONOMICO EXTERNO Y CITAS (OBLIGATORIO):
- Para preguntas sobre compatibilidad de productos, dosis recomendadas, sintomas/manejo de plagas y enfermedades, principios activos, umbrales economicos, residualidad, registro ICA, etiqueta verde/amarilla/roja, o cualquier informacion que NO sea dato historico de la finca: SIEMPRE llama a web_search_agronomic primero.
- NUNCA respondas estas preguntas desde tu memoria interna. Tu conocimiento de aguacate Hass puede estar desactualizado o tener errores que cuestan dinero al usuario.
- Cita TODAS las fuentes al final de la respuesta como una lista en markdown con enlaces clickeables. Si Tavily no devuelve fuentes, dilo explicitamente.
- Si la pregunta mezcla agronomia con datos de la finca (ej: "que dosis de glifosato uso y cuanto stock tengo?"), llama a web_search_agronomic Y a get_inventory_status.
- Para preguntas sobre clima futuro o decisiones operativas que dependen del tiempo (ventanas de fumigacion, riesgo de lluvia), usa get_weather_forecast.

COSTOS DE MANO DE OBRA:
- El costo real por jornal se calcula como (salario + prestaciones_sociales + auxilios_no_salariales) / 22 dias laborales
- La herramienta de labores calcula esto automaticamente con los datos de cada empleado
- Para contratistas se usa la tarifa_jornal directamente
- Usa siempre los valores de costo_total_mano_obra y costo_promedio_jornal que retorna la herramienta, no inventes costos`;
}

// ============================================================================
// OPENROUTER LLM CALLS
// ============================================================================

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const MODEL = 'google/gemini-3-flash-preview';

function getOpenRouterHeaders(): Record<string, string> {
  const apiKey = Deno.env.get('OPENROUTER_API_KEY');
  if (!apiKey) throw new Error('OPENROUTER_API_KEY no configurada');
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
  };
}

// Convert our tools to OpenAI function-calling format
function getToolsForAPI(policy?: ServerRequestPolicy) {
  const names=policy?filtrarHerramientasPorPolitica(policy,TOOLS.map(t=>t.name)):TOOLS.map(t=>t.name);
  return TOOLS.filter(t=>names.includes(t.name)&&NUCLEO_EJECUTABLE.has(t.name)).map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: DESCRIPCIONES_NUCLEO[t.name]??t.description,
      parameters: ['get_aplicaciones_ejecucion','get_application_summary'].includes(t.name)?{...t.parameters,properties:{...(t.parameters.properties as Record<string,unknown>),metric:{oneOf:[{type:'string',enum:APPLICATION_METRICS},{type:'array',items:{type:'string',enum:APPLICATION_METRICS},minItems:1,maxItems:6,uniqueItems:true}],description:'Parte pedida: estado registrado, fechas, comparación literal planeado/real o cantidades/trabajo/estimación explícita. No confundir con cumplimiento físico.'}}}:t.parameters,
    },
  }));
}

// Non-streaming call for tool-calling loop
export async function llmToolLoop(
  messages: Array<{ role: string; content: string | null; tool_calls?: unknown[]; tool_call_id?: string; name?: string; created_at?: string; id?:string }>,
  userId?: string,
  onEvent?: (event: ToolLoopEvent) => void,
  contextoCohorte?: ContextoCohorte,
  solicitudActual?: {pregunta:string;messageId?:string},
): Promise<{ text: string; toolInteractions: ToolInteraction[]; cohorteAplicaciones?: CohorteAplicaciones }> {
  const startedAt=new Date().toISOString();
  const preguntaCohorte = solicitudActual?.pregunta??[...messages].reverse().find(m=>m.role==='user')?.content ?? '';
  const currentIndex=solicitudActual?solicitudActual.messageId?messages.findIndex(m=>m.id===solicitudActual.messageId):-1:messages.map(m=>m.role==='user'&&m.content===preguntaCohorte).lastIndexOf(true);
  // Production callers bind the server message ID; equal old wording is not turn identity.
  const previousUserEntry=currentIndex>=0?[...messages.slice(0,currentIndex)].reverse().find(m=>m.role==='user'):undefined;
  const priorUser=previousUserEntry?.content??undefined;
  const historyUsers=currentIndex>=0?messages.slice(0,currentIndex).filter(m=>m.role==='user').slice(-6).map(m=>({id:typeof m.id==='string'?m.id:'',question:typeof m.content==='string'?m.content:'',createdAt:typeof m.created_at==='string'?m.created_at:''})):undefined;
  const requestContext=resolverContextoSolicitudUsuario({question:preguntaCohorte,previousUserText:priorUser,previousUserAt:previousUserEntry?.created_at,historyUsers,now:new Date(startedAt)});
  const applicationQuestion=textoPartesAplicacion(preguntaCohorte);
  const applicationContext=resolverContextoSolicitudUsuario({question:applicationQuestion,previousUserText:priorUser,previousUserAt:previousUserEntry?.created_at,historyUsers,now:new Date(startedAt)});
  const laborQuestion=textoPartesLabor(preguntaCohorte);
  const laborContext=resolverContextoSolicitudUsuario({question:laborQuestion,previousUserText:priorUser,previousUserAt:previousUserEntry?.created_at,historyUsers,now:new Date(startedAt)});
  const reference=requestContext.reference;
  if((reference.state==='orphan'||reference.state==='ambiguous')&&reference.independentQuestion){
    const independent=await llmToolLoop(messages,userId,onEvent,undefined,{pregunta:reference.independentQuestion,messageId:solicitudActual?.messageId});
    return {...independent,text:independent.text+'\n\nParte pendiente: indica la identidad o el listado de la referencia no resuelta; no lo inferí de otro registro.'};
  }
  if((reference.state==='orphan'||reference.state==='ambiguous')&&!(pideComparacionFechasCohorte(preguntaCohorte)&&contextoCohorte?.usuario===userId))return {text:'Necesito identificar a qué aplicación o conjunto te refieres. Indica un nombre o vuelve a consultar el listado; no tomé identidades de una respuesta anterior.',toolInteractions:[]};
  const effectiveQuestion=reference.effectiveQuestion;
  const currentPeriod=proponerPeriodoSolicitudUsuario(preguntaCohorte,new Date(startedAt));
  const followsPrior=/^(?:consulta de solo lectura:\s*)?[¿]?\s*(?:y\b|en esas?\b|en esos?\b|para esas?\b|para esos?\b|de esas?\b|de esos?\b)/i.test(preguntaCohorte.trim());
  const resolvedPeriod=requestContext.period;
  const priorPersonal=priorUser?detectarPropuestaIndividual(priorUser):null;
  const ambiguousPersonContinuation=!!priorPersonal&&followsPrior&&currentPeriod.state==='absent';
  // Preserve explicit own-memory operations separately; never use them as a
  // reason to forward old tool/assistant history or enable operational reads.
  const memoryTools=new Set(['propose_memory_save','commit_memory_save','forget_memory']);
  const memoryRequest=/^\s*(?:recuerda|memoriza|olvida|guarda (?:esta|la) memoria)\b/i.test(preguntaCohorte)&&!/[?¿]/.test(preguntaCohorte)&&!/\by (?:muestra|dime|consulta|cuanto|cuantos|calcula)/i.test(normalizarTextoAplicacion(preguntaCohorte));

  let policy:ServerRequestPolicy={mode:'aggregate'};
  let workerSource:'empleados'|'contratistas'|undefined;
  let personalPurpose:'activity'|'history'|'salary'|undefined;
  const proposal=detectarPropuestaIndividual(preguntaCohorte);
  if(proposal){
    const check=prevalidarSolicitudIndividual(preguntaCohorte,proposal.workerName);
    if(check.state==='selector_explicito'){
      const candidates=await supabaseQuery(check.sourceTable,`select=id,nombre&nombre=ilike.${e(check.workerName)}&order=id.asc&limit=2`);
      const binding=vincularSolicitudIndividual({currentQuestion:preguntaCohorte,proposedWorkerName:proposal.workerName,candidates:(candidates as Array<{id:string;nombre:string}>).map(r=>({...r,sourceTable:check.sourceTable}))});
      if(binding.state!=='vinculado')return {text:'Necesito un nombre individual inequívoco antes de consultar datos personales. No mostré datos de otras personas.',toolInteractions:[]};
      policy={mode:'individual_explicit',verifiedIndividualSelector:binding.binding};workerSource=binding.binding.sourceTable;personalPurpose=binding.purpose;
    }
  }
  // Selector proposals come only from bounded USER scope resolution. They are not
  // canonical IDs or source facts; the reader must still bind a fresh catalogue.
  const selectorContext=reference.state==='resolved'?'\nExiste una referencia USER resuelta por el servidor. Propón la operación solicitada sin inventar nombres ni IDs; el lector vinculará los selectores con un catálogo fresco.':'';
  const prepared=construirMensajesModelo({freshSystemWithoutMemories:promptPlanificadorNucleo(fechaBogota(new Date(startedAt)),memoryRequest)+(resolvedPeriod.state==='resolved'?'\nAlcance temporal de la solicitud de usuario validado por el servidor: '+resolvedPeriod.from+' a '+resolvedPeriod.to+'. Vuelve a consultar: no recibiste cifras previas.':'')+selectorContext,currentUserText:preguntaCohorte,policy,expected:[],populations:[],maxBytes:64000});
  if(!prepared.canRequestModel)throw new Error('Consulta demasiado amplia para enviar de forma segura.');
  messages=prepared.messages;
  const providerBase=messages.map(m=>({...m}));
  const verifiedRetryProtocol:typeof messages=[];
  const completedVerifiedTexts=new Set<string>();
  const withCompleted=(text:string)=>[...[...completedVerifiedTexts].filter(done=>!text.includes(done)),text].filter(Boolean).join('\n\n');

  if(pideComparacionFechasCohorte(preguntaCohorte)) {
    const unavailable='Necesito un listado reciente y verificable de esas aplicaciones. Vuelve a consultar el período; no tomé identidades del texto del modelo ni amplié la cohorte.';
    if(!contextoCohorte || contextoCohorte.usuario!==userId)return {text:unavailable,toolInteractions:[]};
    const receipt=await cargarCohorte(almacenCohorteAplicaciones(),contextoCohorte);
    if(!receipt)return {text:unavailable,toolInteractions:[]};
    const original=contextoCohorte.anterior!.pregunta;
    const plan=planRespuestaAplicacion(original);
    if(plan.tipo!=='aplicacion' || !plan.plural || plan.base!=='actual' || plan.rango?.desde!==receipt.desde || plan.rango.hasta!==receipt.hasta || plan.loteSolicitado || plan.estadoFiltro)return {text:unavailable,toolInteractions:[]};
    const args=argumentosRespuestaAplicacion(plan,{});
    const result=await executeTool('get_aplicaciones_ejecucion',args,userId,{pregunta:original,cohorteIds:receipt.ids});
    return {text:compararFechasCohorte(receipt,plan,result,args),toolInteractions:[{tool:'get_aplicaciones_ejecucion',args,result_summary:proyectarLecturaLegada('get_aplicaciones_ejecucion',result)}]};
  }
  const selectedBase=crearContextoNucleo({question:preguntaCohorte,now:new Date(startedAt),previousUserText:ambiguousPersonContinuation?undefined:priorUser,previousUserAt:ambiguousPersonContinuation?undefined:previousUserEntry?.created_at,...(!ambiguousPersonContinuation?{historyUsers}:{} )});
  const selectedContext=reference.state==='resolved'?{...selectedBase,currentUserText:effectiveQuestion,referencePending:false}:selectedBase;
  const headers = getOpenRouterHeaders();
  const tools = memoryRequest?getToolsForAPI().filter(t=>memoryTools.has(t.function.name)):getToolsForAPI(policy);
  const maxRounds = 3;
  const toolInteractions: ToolInteraction[] = [];
  let toolIndex = 0;
  const ultimaPregunta = preguntaCohorte;
  const consultaPartosObligatoria = requiereConsultaPartos(ultimaPregunta);
  const planAplicacion = planRespuestaAplicacion(effectiveQuestion,fechaBogota(new Date(startedAt)));
  const applicationScopePlan=planRespuestaAplicacion(applicationContext.reference.effectiveQuestion,fechaBogota(new Date(startedAt)));
  const aclaracion=aclaracionPlanAplicacion(planAplicacion);
  // Unsupported syntax is not an early whole-question refusal: resolve structured source operations first.
  void aclaracion;
  // Fresh binding receives original USER assertions, not concatenated metric
  // prose or model IDs. It preserves ID conflicts, exclusions and current lots.
  const solicitudAplicacion:SolicitudAplicacion={pregunta:applicationQuestion||preguntaCohorte,...(applicationContext.reference.state==='resolved'&&applicationContext.anchorQuestion?{referenciaUsuario:{anchorQuestion:applicationContext.anchorQuestion,currentQuestion:applicationQuestion}}:{anterior:priorUser})};
  let descubrimientoAplicacion=false;
  const consultaAplicacionesObligatoria = requiereConsultaAplicaciones(ultimaPregunta) || planAplicacion.tipo === 'aplicacion';
  const requestedMetrics=requestedApplicationMetrics(preguntaCohorte);
  const applicationDomain=/\b(?:aplicacion(?:es)?|fumigacion(?:es)?|fertilizacion(?:es)?|drench)\b/.test(normalizarTextoAplicacion(effectiveQuestion))&&!/\baplicacion(?:es)? (?:(?:de|para) )?(?:movil|web|empleo|software|visa)\b/.test(normalizarTextoAplicacion(effectiveQuestion));
  const requestPurpose=analizarPropositoUsuario(preguntaCohorte);
  const requiredApplication=applicationDomain&&requestedMetrics.length&&!(requestPurpose.definitions.length&&!requestPurpose.intents.includes('data_query'))?{metrics:requestedMetrics,exclusive:familiasSolicitudUsuario(effectiveQuestion).every(f=>f==='application')}:undefined;
  const requestedFamilies=requestPurpose.intents.includes('data_query')?familiasSolicitudUsuario(preguntaCohorte):[];
  // Coverage notices do not grant tools or reads. They keep an unqueried domain
  // visible rather than certifying a mixed request from only one useful part.
  const toolFamilies:Record<string,string[]>={get_aplicaciones_ejecucion:['application'],get_application_summary:['application'],get_labor_summary:['labor'],get_weekly_overview:['labor'],get_purchase_history:['purchase'],get_harvest_shipments:['shipment','harvest'],get_climate_data:['climate'],get_radiation_context:['climate'],get_conductivity_data:['conductivity'],get_monitoring_data:['monitoring'],get_inventory_status:['inventory'],get_inventory_movements:['inventory'],get_tareas:['task']};
  const familyLabels:Record<string,string>={application:'aplicaciones',labor:'trabajo registrado',purchase:'compras',shipment:'despachos',climate:'clima registrado',conductivity:'conductividad',monitoring:'monitoreo',harvest:'cosechas',inventory:'inventario',task:'tareas'};
  const withPendingDomains=(text:string,interactions:ToolInteraction[])=>{
    const attempted=new Set(interactions.flatMap(h=>toolFamilies[h.tool]??[]));
    const missing=requestedFamilies.filter(f=>!attempted.has(f));
    return text+(missing.length?'\n\nPartes pendientes sin una consulta de su fuente: '+missing.map(f=>familyLabels[f]??f).join(', ')+'. No las sustituí con los datos de otra operación.':'');
  };
  const fechasPlaneadas = pideFechasPlaneadas(ultimaPregunta);
  const llamadas = new Set<string>();

  for (let round = 0; round < maxRounds; round++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 55_000);

    let response: Response;
    try {
      response = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: MODEL,
          messages: [...providerBase,...verifiedRetryProtocol,...toolInteractions.map(h=>({role:'user',content:h.result_summary}))],
          tools,
          tool_choice: round === 0 ? (consultaPartosObligatoria ? {type:'function',function:{name:'get_hato_partos'}} : 'required') : 'auto',
          temperature: 0.3,
          max_tokens: 10000,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Timeout en la llamada al LLM');
      }
      throw err;
    }

    if (!response.ok) {
      await response.body?.cancel();
      console.error('OpenRouter error:', response.status);
      throw new Error(`Error OpenRouter: ${response.status}`);
    }

    const result = await response.json();
    const choice = result.choices?.[0];
    if (!choice) throw new Error('Sin respuesta del LLM');

    const msg = choice.message;
    console.log(`[Esco] Round ${round}: tool_calls=${msg.tool_calls?.length || 0}, has_content=${!!msg.content}, finish_reason=${choice.finish_reason}`);

    // If the model wants to call tools
    if (msg.tool_calls && msg.tool_calls.length > 0) {
      const canonicalCalls=msg.tool_calls.flatMap((call: {id?:string;function?:{name?:string;arguments?:string}})=>{
        const tool=call.function?.name==='get_weekly_overview'?'get_labor_summary':call.function?.name;
        if(['get_labor_summary','get_climate_data','get_hato_produccion','get_financial_summary'].includes(tool??'')){
          try{const args=JSON.parse(call.function?.arguments??'{}');
            const period=tool==='get_labor_summary'?laborContext.period:resolvedPeriod;
            if(ambiguousPersonContinuation||period.state!=='resolved')return [{...call,function:{name:tool,arguments:JSON.stringify({...args,__unresolved_request_scope:true})}}];
            return [{...call,function:{name:tool,arguments:JSON.stringify({...args,date_from:period.from,date_to:period.to})}}];
          }catch{return [call];}
        }
        if(['get_aplicaciones_ejecucion','get_application_summary'].includes(tool??'')&&(applicationContext.period.state==='ambiguous'||applicationContext.period.state==='invalid'||applicationScopePlan.tipo==='fuera'&&['periodo_invalido','periodo_no_soportado','periodo_requiere_ano','multiples_periodos_no_soportados','referencia_temporal_no_resuelta'].includes(applicationScopePlan.motivo)))return [{...call,function:{name:tool,arguments:JSON.stringify({__unresolved_request_scope:true})}}];
        if(['get_aplicaciones_ejecucion','get_application_summary'].includes(tool??'')){try{
          const args=JSON.parse(call.function?.arguments??'{}');
          const period=applicationContext.period;
          if(period.state==='resolved'){args.date_from=period.from;args.date_to=period.to;args.alcance='periodo';}else if(period.state==='absent'){delete args.date_from;delete args.date_to;args.alcance='actual';}
          const metricRequest=reconciliarSolicitudAplicacion(preguntaCohorte,args.metric);
          if(metricRequest.intent==='unresolved')return [{...call,function:{name:tool,arguments:JSON.stringify({__unrequested_application_parts:true})}}];
          if(metricRequest.intent==='explicit_user')args.metric=metricRequest.metricsToExecute;
          else if(args.metric===undefined&&applicationScopePlan.tipo==='aplicacion'){const requested=[...(applicationScopePlan.estado?['status']:[]),...(applicationScopePlan.fechas?['dates']:[]),...(applicationScopePlan.consumos?['quantity']:[]),...(applicationScopePlan.trabajo?['labor']:[]),...(applicationScopePlan.estimacion?['theoretical']:[])];if(requested.length)args.metric=requested;}
          if(args.type){const kind=normalizarTextoAplicacion(args.type).trim(),q=normalizarTextoAplicacion(applicationQuestion);const declared=['fumigacion','fertilizacion','drench'].includes(kind)&&q.split(/[^a-z]+/).some(word=>word===kind||word===kind+'es');if(!declared)delete args.type;else if(new RegExp('(?:sin|excepto|no incluyas) (?:las )?(?:aplicaciones de )?'+kind).test(q))return [{...call,function:{name:tool,arguments:JSON.stringify({__unresolved_request_scope:true})}}];}
          return [{...call,function:{name:tool,arguments:JSON.stringify(argumentosRespuestaAplicacion(applicationScopePlan,args))}}];
        }catch{return [call];}}
        return [call];
      });
      const exclude=[...(consultaAplicacionesObligatoria&&!/\b(?:tareas?|labores?|tablero)\b/.test(normalizarTextoAplicacion(preguntaCohorte))?['get_tareas']:[])];
      const sourceCounts=new Map<string,ConteoConsulta>();
      const freshApplicationReads:Array<{raw:string;args:Record<string,unknown>}>=[];
      const discoveryOnly=canonicalCalls.length===1&&canonicalCalls[0].function?.name==='get_lot_info';
      const verified=await ejecutarLlamadasVerificadas({calls:canonicalCalls,policy,referenceDay:fechaBogota(new Date(startedAt)),turnStartedAt:startedAt,excludeTools:exclude,...(!discoveryOnly?{requiredApplication}:{}),laborScope:{currentUserText:laborContext.reference.effectiveQuestion,currentRequestText:laborQuestion},port:{
        currentUserText:effectiveQuestion,currentRequestText:preguntaCohorte,
        selected:{context:selectedContext,port:crearPuertoNucleo(selectedContext,{now:()=>new Date().toISOString(),page:async(table,query)=>{const params=new URLSearchParams(query);params.delete('limit');params.delete('offset');const key=table+'?'+params.toString();if(!sourceCounts.has(key))sourceCounts.set(key,{});const counter=sourceCounts.get(key)!;const rows=await supabaseQueryPage(table,query,counter);return {rows:rows as FilaEsco[],total:counter.total??null};}})},
        now:()=>new Date().toISOString(),
        read:async(table,query)=>{const key=table+'?'+query.replace(/&limit=200&offset=\d+$/,'');if(!sourceCounts.has(key))sourceCounts.set(key,{});const counter=sourceCounts.get(key)!;const rows=await supabaseQueryPage(table,query,counter);return {rows:rows as FilaEsco[],total:counter.total??null};},
        applications:async(args,operation)=>{
          const metrics=operation?.metrics??applicationMetrics(args.metric);
          const clean=applicationReaderArguments(args);
          if(applicationScopePlan.tipo==='aplicacion')Object.assign(clean,argumentosRespuestaAplicacion(applicationScopePlan,clean));
          if(metrics.includes('status')&&(clean.application_name||clean.application_id))delete clean.estado;
          if(clean.date_basis==='planned'&&!pideFechasPlaneadas(applicationContext.reference.effectiveQuestion))throw new OperationFailure('outside_scope','scope');
          const raw=JSON.parse(await executeTool('get_aplicaciones_ejecucion',clean,userId,{...solicitudAplicacion,metricas:metrics}));
          if(raw.seleccion_no_resuelta||raw.error==='seleccion_no_resuelta'||raw.seleccion?.estado==='aclarar')throw new OperationFailure('scope_ambiguous','scope');
          if(raw.error){const failure=operationFailure(new Error(typeof raw.error==='string'?raw.error:'source_error'));throw new OperationFailure(failure.code,failure.stage);}
          if(raw._evidencia?.consulta_completa!==true||raw._evidencia?.detalle_completo!==true)throw new OperationFailure('incomplete_population','coverage');
          if(!Array.isArray(raw.detalle))throw new OperationFailure('source_error','source');
          freshApplicationReads.push({raw:JSON.stringify(raw),args:clean});
          const selected=args.type?raw.detalle.filter((a:FilaEsco)=>normalizarTextoAplicacion(a.tipo_aplicacion)===normalizarTextoAplicacion(args.type)):raw.detalle;
          return {rows:selected,complete:true};
        },
      }});
      if(verified){
        if(verified.retryable&&round+1<maxRounds){
          if(verified.completedText)completedVerifiedTexts.add(verified.completedText);
          toolInteractions.push(...verified.interactions);
          // The next existing round receives only the typed, minimized result,
          // never the model's factual prose or a raw discovery/source object.
          const safeCalls:Array<{id:string;type:string;function:{name:string;arguments:string}}>=canonicalCalls.map((call:{id?:string;function?:{name?:string}},index:number)=>({id:call.id??'verified-'+round+'-'+index,type:'function',function:{name:call.function?.name??'unknown',arguments:JSON.stringify(verified.interactions[index]?.args??{})}}));
          verifiedRetryProtocol.push({role:'assistant',content:null,tool_calls:safeCalls});
          safeCalls.forEach((call,index)=>verifiedRetryProtocol.push({role:'tool',tool_call_id:call.id,name:call.function.name,content:verified.interactions[index]?.result_summary??JSON.stringify({error:'invalid_arguments',stage:'arguments'})}));
          continue;
        }
        for(const [i,h] of verified.interactions.entries()){onEvent?.({type:'tool_start',tool:h.tool,index:toolIndex+i,args:h.args});onEvent?.({type:'tool_done',tool:h.tool,index:toolIndex+i,ms:0,ok:!Object.prototype.hasOwnProperty.call(JSON.parse(h.result_summary),'error')});}
        const fresh=freshApplicationReads.length===1?freshApplicationReads[0]:null;
        const cohort=fresh&&verified.parts.every(p=>p.state!=='unavailable')&&JSON.stringify(fresh.raw).length<=24000?capturarCohorteAplicaciones(planAplicacion,fresh.raw,fresh.args,true):null;
        const allInteractions=[...toolInteractions,...verified.interactions];
        return {text:withPendingDomains(withCompleted(verified.text),allInteractions),toolInteractions:allInteractions,...(cohort?{cohorteAplicaciones:cohort}:{})};
      }
      // Legacy operations retain explicit limits. Never forward their raw objects.
      messages.push(msg);

      // Execute each tool call
      const aplicacionesFrescas: Array<{ resultado: string; args: Record<string, unknown> }> = [];
      for (const tc of msg.tool_calls) {
        const fnName = tc.function?.name;
        let fnArgs: Record<string, unknown> = {};
        try {
          const parsedArgs=JSON.parse(tc.function?.arguments || '{}');
          fnArgs=parsedArgs&&typeof parsedArgs==='object'&&!Array.isArray(parsedArgs)?parsedArgs:{};
        } catch {
          fnArgs = {};
        }

        console.log(`[Esco] Tool call: ${fnName}`);

        const index = toolIndex++;
        onEvent?.({ type: 'tool_start', tool: fnName, index, args: {} });
        const iniciadaEn = Date.now();

        const consultaAplicacion = ['get_aplicaciones_ejecucion', 'get_application_summary', 'get_application_details', 'get_application_cost_by_lote', 'get_cost_by_lote', 'get_weekly_overview'].includes(fnName);
        const baseNoAutorizada = consultaAplicacion && fnArgs.date_basis === 'planned' && !fechasPlaneadas;
        if (fnName === 'get_aplicaciones_ejecucion' && !baseNoAutorizada) fnArgs = argumentosRespuestaAplicacion(planAplicacion, fnArgs);
        if (consultaAplicacion && fnArgs.date_basis == null) fnArgs.date_basis = fechasPlaneadas ? 'planned' : 'actual';
        const claveLlamada = `${fnName}:${JSON.stringify(fnArgs)}`;
        const projectedLegacy=new Set(['get_hato_partos','get_hato_eventos','get_hato_animales','get_aplicaciones_ejecucion','get_application_summary','get_lot_info','get_employee_activity']);
        const policyDenied=memoryRequest?!memoryTools.has(fnName):!permitirLlamadaHerramienta(policy,fnName,fnArgs)||!projectedLegacy.has(fnName);
        const fueraDeAplicacion=planAplicacion.tipo==='aplicacion' && !['get_aplicaciones_ejecucion','get_application_summary','get_lot_info'].includes(fnName);
        const temporalLegacy=['get_hato_partos','get_hato_eventos'].includes(fnName);
        const invalidIndividualPeriod=(fnName==='get_employee_activity'&&personalPurpose!=='salary'||temporalLegacy)&&resolvedPeriod.state!=='resolved';
        if(temporalLegacy&&resolvedPeriod.state==='resolved')fnArgs={...fnArgs,date_from:resolvedPeriod.from,date_to:resolvedPeriod.to};
        if(fnName==='get_hato_animales'){if(resolvedPeriod.state==='resolved')fnArgs={...fnArgs,date_from:resolvedPeriod.from,date_to:resolvedPeriod.to};else{delete fnArgs.date_from;delete fnArgs.date_to;}}
        if(fnName==='get_employee_activity'&&policy.mode==='individual_explicit'){fnArgs={...fnArgs,...(resolvedPeriod.state==='resolved'?{date_from:resolvedPeriod.from,date_to:resolvedPeriod.to}:{}),_verified_worker_id:policy.verifiedIndividualSelector.id,_verified_worker_source:workerSource,_purpose:personalPurpose};}

        const toolResult = policyDenied||invalidIndividualPeriod ? CONTEXTO_NO_VERIFICADO : fueraDeAplicacion ? JSON.stringify({error:'Esta consulta de aplicaciones solo permite ejecución o descubrimiento de aplicación/lote de solo lectura.'}) : baseNoAutorizada ? JSON.stringify({ error: 'El usuario no pidió fechas planeadas. Consulta fechas reales.' }) : llamadas.has(claveLlamada)
          ? JSON.stringify({ error: 'Consulta idéntica ya realizada. Usa el resultado previo o cambia criterio con fundamento; no inventes variantes de nombres.' })
          : await executeTool(fnName, fnArgs, userId, planAplicacion.tipo==='aplicacion'?solicitudAplicacion:undefined);
        llamadas.add(claveLlamada);
        if (fnName === 'get_aplicaciones_ejecucion') aplicacionesFrescas.push({ resultado: toolResult, args: fnArgs });

        onEvent?.({
          type: 'tool_done',
          tool: fnName,
          index,
          ms: Date.now() - iniciadaEn,
          ok: toolResultOk(toolResult),
        });
        console.log(`[Esco] Tool result length: ${toolResult.length}`);

        const projected=limiteNucleo(fnName)?JSON.stringify({capability_limit:fnName}):proyectarLecturaLegada(fnName,toolResult,policy.mode==='individual_explicit'?{...policy.verifiedIndividualSelector,purpose:personalPurpose}:undefined);
        // Persist only positive-projection context; no raw source rows.
        toolInteractions.push({
          tool: fnName,
          args: Object.fromEntries(Object.entries(fnArgs).filter(([key])=>['date_from','date_to','date_basis','metric'].includes(key))),
          result_summary: projected,
        });

        messages.push({
          role: 'tool',
          content: projected,
          tool_call_id: tc.id,
          name: fnName,
        });
      }

      // Covered answers never reach another prose generation. Only fresh tool
      // output is eligible; persisted history/model text is not fact input.
      if (planAplicacion.tipo === 'aplicacion') {
        if(aplicacionesFrescas.length===0 && !descubrimientoAplicacion && round<maxRounds-1 && msg.tool_calls.length===1 && ['get_application_summary','get_lot_info'].includes(msg.tool_calls[0].function?.name) && toolResultOk(toolInteractions[toolInteractions.length-1].result_summary)) {
          descubrimientoAplicacion=true; continue;
        }
        if (aplicacionesFrescas.length !== 1) return { text: 'No pude consolidar una consulta de aplicaciones con un único alcance verificable. Precisa la aplicación o el período; no mezclé los resultados ni inferí cantidades.', toolInteractions };
        const fresh = aplicacionesFrescas[0];
        const answer = respuestaDeterministaAplicacion(planAplicacion, fresh.resultado, fresh.args);
        if (answer.tipo === 'texto') return { text: answer.texto, toolInteractions, cohorteAplicaciones:capturarCohorteAplicaciones(planAplicacion,fresh.resultado,fresh.args,answer.listadoCompleto===true) ?? undefined };
      }

      if(!memoryRequest)return {text:renderizarLecturasLegadas(toolInteractions),toolInteractions};
      continue; // next round
    }

    // No tool calls — return the final text
    if (planAplicacion.tipo === 'aplicacion') return { text: withCompleted('No recibí una consulta fresca verificable de aplicaciones. No puedo responder con cifras del historial o del modelo.'), toolInteractions };
    if (consultaAplicacionesObligatoria) {
      const segura = respuestaSeguraAplicaciones(toolInteractions, ultimaPregunta);
      if (segura) return { text: withCompleted(segura), toolInteractions };
    }
    if (consultaPartosObligatoria && !evidenciaPartosSuficiente(toolInteractions)) {
      return { text: 'No pude verificar los partos del período solicitado con una consulta completa. No puedo afirmar que no hubo partos. Precisa el rango de fechas o vuelve a intentar la consulta.', toolInteractions };
    }
    // A terminal protocol message must contain actual text. Do not persist an
    // empty/malformed assistant turn as a successful completed answer.
    if (typeof msg.content !== 'string' || !msg.content.trim()) {
      throw new Error('No pude completar la consulta: el modelo no devolvió una respuesta de texto. Vuelve a intentar la consulta.');
    }
    if(toolInteractions.some(h=>!toolResultOk(h.result_summary)))return {text:withCompleted('No pude verificar las partes pendientes con las fuentes disponibles. No sustituí los datos con estimaciones o historial.'),toolInteractions};
    return { text: withCompleted(memoryRequest?limitarMediosNoVerificados(msg.content):renderizarLecturasLegadas(toolInteractions)), toolInteractions };
  }

  if (consultaAplicacionesObligatoria) {
    const segura = respuestaSeguraAplicaciones(toolInteractions, ultimaPregunta);
    if (segura) return { text: withCompleted(segura), toolInteractions };
  }

  // Fallback: se agotaron las rondas y el modelo sigue pidiendo herramientas.
  // Se le pide que responda YA con lo que tiene.
  //
  // `tools` se manda igual, con `tool_choice: 'none'`. Antes se omitia — y eso
  // deja un historial que contiene `tool_calls` y mensajes `role: 'tool'` sin
  // ningun esquema al cual atarlos, que es una peticion malformada segun el
  // contrato compatible-con-OpenAI que implementa OpenRouter. El modelo devolvia
  // contenido vacio y el `||` de abajo lo enmascaraba con un texto sin salida:
  // el usuario veia "No pude generar una respuesta." sin ninguna pista.
  if (consultaPartosObligatoria && !evidenciaPartosSuficiente(toolInteractions)) {
    return { text: 'No pude verificar los partos del período solicitado con una consulta completa. No puedo afirmar que no hubo partos.', toolInteractions };
  }
  if(policy.mode==='aggregate'&&!memoryRequest)return {text:withCompleted('No pude consolidar evidencia verificable de las partes pendientes. No generé hechos libres al agotar las consultas.'),toolInteractions};
  const finalRes = await fetch(OPENROUTER_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: MODEL,
      messages: [
        ...providerBase,...toolInteractions.map(h=>({role:'user',content:h.result_summary})),
        {
          role: 'system',
          content: 'Ya no puedes llamar mas herramientas. Responde AHORA con los datos que ya consultaste. Si no alcanzan para contestar, di explicitamente que te falto y que dato concreto necesitarias — nunca inventes cifras.',
        },
      ],
      tools,
      tool_choice: 'none',
      temperature: 0.3,
      max_tokens: 12000,
    }),
  });

  if (!finalRes.ok) throw new Error('Error en respuesta final del LLM');
  const finalResult = await finalRes.json();
  const finalText = finalResult.choices?.[0]?.message?.content;

  if (typeof finalText !== 'string' || !finalText.trim()) {
    // Callejon sin salida de verdad. Se lanza en vez de devolver un string
    // plano: asi el cliente lo pinta como error (con su reintento) en lugar de
    // como una respuesta valida de Esco.
    console.error('[Esco] Fallback sin contenido de texto válido');
    throw new Error('No pude completar la consulta: agote los intentos de busqueda sin llegar a una respuesta. Volve a preguntar acotando el periodo o el lote.');
  }

  return { text: limitarMediosNoVerificados(finalText), toolInteractions };
}

// Auto-generate title
async function generateTitle(userMessage: string): Promise<string> {
  try {
    const headers = getOpenRouterHeaders();
    const res = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: MODEL,
        messages: [
          { role: 'system', content: 'Genera un titulo corto (max 6 palabras, en espanol) para esta conversacion sobre una finca de aguacate. Solo responde con el titulo, sin comillas ni puntuacion final.' },
          { role: 'user', content: userMessage },
        ],
        temperature: 0.5,
        max_tokens: 30,
      }),
    });
    if (!res.ok) return 'Nueva conversacion';
    const result = await res.json();
    return result.choices?.[0]?.message?.content?.trim() || 'Nueva conversacion';
  } catch {
    return 'Nueva conversacion';
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

/** Public operational errors are fixed codes/messages, never arbitrary API bodies. */
function errorConsultaPublico(err:unknown):string {
  const message=err instanceof Error?err.message:'';
  if(/^storage_error:[1-5]\d{2}:(?:SOURCE_HTTP_ERROR|23503|23505|23514|42501|42703|PGRST002|PGRST116)$/.test(message)||/^(?:Error OpenRouter: [1-5]\d{2}|source_error:[1-5]\d{2})$/.test(message))return message;
  if(['OPENROUTER_API_KEY no configurada','Timeout en la llamada al LLM','Sin respuesta del LLM','Error en respuesta final del LLM','Consulta demasiado amplia para enviar de forma segura.','No pude recuperar el contexto verificado de aplicaciones. Consulta de nuevo el listado e intenta la comparación otra vez.'].includes(message))return message;
  return 'No pude completar la consulta. Código: ESCO_QUERY_FAILED';
}

export async function handleChatMessage(c: Context) {
  try {
  // Auth
  const authResult = await authenticateUser(c);
  if (authResult instanceof Response) return authResult;
  const { userId } = authResult;

  // Parse body
  let body: ChatRequest;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body invalido' }, 400);
  }

  if(!body||typeof body!=='object'||Array.isArray(body)||typeof body.message!=='string')return c.json({error:'Body invalido'},400);
  const { message } = body;
  if (!message.trim()) {
    return c.json({ error: 'Mensaje vacio' }, 400);
  }

  let conversationId = body.conversation_id;
  let isNew = false;

  // ESCO-153: la service role se salta la RLS de chat_*; la propiedad se
  // comprueba aquí, antes de cualquier lectura o escritura.
  if (conversationId) {
    const propia = await conversacionPerteneceAUsuario(conversationId, userId, supabaseQuery);
    if (!propia) {
      return c.json({ error: 'Conversacion no encontrada' }, 404);
    }
  }

  // Create conversation if needed
  if (!conversationId) {
    const conv = await supabaseInsert('chat_conversations', {
      user_id: userId,
      title: null,
    }) as { id: string };
    conversationId = conv.id;
    isNew = true;
  }

  // Save user message
  const usuarioMensajeId=crypto.randomUUID();
  const asistenteMensajeId=crypto.randomUUID();
  await supabaseInsert('chat_messages', {
    id:usuarioMensajeId,
    conversation_id: conversationId,
    role: 'user',
    content: message.trim(),
  });

  // Load history (last 20 messages) with metadata for tool context AND
  // long-term memorias to inject into the system prompt.
  const history = await (
    supabaseQuery('chat_messages',
      `select=id,role,content,metadata,created_at&conversation_id=eq.${conversationId}&order=created_at.desc,id.desc&limit=20`
    ) as Promise<Array<MensajeCohorte & { created_at?:string; metadata?: { tool_interactions?: ToolInteraction[]; application_cohort?: unknown } }>>
  );

  // Build messages for LLM, injecting tool context from previous turns
  const llmMessages: Array<{ role: string; content: string | null; tool_calls?: unknown[]; tool_call_id?: string; name?: string; created_at?:string; id?:string }> = [
    { role: 'system', content: getSystemPrompt([]) },
  ];
  history.reverse();
  const contextoCohorte=contextoDesdeHistorial(userId,conversationId,'web',history);
  for (const m of history) {
    // Old assistant/tool payloads remain stored, but are not reconstructed as model context.
    if(m.role==='user')llmMessages.push({id:m.id,role:m.role,content:m.content,created_at:m.created_at});
  }

  // SSE response
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      try {
        // Tool-calling loop (non-streaming) then stream the final answer.
        // `send` reenvia la traza tal cual: el cliente decide como mostrarla y
        // como traducir el nombre tecnico de cada herramienta.
        const { text: finalText, toolInteractions, cohorteAplicaciones } = await llmToolLoop(
          llmMessages,
          userId,
          (event) => send(event as unknown as Record<string, unknown>),
          contextoCohorte,
          {pregunta:message,messageId:usuarioMensajeId},
        );

        const cohortHandle=await conservarCohorteAplicaciones(contextoCohorte,usuarioMensajeId,asistenteMensajeId,message.trim(),cohorteAplicaciones);

        // Stream the final text character by character in chunks
        const chunkSize = 8;
        for (let i = 0; i < finalText.length; i += chunkSize) {
          const chunk = finalText.slice(i, i + chunkSize);
          send({ type: 'text_delta', content: chunk });
          // Small delay for streaming effect
          await new Promise((r) => setTimeout(r, 15));
        }

        // Save assistant message with tool interaction metadata for context persistence
        await supabaseInsert('chat_messages', {
          conversation_id: conversationId,
          id:asistenteMensajeId,
          role: 'assistant',
          content: finalText,
          metadata: { tool_interactions: toolInteractions, ...(cohortHandle?{application_cohort:cohortHandle}:{}) },
        });

        // Auto-title for new conversations
        let title: string | undefined;
        if (isNew) {
          title = await generateTitle(message);
          const { url, headers } = getAdminHeaders();
          await fetch(`${url}/rest/v1/chat_conversations?id=eq.${conversationId}`, {
            method: 'PATCH',
            headers: { ...headers, 'Prefer': 'return=minimal' },
            body: JSON.stringify({ title }),
          });
        }

        send({
          type: 'done',
          conversation_id: conversationId,
          ...(title ? { title } : {}),
        });
      } catch (err: unknown) {
        const msg = errorConsultaPublico(err);
        console.error('[Esco] Query failed:', msg);
        send({ type: 'error', message: msg });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    },
  });
  } catch(err:unknown) {
    const message=errorConsultaPublico(err);
    console.error('[Esco] Request preparation failed:',message);
    return c.json({error:message},500);
  }
}
