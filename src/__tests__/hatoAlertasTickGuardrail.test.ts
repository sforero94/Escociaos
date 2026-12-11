import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Since 2026-10-05 (owner decision) the subscriptions are the ONLY rule for
 * who receives an alert: no rol_bot filter in code. Gerencia edits them from
 * Configuración → Alertas. These guards pin that the old role filter
 * (issues #217/#251) does not come back by accident in any copy.
 */

const COPIAS = [
  'src/supabase/functions/server/hato-alertas-tick.ts',
  'supabase/functions/make-server-1ccce916/hato-alertas-tick.ts',
];

describe('tick: las suscripciones son la única regla de destinatarios', () => {
  it('ninguna copia del tick filtra destinatarios por rol', () => {
    for (const rel of COPIAS) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).not.toContain('destinatariosTelegramPermitidos');
      expect(fuente, rel).toContain("suscriptoresPorClave.get(clave)?.recibe");
      expect(fuente, rel).toContain("suscriptoresPorClave.get(claveEscalamiento)?.escalamiento");
    }
  });

  it('ambas copias del tick retiran las alertas superadas por un cambio de regla (ESCO-93)', () => {
    // La fase (0) tiene que EXISTIR en el handler, no solo estar descrita en
    // un comentario: sin la llamada al motor, una regla re-afinada vuelve a
    // dejar sus alertas viejas escalando para siempre.
    for (const rel of COPIAS) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain('alertasSuperadasPorCambioDeRegla(');
      // Se marcan descartada, nunca se borran: `hato_alertas` es historia.
      expect(fuente, rel).toMatch(/estado:\s*'descartada'/);
      expect(fuente, rel).not.toMatch(/from\('hato_alertas'\)\s*\.delete\(/);
    }
  });

  it('ambas copias del tick retiran las alertas cuyo hecho ya está registrado (ESCO-134)', () => {
    for (const rel of COPIAS) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain('alertasConHechoRegistrado(');
      expect(fuente, rel).toContain(".from('hato_eventos')");
      expect(fuente, rel).toContain('retiradas_hecho_registrado');
      // La fase 0 tiene que leer animal_id y created_at para el ancla.
      expect(fuente, rel).toContain("select('id, tipo, estado, regla_clave, datos, animal_id, created_at')");
    }
  });

  it('ambas copias del tick pasan secado_due al retiro por hecho registrado y leen parto/aborto/secado_real (ESCO-200)', () => {
    for (const rel of COPIAS) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain("a.tipo === 'secado_due'");
      expect(fuente, rel).toContain(".in('tipo', ['parto', 'confirmacion_prenez', 'aborto', 'servicio', 'secado_real'])");
    }
  });

  it('las dos copias del tick siguen siendo idénticas en el filtro', () => {
    const [a, b] = COPIAS.map((rel) => readFileSync(resolve(__dirname, '../..', rel), 'utf8'));
    expect(a).toBe(b);
  });
});

describe('tick: ESCO-106 (JWT manual + retries + tick_runs en error)', () => {
  it('ambas copias tienen la segunda puerta JWT+Gerencia (patrón acciones/ronda)', () => {
    for (const rel of COPIAS) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain('async function verificarAuth');
      expect(fuente, rel).toContain("new Set(['Gerencia'])");
      expect(fuente, rel).toContain('supabase.auth.getUser(token)');
      expect(fuente, rel).toContain('El disparo manual está restringido a Gerencia.');
      // El secreto solo ya no es la única puerta: sin JWT el 401 nombra las dos.
      expect(fuente, rel).toContain('no hay JWT de Gerencia');
      expect(fuente, rel).not.toContain('function verificarSecretoTick');
    }
  });

  it('ambas copias reintentan lecturas abortantes y persisten estado=error al abortar', () => {
    for (const rel of COPIAS) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain('consultarConReintento');
      expect(fuente, rel).toContain('esErrorPostgrestReintentable');
      expect(fuente, rel).toContain('const INTENTOS_TICK = 3');
      expect(fuente, rel).toContain('async function abortarTick');
      expect(fuente, rel).toMatch(/estado:\s*'error'/);
      expect(fuente, rel).toContain("from('hato_config')");
      expect(fuente, rel).toContain("from('v_hato_estado_actual')");
    }
  });
});

const COPIAS_BOT = [
  'src/supabase/functions/server/telegram/bot.ts',
  'supabase/functions/make-server-1ccce916/telegram/bot.ts',
];

describe('bot: respuesta de alerta usa los helpers del motor (issue #217 / #355)', () => {
  const COPIAS_PROCESADOR = [
    'src/supabase/functions/server/telegram/responderAlertaHato.ts',
    'supabase/functions/make-server-1ccce916/telegram/responderAlertaHato.ts',
  ];

  it('el bot delega el callback y el procesador usa el motor', () => {
    for (const rel of COPIAS_BOT) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain('procesarRespuestaAlertaTelegram');
      expect(fuente, rel).toContain('resolverUsuarioTelegram');
      expect(fuente, rel).not.toContain('new Date().toISOString().slice(0, 10)');
      expect(fuente, rel).not.toContain('.in("estado", ["pendiente", "enviada"])');
    }
    for (const rel of COPIAS_PROCESADOR) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).toContain('estadoTrasRespuestaAlerta');
      expect(fuente, rel).toContain('efectoDominioRespuestaAlerta');
      expect(fuente, rel).toContain('payloadEventoSecadoDesdeAlerta');
      expect(fuente, rel).toContain('puedeResponderAlerta');
      expect(fuente, rel).toContain('resolverUsuarioTelegram');
      expect(fuente, rel).toContain('calendarioBogota');
    }
  });

  it('las dos copias del bot siguen siendo idénticas en el handler de alerta', () => {
    const [a, b] = COPIAS_BOT.map((rel) => readFileSync(resolve(__dirname, '../..', rel), 'utf8'));
    expect(a).toBe(b);
  });
});

const UI_QUIEN_RECIBE = [
  'src/components/hato/components/AlertasQuienRecibeTab.tsx',
  'src/components/configuracion/TelegramConfig.tsx',
];

describe('UI: Gerencia controla quién recibe sin reglas de rol en código', () => {
  it('Quién recibe y TelegramConfig no bloquean casillas por rol', () => {
    for (const rel of UI_QUIEN_RECIBE) {
      const fuente = readFileSync(resolve(__dirname, '../..', rel), 'utf8');
      expect(fuente, rel).not.toContain('puedeRecibirAlertaTelegram');
      expect(fuente, rel).not.toContain('motivoBloqueoAlertaTelegram');
      expect(fuente, rel).not.toMatch(/disabled=\{!permitido/);
    }
  });

  it('Quién recibe edita Recibe y Escala en la misma matriz', () => {
    const fuente = readFileSync(
      resolve(__dirname, '../..', 'src/components/hato/components/AlertasQuienRecibeTab.tsx'),
      'utf8',
    );
    expect(fuente).toContain('alternarRecibe');
    expect(fuente).toContain('alternarEscalamiento');
  });

  it('ningún camino de guardado reescribe lo que marcó Gerencia', () => {
    const routing = readFileSync(
      resolve(__dirname, '../..', 'src/components/hato/hooks/useAlertasRouting.ts'),
      'utf8',
    );
    const config = readFileSync(
      resolve(__dirname, '../..', 'src/components/configuracion/TelegramConfig.tsx'),
      'utf8',
    );
    expect(routing).not.toContain('aplicarGuardrailSuscripcion');
    expect(config).not.toContain('aplicarGuardrailSuscripcion');
  });

  it('la migración 152 deja las claves de campo solo en Fernando y no se reescribe a mano', () => {
    const sql = readFileSync(
      resolve(__dirname, '../..', 'src/sql/migrations/152_telegram_campo_solo_fernando_secado_tratamiento.sql'),
      'utf8',
    );
    expect(sql).toContain('backup_152_telegram_alertas_suscripciones_campo');
    expect(sql).toContain('hato.secado_due');
    expect(sql).toContain('hato.tratamiento_paso');
    expect(sql).toContain("%fernando%");
    expect(sql).toMatch(/rol_bot = 'campo'/);
    expect(sql).toMatch(/escalamiento = false/);
  });
});
