// alertas-semanales-tick.ts — `POST /make-server-1ccce916/alertas/semanales/tick`
// con cuerpo `{ "trabajo": "monitoreo" | "reporte" }`. Lo llaman dos pg_cron
// de la migración 219: `monitoreo-vencido-tick` (lunes) y
// `reporte-semanal-tick` (martes). Reglas y textos: `alertas-semanales.ts`.
//
// Auth, doble puerta como los demás ticks: secreto del cron o JWT + Gerencia
// para una corrida manual. **Reutiliza `INVENTARIO_TICK_SECRET`** (header
// `x-inventario-tick-secret`): el que llama es el mismo pg_cron, el secreto
// ya existe en Vault y en la función, y un secreto nuevo solo añadiría un
// paso manual. Sin secreto ni JWT responde 503, nunca corre abierto.
//
// Una lectura fallida aborta con 500 y NO manda nada: «no pude leer» nunca se
// convierte en «el lote está vencido» ni en «falta el reporte».

import { Context } from 'npm:hono';
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { enviarMensajeTelegram } from './telegram/enviar.ts';
import { conReintento, esErrorPostgrestReintentable } from './reintento.ts';
import {
  CLAVE_MONITOREO_VENCIDO,
  CLAVE_REPORTE_FALTANTE,
  avisoMonitoreoVencido,
  avisoReporteFaltante,
  esTrabajoSemanal,
  fechaBogota,
  semanaAnterior,
  type Aviso,
  type LoteMonitoreo,
} from './alertas-semanales.ts';

const LOG = '[alertas-semanales]';

interface RespuestaDb<T> {
  data: T | null;
  error: { message: string; code?: string } | null;
}

/** Consulta con 3 intentos ante 5xx/red. Lanza si al final hay error. */
async function consultar<T>(que: string, accion: () => PromiseLike<RespuestaDb<T>>): Promise<T | null> {
  const { data, error } = await conReintento(accion, {
    intentos: 3,
    esValorReintentable: (r) => esErrorPostgrestReintentable(r.error),
  });
  if (error) throw new Error(`${que}: ${error.message}`);
  return data;
}

async function verificarAuth(c: Context, sb: SupabaseClient): Promise<Response | null> {
  const secreto = Deno.env.get('INVENTARIO_TICK_SECRET');
  if (secreto && c.req.header('x-inventario-tick-secret') === secreto) return null;

  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const { data, error } = await sb.auth.getUser(authHeader.slice(7));
    if (error || !data?.user) return c.json({ success: false, error: 'Token inválido o expirado.' }, 401);
    const { data: usuario, error: errUsuario } = await sb
      .from('usuarios')
      .select('rol, activo')
      .eq('id', data.user.id)
      .maybeSingle();
    if (errUsuario) return c.json({ success: false, error: 'No se pudo verificar el rol del usuario.' }, 500);
    if (usuario?.rol !== 'Gerencia' || usuario.activo !== true) {
      return c.json({ success: false, error: 'El disparo manual está restringido a Gerencia.' }, 403);
    }
    return null;
  }

  if (!secreto) return c.json({ success: false, error: 'INVENTARIO_TICK_SECRET no está configurado.' }, 503);
  return c.json({ success: false, error: 'Secreto de tick inválido o ausente.' }, 401);
}

async function evaluarMonitoreo(sb: SupabaseClient, hoy: string): Promise<Aviso | null> {
  const lotes = await consultar<Array<{ id: string; nombre: string; total_arboles: number | null }>>(
    'lotes',
    () => sb.from('lotes').select('id, nombre, total_arboles').eq('activo', true),
  );
  // Cero lotes activos es una lectura rota, no una finca sin lotes.
  if (!lotes || lotes.length === 0) throw new Error('lotes: la consulta no devolvió ningún lote activo');

  const conFecha: LoteMonitoreo[] = await Promise.all(
    lotes.map(async (lote) => {
      const ultimo = await consultar<Array<{ fecha_monitoreo: string }>>(
        `monitoreos de ${lote.nombre}`,
        () =>
          sb
            .from('monitoreos')
            .select('fecha_monitoreo')
            .eq('lote_id', lote.id)
            .order('fecha_monitoreo', { ascending: false })
            .limit(1),
      );
      return {
        nombre: lote.nombre,
        totalArboles: lote.total_arboles ?? 0,
        ultimoMonitoreo: ultimo?.[0]?.fecha_monitoreo ?? null,
      };
    }),
  );
  return avisoMonitoreoVencido(conFecha, hoy);
}

async function evaluarReporte(sb: SupabaseClient, hoy: string): Promise<Aviso | null> {
  const semana = semanaAnterior(hoy);
  const filas = await consultar<Array<{ id: string }>>('reportes_semanales', () =>
    sb.from('reportes_semanales').select('id').eq('fecha_inicio', semana.inicio).limit(1),
  );
  return avisoReporteFaltante(semana, (filas ?? []).length > 0);
}

async function resolverDestinatarios(sb: SupabaseClient, clave: string): Promise<string[]> {
  type Usuario = { telegram_id: number | null };
  const filas = await consultar<Array<{ telegram_usuarios: Usuario | Usuario[] | null }>>('suscripciones', () =>
    sb
      .from('telegram_alertas_suscripciones')
      .select('telegram_usuarios!inner(telegram_id, activo)')
      .eq('alerta_clave', clave)
      .eq('recibe', true)
      .eq('telegram_usuarios.activo', true),
  );
  const destinatarios: string[] = [];
  for (const fila of filas ?? []) {
    const u = Array.isArray(fila.telegram_usuarios) ? fila.telegram_usuarios[0] : fila.telegram_usuarios;
    // Suscrito sin vincular: String(null) sería el chat fantasma "null".
    if (!u || u.telegram_id === null || u.telegram_id === undefined) continue;
    destinatarios.push(String(u.telegram_id));
  }
  return destinatarios;
}

export async function handleAlertasSemanalesTick(c: Context): Promise<Response> {
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const rechazo = await verificarAuth(c, sb);
  if (rechazo) return rechazo;

  const cuerpo = (await c.req.json().catch(() => null)) as { trabajo?: unknown } | null;
  const trabajo = cuerpo?.trabajo;
  if (!esTrabajoSemanal(trabajo)) {
    return c.json({ success: false, error: 'Falta "trabajo": "monitoreo" o "reporte".' }, 400);
  }

  try {
    const hoy = fechaBogota(new Date());
    const claveAlerta = trabajo === 'monitoreo' ? CLAVE_MONITOREO_VENCIDO : CLAVE_REPORTE_FALTANTE;
    const aviso = trabajo === 'monitoreo' ? await evaluarMonitoreo(sb, hoy) : await evaluarReporte(sb, hoy);
    if (!aviso) return c.json({ success: true, trabajo, resultado: 'nada_que_avisar' });

    const destinatarios = await resolverDestinatarios(sb, claveAlerta);
    if (destinatarios.length === 0) {
      console.warn(`${LOG} ${claveAlerta}: nadie está suscrito.`);
      return c.json({ success: true, trabajo, resultado: 'sin_destinatarios' });
    }

    // Reclamar ANTES de enviar: la PK deja un solo aviso por semana. La marca
    // `corrida` permite reintentar el INSERT: tras un 504 que sí escribió, la
    // lectura de vuelta muestra la marca propia y el envío sigue.
    const corrida = crypto.randomUUID();
    await consultar('reclamo del aviso', () =>
      sb
        .from('alertas_semanales_avisos')
        .upsert(
          { clave: aviso.clave, detalle: { corrida, texto: aviso.texto } },
          { onConflict: 'clave', ignoreDuplicates: true },
        )
        .select('clave'),
    );
    const reclamo = await consultar<Array<{ detalle: { corrida?: string } | null }>>('lectura del reclamo', () =>
      sb.from('alertas_semanales_avisos').select('detalle').eq('clave', aviso.clave).limit(1),
    );
    if (reclamo?.[0]?.detalle?.corrida !== corrida) {
      return c.json({ success: true, trabajo, resultado: 'ya_enviado' });
    }

    let enviados = 0;
    for (const telegramId of destinatarios) {
      const r = await enviarMensajeTelegram(sb, {
        telegramId,
        texto: aviso.texto,
        tipoMensaje: `alerta_${trabajo}_semanal`,
        flujo: 'alertas_semanales',
      });
      if (r.ok) enviados += 1;
      else console.error(`${LOG} fallo al enviar a un destinatario: ${r.error}`);
    }

    if (enviados === 0) {
      // Nadie lo recibió: soltar el reclamo para que una corrida manual sirva.
      await sb.from('alertas_semanales_avisos').delete().eq('clave', aviso.clave);
      return c.json({ success: false, trabajo, error: 'Telegram no aceptó ningún envío.' }, 502);
    }
    return c.json({ success: true, trabajo, resultado: 'enviado', enviados, destinatarios: destinatarios.length });
  } catch (err) {
    const mensaje = err instanceof Error ? err.message : String(err);
    console.error(`${LOG} ${trabajo}: ${mensaje}`);
    return c.json({ success: false, trabajo, error: mensaje }, 500);
  }
}
