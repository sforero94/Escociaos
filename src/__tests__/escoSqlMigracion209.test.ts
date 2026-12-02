// Migración 209 (glosario de Esco SQL): la SQL y el código del grafo no pueden divergir.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FUENTES } from '../utils/escoSql/grafo/resolucion.ts';
import { normalizarTermino, SEMILLA_METRICAS } from '../utils/escoSql/grafo/glosario.ts';

const SQL = readFileSync(new URL('../sql/migrations/209_esco_glosario.sql', import.meta.url), 'utf8');
/** Sin comentarios de línea: las guardas se aplican al SQL que corre, no a la cabecera. */
const CODIGO = SQL.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');

describe('209_esco_glosario.sql', () => {
  it('está marcada como escrita y sin aplicar', () => {
    expect(SQL.split('\n').slice(0, 3).join('\n')).toContain('ESCRITA, SIN APLICAR');
  });
  it('los pares vista.columna permitidos son exactamente las FUENTES del paso 2', () => {
    const bloque = /permitidos constant text\[\] := ARRAY\[([\s\S]*?)\];/.exec(SQL)![1];
    const sql = new Set([...bloque.matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]));
    const codigo = new Set(Object.values(FUENTES).flat().map((f) => `${f.vista}.${f.columna}`));
    expect([...sql].sort()).toEqual([...codigo].sort());
  });
  it('la semilla de métricas es la del código, ya normalizada', () => {
    const filas = [...SQL.matchAll(/\('metrica', 'metrica', '([^']+)', '([^']+)', 'consultar_pyg', 'semilla'\)/g)];
    expect(filas.map((m) => m[1]).sort()).toEqual(SEMILLA_METRICAS.map((g) => g.termino).sort());
    for (const m of filas) expect(m[2]).toBe(normalizarTermino(m[1]));
  });
  it('no toca el catálogo del compilador ni crea políticas DELETE', () => {
    expect(CODIGO).not.toMatch(/esco_sql_privado\.catalogo/);
    expect(CODIGO).not.toMatch(/CREATE POLICY[^;]*FOR (DELETE|ALL)/);
    expect(CODIGO).not.toMatch(/LANGUAGE[^\n]*SECURITY DEFINER/);
    expect((CODIGO.match(/LANGUAGE plpgsql[^\n]*SECURITY INVOKER/g) ?? []).length).toBe(4);
  });
  it('anon no recibe nada y las RPC de actor son solo de service_role', () => {
    expect(SQL).toMatch(/REVOKE ALL ON public\.esco_glosario FROM PUBLIC, anon, authenticated;/);
    expect(SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.esco_glosario_guardar_actor_v1\(uuid, jsonb\) TO service_role;/);
    expect(SQL).not.toMatch(/GRANT[^;]*TO anon/);
  });
});
