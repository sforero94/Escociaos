// Regla de Santiago, 2026-12-28: el repo es público y las notas de seguridad viven solo en
// Notion (CLAUDE.md raíz, «Security notes: Notion only»). Esta guarda revisa los documentos y
// los registros de la operación de mantenimiento. No revisa código, pruebas ni migraciones:
// ahí vive el control, no la nota.
//
// Si se pone roja: lleva el texto a Notion y deja aquí «Seguridad: detalle en Notion» o el id
// ESCO-NNN. No amplíes la lista de exentos para callarla.
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const RAIZ = process.cwd();

/** Rutas que se movieron a Notion. No deben volver. */
const RUTAS_RETIRADAS = [
  'docs/SECURITY.md',
  'docs/security-review',
  'escociaos-po/memory/security-compliance.md',
  'SECURITY.md',
];

const CARPETAS = ['docs', 'escociaos-po', '.claude/agents', '.claude/skills', 'archive', 'src/components', 'src/sql'];
const EXTENSIONES = /\.(md|mdx|txt|html|jsonl?)$/i;

/** Los tres archivos que enuncian la regla o el alcance del agente. */
const EXENTOS = new Set([
  'escociaos-po/CLAUDE.md',
  'escociaos-po/memory/README.md',
  '.claude/agents/security-compliance.md',
]);

const PATRONES: Array<[string, RegExp]> = [
  ['auditoría de dependencias', /\bnpm audit\b/i],
  ['modelo de amenazas', /modelo de amenazas|threat model/i],
  ['vulnerabilidad', /vulnerabilidad|\bvulnerabilit(y|ies)\b|\bCVE-\d{4}/i],
  ['hallazgo de seguridad', /hallazgos? de seguridad|security (finding|hole|gap)s?\b/i],
  ['descripción de ataque', /inyecci[oó]n de prompt|prompt[- ]injection|\bexploitable\b|\bexplotable\b|escalaci[oó]n de privilegios/i],
  ['estado de políticas', /\balways-true\b|rls_policy_always_true/i],
  ['exposición', /abiert[oa]s? a internet|cualquier autenticado|any authenticated (user|session)/i],
];

function notasDeSeguridad(texto: string): string[] {
  return PATRONES.filter(([, patron]) => patron.test(texto)).map(([nombre]) => nombre);
}

function archivos(carpeta: string): string[] {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) return archivos(ruta);
    return EXTENSIONES.test(nombre) ? [ruta] : [];
  });
}

describe('las notas de seguridad viven solo en Notion', () => {
  it('no reaparece ningún documento retirado', () => {
    expect(RUTAS_RETIRADAS.filter((ruta) => existsSync(join(RAIZ, ruta)))).toEqual([]);
  });

  it('documentos, reportes y memorias no traen notas de seguridad', () => {
    const raiz = readdirSync(RAIZ).filter((n) => EXTENSIONES.test(n) && n.endsWith('.md') && n !== 'CLAUDE.md');
    const rutas = [...raiz.map((n) => join(RAIZ, n)), ...CARPETAS.flatMap((c) => archivos(join(RAIZ, c)))];
    expect(rutas.length).toBeGreaterThan(100);

    const infracciones = rutas.flatMap((ruta) => {
      const rel = relative(RAIZ, ruta);
      if (EXENTOS.has(rel)) return [];
      return readFileSync(ruta, 'utf8')
        .split('\n')
        .flatMap((linea, i) => notasDeSeguridad(linea).map((motivo) => `${rel}:${i + 1} (${motivo})`));
    });
    expect(infracciones).toEqual([]);
  });

  it('la regla está escrita donde la leen las sesiones y las rutinas', () => {
    expect(readFileSync(join(RAIZ, 'CLAUDE.md'), 'utf8')).toContain('## Security notes: Notion only');
    expect(readFileSync(join(RAIZ, 'escociaos-po/CLAUDE.md'), 'utf8')).toContain('**Security notes: Notion only**');
  });

  it('la guarda detecta una nota y deja pasar el puntero a Notion', () => {
    expect(notasDeSeguridad('Resultado de npm audit de hoy')).toHaveLength(1);
    expect(notasDeSeguridad('Seguridad: detalle en Notion (ESCO-000)')).toEqual([]);
  });
});
