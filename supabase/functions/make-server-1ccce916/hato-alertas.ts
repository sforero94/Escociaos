// ARCHIVO: supabase/functions/make-server-1ccce916/hato-alertas.ts
// GENERADO por docs/hato/regenerar-copias-hato-alertas.py -- NUNCA edites este
// archivo a mano. Editá `src/utils/hatoAlertas.ts` y volvé a correr el script.
//
// POR QUÉ EXISTE ESTE DUPLICADO: el tick de alertas (`POST
// .../hato/alertas/tick`, `hato-alertas-tick.ts`) corre en el árbol de
// despliegue de la edge function y no puede importar desde `src/utils/` --
// cruzaría la frontera del árbol de despliegue de Deno. Misma restricción
// que ya produjo `calculos-hato.ts`/`priorizacion-scouting.ts` y las copias
// de `importHato/`.
//
// Contenido idéntico al original salvo los especificadores de import
// (reescritos para Deno: `@/utils/calculosHato` -> `./calculos-hato.ts`,
// `@/utils/importHato/overridesChapeta` -> `./importHato/overridesChapeta.ts`).
// `src/__tests__/hatoAlertasParidadServidor.test.ts` corre este mismo script
// en modo `--check` y falla si alguien hand-editó esta copia.

// ARCHIVO: utils/hatoAlertas.ts
// DESCRIPCIÓN: Motor de lógica pura del motor de alertas del Hato Lechero
// (S6 del plan docs/plan_hato_lechero_module.md — ver §6 Épica C, §7.3).
//
// Módulo PURO: no importa el cliente de Supabase, Deno, ni nada de
// React/navegador. Toda función que depende de "hoy"/"ahora" recibe la fecha
// (u hora) de referencia como parámetro — mismo contrato que
// `calculosHato.ts` (S2) y `priorizacionMonitoreo.ts`. Esto permite que el
// endpoint del tick (`hato-alertas-tick.ts`) y los tests unitarios usen
// exactamente esta misma lógica sin reimplementarla.
//
// Este archivo SÍ importa `@/utils/calculosHato` (reutiliza
// `derivarEstadoReproductivo` — las 4 de las 5 reglas de alerta reproductivas
// ya están derivadas ahí, este motor no las vuelve a calcular) y
// `@/utils/importHato/overridesChapeta` (para saber cuándo una chapeta es un
// número de trabajo provisional, nunca un dato real). Por eso NO es una copia
// byte-idéntica en el servidor (a diferencia de `calculosHato.ts`) — el
// mirror Deno-side reescribe esos dos especificadores de import, mismo
// patrón que `docs/hato/regenerar-copias-importhato.py` usa para
// `src/utils/importHato/*.ts`. Ver `docs/hato/regenerar-copias-hato-alertas.py`.
//
// Las 5 reglas y el formato EXACTO de `regla_clave` (idempotencia,
// `UNIQUE` en `hato_alertas.regla_clave`, migración 056) vienen del plan §7.3:
//
//   secado_due                 -> `secado:{animal_id}:{fecha_servicio}`
//   tratamiento_paso            -> `ttto:{paso_id}`
//   rechequeo_due               -> `rechq:hato:{ultimo_chequeo_fecha}`  (DE HATO, no por animal)
//   servicio_sin_confirmacion   -> `servconf:{animal_id}:{fecha_servicio}`
//   parto_proximo               -> `parto:{animal_id}:{fecha_servicio}`
//
// `{animal_id}` es el UUID de `hato_animales.id`, NUNCA `numero` — la
// migración 066 (CLAUDE.md, "Identity model & renumeración") degradó
// `numero` a un atributo mutable ("chapeta actual"); la identidad real
// siempre fue `hato_animales.id`. Usar `numero` en la clave de idempotencia
// rompería la idempotencia el día que Martha re-numere el hato completo.
//
// CUANDO UNA REGLA CAMBIA DE GRANULARIDAD, sus alertas viejas quedan
// huérfanas: nadie las vuelve a generar (la clave nueva es otra) y nadie las
// cierra, así que siguen escalando para siempre. Pasó con `rechequeo_due` al
// pasar de `rechq:{animal_id}:{fecha}` a `rechq:hato:{fecha}` — 36 filas
// atascadas el 2026-09-07/09, 182 mensajes por un solo evento. El BLOQUE 3c
// las retira solas: compara la clave de cada alerta ABIERTA contra la forma
// VIGENTE de su regla y marca `descartada` la que ya no corresponde. Ver ahí
// por qué el mecanismo es conservador y qué nunca toca.
//
// Regla dura del dueño (cuarta ronda de decisiones, ver CLAUDE.md
// "Provisional-period guardrails"): un mensaje de alerta SIEMPRE lidera con
// el NOMBRE, nunca con un número provisional (800-999) ni con la ausencia de
// número — Fernando lee la chapeta FÍSICA en el corral, y un número de
// trabajo no le sirve para identificar al animal. Ver `nombrePresentacionAnimal`.
//
// Umbrales de negocio (ventanas, días) SIEMPRE vienen de `HatoConfig`/
// `hato_alertas_config` — cero constantes de negocio hardcodeadas aquí. Las
// únicas tres constantes de este archivo (`HORAS_MINIMAS_REENVIO`,
// `INTENTOS_MAXIMOS_REENVIO`, `DIAS_EXPIRACION_ALERTA`) son mecanismos
// TÉCNICOS anti-spam del propio diseño del motor (plan §7.3: "reenvío solo
// si pasaron ≥48h y `intentos < 3`"; el límite de 14 días de expiración
// también es texto plano del plan, no una fila de `hato_config` sembrada por
// ninguna migración existente) — no son un parámetro de negocio editable por
// Gerencia como sí lo es `hato_alertas_config.horas_escalamiento`.

import {
  derivarEstadoReproductivo,
  type EstadoActualHatoRow,
  type EstadoReproductivo,
  type HatoConfig,
} from './calculos-hato.ts';
import { esNumeroProvisional } from './importHato/overridesChapeta.ts';

// ============================================================================
// Tipos compartidos
// ============================================================================

export type TipoAlertaHato =
  | 'secado_due'
  | 'tratamiento_paso'
  | 'rechequeo_due'
  | 'servicio_sin_confirmacion'
  | 'parto_proximo';

/** Espejo del CHECK de `hato_alertas.estado` (migración 056). */
export type EstadoAlertaHato =
  | 'pendiente'
  | 'enviada'
  | 'respondida'
  | 'confirmada'
  | 'descartada'
  | 'escalada'
  | 'expirada';

/** Fila de `v_hato_estado_actual` que este motor consume, más los campos de
 * identidad (`animal_id`, `numero`, `nombre`) que la vista también expone
 * pero que `EstadoActualHatoRow` (consumido por `derivarEstadoReproductivo`)
 * no necesita. */
export interface AnimalHatoParaAlertas extends EstadoActualHatoRow {
  animal_id: string;
  numero: number | null;
  nombre: string | null;
}

/** Un paso de tratamiento aún sin ejecutar (`hato_tratamiento_pasos.fecha_ejecutada
 * IS NULL`, migración 055), con la identidad del animal ya resuelta por el
 * caller (join con `hato_tratamientos` + `hato_animales`) — este motor no
 * hace joins, solo consume filas ya planas. */
export interface PasoTratamientoPendienteInput {
  paso_id: string;
  animal_id: string;
  numero: number | null;
  nombre: string | null;
  fecha_programada: string;
  descripcion: string | null;
}

/** Forma insertable en `hato_alertas` (sin `id`/`estado`/`created_at`, que
 * decide el caller con acceso a la base — este motor solo decide QUÉ alertas
 * corresponde generar y con qué `regla_clave`/mensaje). */
export interface AlertaGenerada {
  tipo: TipoAlertaHato;
  /** `null` en las alertas DE HATO (`rechequeo_due`), que no cuelgan de
   * ningún animal en particular -- `hato_alertas.animal_id` es nullable
   * (verificado contra producción), así que esto no necesita migración. */
  animal_id: string | null;
  regla_clave: string;
  fecha_programada: string;
  datos: Record<string, unknown>;
  mensaje: string;
}

// ============================================================================
// BLOQUE 1 — Presentación del animal en los mensajes (regla del dueño, V14+)
// ============================================================================

/**
 * Texto de presentación de un animal para los mensajes de Telegram.
 *
 * Regla dura (cuarta ronda de decisiones del dueño, ver CLAUDE.md
 * "Provisional-period guardrails"): cuando la chapeta es un número de
 * trabajo provisional (800-999, `esNumeroProvisional`) o directamente no
 * existe, el mensaje SIEMPRE lidera con el NOMBRE — nunca con el número.
 * Fernando identifica al animal por la chapeta física que lleva puesta en la
 * oreja; un número provisional no corresponde a ninguna chapeta real y
 * mandarlo como si lo fuera lo mandaría a buscar una vaca que no existe.
 *
 * Cuando el número SÍ es una chapeta real, número y nombre van siempre
 * juntos (plan §7.3, "anti-fatiga... número + nombre siempre juntos").
 */
export function nombrePresentacionAnimal(nombre: string | null, numero: number | null): string {
  const numeroEsReal = numero !== null && !esNumeroProvisional(numero);
  if (numeroEsReal) {
    return nombre ? `Vaca ${numero} (${nombre})` : `Vaca ${numero}`;
  }
  // Chapeta provisional o ausente -- el nombre lidera, nunca el número.
  if (nombre) return nombre;
  if (numero !== null) {
    return `el animal de chapeta provisional ${numero} (sin nombre registrado en la ficha)`;
  }
  return 'un animal sin identificar en su ficha (revisar hato_animales)';
}

// ============================================================================
// BLOQUE 2 — Constructor de mensajes
// ============================================================================

/** Datos de contexto que el mensaje de cada tipo de alerta necesita. Todos
 * los campos de fecha/descripción son opcionales porque cada `tipo` solo usa
 * un subconjunto -- `construirMensajeAlerta` documenta cuál. */
export interface ContextoMensajeAlerta {
  tipo: TipoAlertaHato;
  nombre: string | null;
  numero: number | null;
  fecha_secar?: string | null;
  fecha_probable_parto?: string | null;
  fecha_servicio?: string | null;
  ultimo_chequeo_fecha?: string | null;
  /** Solo `rechequeo_due`: cuántas vacas comparten ese `ultimo_chequeo_fecha`
   * -- esa alerta es de hato, así que su mensaje nombra el conteo y la fecha,
   * nunca un animal. */
  vacas_count?: number;
  descripcion_paso?: string | null;
  fecha_programada?: string | null;
  /** Solo `tratamiento_paso`: el "hoy" del tick (`fechaReferencia`), para que
   * el texto distinga un paso que vence HOY de uno ya VENCIDO. El selector de
   * `generarAlertasPendientes` dispara con `fecha_programada <= fechaReferencia`,
   * así que un paso atrasado entra igual que uno del día -- sin esta fecha el
   * mensaje afirmaría "para hoy" al lado de una fecha de hace dos meses
   * (ocurrió en producción el 2026-09-09). Ausente => no se afirma vencimiento. */
  fecha_referencia?: string | null;
}

/**
 * Construye el texto del mensaje de Telegram para una alerta, según su
 * `tipo` (plan §6 Épica C, C1-C3/C5). El caller (bot) agrega el
 * `InlineKeyboard` [Sí / Todavía no / Otra cosa] -- este motor solo produce
 * el texto, nunca decide botones ni destinatarios.
 */
export function construirMensajeAlerta(ctx: ContextoMensajeAlerta): string {
  const presentacion = nombrePresentacionAnimal(ctx.nombre, ctx.numero);
  switch (ctx.tipo) {
    case 'secado_due':
      return `${presentacion} se debe secar hoy (fecha programada: ${ctx.fecha_secar ?? 'sin fecha registrada'}). ¿Ya se secó?`;
    case 'tratamiento_paso': {
      // El texto depende de la fecha: la regla dispara con
      // `fecha_programada <= fechaReferencia`, así que un paso ATRASADO llega
      // por el mismo camino que uno del día. Sin fecha de referencia no se
      // afirma vencimiento -- afirmar "venció" sin con qué compararlo sería
      // inventar, el mismo criterio de "sin dato, nunca 0" del resto del módulo.
      const programada = ctx.fecha_programada;
      const vencido =
        programada != null && ctx.fecha_referencia != null && programada < ctx.fecha_referencia;
      const cuando = vencido
        ? `VENCIDO desde el ${programada}`
        : `programado para hoy (${programada ?? 'sin fecha registrada'})`;
      return (
        `Recordatorio: ${presentacion} tiene un paso de tratamiento ${cuando}` +
        `${ctx.descripcion_paso ? `: "${ctx.descripcion_paso}"` : ''}. ¿Ya se hizo?`
      );
    }
    case 'rechequeo_due': {
      // Alerta DE HATO: el chequeo es un evento de rebaño, así que el mensaje
      // nombra el conteo y la fecha -- nunca `presentacion`, que describe a un
      // animal. Ver la nota de agrupación en `generarAlertasPendientes`.
      const vacas = ctx.vacas_count ?? 1;
      const sujeto = vacas === 1 ? '1 vaca necesita' : `${vacas} vacas necesitan`;
      return `${sujeto} rechequeo veterinario (último chequeo: ${ctx.ultimo_chequeo_fecha ?? 'sin registro'}). ¿Ya se hizo el rechequeo?`;
    }
    case 'servicio_sin_confirmacion':
      return `${presentacion} fue servida el ${ctx.fecha_servicio ?? 'fecha desconocida'} y no hay confirmación de preñez. ¿Ya se confirmó o hay alguna novedad?`;
    case 'parto_proximo':
      return `${presentacion} tiene parto probable el ${ctx.fecha_probable_parto ?? 'fecha desconocida'} (próximo). ¿Alguna novedad?`;
    default: {
      const _exhaustivo: never = ctx.tipo;
      return _exhaustivo;
    }
  }
}

// ============================================================================
// BLOQUE 3 — Generación de alertas (fase "generar" del tick, plan §7.3)
// ============================================================================

// ----------------------------------------------------------------------------
// Formato EXACTO de `regla_clave` por tipo -- UNA sola definición, reutilizada
// tanto por `generarAlertasPendientes` (esta sección) como por
// `resumirCoberturaAlertas` (instrumentación, bloque 3b más abajo) para que
// las dos jamás puedan calcular una clave distinta para la misma regla.
// ----------------------------------------------------------------------------
function claveAlertaSecadoDue(animalId: string, fechaServicio: string): string {
  return `secado:${animalId}:${fechaServicio}`;
}
/** `rechequeo_due` es la única regla DE HATO: su clave no lleva `animal_id`,
 * lleva el literal `hato` -- una alerta por `ultimo_chequeo_fecha`, no por
 * animal. Compartida con `resumirCoberturaAlertas` (bloque 3b) para que las
 * dos jamás calculen una clave distinta para la misma regla. */
function claveAlertaRechequeoDue(ultimoChequeoFecha: string): string {
  return `rechq:hato:${ultimoChequeoFecha}`;
}
function claveAlertaServicioSinConfirmacion(animalId: string, fechaServicio: string): string {
  return `servconf:${animalId}:${fechaServicio}`;
}
function claveAlertaPartoProximo(animalId: string, fechaServicio: string): string {
  return `parto:${animalId}:${fechaServicio}`;
}
function claveAlertaTratamientoPaso(pasoId: string): string {
  return `ttto:${pasoId}`;
}

function agregarSiNueva(
  acumulado: AlertaGenerada[],
  reglasExistentes: ReadonlySet<string>,
  candidata: AlertaGenerada,
): void {
  // `reglasExistentes` refleja tanto el UNIQUE(regla_clave) de la tabla (el
  // INSERT real usa ON CONFLICT DO NOTHING como red de seguridad última)
  // como una regeneración: si la condición que dispara la alerta sigue
  // vigente día tras día (ej. servicio_sin_confirmacion, mientras no haya
  // confirmación), la MISMA regla_clave se recalcularía cada tick -- filtrar
  // aquí evita reintentar un INSERT que la base rechazaría de todas formas y
  // mantiene el conteo de "generadas" fiel a lo que de verdad es nuevo.
  if (reglasExistentes.has(candidata.regla_clave)) return;
  acumulado.push(candidata);
}

/**
 * Fase "generar" del tick diario (plan §7.3): recorre el hato + los pasos de
 * tratamiento pendientes y produce la lista de alertas NUEVAS a insertar.
 *
 * Reutiliza `derivarEstadoReproductivo` (S2) para las 4 reglas reproductivas
 * (`secado_due`, `rechequeo_due`, `servicio_sin_confirmacion`,
 * `parto_proximo`) -- este motor NO vuelve a calcular esos umbrales, serían
 * dos fuentes de verdad sobre la misma pregunta. La quinta regla
 * (`tratamiento_paso`) no tiene equivalente en `calculosHato.ts` porque no
 * depende del ciclo reproductivo -- se evalúa directo sobre los pasos
 * pendientes que trae el caller.
 */
export function generarAlertasPendientes(
  animales: AnimalHatoParaAlertas[],
  pasosPendientes: PasoTratamientoPendienteInput[],
  config: HatoConfig,
  reglasExistentes: ReadonlySet<string>,
  fechaReferencia: string,
): AlertaGenerada[] {
  const alertas: AlertaGenerada[] = [];
  // `rechequeo_due` se agrupa: ver el bucle que emite estas alertas después
  // del recorrido de animales.
  const rechequeoPorFecha = new Map<string, AnimalHatoParaAlertas[]>();

  for (const fila of animales) {
    const derivado = derivarEstadoReproductivo(fila, config, fechaReferencia);

    if (derivado.alertas.secado_due && fila.ultimo_servicio_fecha && derivado.fecha_secar) {
      agregarSiNueva(alertas, reglasExistentes, {
        tipo: 'secado_due',
        animal_id: fila.animal_id,
        regla_clave: claveAlertaSecadoDue(fila.animal_id, fila.ultimo_servicio_fecha),
        fecha_programada: derivado.fecha_secar,
        datos: {
          numero: fila.numero,
          nombre: fila.nombre,
          fecha_secar: derivado.fecha_secar,
          fecha_servicio: fila.ultimo_servicio_fecha,
        },
        mensaje: construirMensajeAlerta({
          tipo: 'secado_due',
          nombre: fila.nombre,
          numero: fila.numero,
          fecha_secar: derivado.fecha_secar,
        }),
      });
    }

    if (derivado.alertas.rechequeo_due && fila.ultimo_chequeo_fecha) {
      const grupo = rechequeoPorFecha.get(fila.ultimo_chequeo_fecha);
      if (grupo) grupo.push(fila);
      else rechequeoPorFecha.set(fila.ultimo_chequeo_fecha, [fila]);
    }

    if (derivado.alertas.servicio_sin_confirmacion && fila.ultimo_servicio_fecha) {
      agregarSiNueva(alertas, reglasExistentes, {
        tipo: 'servicio_sin_confirmacion',
        animal_id: fila.animal_id,
        regla_clave: claveAlertaServicioSinConfirmacion(fila.animal_id, fila.ultimo_servicio_fecha),
        fecha_programada: fechaReferencia,
        datos: { numero: fila.numero, nombre: fila.nombre, fecha_servicio: fila.ultimo_servicio_fecha },
        mensaje: construirMensajeAlerta({
          tipo: 'servicio_sin_confirmacion',
          nombre: fila.nombre,
          numero: fila.numero,
          fecha_servicio: fila.ultimo_servicio_fecha,
        }),
      });
    }

    if (derivado.alertas.parto_proximo && fila.ultimo_servicio_fecha && derivado.fecha_probable_parto) {
      agregarSiNueva(alertas, reglasExistentes, {
        tipo: 'parto_proximo',
        animal_id: fila.animal_id,
        regla_clave: claveAlertaPartoProximo(fila.animal_id, fila.ultimo_servicio_fecha),
        fecha_programada: derivado.fecha_probable_parto,
        datos: {
          numero: fila.numero,
          nombre: fila.nombre,
          fecha_probable_parto: derivado.fecha_probable_parto,
          fecha_servicio: fila.ultimo_servicio_fecha,
        },
        mensaje: construirMensajeAlerta({
          tipo: 'parto_proximo',
          nombre: fila.nombre,
          numero: fila.numero,
          fecha_probable_parto: derivado.fecha_probable_parto,
        }),
      });
    }
  }

  // --------------------------------------------------------------------------
  // `rechequeo_due` es una alerta DE HATO, no por animal (decisión del dueño,
  // 2026-09-08: "una sola alerta del hato, no individual"). El chequeo es un
  // evento de rebaño -- una sola `fecha` para todas las vacas -- así que con
  // `dias_rechequeo_due` todas cruzan el umbral el mismo día: el tick del
  // 2026-09-07 generó 36 alertas y mandó 108 mensajes de Telegram a 3
  // personas dentro del mismo milisegundo (2026-07-09 + 60 = 2026-09-07).
  //
  // Se agrupa por `ultimo_chequeo_fecha` y se emite UNA alerta por grupo.
  // NO se asume un solo grupo: una vaca comprada puede traer otra fecha de
  // último chequeo, y perderla en silencio sería peor que la ráfaga.
  // --------------------------------------------------------------------------
  for (const [ultimoChequeoFecha, delGrupo] of rechequeoPorFecha) {
    agregarSiNueva(alertas, reglasExistentes, {
      tipo: 'rechequeo_due',
      animal_id: null,
      regla_clave: claveAlertaRechequeoDue(ultimoChequeoFecha),
      fecha_programada: fechaReferencia,
      // El detalle viaja en `datos` para que la cola de alertas y quien audite
      // después sepan QUÉ vacas entraron sin una segunda consulta.
      datos: {
        ultimo_chequeo_fecha: ultimoChequeoFecha,
        vacas_count: delGrupo.length,
        animales: delGrupo.map((a) => ({ animal_id: a.animal_id, numero: a.numero, nombre: a.nombre })),
      },
      mensaje: construirMensajeAlerta({
        tipo: 'rechequeo_due',
        nombre: null,
        numero: null,
        ultimo_chequeo_fecha: ultimoChequeoFecha,
        vacas_count: delGrupo.length,
      }),
    });
  }

  for (const paso of pasosPendientes) {
    // Un paso programado para el futuro no está due todavía -- el caller ya
    // filtra por `fecha_ejecutada IS NULL` en la consulta, pero no por fecha;
    // ese filtro de "¿ya toca?" es lógica de negocio y vive aquí.
    if (paso.fecha_programada > fechaReferencia) continue;

    agregarSiNueva(alertas, reglasExistentes, {
      tipo: 'tratamiento_paso',
      animal_id: paso.animal_id,
      regla_clave: claveAlertaTratamientoPaso(paso.paso_id),
      fecha_programada: paso.fecha_programada,
      datos: { paso_id: paso.paso_id, numero: paso.numero, nombre: paso.nombre, descripcion: paso.descripcion },
      mensaje: construirMensajeAlerta({
        tipo: 'tratamiento_paso',
        nombre: paso.nombre,
        numero: paso.numero,
        descripcion_paso: paso.descripcion,
        fecha_programada: paso.fecha_programada,
        fecha_referencia: fechaReferencia,
      }),
    });
  }

  return alertas;
}

// ============================================================================
// BLOQUE 3b — Cobertura del tick (instrumentación, hallazgo #4 del PO
// 2026-08-24: "el motor corre todos los días sin fallar, pero nadie puede
// saber si no tiene nada que alertar o si NO PUEDE alertar" -- 65 alertas
// históricas, 1 respondida, 62 de 65 vacas sin `raza`). Decisión del dueño:
// instrumentar primero, no tocar ningún umbral/regla/destinatario hasta que
// el desglose responda la pregunta.
//
// `resumirCoberturaAlertas` camina el MISMO universo de animales/pasos que
// `generarAlertasPendientes`, con las MISMAS claves de idempotencia
// (`claveAlertaXxx`, arriba) y la MISMA llamada a `derivarEstadoReproductivo`
// -- pero en vez de devolver las alertas a insertar, devuelve un CONTEO por
// motivo de omisión. Es puramente observacional: no escribe nada, y no
// decide nada que `generarAlertasPendientes` no decida ya -- si el conteo de
// `generadas` de esta función alguna vez no coincidiera con lo que
// `generarAlertasPendientes` insertó, el bug está en ESTA función, nunca al
// revés (`hatoAlertas.test.ts` trae una prueba de consistencia cruzada para
// eso).
// ============================================================================

/**
 * Motivo por el que UNA regla de alerta no generó una alerta nueva para un
 * animal/paso en este tick -- son las mismas ramas que
 * `derivarEstadoReproductivo`/`generarAlertasPendientes` ya distinguen, no
 * una taxonomía nueva:
 *
 *   no_activa               -- `estado` no es `activa` (vendida/muerta/descartada).
 *   sin_historia_reproductiva -- "NO APLICA": el animal nunca entró al ciclo
 *                              reproductivo y está fuera del alcance del
 *                              seguimiento automático POR DISEÑO (ternera y
 *                              novilla, es decir `cria`/`novilla`, los dos
 *                              estados que `derivarEstadoReproductivo` solo
 *                              devuelve cuando no hay NINGÚN evento
 *                              reproductivo). Decisión del dueño (Santiago,
 *                              2026-09-13): las ~30 activas sin evento son
 *                              novillas, no un hueco de datos.
 *   sin_ciclo_reproductivo  -- "FALTA EL DATO": una VACA que sí está en
 *                              alcance pero hoy no tiene ancla desde la que
 *                              proyectar secado/parto/confirmación -- vacía
 *                              por servir (incluida la que quedó vacía tras
 *                              un aborto) o parida reciente sin servicio
 *                              posterior.
 *   evento_no_clasificado   -- hay un evento posterior al último que el motor
 *                              sabe clasificar y NO es un aborto
 *                              (`indeterminado` en `derivarEstadoReproductivo`)
 *                              -- señal de que algo pasó que necesita
 *                              revisión humana, no "nada que alertar".
 *   sin_servicio_ancla      -- hay confirmación/secado_real pero NINGÚN
 *                              `ultimo_servicio_fecha` que los ancle (S3 §2.2).
 *   sin_chequeo             -- (solo `rechequeo_due`) el animal nunca tuvo un
 *                              chequeo registrado.
 *   agrupada                -- (solo `rechequeo_due`) el animal SÍ cruza el
 *                              umbral, pero `rechequeo_due` es una alerta DE
 *                              HATO: la representa la alerta del grupo de su
 *                              `ultimo_chequeo_fecha`, ya contada en la
 *                              primera fila elegible de esa fecha. No es un
 *                              fallo -- es lo que hace que `generadas` cuente
 *                              ALERTAS y no animales, y lo que mantiene la
 *                              suma por regla igual a `animales_evaluados`.
 *   fecha_futura            -- (solo `tratamiento_paso`) el paso todavía no
 *                              llega a su fecha programada.
 *   bajo_umbral             -- el ciclo está anclado y el dato existe, pero
 *                              todavía no cruza el umbral configurado -- el
 *                              caso NORMAL, nada raro, todavía no toca.
 *   ya_generada             -- ya existe una alerta con esa `regla_clave`
 *                              (idempotencia -- cualquier estado salvo
 *                              `descartada`, ver `silenciada`).
 *   silenciada              -- ya existe una alerta con esa `regla_clave` en
 *                              estado `descartada` -- un humano ya la vio y
 *                              la marcó "no útil" en `AlertasView.tsx`. El
 *                              UNIQUE de la tabla no distingue por estado
 *                              (mismo criterio que `ya_generada`), pero para
 *                              esta pregunta SÍ importa separar "nadie la
 *                              vio" de "alguien la descartó a propósito".
 */
export type RazonOmisionAlerta =
  | 'no_activa'
  | 'sin_historia_reproductiva'
  | 'sin_ciclo_reproductivo'
  | 'evento_no_clasificado'
  | 'sin_servicio_ancla'
  | 'sin_chequeo'
  | 'agrupada'
  | 'fecha_futura'
  | 'bajo_umbral'
  | 'ya_generada'
  | 'silenciada';

const RAZONES_OMISION_ALERTA: readonly RazonOmisionAlerta[] = [
  'no_activa',
  'sin_historia_reproductiva',
  'sin_ciclo_reproductivo',
  'evento_no_clasificado',
  'sin_servicio_ancla',
  'sin_chequeo',
  'agrupada',
  'fecha_futura',
  'bajo_umbral',
  'ya_generada',
  'silenciada',
];

/** Conteo de UNA regla (`secado_due`, etc.) en un tick: cuántas alertas se
 * generaron y, de las que no, por cuál motivo -- TODAS las razones arrancan en 0
 * aunque varias nunca aparezcan en una regla dada (p.ej. `rechequeo_due`
 * nunca produce `sin_servicio_ancla`), así el consumidor nunca tiene que
 * manejar `undefined`. */
export interface ResumenReglaTipo {
  generadas: number;
  omitidas: Record<RazonOmisionAlerta, number>;
}

function resumenReglaTipoVacio(): ResumenReglaTipo {
  const omitidas = {} as Record<RazonOmisionAlerta, number>;
  for (const razon of RAZONES_OMISION_ALERTA) omitidas[razon] = 0;
  return { generadas: 0, omitidas };
}

/** Resultado completo del tick de hoy: cuántos animales/pasos se evaluaron y,
 * por cada uno de los 5 tipos de regla, cuántas alertas se generaron y por
 * qué NO se generaron las demás. */
export interface ResumenCoberturaAlertas {
  fecha_referencia: string;
  animales_evaluados: number;
  /** Dato de DIAGNÓSTICO, no un motivo de omisión: la raza siempre cae a
   * `meses_secado_por_raza._default` cuando falta (`calcularFechaSecar`,
   * `calculosHato.ts`), así que un animal sin raza registrada NO queda
   * excluido de ninguna alerta por eso solo -- ninguna rama de
   * `clasificarBrechaCiclo` usa la raza para decidir. Se cuenta aparte para
   * poder confirmar o descartar la hipótesis "sin raza -> sin alerta" con
   * los datos del tick de hoy, en vez de con una lectura del código. */
  animales_sin_raza: number;
  pasos_tratamiento_evaluados: number;
  por_tipo: Record<TipoAlertaHato, ResumenReglaTipo>;
}

/**
 * Clasifica por qué un animal NO tiene un ciclo reproductivo anclado desde el
 * que proyectar `secado_due`/`servicio_sin_confirmacion`/`parto_proximo` --
 * las tres reglas que sí dependen del ciclo (`rechequeo_due` no; se evalúa
 * aparte, más abajo). Devuelve `null` cuando el animal SÍ está en un ciclo
 * anclado -- el único caso en que estas tres reglas pueden generarse; el
 * caller entonces mira el booleano correspondiente de `derivado.alertas`.
 *
 * Espejo EXHAUSTIVO (`never`) de `EstadoReproductivo`: si
 * `derivarEstadoReproductivo` gana un estado nuevo, esta función deja de
 * compilar hasta decidir en qué balde cae -- nunca cae en un balde por
 * default. Nunca reimplementa los UMBRALES de `derivarEstadoReproductivo`;
 * solo LEE su `estado` de salida.
 */
function clasificarBrechaCiclo(
  estado: EstadoReproductivo,
  ultimoServicioFecha: string | null,
): RazonOmisionAlerta | null {
  switch (estado) {
    case 'vendida':
    case 'muerta':
    case 'descartada':
      return 'no_activa';
    case 'cria':
    case 'novilla':
      // "No aplica", no "falta el dato": ninguno de estos dos estados se
      // alcanza con un evento reproductivo registrado -- `cria` es la etapa
      // ternera y `novilla` solo sale de la rama sin NINGÚN servicio, parto,
      // secado ni confirmación (`derivarEstadoReproductivo`, calculosHato.ts).
      // Mezclarlos con la vaca que sí está en alcance escondía la única
      // pregunta que esta instrumentación existe para contestar: ¿el motor no
      // tiene a quién alertar, o no puede?
      return 'sin_historia_reproductiva';
    case 'vacia_por_servir':
    case 'parida_reciente':
      return 'sin_ciclo_reproductivo';
    case 'indeterminado':
      return 'evento_no_clasificado';
    case 'servida':
    case 'preñada':
    case 'proxima_a_secar':
    case 'seca':
      // Ciclo anclado SOLO si hay `ultimo_servicio_fecha` -- ver S3 §2.2 en
      // `derivarEstadoReproductivo`: estos cuatro estados también se
      // alcanzan sin servicio (confirmación/secado_real sueltos), y ese caso
      // nunca puede generar estas tres alertas.
      return ultimoServicioFecha ? null : 'sin_servicio_ancla';
    default: {
      const _exhaustivo: never = estado;
      return _exhaustivo;
    }
  }
}

/** Decide el resultado de UNA regla para UN animal/paso: `null` significa
 * "se generaría hoy" (o ya se generó, si el caller es `generarAlertasPendientes`
 * -- esta función es puramente observacional y nunca inserta nada), o el
 * motivo por el que no. */
function resolverRazonOmision(
  elegibleHoy: boolean,
  razonSiNoElegible: RazonOmisionAlerta,
  claveRegla: string,
  reglasExistentes: ReadonlyMap<string, EstadoAlertaHato>,
): RazonOmisionAlerta | null {
  if (!elegibleHoy) return razonSiNoElegible;
  const estadoExistente = reglasExistentes.get(claveRegla);
  if (estadoExistente === undefined) return null; // nueva -- se generaría
  return estadoExistente === 'descartada' ? 'silenciada' : 'ya_generada';
}

function acumularResultadoRegla(resumen: ResumenReglaTipo, razon: RazonOmisionAlerta | null): void {
  if (razon === null) {
    resumen.generadas += 1;
  } else {
    resumen.omitidas[razon] += 1;
  }
}

/**
 * Instrumentación del tick (hallazgo #4, PO 2026-08-24) -- ver la cabecera de
 * este bloque. Puramente observacional: no escribe nada en `hato_alertas`, y
 * no decide nada que `generarAlertasPendientes` no decida ya.
 *
 * `reglasExistentes` es un `Map`, no el `Set` de `generarAlertasPendientes`
 * -- necesita el `estado` de la regla ya existente para distinguir
 * `ya_generada` (nadie la resolvió, o se resolvió con una respuesta) de
 * `silenciada` (un humano la descartó explícitamente en `AlertasView`), una
 * distinción que un `Set` no puede expresar. El caller (`hato-alertas-tick.ts`)
 * arma el `Map` a partir de la MISMA fila `{ regla_clave, estado }` de
 * `hato_alertas`, y deriva el `Set` de sus claves para seguir llamando a
 * `generarAlertasPendientes` sin tocar su firma -- ver la nota de diseño en
 * la cabecera de `hato-alertas-tick.ts`.
 */
export function resumirCoberturaAlertas(
  animales: AnimalHatoParaAlertas[],
  pasosPendientes: PasoTratamientoPendienteInput[],
  config: HatoConfig,
  reglasExistentes: ReadonlyMap<string, EstadoAlertaHato>,
  fechaReferencia: string,
): ResumenCoberturaAlertas {
  const porTipo: Record<TipoAlertaHato, ResumenReglaTipo> = {
    secado_due: resumenReglaTipoVacio(),
    rechequeo_due: resumenReglaTipoVacio(),
    servicio_sin_confirmacion: resumenReglaTipoVacio(),
    parto_proximo: resumenReglaTipoVacio(),
    tratamiento_paso: resumenReglaTipoVacio(),
  };

  let animalesSinRaza = 0;
  // Espejo del agrupamiento de `generarAlertasPendientes`: la primera fila
  // elegible de cada `ultimo_chequeo_fecha` representa a la alerta del grupo;
  // las siguientes caen en `agrupada`.
  const fechasRechequeoContadas = new Set<string>();

  for (const fila of animales) {
    if (!fila.raza) animalesSinRaza += 1;
    const derivado = derivarEstadoReproductivo(fila, config, fechaReferencia);

    // secado_due
    {
      const brecha = clasificarBrechaCiclo(derivado.estado, fila.ultimo_servicio_fecha);
      let razon: RazonOmisionAlerta | null;
      if (brecha) {
        razon = brecha;
      } else {
        // brecha === null implica fila.ultimo_servicio_fecha truthy -- ver
        // `clasificarBrechaCiclo`.
        const clave = claveAlertaSecadoDue(fila.animal_id, fila.ultimo_servicio_fecha as string);
        razon = resolverRazonOmision(derivado.alertas.secado_due, 'bajo_umbral', clave, reglasExistentes);
      }
      acumularResultadoRegla(porTipo.secado_due, razon);
    }

    // servicio_sin_confirmacion
    {
      const brecha = clasificarBrechaCiclo(derivado.estado, fila.ultimo_servicio_fecha);
      let razon: RazonOmisionAlerta | null;
      if (brecha) {
        razon = brecha;
      } else {
        const clave = claveAlertaServicioSinConfirmacion(fila.animal_id, fila.ultimo_servicio_fecha as string);
        razon = resolverRazonOmision(derivado.alertas.servicio_sin_confirmacion, 'bajo_umbral', clave, reglasExistentes);
      }
      acumularResultadoRegla(porTipo.servicio_sin_confirmacion, razon);
    }

    // parto_proximo
    {
      const brecha = clasificarBrechaCiclo(derivado.estado, fila.ultimo_servicio_fecha);
      let razon: RazonOmisionAlerta | null;
      if (brecha) {
        razon = brecha;
      } else {
        const clave = claveAlertaPartoProximo(fila.animal_id, fila.ultimo_servicio_fecha as string);
        razon = resolverRazonOmision(derivado.alertas.parto_proximo, 'bajo_umbral', clave, reglasExistentes);
      }
      acumularResultadoRegla(porTipo.parto_proximo, razon);
    }

    // rechequeo_due -- se evalúa aparte de las tres de arriba: no depende del
    // ciclo de preñez, solo de `ultimo_chequeo_fecha` (`calcularRechequeoDue`,
    // calculosHato.ts), aunque también exige `estado === 'activa'` (esa
    // función devuelve SIN_ALERTAS entero para animales inactivos).
    {
      let razon: RazonOmisionAlerta | null;
      if (fila.estado !== 'activa') {
        razon = 'no_activa';
      } else if (!fila.ultimo_chequeo_fecha) {
        razon = 'sin_chequeo';
      } else if (!derivado.alertas.rechequeo_due) {
        razon = 'bajo_umbral';
      } else if (fechasRechequeoContadas.has(fila.ultimo_chequeo_fecha)) {
        razon = 'agrupada';
      } else {
        fechasRechequeoContadas.add(fila.ultimo_chequeo_fecha);
        const clave = claveAlertaRechequeoDue(fila.ultimo_chequeo_fecha);
        razon = resolverRazonOmision(true, 'bajo_umbral', clave, reglasExistentes);
      }
      acumularResultadoRegla(porTipo.rechequeo_due, razon);
    }
  }

  for (const paso of pasosPendientes) {
    let razon: RazonOmisionAlerta | null;
    if (paso.fecha_programada > fechaReferencia) {
      razon = 'fecha_futura';
    } else {
      const clave = claveAlertaTratamientoPaso(paso.paso_id);
      razon = resolverRazonOmision(true, 'bajo_umbral', clave, reglasExistentes);
    }
    acumularResultadoRegla(porTipo.tratamiento_paso, razon);
  }

  return {
    fecha_referencia: fechaReferencia,
    animales_evaluados: animales.length,
    animales_sin_raza: animalesSinRaza,
    pasos_tratamiento_evaluados: pasosPendientes.length,
    por_tipo: porTipo,
  };
}

// ============================================================================
// BLOQUE 3c — Retiro de alertas superadas por un cambio de regla (ESCO-93)
//
// Una alerta viva cuelga de su `regla_clave`. Si la regla que la produjo
// cambia de GRANULARIDAD, la clave nueva ya no coincide con la vieja: el tick
// genera la nueva y la vieja queda huérfana -- nadie la regenera (su
// condición ya no se evalúa por animal) y nadie la cierra, así que escala
// cada 48h y sigue paginando por Telegram para siempre. Ocurrió de verdad:
// `rechequeo_due` pasó de `rechq:{animal_id}:{fecha}` (por vaca) a
// `rechq:hato:{fecha}` (de hato) y dejó 36 filas atascadas del 2026-09-07,
// 182 mensajes por un único evento de rebaño.
//
// El mecanismo es GENÉRICO -- no un parche para esa regla. Cada tipo declara
// la FORMA VIGENTE de su clave; una alerta abierta cuya clave no encaja en la
// forma vigente de su propia regla está superada y el tick la marca
// `descartada`, con el motivo escrito en `datos`. Nunca se borra una fila:
// `hato_alertas` es historia (mismo criterio que `gan_movimientos` o que la
// reversa de la migración 108).
//
// TRES GUARDAS, y las tres son carga útil -- este mecanismo escribe sobre la
// cola viva, así que se equivoca hacia NO retirar:
//   1. Solo claves del PROPIO motor. Se exige que el primer segmento sea el
//      prefijo que el constructor de ese tipo produce hoy (`secado`, `rechq`,
//      ...). Una clave de otro espacio de nombres -- p.ej. la del gestor web,
//      `manual:{tipo}:{animalId|hato}:{fecha}:{uuid}` (issue #217,
//      `hatoAlertasGestor.ts`) -- nunca se evalúa ni se retira. Sin esta
//      guarda, el primer tick borraría de la cola TODA alerta creada a mano.
//   2. Solo alertas ABIERTAS (`puedeResponderAlerta`: pendiente/enviada/
//      escalada). Una alerta ya resuelta, descartada o expirada no se vuelve
//      a tocar.
//   3. Segmentos opacos (ids) se aceptan como `[^:]+`, sin exigir forma de
//      UUID. Un patrón más estricto retiraría MÁS filas, y de más es
//      justamente la dirección que este mecanismo no puede permitirse: lo
//      que pinea cada patrón son los LITERALES y la cantidad de segmentos
//      (que es lo que un cambio de granularidad mueve), nunca el id.
// ============================================================================

/** Primer segmento de una `regla_clave` -- su espacio de nombres. */
function prefijoClaveRegla(claveRegla: string): string {
  const i = claveRegla.indexOf(':');
  return i < 0 ? claveRegla : claveRegla.slice(0, i);
}

/** Prefijo que cada regla usa hoy, DERIVADO de su propio constructor (arriba)
 * en vez de re-escrito como literal: así es imposible que el prefijo de esta
 * tabla y el que produce el constructor se separen en silencio. Los valores
 * de muestra son irrelevantes -- solo se lee lo que va antes del primer `:`. */
const PREFIJO_CLAVE_POR_TIPO: Readonly<Record<TipoAlertaHato, string>> = {
  secado_due: prefijoClaveRegla(claveAlertaSecadoDue('id', '0000-00-00')),
  rechequeo_due: prefijoClaveRegla(claveAlertaRechequeoDue('0000-00-00')),
  servicio_sin_confirmacion: prefijoClaveRegla(claveAlertaServicioSinConfirmacion('id', '0000-00-00')),
  parto_proximo: prefijoClaveRegla(claveAlertaPartoProximo('id', '0000-00-00')),
  tratamiento_paso: prefijoClaveRegla(claveAlertaTratamientoPaso('id')),
};

/** Segmento opaco (un id). Deliberadamente laxo -- ver guarda 3 arriba. */
const SEGMENTO_ID = '[^:]+';
/** Segmento de fecha ISO (`aaaa-mm-dd`). */
const SEGMENTO_FECHA = '\\d{4}-\\d{2}-\\d{2}';

/** Forma VIGENTE de la clave de cada regla. Lo que pinea es la estructura:
 * los literales (`hato` en `rechequeo_due` es el que separa la clave de hato
 * de la clave por animal que la precedió) y cuántos segmentos hay. */
const FORMA_VIGENTE_POR_TIPO: Readonly<Record<TipoAlertaHato, RegExp>> = {
  secado_due: new RegExp(`^secado:${SEGMENTO_ID}:${SEGMENTO_FECHA}$`),
  rechequeo_due: new RegExp(`^rechq:hato:${SEGMENTO_FECHA}$`),
  servicio_sin_confirmacion: new RegExp(`^servconf:${SEGMENTO_ID}:${SEGMENTO_FECHA}$`),
  parto_proximo: new RegExp(`^parto:${SEGMENTO_ID}:${SEGMENTO_FECHA}$`),
  tratamiento_paso: new RegExp(`^ttto:${SEGMENTO_ID}$`),
};

/** La misma forma vigente, legible -- va en el motivo de descarte para que
 * quien audite la fila mañana entienda por qué se retiró sin leer este
 * archivo. */
const DESCRIPCION_FORMA_VIGENTE: Readonly<Record<TipoAlertaHato, string>> = {
  secado_due: 'secado:{animal_id}:{fecha_servicio}',
  rechequeo_due: 'rechq:hato:{ultimo_chequeo_fecha}',
  servicio_sin_confirmacion: 'servconf:{animal_id}:{fecha_servicio}',
  parto_proximo: 'parto:{animal_id}:{fecha_servicio}',
  tratamiento_paso: 'ttto:{paso_id}',
};

/** Forma vigente de la clave de un tipo, en texto. */
export function descripcionFormaClaveVigente(tipo: TipoAlertaHato): string {
  return DESCRIPCION_FORMA_VIGENTE[tipo];
}

/** ¿Esta clave pertenece al espacio de nombres que el motor produce para este
 * tipo? (guarda 1). Una clave `manual:...` del gestor web devuelve `false`. */
export function esClaveDelMotor(tipo: TipoAlertaHato, claveRegla: string): boolean {
  return prefijoClaveRegla(claveRegla) === PREFIJO_CLAVE_POR_TIPO[tipo];
}

/** ¿Esta clave tiene la forma que la regla produce HOY? */
export function claveReglaVigente(tipo: TipoAlertaHato, claveRegla: string): boolean {
  return FORMA_VIGENTE_POR_TIPO[tipo].test(claveRegla);
}

/** Valor de `datos.motivo_descarte` que deja este mecanismo -- constante para
 * poder filtrar después "qué retiró el tick" contra "qué descartó un humano
 * en el gestor". */
export const MOTIVO_DESCARTE_REGLA_SUPERADA = 'regla_superada';

/** Fila abierta de `hato_alertas` que este mecanismo evalúa. `tipo` es
 * `string` y no `TipoAlertaHato` a propósito: la tabla puede traer un tipo
 * que este motor no conoce (una regla de otro módulo, o una futura), y ese
 * caso se SALTA en vez de romper. */
export interface AlertaAbiertaParaRetiro {
  id: string;
  tipo: string;
  estado: EstadoAlertaHato;
  regla_clave: string;
  datos: Record<string, unknown> | null;
}

/** Lo que el caller debe escribir: `estado = 'descartada'` y estos `datos`. */
export interface AlertaRetiradaPorReglaSuperada {
  id: string;
  tipo: TipoAlertaHato;
  regla_clave: string;
  /** Forma que la regla produce hoy -- para el log del tick. */
  forma_vigente: string;
  /** `datos` original + el motivo. Nunca reemplaza el contenido previo: el
   * mensaje y `enviada_en` siguen ahí para quien audite. */
  datos: Record<string, unknown>;
}

/**
 * Alertas ABIERTAS cuya `regla_clave` ya no tiene la forma que su propia
 * regla produce hoy -- o sea, superadas por un cambio de granularidad de la
 * regla. El caller (`hato-alertas-tick.ts`, fase 0) las marca `descartada`.
 *
 * Puramente decisoria: no escribe nada y no mira el reloj (el instante de
 * retiro llega como parámetro, mismo contrato que el resto del archivo).
 */
export function alertasSuperadasPorCambioDeRegla(
  abiertas: readonly AlertaAbiertaParaRetiro[],
  fechaHoraReferencia: string,
): AlertaRetiradaPorReglaSuperada[] {
  const retiradas: AlertaRetiradaPorReglaSuperada[] = [];
  for (const alerta of abiertas) {
    // Guarda 2 -- `puedeResponderAlerta` (bloque 9) es la ÚNICA definición de
    // "alerta abierta" del módulo; no se reescribe la lista de estados aquí.
    if (!puedeResponderAlerta(alerta.estado)) continue;
    // Tipo desconocido para este motor -> no se opina sobre su clave.
    const prefijoEsperado = (PREFIJO_CLAVE_POR_TIPO as Record<string, string | undefined>)[alerta.tipo];
    if (prefijoEsperado === undefined) continue;
    const tipo = alerta.tipo as TipoAlertaHato;
    // Guarda 1 -- clave de otro espacio de nombres (p.ej. `manual:` del gestor
    // web). El `origen` es una segunda red por si el gestor cambiara el
    // formato de su clave algún día.
    if (alerta.datos?.origen === 'manual') continue;
    if (!esClaveDelMotor(tipo, alerta.regla_clave)) continue;
    if (claveReglaVigente(tipo, alerta.regla_clave)) continue;

    const formaVigente = DESCRIPCION_FORMA_VIGENTE[tipo];
    retiradas.push({
      id: alerta.id,
      tipo,
      regla_clave: alerta.regla_clave,
      forma_vigente: formaVigente,
      datos: {
        ...(alerta.datos ?? {}),
        motivo_descarte: MOTIVO_DESCARTE_REGLA_SUPERADA,
        motivo_descarte_detalle:
          `La regla ${tipo} cambió de granularidad: hoy emite \`${formaVigente}\` y esta alerta quedó con una clave ` +
          'que ya nadie regenera ni cierra. El tick la retiró para que no siguiera escalando (ESCO-93).',
        descartada_en: fechaHoraReferencia,
        descartada_por: 'tick_hato_alertas',
      },
    });
  }
  return retiradas;
}

// ============================================================================
// BLOQUE 3d — Retiro de alertas cuyo hecho ya está registrado (ESCO-134)
//
// Decisión del dueño (2026-10-02): las alertas de gerencia (`parto_proximo`,
// `servicio_sin_confirmacion`) pasan a salir por Telegram. Antes de eso el
// tick tiene que dejar de sostener abiertas las que ya respondió un evento:
// si no, el primer broadcast manda alertas viejas. Caso vivo: ENIGMA #119
// parió el 2026-09-20 (evento `parto` por Telegram) y su `parto_proximo`
// (creada 2026-09-16, programada 2026-09-30) seguía `pendiente`.
//
// Conservador por contrato: sin `animal_id`, sin fecha ancla legible o con
// una alerta manual del gestor, NO se retira. Nunca se inventa un hecho.
// ============================================================================

/** Valor de `datos.motivo_descarte` cuando el tick retira una alerta porque
 * el evento que la responde ya está en `hato_eventos`. Separado de
 * `MOTIVO_DESCARTE_REGLA_SUPERADA` para poder auditar cada mecanismo. */
export const MOTIVO_DESCARTE_HECHO_REGISTRADO = 'hecho_registrado';

/** Alerta abierta con lo que este mecanismo necesita además de lo de
 * `AlertaAbiertaParaRetiro`: el animal y el instante de creación (respaldo
 * del ancla, ver `fechaAnclaHecho`). */
export interface AlertaAbiertaConHecho extends AlertaAbiertaParaRetiro {
  animal_id: string | null;
  created_at: string | null;
}

/** Fila mínima de `hato_eventos` (tipo según el CHECK de la migración 053). */
export interface EventoHatoParaRetiro {
  animal_id: string | null;
  tipo: string;
  fecha: string | null;
}

/** Lo que el caller escribe: `estado = 'descartada'` y estos `datos`. */
export interface AlertaRetiradaPorHechoRegistrado {
  id: string;
  tipo: TipoAlertaHato;
  regla_clave: string;
  animal_id: string;
  /** El evento que respondió la alerta -- para el log del tick. */
  evento_tipo: string;
  evento_fecha: string;
  datos: Record<string, unknown>;
}

/** Eventos que responden cada tipo, y si un evento con la MISMA fecha que el
 * ancla cuenta. Solo los tipos ligados a un servicio (los tres anclan en
 * `datos.fecha_servicio`): el resto (`tratamiento_paso`, `rechequeo_due`) se
 * cierra por otros caminos y no se opina sobre ellos aquí. */
const EVENTOS_QUE_RESPONDEN: Partial<Record<TipoAlertaHato, readonly string[]>> = {
  // Solo `parto`: es literalmente el hecho que la alerta anticipa.
  parto_proximo: ['parto'],
  // ESCO-200 (decisión del dueño 2026-12-10): se secó, parió o abortó
  // después del servicio -- ya no hay nada que secar de esa preñez. Caso
  // vivo: FLACA #5182 parió el mismo día de su fecha de secado.
  secado_due: ['secado_real', 'parto', 'aborto'],
  // Cualquiera de estos cierra la pregunta "¿quedó preñada de este
  // servicio?": confirmada, parió, abortó, o se volvió a servir (ese
  // servicio nuevo genera su propia alerta con su propia clave).
  servicio_sin_confirmacion: ['confirmacion_prenez', 'parto', 'aborto', 'servicio'],
};

const RE_FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Fecha ancla de la alerta y si el evento debe ser ESTRICTAMENTE posterior.
 *
 * Ancla preferida: `datos.fecha_servicio`. El generador
 * (`generarAlertasPendientes`) la escribe en las dos reglas y es la misma
 * fecha que va en la `regla_clave` (`parto:{animal}:{fecha_servicio}`,
 * `servconf:{animal}:{fecha_servicio}`), así que es el hecho exacto del que
 * habla la alerta. Es más precisa que `created_at`: un parto o una
 * confirmación registrados con fecha anterior a la creación de la alerta
 * (captura tardía) también la responden. Comparación estricta (`>`): un
 * evento en la fecha del propio servicio es ese servicio, no su respuesta.
 *
 * Respaldo: la fecha de `created_at`, con `>=` -- un evento fechado el día en
 * que se creó la alerta o después la responde. Si no hay ninguna de las dos,
 * `null`: no se retira.
 */
function fechaAnclaHecho(alerta: AlertaAbiertaConHecho): { fecha: string; estricta: boolean } | null {
  const servicio = alerta.datos?.fecha_servicio;
  if (typeof servicio === 'string' && RE_FECHA_ISO.test(servicio)) return { fecha: servicio, estricta: true };
  const creada = alerta.created_at?.slice(0, 10);
  if (creada && RE_FECHA_ISO.test(creada)) return { fecha: creada, estricta: false };
  return null;
}

/**
 * Alertas ABIERTAS de `parto_proximo` / `servicio_sin_confirmacion` /
 * `secado_due` (ESCO-200) cuyo
 * hecho ya está en `hato_eventos`. El caller (`hato-alertas-tick.ts`, fase 0)
 * las marca `descartada` con `datos.motivo_descarte = 'hecho_registrado'`.
 *
 * Puramente decisoria: no escribe nada y no mira el reloj.
 */
export function alertasConHechoRegistrado(
  abiertas: readonly AlertaAbiertaConHecho[],
  eventos: readonly EventoHatoParaRetiro[],
  fechaHoraReferencia: string,
): AlertaRetiradaPorHechoRegistrado[] {
  const eventosPorAnimal = new Map<string, EventoHatoParaRetiro[]>();
  for (const ev of eventos) {
    if (!ev.animal_id || !ev.fecha || !RE_FECHA_ISO.test(ev.fecha.slice(0, 10))) continue;
    const lista = eventosPorAnimal.get(ev.animal_id);
    if (lista) lista.push(ev);
    else eventosPorAnimal.set(ev.animal_id, [ev]);
  }

  const retiradas: AlertaRetiradaPorHechoRegistrado[] = [];
  for (const alerta of abiertas) {
    if (!puedeResponderAlerta(alerta.estado)) continue;
    const tiposQueResponden = (EVENTOS_QUE_RESPONDEN as Record<string, readonly string[] | undefined>)[alerta.tipo];
    if (!tiposQueResponden) continue;
    if (alerta.datos?.origen === 'manual') continue;
    if (!alerta.animal_id) continue;
    const ancla = fechaAnclaHecho(alerta);
    if (!ancla) continue;

    // El evento más temprano que responde -- el primero que la cerró.
    let respuesta: EventoHatoParaRetiro | null = null;
    for (const ev of eventosPorAnimal.get(alerta.animal_id) ?? []) {
      if (!tiposQueResponden.includes(ev.tipo)) continue;
      const fecha = (ev.fecha as string).slice(0, 10);
      const posterior = ancla.estricta ? fecha > ancla.fecha : fecha >= ancla.fecha;
      if (!posterior) continue;
      if (!respuesta || fecha < (respuesta.fecha as string).slice(0, 10)) respuesta = ev;
    }
    if (!respuesta) continue;

    const tipo = alerta.tipo as TipoAlertaHato;
    const eventoFecha = (respuesta.fecha as string).slice(0, 10);
    retiradas.push({
      id: alerta.id,
      tipo,
      regla_clave: alerta.regla_clave,
      animal_id: alerta.animal_id,
      evento_tipo: respuesta.tipo,
      evento_fecha: eventoFecha,
      datos: {
        ...(alerta.datos ?? {}),
        motivo_descarte: MOTIVO_DESCARTE_HECHO_REGISTRADO,
        motivo_descarte_detalle:
          `Ya hay un evento \`${respuesta.tipo}\` del ${eventoFecha} para este animal, posterior a ` +
          `${ancla.estricta ? 'el servicio' : 'la creación'} del ${ancla.fecha}. El tick retiró la alerta para ` +
          'no mandarla ni escalarla sobre un hecho ya registrado (ESCO-134).',
        hecho_registrado: { tipo: respuesta.tipo, fecha: eventoFecha },
        descartada_en: fechaHoraReferencia,
        descartada_por: 'tick_hato_alertas',
      },
    });
  }
  return retiradas;
}

// ============================================================================
// BLOQUE 4 — Utilidades de fecha/hora (independientes de las de calculosHato.ts
// -- esas trabajan solo con fechas ISO sin hora; este motor también necesita
// comparar instantes con hora, para el reenvío/escalamiento).
// ============================================================================

/** Diferencia en horas (hasta - desde) entre dos instantes ISO 8601
 * (`yyyy-mm-ddTHH:mm:ss.sssZ` o cualquier formato que `Date` parsee sin
 * ambigüedad -- siempre lo que devuelve Postgres/Supabase en una columna
 * `timestamptz`). No usa `Date.now()`: ambos extremos son parámetros. */
function diferenciaHoras(desdeIso: string, hastaIso: string): number {
  const desde = new Date(desdeIso).getTime();
  const hasta = new Date(hastaIso).getTime();
  return (hasta - desde) / 3_600_000;
}

/** Diferencia en días de calendario (UTC) entre una fecha ISO (`yyyy-mm-dd`,
 * o el prefijo de un `timestamptz`) y un instante de referencia (también
 * ISO, se toma solo su parte de fecha). */
function diferenciaDiasIso(fechaIso: string, fechaHoraReferenciaIso: string): number {
  const [a1, m1, d1] = fechaIso.slice(0, 10).split('-').map(Number);
  const [a2, m2, d2] = fechaHoraReferenciaIso.slice(0, 10).split('-').map(Number);
  const t1 = Date.UTC(a1, m1 - 1, d1);
  const t2 = Date.UTC(a2, m2 - 1, d2);
  return Math.round((t2 - t1) / 86_400_000);
}

// ============================================================================
// BLOQUE 5 — Política de reenvío (fase "despachar" del tick, plan §7.3
// "anti-spam")
// ============================================================================

/** Horas mínimas entre un envío y el siguiente reintento de la MISMA alerta
 * (plan §7.3: "reenvío solo si pasaron ≥48h"). Constante técnica anti-spam
 * del propio diseño del motor -- no vive en `hato_config`/`hato_alertas_config`
 * (esas tablas no siembran ninguna clave para esto), a diferencia de los
 * umbrales de negocio reproductivos que sí gobierna `HatoConfig`. */
export const HORAS_MINIMAS_REENVIO = 48;

/** Reintentos máximos antes de dejar de reenviar (plan §7.3: "`intentos < 3`"). */
export const INTENTOS_MAXIMOS_REENVIO = 3;

/** Días desde `fecha_programada` tras los cuales una alerta sin resolver se
 * considera irrelevante y se marca `expirada` (plan §7.3, mencionado en
 * prosa junto al escalamiento de 48h; no es una clave de `hato_config`). */
export const DIAS_EXPIRACION_ALERTA = 14;

/** Subconjunto de columnas de `hato_alertas` que la política de
 * reenvío/escalamiento necesita. */
export interface AlertaEnCola {
  estado: EstadoAlertaHato;
  intentos: number;
  /** `hato_alertas.fecha_programada` (ISO `yyyy-mm-dd`). */
  fecha_programada: string;
  /** Instante (ISO datetime) del último intento de envío/reenvío. `null` si
   * nunca se intentó. */
  ultimo_intento_en: string | null;
}

/**
 * Decide si una alerta YA `enviada` debe reenviarse en este tick. Solo
 * aplica a alertas `enviada` -- el primer envío de una `pendiente` no pasa
 * por esta función (es incondicional en cuanto hay destinatario
 * configurado, ver fase "despachar" del endpoint).
 */
export function debeReenviar(
  alerta: Pick<AlertaEnCola, 'estado' | 'intentos' | 'ultimo_intento_en'>,
  fechaHoraReferencia: string,
): boolean {
  if (alerta.estado !== 'enviada') return false;
  if (alerta.intentos >= INTENTOS_MAXIMOS_REENVIO) return false;
  if (!alerta.ultimo_intento_en) return true; // se envió una vez pero nunca se reintentó -- puede reintentar ya
  return diferenciaHoras(alerta.ultimo_intento_en, fechaHoraReferencia) >= HORAS_MINIMAS_REENVIO;
}

// ============================================================================
// BLOQUE 6 — Escalamiento / expiración (fase "escalar/expirar" del tick)
// ============================================================================

export type AccionEscalamiento = 'ninguna' | 'escalar' | 'expirar';

/**
 * Decide si una alerta debe escalarse a Martha o expirarse (plan §7.3: "48h
 * sin respuesta -> escalamiento a Martha"; ">14 días -> expirada"; C4).
 * "Sin respuesta" cuenta desde el ENVÍO, no desde la fecha programada de la
 * alerta -- por eso el instante de envío (`anchorEnvio`) es un parámetro
 * explícito y no un campo leído de `AlertaEnCola`: `hato_alertas` (migración
 * 056) no tiene una columna dedicada para "cuándo se envió por primera vez",
 * así que ese instante vive en `datos.enviada_en` (ver `hato-alertas-tick.ts`)
 * y es responsabilidad del caller resolverlo antes de llamar a esta función.
 *
 * Solo las alertas en un estado activo (`pendiente`/`enviada`) pueden
 * escalar o expirar -- cualquier estado terminal (`respondida`, `confirmada`,
 * `descartada`, ya `escalada` o ya `expirada`) devuelve `'ninguna'`: no se
 * re-escala ni se re-expira algo que ya se resolvió o que ya recibió su
 * escalamiento.
 *
 * La expiración (`>14 días` desde `fecha_programada`) SÍ se ancla a la fecha
 * programada, no al envío -- es una pregunta distinta ("¿esta alerta sigue
 * siendo relevante?", no "¿cuánto tardó Fernando en responder?"). Aplica
 * tanto a `pendiente` (nunca se pudo enviar -- ej. sin destinatario
 * configurado, modo sombra) como a `enviada`: una alerta pendiente eterna
 * sin destinatario igual necesita limpiarse de la cola activa tarde o
 * temprano, y nunca tuvo un envío del cual medir "sin respuesta".
 *
 * El escalamiento, en cambio, SOLO aplica a `enviada` con un `anchorEnvio`
 * no nulo -- una `pendiente` (nunca despachada, ej. sin destinatario
 * configurado) nunca escala: no hay nadie que "no haya respondido" todavía.
 * La revisión semanal de Martha (C4/V11) es lo que atiende esas mientras
 * tanto, no el mecanismo de escalamiento.
 */
export function decidirAccionEscalamiento(
  alerta: Pick<AlertaEnCola, 'estado' | 'fecha_programada'>,
  anchorEnvio: string | null,
  horasEscalamiento: number,
  fechaHoraReferencia: string,
): AccionEscalamiento {
  if (alerta.estado !== 'pendiente' && alerta.estado !== 'enviada') return 'ninguna';

  const diasDesdeProgramada = diferenciaDiasIso(alerta.fecha_programada, fechaHoraReferencia);
  if (diasDesdeProgramada > DIAS_EXPIRACION_ALERTA) return 'expirar';

  if (alerta.estado === 'enviada' && anchorEnvio) {
    const horasDesdeEnvio = diferenciaHoras(anchorEnvio, fechaHoraReferencia);
    if (horasDesdeEnvio >= horasEscalamiento) return 'escalar';
  }

  return 'ninguna';
}

// ============================================================================
// BLOQUE 7 — Expiración de alertas atascadas en un estado terminal (D-24,
// docs/plan_hato_ronda_agosto_2026.md §0, hallazgo al cerrar S2)
// ============================================================================

/** Subconjunto de columnas de `hato_alertas` que la regla de "atascada"
 * necesita: el estado y las dos anclas de tiempo que la S2 manual
 * (`alertasVencidasParaExpirar`, `hatoAlertasUi.ts`) ya usaba. */
export interface AlertaTerminalEnCola {
  estado: EstadoAlertaHato;
  /** `hato_alertas.escalada_at` -- el tick la fija al momento exacto de la
   * transición a `escalada` (ver `hato-alertas-tick.ts`). */
  escalada_at: string | null;
  /** `hato_alertas.updated_at` -- fuente de respaldo cuando `escalada_at`
   * falta, y la única ancla real disponible para `respondida` (esa
   * transición no tiene columna dedicada). */
  updated_at: string;
}

/**
 * Decide si una alerta atascada en un estado TERMINAL (`escalada` o
 * `respondida`) lleva más de `diasUmbral` (default `DIAS_EXPIRACION_ALERTA`,
 * el mismo umbral que ya usa `decidirAccionEscalamiento` para
 * `pendiente`/`enviada`) sin que nadie la cierre, y por lo tanto debe
 * marcarse `expirada`.
 *
 * `decidirAccionEscalamiento` (arriba) SOLO puede actuar sobre
 * `pendiente`/`enviada` -- devuelve `'ninguna'` para cualquier otro estado a
 * propósito (esos casos ya se resolvieron o ya escalaron). Ese es
 * exactamente el hueco que dejó 39 alertas `escalada` atascadas para
 * siempre desde julio (`hato_alertas_config.destinatario_telegram_id` en
 * NULL significaba que nadie las respondía nunca, y nada volvía a tocarlas).
 * Esta función NO reemplaza a `decidirAccionEscalamiento` ni le agrega
 * casos -- es un chequeo INDEPENDIENTE que el caller aplica sobre las
 * alertas `escalada`/`respondida`, la misma regla que S2 construyó primero
 * como botón manual (`alertasVencidasParaExpirar`, `hatoAlertasUi.ts`, que
 * ahora DELEGA en esta función en vez de reimplementarla -- una sola
 * definición de "atascada" en todo el módulo).
 *
 * Ancla: `escalada_at` para `escalada` (con `updated_at` como respaldo si
 * faltara); `updated_at` para `respondida` (la única columna que se
 * actualiza en esa transición -- trigger `update_hato_alertas_updated_at`,
 * migración 056).
 */
export function decidirExpiracionTerminal(
  alerta: AlertaTerminalEnCola,
  fechaHoraReferencia: string,
  diasUmbral: number = DIAS_EXPIRACION_ALERTA,
): boolean {
  if (alerta.estado !== 'escalada' && alerta.estado !== 'respondida') return false;
  const ancla = alerta.escalada_at ?? alerta.updated_at;
  return diferenciaDiasIso(ancla, fechaHoraReferencia) > diasUmbral;
}

// ============================================================================
// BLOQUE 8 — Suscripciones por usuario de Telegram (migración 096, plan
// "Suscripciones a alertas por usuario de Telegram", 2026-08-14)
//
// Decisión del dueño (contrato, ver migración 096): BROADCAST con cierre por
// el primero -- una alerta se manda a TODOS los suscritos de su tipo, y la
// primera respuesta la cierra para todos. El escalamiento es una segunda
// casilla POR TIPO y por persona (`telegram_alertas_suscripciones.escalamiento`)
// -- la variable de entorno `HATO_ALERTAS_ESCALAMIENTO_TELEGRAM_ID` deja de
// ser la fuente de verdad (`hato-alertas-tick.ts` ya no la lee).
//
// Este bloque es deliberadamente GENÉRICO por módulo (`alertas_catalogo`
// sirve a cualquiera, no solo al hato) -- `claveAlertaCatalogo`/
// `agruparSuscriptoresPorClave` no importan nada de `calculosHato` ni saben
// qué es una vaca. Los constructores de mensaje de "ya resuelta"/"cerrada
// para todos" SÍ son específicos del hato porque forman parte del texto que
// ve Fernando/Martha en el chat -- si mañana `aguacate`/`ganado` tienen su
// propio motor de alertas, ese motor tendrá sus propios constructores de
// mensaje (mismo criterio que ya separa `hato_alertas` de un futuro
// `aguacate_alertas`).
// ============================================================================

/**
 * Clave de `alertas_catalogo` para un tipo de alerta de un módulo dado
 * (`modulo.tipo`, migración 096). Único punto que arma esa concatenación --
 * tanto el tick (resolver destinatarios/escalamiento) como cualquier código
 * futuro que necesite la misma clave la calculan aquí, nunca con un
 * template string suelto en otro archivo.
 */
export function claveAlertaCatalogo(modulo: string, tipo: string): string {
  return `${modulo}.${tipo}`;
}

/** Fila mínima de `telegram_alertas_suscripciones` JOIN `telegram_usuarios`
 * que este motor necesita -- el caller (tick) ya resolvió `telegram_id`
 * desde el embed y ya filtró `telegram_usuarios.activo = true` en la
 * consulta (un suscrito desactivado no debe recibir ni escalar). */
export interface FilaSuscripcionAlerta {
  alerta_clave: string;
  recibe: boolean;
  escalamiento: boolean;
  /** `telegram_usuarios.telegram_id`, como string -- mismo motivo que
   * `OpcionesEnvioTelegram.telegramId` en `telegram/enviar.ts` (no arriesgar
   * precisión de un `bigint` al pasar por un `number` de JS). */
  telegram_id: string;
}

/** Destinatarios de un tipo de alerta, ya separados por las dos casillas. Un
 * mismo `telegram_id` puede aparecer en ambas listas (recibe Y escala) o
 * solo en una. */
export interface SuscriptoresPorClave {
  recibe: string[];
  escalamiento: string[];
}

/**
 * Agrupa las filas de suscripción (ya resueltas a `telegram_id`, JOIN hecho
 * por el caller) por `alerta_clave`, separando quién recibe el envío normal
 * de quién recibe el escalamiento. Pura -- ninguna llamada a Supabase ni a
 * Telegram aquí, eso vive en `hato-alertas-tick.ts` (I/O).
 */
export function agruparSuscriptoresPorClave(filas: FilaSuscripcionAlerta[]): Map<string, SuscriptoresPorClave> {
  const mapa = new Map<string, SuscriptoresPorClave>();
  for (const fila of filas) {
    let entrada = mapa.get(fila.alerta_clave);
    if (!entrada) {
      entrada = { recibe: [], escalamiento: [] };
      mapa.set(fila.alerta_clave, entrada);
    }
    if (fila.recibe) entrada.recibe.push(fila.telegram_id);
    if (fila.escalamiento) entrada.escalamiento.push(fila.telegram_id);
  }
  return mapa;
}

// ----------------------------------------------------------------------------
// Mensajes de cierre (callback `hato_alerta:{id}:{si|no|otro}` en
// `telegram/bot.ts`) -- broadcast con cierre por el primero.
// ----------------------------------------------------------------------------

/** Texto corto de cada respuesta posible, para componer los mensajes de
 * cierre -- una sola definición, reutilizada por los dos constructores de
 * abajo (antes había un riesgo real de que "Todavía no" se escribiera
 * distinto en dos lugares). */
export function etiquetaRespuestaAlerta(respuesta: 'si' | 'no' | 'otro'): string {
  switch (respuesta) {
    case 'si':
      return 'Sí';
    case 'no':
      return 'Todavía no';
    case 'otro':
      return 'Otra cosa';
    default: {
      const _exhaustivo: never = respuesta;
      return _exhaustivo;
    }
  }
}

/**
 * Mensaje que reemplaza el de un suscrito que llega TARDE a responder una
 * alerta que otro suscrito ya cerró (broadcast, cierre por el primero) --
 * tanto para el popup de `answerCallbackQuery` de quien toca el botón dos
 * veces como para editar el mensaje de los demás suscritos cuando alguno de
 * ellos SÍ fue el primero. "Amablemente", no un error -- es el
 * comportamiento esperado del diseño, no una falla.
 */
export function construirMensajeAlertaYaResuelta(
  estado: EstadoAlertaHato,
  respondidaPor: string | null,
  respuesta: 'si' | 'no' | 'otro' | null,
): string {
  if (respondidaPor && respuesta) {
    return `Esta alerta ya fue resuelta por ${respondidaPor} (respuesta: "${etiquetaRespuestaAlerta(respuesta)}"). No quedó nada más por hacer.`;
  }
  return `Esta alerta ya no está activa (estado: ${estado}).`;
}

/**
 * Texto con el que se edita el mensaje de CADA suscrito al que se le envió
 * la alerta (vía `hato_alertas_envios.message_id`), una vez que uno de ellos
 * la cierra -- así todos ven que ya se resolvió y por quién, sin tener que
 * abrir la app. `mensajeOriginal` es el mismo texto que ya recibieron (se
 * conserva, no se reemplaza, para no perder el contexto de la alerta).
 */
export function construirMensajeCierreAlertaBroadcast(
  mensajeOriginal: string,
  respondidaPor: string,
  respuesta: 'si' | 'no' | 'otro',
): string {
  return `✅ Resuelto por ${respondidaPor}: "${etiquetaRespuestaAlerta(respuesta)}"\n\n${mensajeOriginal}`;
}

// ============================================================================
// BLOQUE 9 — Guardrail Telegram campo + efecto de dominio de la respuesta
// (issue #217, gestor de alertas web)
//
// Routing is data-driven (`telegram_alertas_suscripciones`). This block is
// the SAFETY NET so a bad checkbox cannot re-flood:
// - Fernando (rol_bot='campo') with gerencia types (`servicio_sin_confirmacion`,
//   `rechequeo_due`, `parto_proximo`);
// - Martha/Santiago (gerencia) with campo types (`secado_due`,
//   `tratamiento_paso`) — issue #251. Campo Telegram is Fernando-only at the
//   data layer (migrations 142/152); the tick still filters by rol_bot so a
//   gerencia checkbox cannot flood again.
//
// The web manager answers with the SAME domain effects as the Telegram
// callback `hato_alerta:{id}:{si|no|otro}` -- one function decides, two I/O
// callers (bot + AlertasView) write. Never a second notification stack.
// ============================================================================

/** The hato types that are *suggested* for a `rol_bot='campo'` user
 * (Fernando) when Gerencia creates his Telegram user. Only a default: since
 * 2026-10-05 (owner decision) nothing in code restricts who receives which
 * alert -- `telegram_alertas_suscripciones` (edited from Configuración →
 * Alertas) is the single source of truth, and the tick sends to exactly the
 * subscribed users. */
export const TIPOS_ALERTA_TELEGRAM_CAMPO: readonly TipoAlertaHato[] = [
  'secado_due',
  'tratamiento_paso',
];

export const CLAVES_ALERTA_TELEGRAM_CAMPO: readonly string[] = TIPOS_ALERTA_TELEGRAM_CAMPO.map(
  (tipo) => claveAlertaCatalogo('hato', tipo),
);

export const CLAVES_ALERTA_HATO_GERENCIA: readonly string[] = [
  claveAlertaCatalogo('hato', 'rechequeo_due'),
  claveAlertaCatalogo('hato', 'servicio_sin_confirmacion'),
  claveAlertaCatalogo('hato', 'parto_proximo'),
];

export type RespuestaAlertaHato = 'si' | 'no' | 'otro';

/** Estados on which Telegram and the web Sí/Todavía no/Otra cosa buttons
 * may still claim the row. Since #355 the bot claims the same set as the
 * web, including `escalada`: the tick re-sends that alert with buttons,
 * and a Sí on it has to register. A closed row is never claimed again. */
export const ESTADOS_ALERTA_RESPONSIBLES: readonly EstadoAlertaHato[] = [
  'pendiente',
  'enviada',
  'escalada',
];

export function esTipoAlertaTelegramCampo(tipo: string): boolean {
  return (TIPOS_ALERTA_TELEGRAM_CAMPO as readonly string[]).includes(tipo);
}

/** Inverse of `claveAlertaCatalogo` (`modulo.tipo` → `tipo`). A clave
 * without a dot is returned as-is -- never invent a module. */
export function tipoDesdeClaveCatalogo(clave: string): string {
  const i = clave.indexOf('.');
  return i < 0 ? clave : clave.slice(i + 1);
}

export function moduloDesdeClaveCatalogo(clave: string): string {
  const i = clave.indexOf('.');
  return i < 0 ? '' : clave.slice(0, i);
}

export function estadoTrasRespuestaAlerta(respuesta: RespuestaAlertaHato): EstadoAlertaHato {
  return respuesta === 'si' ? 'confirmada' : 'respondida';
}

export function puedeResponderAlerta(estado: EstadoAlertaHato): boolean {
  return (ESTADOS_ALERTA_RESPONSIBLES as readonly string[]).includes(estado);
}

export type EfectoDominioRespuestaAlerta =
  | { kind: 'secado_real'; animal_id: string }
  | { kind: 'tratamiento_paso'; paso_id: string }
  | { kind: 'ninguno' };

/**
 * Domain effect of answering an alert. Only `si` writes anything beyond the
 * alerta row itself -- same contract as `telegram/bot.ts` since S6.
 * `no`/`otro` leave the clinical tables untouched for Martha to review.
 */
export function efectoDominioRespuestaAlerta(
  alerta: { tipo: TipoAlertaHato; animal_id: string | null; paso_id: string | null },
  respuesta: RespuestaAlertaHato,
): EfectoDominioRespuestaAlerta {
  if (respuesta !== 'si') return { kind: 'ninguno' };
  if (alerta.tipo === 'secado_due' && alerta.animal_id) {
    return { kind: 'secado_real', animal_id: alerta.animal_id };
  }
  if (alerta.tipo === 'tratamiento_paso' && alerta.paso_id) {
    return { kind: 'tratamiento_paso', paso_id: alerta.paso_id };
  }
  return { kind: 'ninguno' };
}

/** Row shape the bot and the web manager both INSERT into `hato_eventos`
 * when Sí confirms a `secado_due`. One constructor, two callers.
 *
 * `createdBy` is `usuarios.id` of whoever answered. Null is a real
 * "we could not resolve an author" — never a placeholder uuid. A blank
 * string is the same as null: it is not an author. */
export function payloadEventoSecadoDesdeAlerta(
  animalId: string,
  alertaId: string,
  fecha: string,
  createdBy: string | null,
): {
  animal_id: string;
  tipo: 'secado_real';
  fecha: string;
  fecha_confianza: 'aproximada';
  alerta_id: string;
  fuente: 'alerta';
  created_by: string | null;
} {
  const autor = typeof createdBy === 'string' && createdBy.trim() !== '' ? createdBy.trim() : null;
  return {
    animal_id: animalId,
    tipo: 'secado_real',
    fecha,
    fecha_confianza: 'aproximada',
    alerta_id: alertaId,
    fuente: 'alerta',
    created_by: autor,
  };
}

const MESES_CORTOS_ES = [
  'ene', 'feb', 'mar', 'abr', 'may', 'jun',
  'jul', 'ago', 'sep', 'oct', 'nov', 'dic',
] as const;

/** `2026-10-28` → `28 oct`. A date that is not `AAAA-MM-DD` is returned
 * as-is: inventing a month would be worse than showing the raw string. */
export function fechaCortaEs(iso: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!partes) return iso;
  const mes = MESES_CORTOS_ES[Number(partes[2]) - 1];
  if (!mes) return iso;
  return `${Number(partes[3])} ${mes}`;
}

/**
 * Texto que reemplaza el mensaje de quien acaba de responder una alerta.
 * Hora y día ya vienen en calendario Bogotá; esta función no mira el reloj.
 *
 * Sí de secado: `✅ Registrado: Sí · Vaca 141 (CUCA) · secado del 28 oct · 20:00`.
 * Todavía no / Otra cosa no afirman un secado que no se escribió.
 */
export function construirMensajeConfirmacionRespuesta(input: {
  respuesta: RespuestaAlertaHato;
  numero: number | null;
  nombre: string | null;
  fechaIso: string;
  hora: string;
  efecto: 'secado' | 'tratamiento' | 'ninguno';
}): string {
  const etiqueta = etiquetaRespuestaAlerta(input.respuesta);
  const vaca = input.numero != null && input.nombre
    ? `Vaca ${input.numero} (${input.nombre})`
    : input.numero != null
      ? `Vaca ${input.numero}`
      : input.nombre
        ? `Vaca ${input.nombre}`
        : null;
  const fechaCorta = fechaCortaEs(input.fechaIso);
  const hecho = input.respuesta === 'si' && input.efecto === 'secado'
    ? `secado del ${fechaCorta}`
    : input.respuesta === 'si' && input.efecto === 'tratamiento'
      ? `paso del ${fechaCorta}`
      : fechaCorta;
  const partes = [etiqueta, vaca, hecho, input.hora].filter((parte): parte is string => !!parte);
  return `✅ Registrado: ${partes.join(' · ')}`;
}
