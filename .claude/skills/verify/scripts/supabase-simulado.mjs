// Supabase simulado para el navegador de verificación.
//
// Responde PostgREST, Auth, RPC y edge functions con datos sintéticos. Dos
// reglas que NO se relajan:
//   1. Nada sale a la red. El host es `.invalid` (no resuelve) y el navegador
//      aborta todo lo que no sea local.
//   2. Lo que no está simulado se REPORTA. Una tabla sin datos declarados que
//      respondiera `[]` en silencio haría pasar una pantalla vacía por correcta.

export const URL_SIMULADA = 'http://verify.invalid';
/** supabase-js arma la clave con el primer segmento del hostname. */
export const CLAVE_SESION = 'sb-verify-auth-token';
const USUARIO_ID = '00000000-0000-4000-8000-000000000001';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
  'access-control-expose-headers': 'content-range',
};
const NO_FILTROS = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

export function crearSesion() {
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const user = {
    id: USUARIO_ID, aud: 'authenticated', role: 'authenticated', email: 'verify@example.invalid',
    app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z',
  };
  return {
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, exp, role: 'authenticated' })}.sintetico`,
    refresh_token: 'sintetico', token_type: 'bearer', expires_in: 86400, expires_at: exp, user,
  };
}

function comparar(a, b) {
  if (typeof a === 'number') return a - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

/** Aplica UN filtro de PostgREST. Devuelve null si no lo sabe interpretar. */
export function crearFiltro(columna, expresion) {
  if (columna.includes('.') || columna === 'or' || columna === 'and') return null;
  let resto = expresion;
  const negado = resto.startsWith('not.');
  if (negado) resto = resto.slice(4);
  const punto = resto.indexOf('.');
  const op = resto.slice(0, punto);
  const valor = resto.slice(punto + 1);
  const ops = {
    eq: (v) => v != null && String(v) === valor,
    neq: (v) => v != null && String(v) !== valor,
    gt: (v) => v != null && comparar(v, valor) > 0,
    gte: (v) => v != null && comparar(v, valor) >= 0,
    lt: (v) => v != null && comparar(v, valor) < 0,
    lte: (v) => v != null && comparar(v, valor) <= 0,
    is: (v) => String(v ?? null) === valor,
    in: (v) => v != null && valor.slice(1, -1).split(',').map((s) => s.replace(/^"|"$/g, '')).includes(String(v)),
    ilike: (v) => v != null && new RegExp(
      `^${valor.split(/[%*]/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i').test(String(v)),
  };
  const fn = ops[op];
  if (!fn) return null;
  return (fila) => (negado ? !fn(fila[columna]) : fn(fila[columna]));
}

function ordenar(filas, order) {
  const claves = order.split(',').map((c) => c.split('.'));
  return [...filas].sort((a, b) => {
    for (const [col, ...mods] of claves) {
      const va = a[col]; const vb = b[col];
      if (va == null && vb == null) continue;
      // Postgres: NULLS LAST en asc y NULLS FIRST en desc, salvo indicación.
      const desc = mods.includes('desc');
      const nulosPrimero = mods.includes('nullsfirst') || (desc && !mods.includes('nullslast'));
      if (va == null) return nulosPrimero ? -1 : 1;
      if (vb == null) return nulosPrimero ? 1 : -1;
      const c = comparar(va, vb);
      if (c) return desc ? -c : c;
    }
    return 0;
  });
}

/**
 * @param escenario ver la sección «Escenarios» de SKILL.md
 * @param registro  { sinSimular:Set, filtrosIgnorados:Set, escrituras:[], llamadas:[] }
 */
export function crearManejador(escenario, registro) {
  const datos = {
    usuarios: [{
      id: USUARIO_ID, nombre_completo: 'Persona de Prueba', email: 'verify@example.invalid',
      rol: escenario.rol ?? 'Gerencia', modulos_acceso: escenario.modulos ?? [],
      activo: escenario.activo ?? true, created_at: '2026-01-01T00:00:00Z',
    }],
    ...escenario.datos,
  };
  const vacias = new Set(escenario.vacias ?? []);

  return async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const metodo = req.method();
    const responder = (status, cuerpo, headers = {}) => route.fulfill({
      status, headers: { ...CORS, 'content-type': 'application/json', ...headers },
      body: metodo === 'HEAD' || cuerpo === undefined ? '' : JSON.stringify(cuerpo),
    });
    const cuerpo = () => { try { return req.postDataJSON(); } catch { return req.postData(); } };
    const resolver = async (r) => (typeof r === 'function' ? r({ url, metodo, cuerpo: cuerpo() }) : r);

    if (metodo === 'OPTIONS') return responder(200, {});
    if (url.pathname.startsWith('/auth/v1/user')) return responder(200, crearSesion().user);
    if (url.pathname.startsWith('/auth/v1/token')) return responder(200, crearSesion());
    if (url.pathname.startsWith('/auth/v1/')) return responder(200, {});

    const tramo = (prefijo) => decodeURIComponent(url.pathname.slice(prefijo.length));
    for (const [prefijo, clase, mapa] of [
      ['/rest/v1/rpc/', 'rpc', escenario.rpc ?? {}],
      ['/functions/v1/', 'funcion', escenario.funciones ?? {}],
    ]) {
      if (!url.pathname.startsWith(prefijo)) continue;
      const nombre = tramo(prefijo);
      registro.llamadas.push({ clase, nombre, cuerpo: cuerpo() });
      const error = escenario.errores?.[`${clase} ${nombre}`]; // 'rpc fn_x', 'funcion ruta'
      if (error) return responder(error.status ?? 400, { code: error.code ?? 'XX000', message: error.message ?? 'error simulado' });
      if (nombre in mapa) return responder(200, await resolver(mapa[nombre]));
      registro.sinSimular.add(`${clase}:${nombre}`);
      return responder(404, { code: 'PGRST202', message: `verify: ${clase} ${nombre} sin simular` });
    }

    if (!url.pathname.startsWith('/rest/v1/')) {
      registro.sinSimular.add(`ruta:${url.pathname}`);
      return responder(404, { message: 'verify: ruta sin simular' });
    }

    const tabla = tramo('/rest/v1/');
    // Errores simulados: `errores: { 'tabla': {...}, 'PATCH tabla': {...} }`.
    const fallar = (e) => responder(e.status ?? 400, { code: e.code ?? 'XX000', message: e.message ?? 'error simulado' });
    const unico = (req.headers().accept ?? '').includes('vnd.pgrst.object');

    if (metodo !== 'GET' && metodo !== 'HEAD') {
      registro.escrituras.push({ metodo, tabla, filtro: url.search, cuerpo: cuerpo() });
      const clave = `${metodo} ${tabla}`;
      if (escenario.errores?.[clave]) return fallar(escenario.errores[clave]);
      if (clave in (escenario.escrituras ?? {})) {
        const r = await resolver(escenario.escrituras[clave]);
        return responder(metodo === 'POST' ? 201 : 200, unico && Array.isArray(r) ? r[0] : r);
      }
      registro.sinSimular.add(`escritura:${clave}`);
      return responder(400, { code: 'VERIFY', message: `verify: escritura ${clave} sin simular` });
    }

    if (escenario.errores?.[tabla]) return fallar(escenario.errores[tabla]);

    if (!(tabla in datos) && !vacias.has(tabla)) registro.sinSimular.add(`tabla:${tabla}`);
    let filas = await resolver(datos[tabla] ?? []);
    for (const [col, expr] of url.searchParams) {
      if (NO_FILTROS.has(col)) continue;
      const f = crearFiltro(col, expr);
      if (f) filas = filas.filter(f);
      else registro.filtrosIgnorados.add(`${tabla}: ${col}=${expr}`);
    }
    if (url.searchParams.get('order')) filas = ordenar(filas, url.searchParams.get('order'));
    const total = filas.length;
    const desde = Number(url.searchParams.get('offset') ?? 0);
    // PostgREST corta en 1.000 sin avisar; el simulado también.
    filas = filas.slice(desde, desde + Math.min(Number(url.searchParams.get('limit') ?? 1000), 1000));

    if (unico) {
      return filas.length === 1 ? responder(200, filas[0])
        : responder(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: `The result contains ${filas.length} rows` });
    }
    const rango = filas.length ? `${desde}-${desde + filas.length - 1}` : '*';
    return responder(200, filas, { 'content-range': `${rango}/${total}` });
  };
}
