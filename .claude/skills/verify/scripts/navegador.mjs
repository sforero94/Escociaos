#!/usr/bin/env node
// Abre la aplicación REAL en Chromium contra un Supabase simulado y comprueba
// una pantalla en escritorio y en móvil. Uso:
//   node .claude/skills/verify/scripts/navegador.mjs <escenario.mjs>
//   node .claude/skills/verify/scripts/navegador.mjs --ruta /finanzas/gastos
// Capturas en $VERIFY_OUT (por defecto, una carpeta temporal).
// Sale con 0 si todo pasa, 1 si algo falla, 2 si se usó mal.
import { mkdtemp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { URL_SIMULADA, CLAVE_SESION, crearManejador, crearSesion } from './supabase-simulado.mjs';

const RAIZ = path.resolve(import.meta.dirname, '../../../..');
const VISTAS = { escritorio: { width: 1280, height: 900 }, movil: { width: 390, height: 844 } };

const args = process.argv.slice(2);
let escenarios = []; let estricto = true;
if (args[0] === '--ruta' && args[1]?.startsWith('/')) {
  // Humo: solo prueba que la pantalla abre. Lo no simulado avisa y no falla.
  escenarios = [{ nombre: `humo${args[1].replaceAll('/', '-')}`, ruta: args[1] }];
  estricto = false;
} else if (args[0] && !args[0].startsWith('--')) {
  escenarios = [(await import(pathToFileURL(path.resolve(args[0])).href)).default].flat();
}
if (!escenarios.length || escenarios.some((e) => !e?.ruta || !e?.nombre)) {
  console.error('Uso: navegador.mjs <escenario.mjs> | --ruta /ruta  (cada escenario lleva `nombre` y `ruta`)');
  process.exit(2);
}

// Antes de cargar Vite: las variables del proceso le ganan a `.env.local`, así
// que la aplicación nunca apunta a producción aunque ese archivo exista.
process.env.VITE_SUPABASE_URL = URL_SIMULADA;
process.env.VITE_SUPABASE_ANON_KEY = 'anon-sintetica';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch {
  console.error('Falta Playwright. En la VM de Claude Code ya viene; en otro equipo: npm i -g playwright y NODE_PATH=$(npm root -g).');
  process.exit(2);
}
const { createServer } = await import(pathToFileURL(require.resolve('vite', { paths: [RAIZ] })).href);

const salida = process.env.VERIFY_OUT ? path.resolve(process.env.VERIFY_OUT) : await mkdtemp(path.join(os.tmpdir(), 'verify-'));
await mkdir(salida, { recursive: true });

let servidor; let navegador; let fallos = 0;
try {
  servidor = await createServer({
    root: RAIZ, configFile: path.join(RAIZ, 'vite.config.ts'), logLevel: 'error',
    server: { host: '127.0.0.1', port: 5199, strictPort: false, open: false, hmr: false, watch: null },
  });
  await servidor.listen();
  const base = servidor.resolvedUrls.local[0].replace(/\/$/, '');
  navegador = await chromium.launch();
  for (const escenario of escenarios) {
    // Las dos vistas en paralelo; el informe se imprime completo y en orden.
    const informes = await Promise.all(Object.entries(VISTAS).map(([v, tamano]) => probar(escenario, base, v, tamano)));
    for (const { ok, lineas } of informes) {
      console.log(lineas.join('\n'));
      if (!ok) fallos += 1;
    }
  }
} finally {
  await navegador?.close();
  await servidor?.close();
}
console.log(`\n${fallos ? `FALLA: ${fallos}` : 'PASA: 0'} fallos de ${escenarios.length * 2} · capturas: ${salida}`);
process.exit(fallos ? 1 : 0);

async function probar(escenario, base, vista, viewport) {
  const registro = { sinSimular: new Set(), filtrosIgnorados: new Set(), escrituras: [], llamadas: [] };
  const problemas = []; const bloqueados = new Set();
  const contexto = await navegador.newContext({
    viewport, deviceScaleFactor: 2, isMobile: vista === 'movil', hasTouch: vista === 'movil',
    locale: 'es-CO', timezoneId: 'America/Bogota',
  });
  const manejador = crearManejador(escenario, registro);
  await contexto.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === '127.0.0.1') return route.continue();
    if (u.origin === URL_SIMULADA) return manejador(route);
    bloqueados.add(u.hostname);
    return route.abort();
  });
  await contexto.routeWebSocket(/verify\.invalid/, () => { /* realtime: conectado y mudo */ });
  await contexto.addInitScript(([k, v]) => localStorage.setItem(k, v), [CLAVE_SESION, JSON.stringify(crearSesion())]);

  const pagina = await contexto.newPage();
  pagina.on('pageerror', (e) => problemas.push(`excepción: ${e.message}`));
  pagina.on('console', (m) => {
    // Las fuentes del CDN se bloquean a propósito; su error de red es ruido.
    if (m.type() === 'error' && !m.text().includes('net::ERR_FAILED')) problemas.push(`console.error: ${m.text().slice(0, 300)}`);
  });
  const captura = (nombre) => pagina.screenshot({ path: path.join(salida, `${escenario.nombre}-${vista}-${nombre}.png`), fullPage: true });
  // `waitForLoadState('networkidle')` no sirve aquí: se cumple una vez por
  // navegación, así que después de un clic o de un <Navigate> vuelve de
  // inmediato. Se cuentan las peticiones en vuelo.
  const enVuelo = new Set(); let ultimoCambio = Date.now();
  pagina.on('request', (r) => { enVuelo.add(r); ultimoCambio = Date.now(); });
  for (const fin of ['requestfinished', 'requestfailed']) {
    pagina.on(fin, (r) => { enVuelo.delete(r); ultimoCambio = Date.now(); });
  }
  /** Espera 600 ms seguidos sin peticiones y sin spinners visibles. */
  const asentar = async (limite = 30000) => {
    const inicio = Date.now(); let quietoDesde = null;
    while (Date.now() - inicio < limite) {
      const girando = await pagina.locator('.animate-spin:visible').count();
      if (enVuelo.size || girando) quietoDesde = null;
      else quietoDesde ??= Date.now();
      if (quietoDesde && Date.now() - Math.max(quietoDesde, ultimoCambio) >= 600) return;
      await pagina.waitForTimeout(100);
    }
    throw new Error(`la pantalla no terminó de cargar en ${limite / 1000} s (${enVuelo.size} peticiones en vuelo)`);
  };

  try {
    await pagina.goto(base + escenario.ruta, { timeout: 45000 });
    await asentar();
    const rutaFinal = new URL(pagina.url()).pathname;
    const esperada = escenario.rutaFinal ?? escenario.ruta.split('?')[0];
    if (rutaFinal !== esperada) problemas.push(`terminó en ${rutaFinal}, se esperaba ${esperada}`);
    await captura('inicio');
    await escenario.pasos?.({ pagina, vista, registro, captura, asentar });
    const ancho = await pagina.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    if (ancho[0] > ancho[1]) problemas.push(`la página desborda: ${ancho[0]}px en una vista de ${ancho[1]}px`);
  } catch (e) {
    problemas.push(`paso fallido: ${e.message.split('\n').slice(0, 6).join(' | ')}`);
    await captura('fallo').catch(() => {});
  }

  const permitidos = escenario.erroresEsperados ?? [];
  const reales = [...new Set(problemas)].filter((p) => !permitidos.some((r) => r.test(p)));
  const huecos = [...registro.sinSimular].map((s) => `sin simular: ${s}`)
    .concat([...registro.filtrosIgnorados].map((s) => `filtro no aplicado: ${s}`));
  if (estricto) reales.push(...huecos);
  const lineas = [`\n${reales.length ? 'FALLA' : 'PASA'} ${escenario.nombre} · ${vista} (${viewport.width}px)`,
    ...reales.map((p) => `  - ${p}`),
    ...(estricto ? [] : huecos.map((p) => `  aviso: ${p}`)),
    ...registro.escrituras.map((w) => `  escritura interceptada: ${w.metodo} ${w.tabla}`)];
  if (bloqueados.size) lineas.push(`  red bloqueada: ${[...bloqueados].join(', ')}`);
  await contexto.close();
  return { ok: reales.length === 0, lineas };
}
