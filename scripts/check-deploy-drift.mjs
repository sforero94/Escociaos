#!/usr/bin/env node
// Detecta DERIVA DE DESPLIEGUE de la edge function: codigo mezclado a `main`
// que nunca llego a produccion.
//
// Por que existe: el arreglo de seguridad ESCO-1 se mezclo el 2026-08-20 y se
// dio por cerrado. Cuatro dias despues seguia sin desplegarse, con cinco rutas
// de escritura abiertas anonimamente en internet. "Mezclado" no es prueba de
// que este desplegado, y hasta hoy nada lo comprobaba.
//
// El chequeo: comparar el `updated_at` del despliegue vivo contra la fecha del
// ultimo commit que toca el arbol desplegado. Si el commit es POSTERIOR al
// despliegue, hay deriva.
//
// Uso:
//   SUPABASE_ACCESS_TOKEN=sbp_... node scripts/check-deploy-drift.mjs
//
// Variables por funcion (la matriz del workflow las fija):
//   EDGE_FUNCTION_SLUG         slug desplegado.
//   EDGE_FUNCTION_PATH         rutas del arbol desplegado, separadas por espacio. Una
//                              funcion que importa codigo de src/ (esco-consultas) lista
//                              tambien esas carpetas: un commit ahi tambien es deriva.
//   EDGE_FUNCTION_VERIFY_JWT   'false' (por defecto) o 'true': el valor esperado.
//   EDGE_FUNCTION_EXPECTED_SECRET nombre esperado; solo presencia, nunca su valor.
//   EDGE_FUNCTION_HEALTH_ANON  estado esperado del GET /health anonimo (por defecto 200).
//                              Con verify_jwt=true el gateway responde 401, y ese 401
//                              es la prueba de que la puerta del gateway esta puesta.
//
// Salida: 0 = sin deriva. 1 = hay deriva, produccion rota (verify_jwt != false
// o GET /health anonimo != 200, ESCO-148), o no se pudo comprobar.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';

// --- Configuracion (todo sobreescribible por entorno) ---------------------
export const PROYECTO_POR_DEFECTO = 'ywhtjwawnkeqlwxbvgup';
export const FUNCION_POR_DEFECTO = 'make-server-1ccce916';
export const RUTA_DESPLEGADA_POR_DEFECTO = 'supabase/functions/make-server-1ccce916';

// -------------------------------------------------------------------------
// Logica pura (probada en check-deploy-drift.test.mjs)
// -------------------------------------------------------------------------

/**
 * `updated_at` de la Management API viene en EPOCH MILISEGUNDOS
 * (ej. 1787016998919 -> 2026-08-18T01:36:38Z). Tratarlo como segundos da 1970
 * y el chequeo diria "sin deriva" para siempre: es el modo de fallo silencioso
 * que hay que evitar, asi que se valida el rango en vez de confiar.
 * @param {unknown} valor
 * @returns {Date}
 */
export function parsearUpdatedAt(valor) {
  const ms = typeof valor === 'string' ? Number(valor) : valor;
  if (typeof ms !== 'number' || !Number.isFinite(ms)) {
    throw new Error(`updated_at no es un numero: ${JSON.stringify(valor)}`);
  }
  // Un despliegue plausible cae entre 2020 y 2100. Un valor en segundos
  // (~1.8e9) queda por debajo del piso y revienta aqui, en vez de mentir.
  const PISO_MS = Date.UTC(2020, 0, 1);
  const TECHO_MS = Date.UTC(2100, 0, 1);
  if (ms < PISO_MS || ms > TECHO_MS) {
    throw new Error(
      `updated_at fuera de rango: ${ms}. Se esperan epoch MILISEGUNDOS ` +
        `(${PISO_MS}..${TECHO_MS}); un valor en segundos cae aca.`,
    );
  }
  return new Date(ms);
}

/**
 * @param {{ desplegadoEnMs: number|string, commitISO: string }} entrada
 * @returns {{ hayDeriva: boolean, desplegado: Date, commit: Date, horasDeDeriva: number }}
 */
export function evaluarDeriva({ desplegadoEnMs, commitISO }) {
  const desplegado = parsearUpdatedAt(desplegadoEnMs);
  const commit = new Date(commitISO);
  if (Number.isNaN(commit.getTime())) {
    throw new Error(`fecha de commit invalida: ${JSON.stringify(commitISO)}`);
  }
  const diffMs = commit.getTime() - desplegado.getTime();
  return {
    hayDeriva: diffMs > 0,
    desplegado,
    commit,
    horasDeDeriva: Math.round((diffMs / 3_600_000) * 10) / 10,
  };
}

/**
 * Segunda señal, independiente del reloj (hallazgo ESCO-66 / issue #271).
 *
 * `ezbr_sha256` es el hash que la Management API reporta para el bundle
 * publicado. Se compara contra el estado de la corrida ANTERIOR (persistido
 * en el repo), nunca contra el propio commit actual — no hay forma de derivar
 * el hash "correcto" sin re-construir el bundle, y no se inventa un
 * sustituto local.
 *
 * No tratar commit↑ + hash igual como fallo duro cuando el reloj ya dice
 * que no hay deriva. `ezbr_sha256` PUEDE no moverse aunque se publique un
 * bundle nuevo (Management API sticky: 2026-09-18, version 261→263,
 * `updated_at` avanzó, hash quedó en a9fe8807…, y el bundle nuevo sí estaba
 * vivo). Fallar ahí es el falso positivo de #271.
 *
 * El reloj sigue siendo la guarda que sí falla: si `updated_at` es anterior
 * al último commit del árbol, hay deriva de despliegue. Un republicado del
 * bundle viejo con reloj verde queda como aviso, no como exit 1.
 *
 * Un HTTP 401/403 NO entra en esta función. Es un secreto inválido o
 * expirado (`mensajeErrorManagementApi`), y no se confunde con el reloj
 * ni con este hash sticky.
 *
 * Sin despliegue nuevo no hay deriva de contenido (2026-12-12). El estado
 * guarda `desplegado` (updated_at de la Management API). Si el commit del
 * árbol avanzó pero `updated_at` es el mismo de la corrida anterior, nadie
 * desplegó: es la misma deriva que ya marca el reloj, y decir «el despliegue
 * republicó el mismo bundle viejo» describe un despliegue que no existió.
 * Pasó el 2026-12-12 con esco-consultas (#524 en main, v32 sin tocar). Un
 * estado viejo sin `desplegado` mantiene el comportamiento anterior.
 *
 * @param {{ hashActual: string, commitActual: string, estadoPrevio: { commit: string, hash: string, desplegado?: string } | null, hayDerivaReloj?: boolean, desplegadoActual?: string }} entrada
 * @returns {{ hayDerivaPorHash: boolean, aviso: boolean, motivo: string }}
 */
export function evaluarDerivaPorHash({
  hashActual,
  commitActual,
  estadoPrevio,
  hayDerivaReloj = false,
  desplegadoActual,
}) {
  if (!estadoPrevio) {
    return {
      hayDerivaPorHash: false,
      aviso: false,
      motivo: 'sin estado previo, primera corrida: se siembra la línea base',
    };
  }
  const commitCambio = estadoPrevio.commit !== commitActual;
  const hashIgual = estadoPrevio.hash === hashActual;
  if (commitCambio && hashIgual) {
    // Hash sticky: la API no movió ezbr_sha256. Solo es deriva de contenido
    // cuando el reloj TAMBIÉN dice que producción está atrás del árbol.
    if (!hayDerivaReloj) {
      return {
        hayDerivaPorHash: false,
        aviso: true,
        motivo:
          `AVISO: el árbol desplegado tiene un commit nuevo (antes ${estadoPrevio.commit}, ahora ` +
          `${commitActual}) pero ezbr_sha256 no cambió (${hashActual}). ` +
          `La Management API puede devolver un hash sticky aunque el bundle sí se haya publicado; ` +
          `el reloj no marca deriva, así que no se trata como fallo de contenido`,
      };
    }
    if (
      typeof estadoPrevio.desplegado === 'string' &&
      typeof desplegadoActual === 'string' &&
      estadoPrevio.desplegado === desplegadoActual
    ) {
      return {
        hayDerivaPorHash: false,
        aviso: false,
        motivo:
          `no hubo despliegue nuevo desde ${desplegadoActual}: main avanzó a ${commitActual} ` +
          `y producción sigue con el bundle anterior (${hashActual}). Es la misma deriva que marca el reloj`,
      };
    }
    return {
      hayDerivaPorHash: true,
      aviso: false,
      motivo:
        `el árbol desplegado tiene un commit nuevo (antes ${estadoPrevio.commit}, ahora ` +
        `${commitActual}) pero el hash del contenido publicado no cambió (${hashActual}) — ` +
        `el despliegue republicó el mismo bundle viejo`,
    };
  }
  return { hayDerivaPorHash: false, aviso: false, motivo: 'hash coherente con el commit del árbol' };
}

/**
 * Frase estable que el log y el aviso de Telegram comparten.
 * Un 401/403 es esta frase. Una deriva de reloj o de hash es
 * `DERIVA DE DESPLIEGUE`. Las dos no se mezclan.
 */
export const FRASE_SECRETO_INVALIDO = 'secret inválido/expirado';

/**
 * Clasifica un HTTP de la Management API.
 * 401 y 403 son el personal access token (`SUPABASE_ACCESS_TOKEN`):
 * inválido, revocado o expirado. No son deriva de reloj ni de hash.
 *
 * @param {number} status
 * @param {string} statusText
 * @param {string} url
 * @returns {string}
 */
export function mensajeErrorManagementApi(status, statusText, url) {
  const estado = `${status}${statusText ? ` ${statusText}` : ''}`;
  if (status === 401 || status === 403) {
    return (
      `${FRASE_SECRETO_INVALIDO}: la Management API respondió HTTP ${estado}. ` +
      `SUPABASE_ACCESS_TOKEN no autentica. No es deriva de reloj ni de hash. ` +
      `Rotar el secreto (docs/runbook_detector_deriva.md).`
    );
  }
  return `Management API respondio ${estado} en ${url}`;
}

/**
 * Una línea para el cuerpo del aviso de Telegram. Distingue autenticación
 * de deriva. No incluye el log crudo.
 *
 * @param {string} log
 * @returns {string}
 */
export function resumenFalloParaTelegram(log) {
  const texto = typeof log === 'string' ? log : '';
  if (texto.includes(FRASE_SECRETO_INVALIDO)) {
    return (
      'fallo de autenticación: secret inválido/expirado. ' +
      'No es deriva de reloj ni de hash. Rotar SUPABASE_ACCESS_TOKEN.'
    );
  }
  if (texto.includes('falta SUPABASE_ACCESS_TOKEN')) {
    return (
      'fallo de autenticación: falta SUPABASE_ACCESS_TOKEN en los secretos del repositorio. ' +
      'No es deriva de reloj ni de hash.'
    );
  }
  if (texto.includes(FRASE_VERIFY_JWT_APAGADO)) {
    return (
      'producción rota: verify_jwt quedó apagado en una función que exige sesión. ' +
      'Publicar solo con la CLI (npx supabase functions deploy). No es un fallo de autenticación del detector.'
    );
  }
  if (texto.includes(FRASE_VERIFY_JWT)) {
    return (
      'producción rota: verify_jwt quedó activo en la edge function. ' +
      'Publicar solo con la CLI (npx supabase functions deploy). No es un fallo de autenticación del detector.'
    );
  }
  if (texto.includes(FRASE_HEALTH)) {
    return (
      'producción rota: el GET anónimo a /health está caído. ' +
      'No es un fallo de autenticación del detector.'
    );
  }
  if (texto.includes('DERIVA DE DESPLIEGUE')) {
    return (
      'deriva de despliegue: hay código en main que no está en producción ' +
      '(reloj o contenido). No es un fallo de autenticación.'
    );
  }
  return (
    'el chequeo falló por otra causa. No es un 401/403 ni deriva clasificada. ' +
    'Revisar el log de la corrida.'
  );
}

/**
 * Frases estables de los dos modos de fallo de ESCO-148. El 2026-10-07 una
 * publicacion manual por el conector (no por la CLI) rompio produccion ~16 min:
 * primero un worker que no arrancaba y despues `verify_jwt=true` (v271), con
 * el gateway devolviendo 401 a los cron de clima y a /health. Reloj y hash no
 * ven ninguno de los dos. No contienen `DERIVA DE DESPLIEGUE` ni la frase de
 * secreto, para que el aviso de Telegram no los confunda.
 */
export const FRASE_VERIFY_JWT = 'PRODUCCION ROTA: verify_jwt activo';
export const FRASE_VERIFY_JWT_APAGADO = 'PRODUCCION ROTA: verify_jwt apagado';
export const FRASE_HEALTH = 'PRODUCCION ROTA: health anónimo caído';

/**
 * La funcion corre con `verify_jwt=false` (supabase/config.toml): el webhook
 * de Telegram y los pg_cron llegan sin JWT y la puerta vive dentro de cada
 * handler. Solo `false` literal pasa; un campo ausente falla cerrado.
 * @param {unknown} valor
 * @returns {{ ok: boolean, motivo: string }}
 */
export function evaluarVerifyJwt(valor, esperado = false) {
  if (valor === esperado) return { ok: true, motivo: `verify_jwt=${esperado}` };
  if (esperado === true) {
    return {
      ok: false,
      motivo:
        `${FRASE_VERIFY_JWT_APAGADO} (la Management API reporta verify_jwt=${JSON.stringify(valor)}). ` +
        `El gateway deja pasar peticiones sin JWT hasta el worker. ` +
        `Publicar con:  npx supabase functions deploy <slug> (lee verify_jwt=true de supabase/config.toml)`,
    };
  }
  return {
    ok: false,
    motivo:
      `${FRASE_VERIFY_JWT} (la Management API reporta verify_jwt=${JSON.stringify(valor)}). ` +
      `El gateway rechaza con 401 los cron de clima/hato y el webhook de Telegram. ` +
      `Publicar con:  npx supabase functions deploy make-server-1ccce916 ` +
      `(lee verify_jwt=false de supabase/config.toml)`,
  };
}

/**
 * @param {{ proyecto: string, funcion: string }} opciones
 */
export function urlHealth({ proyecto, funcion }) {
  return `https://${proyecto}.supabase.co/functions/v1/${funcion}/health`;
}

/**
 * @param {{ status?: number, error?: string }} resultado
 * @returns {{ ok: boolean, motivo: string }}
 */
export function evaluarHealth({ status, error }, esperado = 200) {
  if (error === undefined && status === esperado) return { ok: true, motivo: `GET /health anonimo = ${esperado}` };
  const causa = error !== undefined ? `error de red: ${error}` : `HTTP ${status}`;
  return {
    ok: false,
    motivo:
      `${FRASE_HEALTH} (GET /health sin credenciales: ${causa}; se espera ${esperado}). ` +
      (esperado === 401
        ? `200 = el gateway ya no exige JWT; 5xx o red = la funcion no responde`
        : `401 = verify_jwt activo en el gateway; 5xx = el worker no arranca`),
  };
}

/**
 * GET anonimo a /health: sin Authorization ni apikey, igual que un pg_cron.
 * @param {{ proyecto: string, funcion: string }} opciones
 * @returns {Promise<{ ok: boolean, motivo: string }>}
 */
export async function comprobarHealth({ proyecto, funcion, esperado = 200 }) {
  try {
    const respuesta = await fetch(urlHealth({ proyecto, funcion }), { method: 'GET', headers: {} });
    return evaluarHealth({ status: respuesta.status }, esperado);
  } catch (e) {
    return evaluarHealth({ error: e instanceof Error ? e.message : String(e) }, esperado);
  }
}

/**
 * EDGE_FUNCTION_PATH admite varias rutas separadas por espacio.
 * @param {string} ruta
 * @returns {string[]}
 */
export function rutasDesplegadas(ruta) {
  return ruta.split(/\s+/).filter(Boolean);
}

/**
 * @param {string | undefined} valor
 * @returns {boolean}
 */
export function verifyJwtEsperado(valor) {
  if (valor === undefined || valor === '' || valor === 'false') return false;
  if (valor === 'true') return true;
  throw new Error(`EDGE_FUNCTION_VERIFY_JWT debe ser 'true' o 'false', no ${JSON.stringify(valor)}`);
}

/**
 * Ruta del fichero de estado para una función, dentro del repo (se comparte
 * entre corridas vía commit del propio workflow — nunca vía cache de
 * Actions, que puede vencer o purgarse sin avisar).
 * @param {string} funcion
 */
export function rutaEstadoDriftPorHash(funcion) {
  return path.join('scripts', 'deploy-drift-state', `${funcion}.json`);
}

/** @param {string} ruta */
function leerEstadoPrevio(ruta) {
  if (!existsSync(ruta)) return null;
  try {
    const contenido = JSON.parse(readFileSync(ruta, 'utf8'));
    if (typeof contenido?.commit === 'string' && typeof contenido?.hash === 'string') {
      return contenido;
    }
  } catch {
    // Fichero corrupto o con forma vieja: se trata como "sin estado previo"
    // en vez de reventar el chequeo por un problema del propio chequeo.
  }
  return null;
}

/**
 * @param {string} ruta
 * @param {{ commit: string, hash: string, desplegado?: string }} estado
 */
function escribirEstadoActual(ruta, estado) {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, `${JSON.stringify(estado, null, 2)}\n`);
}

// -------------------------------------------------------------------------
// Entrada/salida
// -------------------------------------------------------------------------

/**
 * Fecha del ultimo commit que toca el arbol desplegado.
 *
 * Se usa `%cI` (committer date) y no `%aI` (author date) a proposito: la fecha
 * de autor es cuando se ESCRIBIO el commit, que puede ser dias anterior a
 * cuando aterrizo en `main`. Usarla solo puede ESCONDER deriva, nunca
 * inventarla, y esconder deriva es el defecto que este chequeo persigue.
 *
 * @param {string} ruta
 */
export function fechaUltimoCommit(ruta) {
  const salida = execFileSync('git', ['log', '-1', '--format=%cI', '--', ...rutasDesplegadas(ruta)], {
    encoding: 'utf8',
  }).trim();
  if (!salida) {
    throw new Error(
      `git log no devolvio ningun commit para "${ruta}". En GitHub Actions esto ` +
        `casi siempre significa checkout superficial: hace falta fetch-depth: 0.`,
    );
  }
  return salida;
}

/**
 * Un solo llamado a la Management API trae las tres señales: `updated_at`
 * (reloj), `ezbr_sha256` (contenido realmente publicado) y `verify_jwt`
 * (ESCO-148).
 * @param {{ proyecto: string, funcion: string, token: string }} opciones
 * @returns {Promise<{ updatedAt: number|string, hash: string, verifyJwt: unknown }>}
 */
export async function datosDelDespliegue({ proyecto, funcion, token }) {
  const url = `https://api.supabase.com/v1/projects/${proyecto}/functions`;
  const respuesta = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!respuesta.ok) {
    // Antes de leer el cuerpo y antes de escribir el estado de hash.
    // Un 401 no debe reescribir scripts/deploy-drift-state/.
    throw new Error(mensajeErrorManagementApi(respuesta.status, respuesta.statusText, url));
  }
  const funciones = await respuesta.json();
  const encontrada = Array.isArray(funciones)
    ? funciones.find((f) => f?.slug === funcion)
    : undefined;
  if (!encontrada) {
    throw new Error(`la edge function "${funcion}" no existe en el proyecto ${proyecto}`);
  }
  if (typeof encontrada.ezbr_sha256 !== 'string' || !encontrada.ezbr_sha256) {
    throw new Error(
      `la edge function "${funcion}" no trajo ezbr_sha256 en la respuesta de la Management API`,
    );
  }
  return {
    updatedAt: encontrada.updated_at,
    hash: encontrada.ezbr_sha256,
    verifyJwt: encontrada.verify_jwt,
  };
}

/** Presence only: the API response values are never returned, logged or persisted. */
export async function secretoEsperadoPresente({ proyecto, token, nombre }) {
  const url = `https://api.supabase.com/v1/projects/${proyecto}/secrets`;
  const respuesta = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!respuesta.ok) throw new Error(mensajeErrorManagementApi(respuesta.status, respuesta.statusText, url));
  const lista = await respuesta.json();
  if (!Array.isArray(lista) || !lista.every((s) => s && typeof s.name === 'string')) throw new Error('la API no devolvió una lista válida de nombres de secretos');
  return lista.some((s) => s.name === nombre);
}

/**
 * Comando de despliegue que el log sugiere. Es la ruta preferida de CLAUDE.md
 * («Edge Function Deployment», 2026-12-11): el script de la VM cloud.
 * `esco-consultas` sube con `--use-api` (sin Docker); `make-server-1ccce916`
 * necesita el bundle en Docker, porque `--use-api` le da 413.
 * @param {string} funcion
 */
export function comandoDespliegue(funcion) {
  const extra = funcion === 'esco-consultas' ? ' --use-api' : '';
  return `scripts/cloud-vm/deploy-edge.sh ${funcion}${extra}`;
}

/** Before provisioning, report a pending gate; after first sighting, removal is drift. */
export function evaluarSecretoEsperado(presente, vistoAntes) {
  if (presente) return { ok: true, aviso: false, visto: true, motivo: 'secreto esperado presente' };
  if (vistoAntes) return { ok: false, aviso: false, visto: true, motivo: 'DERIVA DE SECRETO: el secreto esperado desapareció después de configurarse' };
  return { ok: true, aviso: true, visto: false, motivo: 'secreto esperado aún ausente: puerta de Telegram cerrada, configuración pendiente de aprobación' };
}

async function main() {
  const proyecto = process.env.SUPABASE_PROJECT_REF || PROYECTO_POR_DEFECTO;
  const funcion = process.env.EDGE_FUNCTION_SLUG || FUNCION_POR_DEFECTO;
  const ruta = process.env.EDGE_FUNCTION_PATH || RUTA_DESPLEGADA_POR_DEFECTO;
  const token = process.env.SUPABASE_ACCESS_TOKEN;

  // Falla cerrado, igual que CLIMA_SYNC_SECRET en la edge function: un
  // detector que no hace nada cuando le falta configuracion es exactamente el
  // "se dio por cerrado" que este chequeo existe para impedir.
  if (!token) {
    console.error(
      'ERROR: falta SUPABASE_ACCESS_TOKEN (personal access token de Supabase).\n' +
        'En GitHub Actions se configura como secreto del repositorio.',
    );
    process.exit(1);
  }

  const { updatedAt, hash, verifyJwt } = await datosDelDespliegue({ proyecto, funcion, token });
  const commitISO = fechaUltimoCommit(ruta);
  const commitSha = execFileSync('git', ['log', '-1', '--format=%H', '--', ...rutasDesplegadas(ruta)], {
    encoding: 'utf8',
  }).trim();
  const { hayDeriva, desplegado, commit, horasDeDeriva } = evaluarDeriva({
    desplegadoEnMs: updatedAt,
    commitISO,
  });

  const rutaEstado = rutaEstadoDriftPorHash(funcion);
  const estadoPrevio = leerEstadoPrevio(rutaEstado);
  const nombreSecreto = process.env.EDGE_FUNCTION_EXPECTED_SECRET;
  const secretosVistos = { ...(estadoPrevio?.secretosVistos ?? {}) };
  const secreto = nombreSecreto
    ? evaluarSecretoEsperado(await secretoEsperadoPresente({ proyecto, token, nombre: nombreSecreto }), secretosVistos[nombreSecreto] === true)
    : undefined;
  if (nombreSecreto && secreto) secretosVistos[nombreSecreto] = secreto.visto;
  const { hayDerivaPorHash, aviso, motivo } = evaluarDerivaPorHash({
    hashActual: hash,
    commitActual: commitSha,
    estadoPrevio,
    hayDerivaReloj: hayDeriva,
    desplegadoActual: desplegado.toISOString(),
  });
  escribirEstadoActual(rutaEstado, {
    commit: commitSha,
    hash,
    desplegado: desplegado.toISOString(),
    ...(nombreSecreto ? { secretosVistos } : {}),
  });

  console.log(`edge function : ${funcion} (proyecto ${proyecto})`);
  console.log(`desplegada    : ${desplegado.toISOString()}`);
  console.log(`ultimo commit : ${commit.toISOString()}  (${ruta})`);
  console.log(`hash publicado: ${hash}`);
  console.log(`chequeo hash  : ${motivo}`);

  // ESCO-148: produccion puede estar rota aunque reloj y hash esten al dia.
  const jwtEsperado = verifyJwtEsperado(process.env.EDGE_FUNCTION_VERIFY_JWT);
  const healthEsperado = Number(process.env.EDGE_FUNCTION_HEALTH_ANON || '200');
  const jwt = evaluarVerifyJwt(verifyJwt, jwtEsperado);
  const health = await comprobarHealth({ proyecto, funcion, esperado: healthEsperado });
  console.log(`verify_jwt    : ${JSON.stringify(verifyJwt)}`);
  console.log(`health anonimo: ${health.motivo}`);
  if (!jwt.ok) console.error(`\n${jwt.motivo}.`);
  if (!health.ok) console.error(`\n${health.motivo}.`);
  if (secreto) {
    console.log(`secreto       : ${nombreSecreto}: ${secreto.motivo}`);
    if (!secreto.ok) console.error(secreto.motivo);
    else if (secreto.aviso) console.warn(secreto.motivo);
  }
  const produccionRota = !jwt.ok || !health.ok || Boolean(secreto && !secreto.ok);

  if (!hayDeriva && !hayDerivaPorHash) {
    if (aviso) {
      console.warn(`\n${motivo}.`);
    }
    if (produccionRota) process.exit(1);
    console.log(`\nOK: sin deriva de reloj, sin deriva de contenido, verify_jwt=${jwtEsperado} y health ${healthEsperado}.`);
    return;
  }

  if (hayDeriva) {
    console.error(
      `\nDERIVA DE DESPLIEGUE (reloj): hay codigo en main desde hace ${horasDeDeriva} h que no ` +
        `esta en produccion.\nDesplegar con:  ${comandoDespliegue(funcion)}`,
    );
  }
  if (hayDerivaPorHash) {
    console.error(`\nDERIVA DE DESPLIEGUE (contenido): ${motivo}.\nDesplegar de nuevo, y verificar que el hash cambie.`);
  }
  process.exit(1);
}

// Solo corre si se invoca como programa; importarlo desde el test no ejecuta nada.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  // El workflow lo usa para armar el aviso. No llama a la Management API
  // y no exige SUPABASE_ACCESS_TOKEN.
  if (process.argv[2] === '--resumen-aviso') {
    const rutaLog = process.argv[3];
    const texto = rutaLog && existsSync(rutaLog) ? readFileSync(rutaLog, 'utf8') : '';
    process.stdout.write(resumenFalloParaTelegram(texto));
  } else {
    main().catch((error) => {
      console.error(`ERROR: ${error.message}`);
      process.exit(1);
    });
  }
}
