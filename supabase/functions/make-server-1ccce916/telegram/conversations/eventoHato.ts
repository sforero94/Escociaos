// telegram/conversations/eventoHato.ts — Registro en campo de eventos del
// ciclo reproductivo (N5-N9 del plan
// docs/plan_hato_telegram_estados_agosto_2026.md).
//
// ORIGEN: visita del dueño a la finca, 2026-08-13. Fernando vio una vaca en
// celo, llevó el toro y la montó — y no tenía ninguna forma de dejarlo
// asentado hasta el chequeo bimensual de la veterinaria. Este flujo es esa
// forma.
//
// DECISIÓN D-B (dueño, en chips): **Telegram escribe DIRECTO**, sin cola de
// aprobación. El evento existe apenas Fernando lo registra y Martha lo
// corrige después desde la Hoja de Vida. Lo que hace tolerable esa decisión
// es el "Deshacer" del final: el error más probable no es inventarse un
// evento, es elegir la vaca equivocada del listado, y eso se ve en el
// resumen inmediatamente.
//
// CONTRATOS QUE ESTE ARCHIVO RESPETA
// ----------------------------------
// 1. **`created_by` explícito** desde `telegram_usuarios.usuario_id`. El bot
//    escribe con `service_role`, donde `auth.uid()` es NULL: ni los triggers
//    de atribución (040/050/063/074) ni la traza de `hato_correcciones`
//    (084) se disparan solos. Sin esto, todo lo que registre Fernando queda
//    sin autor, que es la brecha conocida del módulo.
// 2. **`chequeo_vaca_id` queda en NULL** (no se toca). Es lo que hace estos
//    eventos INTOCABLES por `fn_hato_commit_chequeo` (065): re-aprobar un
//    chequeo borra y reinserta solo SUS propios eventos.
// 3. **Nunca se inventa una fecha.** Por defecto hoy en hora de Bogotá
//    (`hoyBogota()`), nunca `new Date().toISOString()` a secas: el servidor
//    Deno corre en UTC y de 19:00 en adelante eso ya es mañana — la misma
//    trampa que documenta el CLAUDE.md raíz para el navegador.
// 4. **Advertir, nunca bloquear** (regla general del módulo): un secado
//    antes de lo proyectado se avisa con los días de diferencia y se
//    registra igual. Es justamente el caso que motivó este flujo (dos vacas
//    con producción muy baja que hubo que secar antes de lo presupuestado).

import { Conversation } from "npm:@grammyjs/conversations@2";
import { InlineKeyboard } from "npm:grammy@1";
import { createClient } from "npm:@supabase/supabase-js@2";
import type { BotContext } from "../types.ts";
import {
  derivarEstadoReproductivo,
  type EstadoActualHatoRow,
  type HatoConfig,
} from "../../calculos-hato.ts";
import { construirHatoConfigDesdeFilas } from "../../hato-config-desde-tabla.ts";
import {
  avisoPartoSinServicio,
  CHAPETA_PROVISIONAL_DESDE,
  CLAVE_ETAPA_PREVIA,
  crearFichaCriaConReintento,
  debeCrearFichaCria,
  elegirToroDelServicio,
  mensajeCriaCreada,
  NOMBRE_CRIA_SIN_NOMBRE,
  partoPromueveAVaca,
} from "../../hato-cria-automatica.ts";
import {
  construirCallbackDeshacerEvento,
  construirCallbackDeshacerTratamiento,
} from "../eventoHatoUndo.ts";
import {
  mensajeResolverUsuarioTelegram,
  resolverUsuarioTelegram,
} from "../resolverUsuarioTelegram.ts";
import { ofrecerPasosPendientes, type PasoTratamientoPendiente } from "../confirmarPasoTratamiento.ts";
import { cerrarAlertaEnEnvios } from "../enviar.ts";
import {
  avisoFechaLejana,
  fechaLegible,
  leerFecha,
  leerFechaFutura,
  type LecturaFecha,
  type ResultadoFecha,
} from "../fechaDDMM.ts";

function getSupabaseAdmin() {
  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return createClient(url, serviceKey, { auth: { persistSession: false } });
}

/** "Hoy" en Bogotá (UTC-5), no en UTC. Ver contrato 3 de la cabecera. */
function hoyBogota(): string {
  const ahora = new Date();
  const bogota = new Date(ahora.getTime() - 5 * 60 * 60 * 1000);
  return bogota.toISOString().slice(0, 10);
}

/**
 * ¿El usuario está pidiendo salirse?
 *
 * Mientras una conversación está activa, el `bot.command("cancelar")` global de
 * `bot.ts` **NUNCA se dispara**: el plugin de conversaciones consume el update
 * antes de que llegue a los handlers de comandos. Así que cada paso que espera
 * texto libre tiene que reconocer la cancelación por su cuenta, o el usuario
 * queda encerrado sin más salida que bloquear el bot.
 *
 * No es hipotético: el dueño lo encontró el 2026-08-14 en el paso de fecha —
 * `/cancelar`, `/pesaje` y "Cancelar" respondían "Formato inválido" en bucle.
 *
 * Se acepta con y sin barra a propósito. Con barra es lo que el usuario escribe
 * por instinto (y lo que el propio mensaje del paso de la vaca le promete); sin
 * barra es lo que escribe quien viene de tocar un botón "❌ Cancelar". Ninguna
 * de las dos formas puede confundirse con una fecha DD/MM.
 */
function esCancelar(texto: string): boolean {
  const t = texto.trim().toLowerCase();
  return t === "/cancelar" || t === "cancelar" || t === "/cancel";
}

/** Copy of the date step. Tratamiento exige año (issue #213); el resto de
 * `/evento` sigue aceptando DD/MM. */
function mensajeFechaInvalida(leida: ResultadoFecha, requiereAnio: boolean): string {
  if (requiereAnio) {
    if (leida.tipo === "invalido" && leida.motivo === "sin_anio") {
      return "Esa fecha no trae el año. Escríbela como DD/MM/AAAA (ej: 16/07/2026), o /cancelar para salir.";
    }
    return "No entendí esa fecha. Escribe DD/MM/AAAA (ej: 16/07/2026), o /cancelar para salir.";
  }
  return "No entendí esa fecha. Escribe DD/MM (ej: 12/08) o DD/MM/AAAA (ej: 12/08/2026), o /cancelar para salir.";
}

// `parseDDMM`/`fechaLegible` se movieron a `../fechaDDMM.ts` el 2026-09-08.
// El parser no estaba mal —hacía DD/MM, que es lo que el paso promete— pero
// resolvía en silencio un texto que se lee de dos formas, y eso corrió cuatro
// servicios cuatro meses. Ver la cabecera de ese módulo.

/**
 * Pide una línea de texto libre y devuelve `null` si el usuario cancela.
 *
 * Mismo patrón que el paso de fecha: `conversation.wait()` a secas, porque
 * el paso tiene que atender DOS cosas — el texto y el botón de cancelar — y
 * `editMessageText` deja el mensaje anterior sin teclado. Lo que no sea ni
 * una ni otra (una foto, un sticker) se ignora y se vuelve a preguntar.
 *
 * `opcional` agrega el botón "Omitir": sin él, el único modo de saltarse un
 * campo opcional sería escribir algo, que es justo lo contrario.
 */
async function pedirTexto(
  conversation: Conversation<BotContext>,
  ctx: BotContext,
  args: { titulo: string; opcional: boolean; maximo: number },
): Promise<{ cancelado: boolean; texto: string | null }> {
  const kb = new InlineKeyboard();
  if (args.opcional) kb.text("⏭️ Omitir", "txt_omitir");
  kb.text("❌ Cancelar", "cancel_flow");
  await ctx.reply(args.titulo, { reply_markup: kb, parse_mode: "Markdown" });

  while (true) {
    const paso = await conversation.wait();

    const dataBoton = paso.callbackQuery?.data;
    if (dataBoton) {
      await paso.answerCallbackQuery();
      if (dataBoton === "cancel_flow") return { cancelado: true, texto: null };
      if (dataBoton === "txt_omitir" && args.opcional) return { cancelado: false, texto: null };
      continue;
    }

    const texto = paso.message?.text;
    if (!texto) continue;
    if (esCancelar(texto)) return { cancelado: true, texto: null };

    const limpio = texto.trim();
    if (limpio === "") {
      if (args.opcional) return { cancelado: false, texto: null };
      await paso.reply("No puede ir vacío. Escríbelo, o /cancelar para salir.");
      continue;
    }
    if (limpio.length > args.maximo) {
      await paso.reply(`Es muy largo (máximo ${args.maximo} caracteres). Acórtalo, por favor.`);
      continue;
    }
    return { cancelado: false, texto: limpio };
  }
}

// ============================================================================
// Tipos de evento que este flujo sabe registrar
// ============================================================================

type ClaveEvento =
  | "monta"
  | "inseminacion"
  | "secado"
  | "parto"
  | "aborto"
  | "tratamiento";

interface DefinicionEvento {
  etiqueta: string;
  /** `hato_eventos.tipo` real. `monta`/`inseminacion` son el MISMO tipo
   * (`servicio`) distinguidos por `tipo_servicio` — el CHECK de la tabla ya
   * lo modela así desde 053, no se agrega ningún tipo nuevo.
   *
   * `null` para el tratamiento: NO es un evento del ciclo reproductivo y no
   * entra a `hato_eventos` (decisión del dueño 2026-09-09, "solo la card de
   * Tratamientos"). Vive en `hato_tratamientos`, se escribe por RPC, y el
   * CHECK de `hato_eventos.tipo` queda intacto. Cambiar esto sin decidir en
   * el mismo commit cómo lo clasifica `derivarEstadoReproductivo` tira al
   * animal a `indeterminado` — la trampa que documenta S3/T4a. */
  tipo: "servicio" | "secado_real" | "parto" | "aborto" | null;
  tipoServicio?: "monta" | "inseminacion";
  /** ¿Pide toro del catálogo? */
  pideToro: boolean;
  /** Camino de escritura aparte: `fn_hato_registrar_tratamiento` (138). */
  esTratamiento?: boolean;
}

const EVENTOS: Record<ClaveEvento, DefinicionEvento> = {
  monta: { etiqueta: "🐂 Monta", tipo: "servicio", tipoServicio: "monta", pideToro: true },
  inseminacion: { etiqueta: "💉 Inseminación", tipo: "servicio", tipoServicio: "inseminacion", pideToro: true },
  secado: { etiqueta: "🌾 Secado", tipo: "secado_real", pideToro: false },
  parto: { etiqueta: "🐄 Parto", tipo: "parto", pideToro: false },
  aborto: { etiqueta: "⚠️ Aborto", tipo: "aborto", pideToro: false },
  tratamiento: { etiqueta: "💊 Tratamiento", tipo: null, pideToro: false, esTratamiento: true },
};

/** Destinos de cría del CHECK de `hato_eventos.cria_destino` (053). */
const DESTINOS_CRIA: Array<{ clave: string; etiqueta: string }> = [
  { clave: "retenida", etiqueta: "Hembra, se queda" },
  { clave: "hembra_vendida", etiqueta: "Hembra, se vende" },
  { clave: "macho_vendido", etiqueta: "Macho, se vende" },
  { clave: "muerta", etiqueta: "Nació muerta" },
];

// ============================================================================
// Datos que el flujo lee de la base
// ============================================================================

interface VacaCandidata {
  animal_id: string;
  numero: number | null;
  nombre: string | null;
  fila: EstadoActualHatoRow;
}

interface ToroCatalogo {
  id: string;
  nombre: string;
  raza: string | null;
  /** Solo para inseminación: lote de pajillas y stock restante. */
  pajillaId: string | null;
  stock: number | null;
}

function etiquetaVaca(v: { numero: number | null; nombre: string | null }): string {
  // Lidera con el NOMBRE, no con la chapeta: Fernando lee el nombre en el
  // corral y una parte del hato carga números provisionales (800-999) que no
  // corresponden a ninguna caravana física (migración 066).
  const nombre = v.nombre ?? "sin nombre";
  return v.numero != null ? `${nombre} (#${v.numero})` : `${nombre} (sin caravana)`;
}

/** Normaliza para buscar: sin acentos, sin mayúsculas, sin espacios extra. */
function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * N4 — búsqueda de la vaca por nombre o chapeta. Devuelve TODAS las
 * coincidencias: dos vacas activas pueden llamarse igual (el caso real MOCA
 * #177/#183 del módulo), y adjudicar una sola sería elegir por el usuario.
 */
export function buscarVacas(vacas: VacaCandidata[], consulta: string): VacaCandidata[] {
  const q = normalizar(consulta);
  if (!q) return [];
  const comoNumero = /^#?\d+$/.test(q) ? Number(q.replace("#", "")) : null;
  if (comoNumero !== null) {
    const porNumero = vacas.filter((v) => v.numero === comoNumero);
    if (porNumero.length > 0) return porNumero;
  }
  const exactas = vacas.filter((v) => normalizar(v.nombre ?? "") === q);
  if (exactas.length > 0) return exactas;
  return vacas.filter((v) => normalizar(v.nombre ?? "").includes(q));
}

// ============================================================================
// Conversación
// ============================================================================

export async function eventoHatoConversation(
  conversation: Conversation<BotContext>,
  ctx: BotContext,
) {
  let escrito = false;
  try {
    // ── Paso 1: ¿qué pasó? ────────────────────────────────────────────
    const kbTipo = new InlineKeyboard()
      .text(EVENTOS.monta.etiqueta, "ev_monta")
      .text(EVENTOS.inseminacion.etiqueta, "ev_inseminacion")
      .row()
      .text(EVENTOS.secado.etiqueta, "ev_secado")
      .text(EVENTOS.parto.etiqueta, "ev_parto")
      .row()
      .text(EVENTOS.aborto.etiqueta, "ev_aborto")
      .text(EVENTOS.tratamiento.etiqueta, "ev_tratamiento")
      .row()
      .text("❌ Cancelar", "cancel_flow");

    await ctx.reply("📋 *Registrar evento del hato*\n\n¿Qué pasó?", {
      reply_markup: kbTipo,
      parse_mode: "Markdown",
    });

    const cbTipo = await conversation.waitForCallbackQuery([
      "ev_monta", "ev_inseminacion", "ev_secado", "ev_parto", "ev_aborto",
      "ev_tratamiento", "cancel_flow",
    ]);
    await cbTipo.answerCallbackQuery();
    if (cbTipo.callbackQuery.data === "cancel_flow") {
      await ctx.reply("Operación cancelada.");
      return conversation.halt();
    }
    const clave = cbTipo.callbackQuery.data.replace("ev_", "") as ClaveEvento;
    const def = EVENTOS[clave];
    await cbTipo.editMessageText(`📋 Evento: *${def.etiqueta}*`, { parse_mode: "Markdown" });

    // ── Paso 2: cargar hato + config ──────────────────────────────────
    const { vacas, config } = await conversation.external(async () => {
      const sb = getSupabaseAdmin();
      const [estadoRes, configRes] = await Promise.all([
        sb
          .from("v_hato_estado_actual")
          .select(
            "animal_id, numero, nombre, etapa, raza, estado, num_partos, ultimo_chequeo_fecha, " +
              "ultimo_servicio_fecha, ultimo_parto_fecha, ultimo_secado_real_fecha, " +
              "ultima_confirmacion_prenez_fecha, ultimo_evento_fecha, ultimo_estado_chequeo, " +
              "ultima_confirmacion_prenez_metodo, ultimo_aborto_fecha",
          )
          .eq("estado", "activa")
          .neq("etapa", "ternera"),
        sb.from("hato_config").select("clave, valor"),
      ]);
      if (estadoRes.error) throw new Error(`Error cargando el hato: ${estadoRes.error.message}`);
      if (configRes.error) throw new Error(`Error cargando configuración: ${configRes.error.message}`);

      const filas = (estadoRes.data ?? []) as Array<Record<string, unknown>>;
      const candidatas: VacaCandidata[] = filas.map((f) => ({
        animal_id: f.animal_id as string,
        numero: (f.numero as number | null) ?? null,
        nombre: (f.nombre as string | null) ?? null,
        fila: f as unknown as EstadoActualHatoRow,
      }));
      return {
        vacas: candidatas,
        config: construirHatoConfigDesdeFilas(
          (configRes.data ?? []) as Array<{ clave: string; valor: unknown }>,
        ) as HatoConfig,
      };
    });

    if (vacas.length === 0) {
      await ctx.reply("No hay vacas ni novillas activas en el hato.");
      return;
    }

    // ── Paso 3: ¿cuál vaca? ───────────────────────────────────────────
    await ctx.reply("🔎 Escribe el *nombre* o la *chapeta* de la vaca.", { parse_mode: "Markdown" });

    let vaca: VacaCandidata | null = null;
    while (!vaca) {
      const txt = await conversation.waitFor("message:text");
      const consulta = txt.message.text.trim();
      if (esCancelar(consulta)) {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }
      if (consulta.startsWith("/")) {
        await txt.reply("Escribe el nombre o la chapeta, sin comandos. Usa /cancelar para salir.");
        continue;
      }

      const encontradas = buscarVacas(vacas, consulta);
      if (encontradas.length === 0) {
        await txt.reply(`No encontré ninguna vaca activa que coincida con "${consulta}". Intenta de nuevo.`);
        continue;
      }
      if (encontradas.length === 1) {
        vaca = encontradas[0];
        break;
      }

      // Homónimas o coincidencias parciales: SIEMPRE elige el humano.
      const kb = new InlineKeyboard();
      encontradas.slice(0, 10).forEach((v, i) => {
        kb.text(etiquetaVaca(v), `vaca_${i}`).row();
      });
      kb.text("❌ Cancelar", "cancel_flow");
      await txt.reply(`Hay ${encontradas.length} coincidencias. ¿Cuál es?`, { reply_markup: kb });

      const cbVaca = await conversation.waitForCallbackQuery(/^(vaca_\d+|cancel_flow)$/);
      await cbVaca.answerCallbackQuery();
      if (cbVaca.callbackQuery.data === "cancel_flow") {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }
      vaca = encontradas[Number(cbVaca.callbackQuery.data.replace("vaca_", ""))];
    }

    const estadoActual = derivarEstadoReproductivo(vaca.fila, config, hoyBogota());

    if (def.esTratamiento) {
      const continuar = await ofrecerPasosPendientes({
        hoy: hoyBogota(),
        transporte: {
          decir: async (texto, botones) => {
            await ctx.reply(texto, botones ? { reply_markup: { inline_keyboard: botones } } : {});
          },
          esperar: async () => {
            const entrada = await conversation.wait();
            if (entrada.callbackQuery) await entrada.answerCallbackQuery();
            return { texto: entrada.message?.text, callback: entrada.callbackQuery?.data };
          },
        },
        cargar: () => conversation.external(async () => {
          const sb = getSupabaseAdmin();
          const pendientes: PasoTratamientoPendiente[] = [];
          for (let desde = 0; ; desde += 500) {
            const { data, error } = await sb.from("hato_tratamiento_pasos")
              .select("id, descripcion, fecha_programada, hato_tratamientos!inner(nombre, fecha_inicio, animal_id, estado)")
              .eq("hato_tratamientos.animal_id", vaca!.animal_id)
              .eq("hato_tratamientos.estado", "activo")
              .is("fecha_ejecutada", null)
              .order("fecha_programada").order("id").range(desde, desde + 499);
            if (error) throw new Error(error.message);
            for (const fila of data ?? []) {
              const cabecera = fila.hato_tratamientos as unknown as { nombre: string; fecha_inicio: string };
              pendientes.push({ id: fila.id, descripcion: fila.descripcion,
                fecha_programada: fila.fecha_programada, nombre: cabecera.nombre,
                fecha_inicio: cabecera.fecha_inicio });
            }
            if ((data?.length ?? 0) < 500) return pendientes;
          }
        }),
        confirmar: async (paso, fecha) => {
          const resultado = await conversation.external(async () => {
            const sb = getSupabaseAdmin();
            const actor = await resolverUsuarioTelegram(sb, ctx.from?.id);
            if (!actor.ok || !actor.usuarioId) throw new Error("Cuenta no vinculada.");
            const { data, error } = await sb.rpc("fn_hato_confirmar_paso_tratamiento", {
              p_animal_id: vaca!.animal_id, p_paso_id: paso.id,
              p_fecha_ejecutada: fecha,
              p_respondida_por: actor.nombreDisplay || `Telegram ${ctx.from!.id}`,
            });
            if (error) throw new Error(error.message);
            return data as { alerta_ids: string[]; ya_confirmado: boolean };
          });
          escrito = true;
          // El cierre en la base ya se confirmó. Fallos de edición de mensajes
          // no deben convertirlo en un supuesto fallo de escritura.
          await conversation.external(async () => {
            try {
              const sb = getSupabaseAdmin();
              for (const id of resultado.alerta_ids) {
                await cerrarAlertaEnEnvios(sb, id, null,
                  `✅ Paso de tratamiento confirmado desde /tratamiento.\n🐄 ${etiquetaVaca(vaca!)}\n${paso.nombre}\nAplicado: ${fechaLegible(fecha)}`);
              }
            } catch (error) {
              console.error("[tratamiento] Paso guardado; fallo al cerrar mensajes:", error);
            }
          });
        },
      });
      if (!continuar) return;
      // El paso anterior ya tuvo su mensaje de éxito. La escritura del
      // tratamiento NUEVO todavía no ocurrió: un fallo no debe decir que
      // este segundo registro quedó guardado.
      escrito = false;
    }

    // ── Paso 4: fecha ─────────────────────────────────────────────────
    const hoy = hoyBogota();
    const kbFecha = new InlineKeyboard()
      .text(`✅ Hoy (${fechaLegible(hoy)})`, "fecha_hoy")
      .row()
      .text("📅 Otra fecha", "fecha_otra")
      .text("❌ Cancelar", "cancel_flow");
    await ctx.reply(`🐄 *${etiquetaVaca(vaca)}*\n¿Cuándo fue?`, {
      reply_markup: kbFecha,
      parse_mode: "Markdown",
    });

    const cbFecha = await conversation.waitForCallbackQuery(["fecha_hoy", "fecha_otra", "cancel_flow"]);
    await cbFecha.answerCallbackQuery();
    if (cbFecha.callbackQuery.data === "cancel_flow") {
      await ctx.reply("Operación cancelada.");
      return conversation.halt();
    }

    let fecha = hoy;
    if (cbFecha.callbackQuery.data === "fecha_otra") {
      // El `editMessageText` reemplaza el teclado anterior, así que sin esto el
      // paso se queda SIN ningún botón de salida y el único escape es acertar
      // una fecha válida. Se repone el "❌ Cancelar" y además se acepta la
      // cancelación escrita (ver `esCancelar`).
      const kbCancelarFecha = new InlineKeyboard().text("❌ Cancelar", "cancel_flow");
      const requiereAnioHecho = Boolean(def.esTratamiento);
      await cbFecha.editMessageText(
        requiereAnioHecho
          ? "📅 Escribe la fecha como DD/MM/AAAA (ej: 12/08/2026)\n\nO escribe /cancelar para salir."
          : "📅 Escribe la fecha como DD/MM (ej: 12/08)\n\nO escribe /cancelar para salir.",
        { reply_markup: kbCancelarFecha },
      );
      // `conversation.wait()` a secas, no un filtro: este paso tiene que poder
      // atender DOS cosas (el texto de la fecha y el botón de cancelar) y es la
      // única primitiva que el resto del bot ya usa de forma indiscutible. Lo
      // que no sea ni una ni otra (una foto, un sticker) se ignora y se vuelve
      // a preguntar, en vez de romper el flujo.
      while (true) {
        const paso = await conversation.wait();

        const dataBoton = paso.callbackQuery?.data;
        if (dataBoton) {
          await paso.answerCallbackQuery();
          if (dataBoton === "cancel_flow") {
            await ctx.reply("Operación cancelada.");
            return conversation.halt();
          }
          continue;
        }

        const texto = paso.message?.text;
        if (!texto) continue;

        if (esCancelar(texto)) {
          await ctx.reply("Operación cancelada.");
          return conversation.halt();
        }
        const leida = leerFecha(texto, hoy, "pasado", {
          requiereAnio: Boolean(def.esTratamiento),
        });
        if (leida.tipo === "invalido") {
          await paso.reply(mensajeFechaInvalida(leida, Boolean(def.esTratamiento)));
          continue;
        }
        if (leida.tipo === "unico") {
          fecha = leida.fecha.iso;
          break;
        }

        // Ambigua: «5/9» es 5 de septiembre o 9 de mayo, y el sistema NO
        // elige. Elegir en silencio es lo que corrió cuatro servicios de
        // Martha el 2026-09-08 (ver la cabecera de `fechaDDMM.ts`). Las dos
        // opciones se muestran en prosa —nunca «5/9», que es el texto que se
        // está desambiguando— y la más cercana a hoy va primero.
        //
        // Hallazgo ESCO-87 (2026-09-10): once servicios más se transpusieron
        // DESPUÉS de que este mismo diálogo ya estaba desplegado y
        // preguntando. La fecha correcta se calculó y se ofreció primero en
        // todos los casos verificados -- el defecto no está en el parser, que
        // ya no elige por su cuenta. Se marca el botón "probable" con ⭐ para
        // que un toque apresurado en una ráfaga de registros tenga una señal
        // visual extra antes de tocar el segundo botón por error.
        const opciones: LecturaFecha[] = [leida.probable, leida.alterna];
        const kbAmbigua = new InlineKeyboard()
          .text(`⭐ ${opciones[0].etiqueta}`, "fecha_amb_0")
          .row()
          .text(opciones[1].etiqueta, "fecha_amb_1")
          .row()
          .text("❌ Cancelar", "cancel_flow");
        await paso.reply(
          `📅 "${texto.trim()}" se puede leer de dos formas. ¿Cuál es?\n\n⭐ = la más probable (la más cercana a hoy). Revisa antes de tocar.`,
          { reply_markup: kbAmbigua },
        );

        const cbAmb = await conversation.waitForCallbackQuery([
          "fecha_amb_0",
          "fecha_amb_1",
          "cancel_flow",
        ]);
        await cbAmb.answerCallbackQuery();
        if (cbAmb.callbackQuery.data === "cancel_flow") {
          await ctx.reply("Operación cancelada.");
          return conversation.halt();
        }
        fecha = opciones[cbAmb.callbackQuery.data === "fecha_amb_0" ? 0 : 1].iso;
        await cbAmb.editMessageText(`📅 Fecha: ${fechaLegible(fecha)}`);
        break;
      }
    } else {
      await cbFecha.editMessageText(`📅 Fecha: ${fechaLegible(fecha)}`);
    }

    // ── Paso 5: datos propios del tipo de evento ──────────────────────
    let toro: ToroCatalogo | null = null;
    let criaDestino: string | null = null;
    // Tratamiento (138). Tres campos y ninguno del catálogo: el nombre es
    // texto libre a propósito (`hato_protocolos` sigue vacío) y la dosis,
    // quién aplicó y el retiro de leche caben en la nota mientras se aprende
    // cuáles se repiten lo bastante como para ser columna.
    let nombreTratamiento: string | null = null;
    let notaTratamiento: string | null = null;
    let fechaProximoPaso: string | null = null;

    if (def.esTratamiento) {
      const rNombre = await pedirTexto(conversation, ctx, {
        titulo: "💊 ¿Qué le aplicaste?\n\nEj: *Estrumate*",
        opcional: false,
        maximo: 120,
      });
      if (rNombre.cancelado) {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }
      nombreTratamiento = rNombre.texto;

      // La próxima fecha es lo ÚNICO que enciende la alerta
      // `tratamiento_paso` del motor (056/S6). Se pregunta siempre, y el
      // mensaje dice qué pasa si se omite: dejarla vacía tiene que ser una
      // decisión, no un descuido.
      const kbProximo = new InlineKeyboard()
        .text("📅 Sí, poner fecha", "prox_si")
        .row()
        .text("⏭️ No hace falta", "prox_no")
        .text("❌ Cancelar", "cancel_flow");
      await ctx.reply(
        "⏰ ¿Hay que hacer algo más después (otra dosis, un control)?\n\n" +
          "Si pones fecha, ese día te llega un recordatorio por aquí.",
        { reply_markup: kbProximo },
      );

      const cbProximo = await conversation.waitForCallbackQuery(["prox_si", "prox_no", "cancel_flow"]);
      await cbProximo.answerCallbackQuery();
      if (cbProximo.callbackQuery.data === "cancel_flow") {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }

      if (cbProximo.callbackQuery.data === "prox_si") {
        const kbCancelarProx = new InlineKeyboard().text("❌ Cancelar", "cancel_flow");
        await cbProximo.editMessageText(
          "📅 ¿Qué día? Escríbelo como DD/MM/AAAA (ej: 20/09/2026)\n\nO escribe /cancelar para salir.",
          { reply_markup: kbCancelarProx },
        );
        while (true) {
          const paso = await conversation.wait();

          const dataBoton = paso.callbackQuery?.data;
          if (dataBoton) {
            await paso.answerCallbackQuery();
            if (dataBoton === "cancel_flow") {
              await ctx.reply("Operación cancelada.");
              return conversation.halt();
            }
            continue;
          }

          const texto = paso.message?.text;
          if (!texto) continue;
          if (esCancelar(texto)) {
            await ctx.reply("Operación cancelada.");
            return conversation.halt();
          }

          // `leerFechaFutura`, no `leerFecha`: un paso programado mira hacia
          // adelante. `requiereAnio: true` (issue #213): sin año, un "16/07"
          // escrito en septiembre se adelantaba a 2027. Con el año escrito
          // el parser ya no corre el año; esta bandera cierra el hueco.
          const leida = leerFechaFutura(texto, hoy, { requiereAnio: true });
          if (leida.tipo === "invalido") {
            await paso.reply(mensajeFechaInvalida(leida, true));
            continue;
          }

          // La ambigüedad se pregunta igual que en el paso de fecha, y por el
          // mismo motivo: que la fecha sea futura no vuelve menos ambiguo un
          // "5/9". Elegir en silencio es lo que corrió cuatro servicios de
          // Martha el 2026-09-08 (cabecera de `fechaDDMM.ts`).
          let elegida: string;
          if (leida.tipo === "unico") {
            elegida = leida.fecha.iso;
          } else {
            const opciones: LecturaFecha[] = [leida.probable, leida.alterna];
            const kbAmbigua = new InlineKeyboard()
              .text(opciones[0].etiqueta, "prox_amb_0")
              .row()
              .text(opciones[1].etiqueta, "prox_amb_1")
              .row()
              .text("❌ Cancelar", "cancel_flow");
            await paso.reply(`📅 "${texto.trim()}" se puede leer de dos formas. ¿Cuál es?`, {
              reply_markup: kbAmbigua,
            });

            const cbAmb = await conversation.waitForCallbackQuery([
              "prox_amb_0",
              "prox_amb_1",
              "cancel_flow",
            ]);
            await cbAmb.answerCallbackQuery();
            if (cbAmb.callbackQuery.data === "cancel_flow") {
              await ctx.reply("Operación cancelada.");
              return conversation.halt();
            }
            elegida = opciones[cbAmb.callbackQuery.data === "prox_amb_0" ? 0 : 1].iso;
            await cbAmb.editMessageText(`⏰ Próximo: ${fechaLegible(elegida)}`);
          }

          // El RPC rechaza un paso anterior al inicio; se avisa acá para que
          // el usuario corrija en el momento y no al final del flujo.
          if (elegida < fecha) {
            await ctx.reply(
              `Esa fecha (${fechaLegible(elegida)}) es anterior al tratamiento (${fechaLegible(fecha)}). Escribe otra, o /cancelar.`,
            );
            continue;
          }
          fechaProximoPaso = elegida;
          break;
        }
      } else {
        await cbProximo.editMessageText("⏰ Sin próxima fecha.");
      }

      const rNota = await pedirTexto(conversation, ctx, {
        titulo:
          "📝 ¿Algo más? (opcional)\n\nDosis, quién lo aplicó, días de retiro de la leche.",
        opcional: true,
        maximo: 500,
      });
      if (rNota.cancelado) {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }
      notaTratamiento = rNota.texto;
    }

    if (def.pideToro) {
      const toros = await conversation.external(async () => {
        const sb = getSupabaseAdmin();
        const { data: torosData, error } = await sb
          .from("hato_toros")
          .select("id, nombre, raza")
          .eq("activo", true)
          .eq("tipo", def.tipoServicio === "monta" ? "monta" : "inseminacion")
          .order("nombre");
        if (error) throw new Error(`Error cargando toros: ${error.message}`);

        // Para inseminación se anexa el stock de pajillas del lote, que es lo
        // que hay que descontar. La vista puede dar negativo: se avisa, NUNCA
        // se bloquea (Épica G3).
        let stockPorToro = new Map<string, { pajillaId: string; stock: number }>();
        if (def.tipoServicio === "inseminacion") {
          const { data: stockData, error: stockErr } = await sb
            .from("v_hato_pajillas_stock")
            .select("pajilla_id, toro_id, cantidad_actual");
          if (stockErr) throw new Error(`Error cargando pajillas: ${stockErr.message}`);
          for (const s of (stockData ?? []) as Array<Record<string, unknown>>) {
            stockPorToro.set(s.toro_id as string, {
              pajillaId: s.pajilla_id as string,
              stock: Number(s.cantidad_actual ?? 0),
            });
          }
        }

        return ((torosData ?? []) as Array<Record<string, unknown>>).map((t): ToroCatalogo => {
          const s = stockPorToro.get(t.id as string);
          return {
            id: t.id as string,
            nombre: t.nombre as string,
            raza: (t.raza as string | null) ?? null,
            pajillaId: s?.pajillaId ?? null,
            stock: s?.stock ?? null,
          };
        });
      });

      if (toros.length === 0) {
        await ctx.reply(
          `No hay toros de ${def.tipoServicio} activos en el catálogo. Avisa a un administrador.`,
        );
        return;
      }

      const kbToro = new InlineKeyboard();
      toros.forEach((t, i) => {
        const stock = t.stock !== null ? ` — ${t.stock} pajilla${t.stock === 1 ? "" : "s"}` : "";
        const raza = t.raza ? ` (${t.raza})` : "";
        kbToro.text(`${t.nombre}${raza}${stock}`, `toro_${i}`).row();
      });
      kbToro.text("❌ Cancelar", "cancel_flow");
      await ctx.reply(def.tipoServicio === "monta" ? "🐂 ¿Con cuál toro?" : "💉 ¿Con cuál pajilla?", {
        reply_markup: kbToro,
      });

      const cbToro = await conversation.waitForCallbackQuery(/^(toro_\d+|cancel_flow)$/);
      await cbToro.answerCallbackQuery();
      if (cbToro.callbackQuery.data === "cancel_flow") {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }
      toro = toros[Number(cbToro.callbackQuery.data.replace("toro_", ""))];
      await cbToro.editMessageText(`🐂 ${toro.nombre}`);
    }

    if (clave === "parto") {
      const kbCria = new InlineKeyboard();
      DESTINOS_CRIA.forEach((d, i) => kbCria.text(d.etiqueta, `cria_${i}`).row());
      kbCria.text("No sé todavía", "cria_none").text("❌ Cancelar", "cancel_flow");
      await ctx.reply("🍼 ¿Cómo fue la cría?", { reply_markup: kbCria });

      const cbCria = await conversation.waitForCallbackQuery(/^(cria_\d+|cria_none|cancel_flow)$/);
      await cbCria.answerCallbackQuery();
      if (cbCria.callbackQuery.data === "cancel_flow") {
        await ctx.reply("Operación cancelada.");
        return conversation.halt();
      }
      if (cbCria.callbackQuery.data !== "cria_none") {
        criaDestino = DESTINOS_CRIA[Number(cbCria.callbackQuery.data.replace("cria_", ""))].clave;
      }
    }

    // ── Paso 6: advertencias (nunca bloquean) ─────────────────────────
    const advertencias: string[] = [];

    // Antigüedad de la fecha. Los cuatro servicios corridos del 2026-09-08
    // quedaron entre 122 y 183 días atrás y el flujo no dijo nada: el resumen
    // mostraba «9 de mayo 2026» en prosa, pero quien acaba de teclear «9/5»
    // lee el número que escribió, no el mes en letras. Acá se dice el número
    // de DÍAS, que es lo que sí choca contra lo que la persona recuerda.
    const avisoLejana = avisoFechaLejana(fecha, hoy);
    if (avisoLejana) advertencias.push(avisoLejana);

    // Duplicado exacto: la MISMA vaca, el MISMO tipo de evento, la MISMA
    // fecha, el MISMO toro y el MISMO tipo de servicio ya están registrados
    // por un camino manual. Eso nunca son dos hechos distintos — una vaca no
    // se monta dos veces el mismo día con el mismo toro, ni pare dos veces.
    // Es un reenvío del flujo, y pasó DOS veces el 2026-09-08 (ELECTRA #117
    // con pajilla de Jericó, que además descontó el inventario dos veces, y
    // FLACA #5182 con monta de Jersey, 16 minutos después). Acá se AVISA
    // (contrato 4 de la cabecera); la garantía es el índice único parcial
    // `hato_eventos_manual_unico` de la migración 139.
    // La consulta se acota con `chequeo_vaca_id IS NULL` para mirar la misma
    // población que ese índice: un servicio derivado de un chequeo NO es un
    // duplicado de uno registrado en campo, es la planilla confirmándolo.
    // NO aplica al tratamiento: no vive en `hato_eventos`, así que `def.tipo`
    // es `null` y la consulta de abajo preguntaría por `tipo=eq.null`, que no
    // es lo mismo que `is.null` y no responde nada útil. Repetir un
    // tratamiento tampoco es un imposible biológico como un segundo parto —
    // una vaca sí puede recibir dos cosas distintas el mismo día.
    const duplicado = def.esTratamiento ? null : await conversation.external(async () => {
      const sb = getSupabaseAdmin();
      let q = sb
        .from("hato_eventos")
        .select("id")
        .eq("animal_id", vaca!.animal_id)
        .eq("tipo", def.tipo)
        .eq("fecha", fecha)
        .is("chequeo_vaca_id", null);
      q = toro?.id ? q.eq("toro_id", toro.id) : q.is("toro_id", null);
      q = def.tipoServicio ? q.eq("tipo_servicio", def.tipoServicio) : q.is("tipo_servicio", null);
      const { data, error } = await q.limit(1);
      if (error) {
        // La verificación nunca tumba el flujo: si falla, el índice único
        // sigue siendo la red. Peor que un duplicado es no poder registrar.
        console.error("[Telegram] No se pudo verificar duplicados:", error.message);
        return false;
      }
      return (data ?? []).length > 0;
    });
    if (duplicado) {
      advertencias.push(
        "Este mismo evento YA ESTÁ REGISTRADO para esta vaca en esta fecha. Si es el mismo, cancela: guardarlo otra vez lo duplica.",
      );
    }

    if (clave === "secado" && estadoActual.fecha_secar) {
      const dias = Math.round(
        (Date.parse(`${estadoActual.fecha_secar}T00:00:00Z`) - Date.parse(`${fecha}T00:00:00Z`)) / 86400000,
      );
      if (dias > 7) {
        // El caso que motivó este flujo: dos vacas de producción muy baja que
        // hubo que secar antes de lo presupuestado.
        advertencias.push(
          `Se está secando ${dias} días antes de lo proyectado (${fechaLegible(estadoActual.fecha_secar)}).`,
        );
      }
    }

    if (clave === "parto" && vaca.fila.ultimo_parto_fecha) {
      const diasEntrePartos = Math.round(
        (Date.parse(`${fecha}T00:00:00Z`) - Date.parse(`${vaca.fila.ultimo_parto_fecha}T00:00:00Z`)) / 86400000,
      );
      if (Math.abs(diasEntrePartos) < 270) {
        // 270 días es el mínimo biológico real, el mismo umbral de la
        // migración 080 (partos biológicamente imposibles).
        advertencias.push(
          `Ya hay un parto registrado el ${fechaLegible(vaca.fila.ultimo_parto_fecha)}, hace ${Math.abs(diasEntrePartos)} días. Dos partos tan seguidos no son posibles.`,
        );
      }
    }

    // ESCO-205: ningún servicio explica este parto. En diciembre de 2026 pasó
    // en silencio en 2 de 4 partos, y sin servicio no hay aviso de parto
    // próximo ni toro padre. Una lectura fallida NO es «sin servicio»: se
    // registra en el log y no se avisa nada.
    if (clave === "parto") {
      const servicios = await conversation.external(async () => {
        const sb = getSupabaseAdmin();
        const { data, error } = await sb
          .from("hato_eventos")
          .select("fecha")
          .eq("animal_id", vaca!.animal_id)
          .eq("tipo", "servicio")
          .lt("fecha", fecha);
        if (error) {
          console.error("[Telegram] No se pudieron leer los servicios del parto:", error.message);
          return null;
        }
        return (data ?? []) as Array<{ fecha: string }>;
      });
      const avisoServicio = servicios && avisoPartoSinServicio(servicios, fecha, fechaLegible);
      if (avisoServicio) advertencias.push(avisoServicio);
    }

    if ((clave === "monta" || clave === "inseminacion") && estadoActual.estado === "preñada") {
      advertencias.push("Esta vaca figura como preñez CONFIRMADA por palpación.");
    }

    if (toro && toro.stock !== null && toro.stock <= 0) {
      advertencias.push(`El lote de ${toro.nombre} ya está en ${toro.stock} pajillas.`);
    }

    // ESCO-135: la hembra que se queda tiene ficha propia desde el parto.
    const creaFichaCria = clave === "parto" && debeCrearFichaCria(criaDestino);

    // ESCO-204: la novilla que pare pasa a vaca con este mismo registro.
    const pasaAVaca = clave === "parto" && partoPromueveAVaca(vaca.fila.etapa);

    // ── Paso 7: confirmar ─────────────────────────────────────────────
    const resumen = [
      `📋 *${def.etiqueta.replace(/^\S+\s/, "")}*`,
      `🐄 ${etiquetaVaca(vaca)}`,
      `📅 ${fechaLegible(fecha)}`,
      toro ? `🐂 ${toro.nombre}` : null,
      criaDestino ? `🍼 ${DESTINOS_CRIA.find((d) => d.clave === criaDestino)?.etiqueta}` : null,
      nombreTratamiento ? `💊 ${nombreTratamiento}` : null,
      fechaProximoPaso ? `⏰ Próximo: ${fechaLegible(fechaProximoPaso)}` : null,
      notaTratamiento ? `📝 ${notaTratamiento}` : null,
      advertencias.length > 0 ? `\n⚠️ ${advertencias.join("\n⚠️ ")}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    const kbConfirmar = new InlineKeyboard()
      .text("✅ Guardar", "ok")
      .text("❌ Cancelar", "cancel_flow");
    const avisoFichaCria = creaFichaCria
      ? `\n\n🆕 Se creará la ficha de la ternera: ${NOMBRE_CRIA_SIN_NOMBRE}, con la chapeta siguiente de la serie.`
      : "";
    await ctx.reply(`${resumen}${avisoFichaCria}\n\n¿Guardo?`, {
      reply_markup: kbConfirmar,
      parse_mode: "Markdown",
    });

    const cbOk = await conversation.waitForCallbackQuery(["ok", "cancel_flow"]);
    await cbOk.answerCallbackQuery();
    if (cbOk.callbackQuery.data === "cancel_flow") {
      await ctx.reply("Nada se guardó.");
      return conversation.halt();
    }

    // ── Paso 8: escribir ──────────────────────────────────────────────
    const guardado = await conversation.external(async () => {
      const sb = getSupabaseAdmin();
      // `ctx.telegramUser` es flavor propio y no sobrevive el replay del
      // plugin de conversaciones (hallazgo 2026-08-28 en excepcionDavid;
      // issue #273). `ctx.from.id` sí es nativo de grammY. Se reconsulta
      // acá, en el instante de escribir: si se leyera al entrar al flujo,
      // un replay tardío dejaría created_by y registrado_por en NULL —
      // que es lo que quedó en las dos filas de Martha del 2026-09-08.
      const resuelto = await resolverUsuarioTelegram(sb, ctx.from?.id);
      if (!resuelto.ok) {
        throw new Error(mensajeResolverUsuarioTelegram(resuelto.motivo));
      }
      const { usuarioId, nombreDisplay } = resuelto;

      // Tratamiento: otra tabla y un solo RPC (138). La cabecera y su paso de
      // seguimiento son dos filas en dos tablas y tienen que quedar juntas —
      // con inserts sueltos, un fallo del segundo deja el tratamiento
      // guardado y el recordatorio inexistente, sin que nadie lo note. No
      // toca `hato_eventos` (decisión: fuera de la línea de tiempo), así que
      // retorna antes de armar `datosEvento`.
      if (def.esTratamiento) {
        const { data: idTratamiento, error: errorTtto } = await sb.rpc(
          "fn_hato_registrar_tratamiento",
          {
            p_animal_id: vaca!.animal_id,
            p_nombre: nombreTratamiento,
            p_fecha_inicio: fecha,
            p_nota: notaTratamiento,
            p_fecha_proximo_paso: fechaProximoPaso,
            p_descripcion_paso: null,
            p_fuente: "telegram",
            p_created_by: usuarioId,
          },
        );
        if (errorTtto) throw new Error(`No se pudo guardar: ${errorTtto.message}`);
        return { tratamientoId: idTratamiento as string, eventoId: null, usoId: null, cria: null, errorCria: null, errorEtapa: null };
      }

      const datosEvento: Record<string, unknown> = {
        origen: "telegram",
        registrado_por: nombreDisplay,
        ...(pasaAVaca ? { [CLAVE_ETAPA_PREVIA]: "novilla" } : {}),
      };

      // ESCO-135 — ficha de la ternera retenida, ANTES del parto: así el
      // parto nace ya con `cria_id` en un solo INSERT. Si la ficha no se
      // puede crear, el parto se guarda igual (es el hecho importante) y el
      // fallo se dice en voz alta en el mensaje final — nunca en silencio.
      let cria: { id: string; numero: number } | null = null;
      let errorCria: string | null = null;
      if (creaFichaCria) {
        try {
          const [madreRes, serviciosRes] = await Promise.all([
            sb.from("hato_animales").select("finca_id").eq("id", vaca!.animal_id).maybeSingle(),
            sb
              .from("hato_eventos")
              .select("fecha, toro_id")
              .eq("animal_id", vaca!.animal_id)
              .eq("tipo", "servicio")
              .lt("fecha", fecha),
          ]);
          if (madreRes.error) throw new Error(`No se pudo leer la madre: ${madreRes.error.message}`);
          if (serviciosRes.error) {
            throw new Error(`No se pudieron leer los servicios: ${serviciosRes.error.message}`);
          }
          cria = await crearFichaCriaConReintento(
            {
              leerChapetasActivas: async () => {
                const { data: filas, error: errChapetas } = await sb
                  .from("hato_animales")
                  .select("numero, estado")
                  .eq("estado", "activa")
                  .lt("numero", CHAPETA_PROVISIONAL_DESDE);
                if (errChapetas) throw new Error(`No se pudieron leer las chapetas: ${errChapetas.message}`);
                return (filas ?? []) as Array<{ numero: number | null; estado: string }>;
              },
              insertar: async (fila) => {
                const { data: nueva, error: errInsert } = await sb
                  .from("hato_animales")
                  .insert(fila)
                  .select("id")
                  .single();
                if (errInsert) {
                  return { error: { code: (errInsert as { code?: string }).code, message: errInsert.message } };
                }
                return { id: nueva!.id as string };
              },
            },
            {
              madreId: vaca!.animal_id,
              fincaId: ((madreRes.data as { finca_id?: string | null } | null)?.finca_id) ?? null,
              fechaParto: fecha,
              // Mismo valor que el parto de abajo: el humano estuvo ahí.
              fechaPartoConfianza: "exacta",
              padreToroId: elegirToroDelServicio(
                (serviciosRes.data ?? []) as Array<{ fecha: string; toro_id: string | null }>,
                fecha,
              ),
              createdBy: usuarioId,
              fuente: "telegram",
            },
          );
        } catch (errFicha: unknown) {
          errorCria = errFicha instanceof Error ? errFicha.message : "Error desconocido";
          console.error("[Telegram] No se pudo crear la ficha de la ternera:", errorCria);
        }
      }

      const { data, error } = await sb
        .from("hato_eventos")
        .insert({
          animal_id: vaca!.animal_id,
          tipo: def.tipo,
          fecha,
          // El humano estuvo ahí: la fecha es exacta, no una reconstrucción
          // a partir de una planilla.
          fecha_confianza: "exacta",
          tipo_servicio: def.tipoServicio ?? null,
          toro_id: toro?.id ?? null,
          cria_destino: criaDestino,
          cria_id: cria?.id ?? null,
          fuente: "telegram",
          // chequeo_vaca_id se deja NULL: es lo que vuelve este evento
          // intocable por fn_hato_commit_chequeo (065).
          datos: datosEvento,
          created_by: usuarioId,
        })
        .select("id")
        .single();
      if (error && cria) {
        // El parto no entró: la ficha recién creada quedaría huérfana, sin
        // parto que la explique. Se borra (solo ESA fila, por id).
        const { error: errBorrarCria } = await sb.from("hato_animales").delete().eq("id", cria.id);
        if (errBorrarCria) {
          console.error("[Telegram] Ficha de ternera huérfana:", cria.id, errBorrarCria.message);
          throw new Error(
            `No se pudo guardar el parto, y la ficha de la ternera #${cria.numero} quedó creada sin parto. Bórrala desde la app. (${error.message})`,
          );
        }
      }
      if (error) {
        // 23505 = `hato_eventos_manual_unico` (139). Llega acá solo si Martha
        // pasó por encima del aviso del paso 6, o si otro registró lo mismo
        // mientras ella confirmaba. No es un error técnico que reportar.
        if ((error as { code?: string }).code === "23505") {
          throw new Error(
            "Este evento ya estaba registrado para esta vaca en esta fecha. No se guardó de nuevo, así que no hay nada que deshacer.",
          );
        }
        throw new Error(`No se pudo guardar: ${error.message}`);
      }

      // ESCO-204: después del parto, y su fallo no lo tumba. El filtro por
      // `etapa` hace que nunca pise un cambio hecho entretanto.
      let errorEtapa: string | null = null;
      if (pasaAVaca) {
        const { error: errEtapa } = await sb
          .from("hato_animales")
          .update({ etapa: "vaca" })
          .eq("id", vaca!.animal_id)
          .eq("etapa", "novilla");
        if (errEtapa) {
          errorEtapa = errEtapa.message;
          console.error("[Telegram] Parto guardado, pero la novilla no pasó a vaca:", errorEtapa);
        }
      }

      // Uso de pajilla: se registra DESPUÉS del evento y su fallo no tumba el
      // evento — la preñez es el hecho importante, el descuento de inventario
      // es contabilidad que Martha puede corregir.
      let usoId: string | null = null;
      if (toro?.pajillaId) {
        const { data: uso, error: usoErr } = await sb
          .from("hato_pajillas_uso")
          .insert({
            pajilla_id: toro.pajillaId,
            fecha_uso: fecha,
            animal_id: vaca!.animal_id,
            created_by: usuarioId,
          })
          .select("id")
          .single();
        if (usoErr) {
          // 23505 = `hato_pajillas_uso_unico` (139): esa pajilla ya estaba
          // descontada para esta vaca y esta fecha. El inventario ya es
          // correcto, así que no hay nada que arreglar ni que reportar.
          const yaDescontada = (usoErr as { code?: string }).code === "23505";
          console.error(
            yaDescontada
              ? "[Telegram] La pajilla ya estaba descontada para esta vaca y fecha; no se descuenta de nuevo."
              : `[Telegram] No se pudo descontar la pajilla: ${usoErr.message}`,
          );
        } else {
          usoId = uso!.id as string;
          // Anotar el id en datos: el callback de Deshacer ya no cabe dos
          // UUID (límite de 64 bytes). Si este UPDATE falla, el handler
          // busca el uso por vaca+fecha+cercanía temporal.
          const { error: linkErr } = await sb
            .from("hato_eventos")
            .update({ datos: { ...datosEvento, pajilla_uso_id: usoId } })
            .eq("id", data!.id);
          if (linkErr) {
            console.error(
              "[Telegram] No se pudo anotar pajilla_uso_id en el evento:",
              linkErr.message,
            );
          }
        }
      }
      return { tratamientoId: null, eventoId: data!.id as string, usoId, cria, errorCria, errorEtapa };
    });
    escrito = true;

    // ESCO-135: la ficha creada se dice con su chapeta; el fallo, también.
    const lineaCria = guardado.cria
      ? `\n\n🐄 ${mensajeCriaCreada(guardado.cria.numero)}`
      : guardado.errorCria
        ? // Sin caracteres de Markdown: un `_` del mensaje de Postgres rompe el
          // parse_mode y Telegram rechazaría justo el mensaje que avisa.
          `\n\n⚠️ El parto quedó guardado, pero NO se creó la ficha de la ternera: ${guardado.errorCria.replace(/[_*`[\]]/g, " ")}`
        : "";
    const lineaEtapa = !pasaAVaca
      ? ""
      : guardado.errorEtapa
        ? "\n\n⚠️ El parto quedó guardado, pero el animal sigue como novilla. Cámbialo a vaca desde la app para que salga en las listas de pesaje y chequeo."
        : "\n\n🐄 Pasó de novilla a vaca.";
    const textoExito =
      `✅ Registrado.\n\n${resumen}${lineaCria}${lineaEtapa}\n\nSi te equivocaste de vaca, usa Deshacer.\nUsa /start para volver al menú.`;
    const textoExitoSinBoton =
      `✅ Registrado.\n\n${resumen}${lineaCria}${lineaEtapa}\n\nEl registro quedó guardado. Usa /start para volver al menú.`;
    try {
      const kbDeshacer = new InlineKeyboard().text(
        "↩️ Deshacer",
        guardado.tratamientoId
          ? construirCallbackDeshacerTratamiento(guardado.tratamientoId)
          : construirCallbackDeshacerEvento(guardado.eventoId!),
      );
      await ctx.reply(textoExito, { reply_markup: kbDeshacer, parse_mode: "Markdown" });
    } catch (replyErr: unknown) {
      const msgReply = replyErr instanceof Error ? replyErr.message : "Error desconocido";
      console.error("[Telegram] Evento hato: escrito, fallo al enviar Deshacer:", msgReply);
      await ctx.reply(textoExitoSinBoton, { parse_mode: "Markdown" });
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message === "Conversation already halted") return;
    const msg = err instanceof Error ? err.message : "Error desconocido";
    console.error("[Telegram] Evento hato conversation error:", msg);
    if (escrito) {
      await ctx.reply("✅ El registro quedó guardado. Usa /start para volver al menú.");
      return;
    }
    await ctx.reply(`Error registrando el evento: ${msg}\n\nUsa /start para volver al menú.`);
  }
}
