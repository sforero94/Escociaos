// Guarda de sincronía del catálogo de Esco SQL (PRD gap 90 %, palanca L8).
// Tres fuentes describen las columnas consultables y tienen que coincidir:
//   1. src/utils/escoSql/catalogoConsulta.json (validador del edge)
//   2. esco_sql_privado.catalogo() en la base (migración de catálogo vigente)
//   3. VISTAS_ESCO.columnas en prompt.ts (lo que el modelo cree que puede usar)
// El 2026-12-08 la 203 agregó es_ultima_ronda_lote a la vista y al prompt, pero no al catálogo:
// toda consulta que la usaba se rechazaba en producción sin que ninguna prueba lo notara.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import catalogo from '../utils/escoSql/catalogoConsulta.json';
import { VISTAS_ESCO } from '../utils/escoSql/prompt';

const columnasPrompt = (texto: string) =>
  texto.split(',').map((c) => c.trim().split(/[\s(]/)[0]).filter(Boolean);

describe('catálogo de Esco SQL', () => {
  it('la migración de catálogo vigente coincide con catalogoConsulta.json', () => {
    expect(() =>
      execFileSync('node', ['scripts/esco-sql/generar-catalogo.mjs', '--check'], { stdio: 'pipe' }),
    ).not.toThrow();
  });

  it('las vistas del prompt y del catálogo son las mismas', () => {
    expect(VISTAS_ESCO.map((v) => v.nombre).sort()).toEqual(catalogo.views.map((v) => v.name).sort());
  });

  for (const vista of VISTAS_ESCO) {
    it(`${vista.nombre}: cada columna del prompt está en el catálogo, y al revés`, () => {
      const cat = catalogo.views.find((v) => v.name === vista.nombre);
      expect(cat).toBeDefined();
      expect(columnasPrompt(vista.columnas).sort()).toEqual(cat!.columns.map((c) => c.name).sort());
    });
  }

  it('la migración vigente es la que nombra el generador', () => {
    const gen = readFileSync('scripts/esco-sql/generar-catalogo.mjs', 'utf8');
    const m = gen.match(/MIGRACION = '([^']+)'/);
    expect(m).not.toBeNull();
    expect(readFileSync(`src/sql/migrations/${m![1]}`, 'utf8')).toContain('CREATE OR REPLACE FUNCTION esco_sql_privado.catalogo()');
  });
});
