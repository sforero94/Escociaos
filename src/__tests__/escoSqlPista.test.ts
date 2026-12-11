// Esco SQL — pista de valores parecidos con 0 filas (pista.ts + su uso en el loop).
import { describe, expect, it, vi } from 'vitest';
import type { ClienteLLM, RespuestaLLM, SolicitudLLM } from '../utils/esco2/llm.ts';
import { responderPregunta, type ResultadoSql } from '../utils/escoSql/loop.ts';
import { buscarSugerencias, extraerFiltrosTexto, masParecidos, normalizar, parecido, textoPista, vistasDelSql } from '../utils/escoSql/pista.ts';

const USO = { entrada: 10, salida: 5, razonamiento: 0, costoUsd: 0.001 };
const consulta = (sql: string): RespuestaLLM => ({ texto: '', llamadas: [{ nombre: 'consultar_sql', argumentos: JSON.stringify({ sql, proposito: 'p' }) }], uso: USO, ms: 1, modelo: 'm', finishReason: 'tool_calls' });
const texto = (t: string): RespuestaLLM => ({ texto: t, llamadas: [], uso: USO, ms: 1, modelo: 'm', finishReason: 'stop' });
const ok = (filas: Record<string, unknown>[]): ResultadoSql => ({ filas, n_filas: filas.length, truncado: false });

describe('pista.ts — puro', () => {
  it('normaliza tildes, mayúsculas, comodines y el prefijo numérico de los lotes', () => {
    expect(normalizar('  1. Piedra Paula ')).toBe('piedra paula');
    expect(normalizar('%Fumigación%')).toBe('fumigacion');
  });

  it('«Grinch» del dictado de voz se parece a Drench más que a cualquier otro tipo', () => {
    expect(masParecidos('Grinch', ['Fumigación', 'Fertilización', 'Drench'])).toEqual(['Drench']);
    expect(parecido('grinch', 'Drench')).toBeGreaterThanOrEqual(0.5);
  });

  it('encuentra la grafía exacta con tilde, espacio o mayúscula distinta', () => {
    expect(masParecidos('riego', ['Riego ', 'Poda'])).toEqual(['Riego ']);
    expect(masParecidos('acaro', ['Ácaro', 'Ácaro Cristalino', 'Thrips'])[0]).toBe('Ácaro');
  });

  it('no sugiere nada si nada se parece', () => {
    expect(masParecidos('zzzz', ['Fumigación', 'Drench'])).toEqual([]);
  });

  it('extrae filtros =, ILIKE e IN con alias de tabla y comillas escapadas', () => {
    expect(extraerFiltrosTexto("SELECT * FROM v_esco_aplicaciones a WHERE a.tipo = 'Grinch' AND fecha >= '2026-01-01'")).toContainEqual({ columna: 'tipo', texto: 'Grinch' });
    expect(extraerFiltrosTexto("SELECT * FROM v_esco_jornales WHERE lote ILIKE '%piedra%'")).toEqual([{ columna: 'lote', texto: '%piedra%' }]);
    expect(extraerFiltrosTexto("SELECT * FROM v_esco_gastos WHERE negocio IN ('Aguacate', 'Ganadería')")).toEqual([
      { columna: 'negocio', texto: 'Aguacate' },
      { columna: 'negocio', texto: 'Ganadería' },
    ]);
    expect(extraerFiltrosTexto("SELECT * FROM v_esco_gastos WHERE proveedor = 'D''Alessandro'")).toEqual([{ columna: 'proveedor', texto: "D'Alessandro" }]);
  });

  it('lee solo vistas registradas', () => {
    expect(vistasDelSql('SELECT 1 FROM v_esco_jornales j JOIN v_esco_noexiste x ON true')).toEqual(['v_esco_jornales']);
  });
});

describe('buscarSugerencias', () => {
  it('usa la lista fija del prompt sin leer la base', async () => {
    const leer = vi.fn(async () => []);
    const s = await buscarSugerencias("SELECT SUM(costo_total) FROM v_esco_aplicaciones WHERE tipo = 'Grinch'", leer);
    expect(leer).not.toHaveBeenCalled();
    expect(s).toEqual([{ vista: 'v_esco_aplicaciones', columna: 'tipo', texto: 'Grinch', valores: ['Drench'] }]);
  });

  it('sin lista fija lee los valores distintos de esa columna en esa vista', async () => {
    const leer = vi.fn(async () => [{ valor: '1. Piedra Paula' }, { valor: '2. La Unión' }, { valor: '3. El Salto' }]);
    const s = await buscarSugerencias("SELECT SUM(jornales) FROM v_esco_jornales WHERE lote ILIKE '%piedra paul%'", leer);
    expect(leer).toHaveBeenCalledWith('SELECT DISTINCT lote AS valor FROM v_esco_jornales WHERE lote IS NOT NULL ORDER BY 1 LIMIT 500');
    expect(s[0].valores).toEqual(['1. Piedra Paula']);
  });

  it('ignora columnas que no son texto y no lanza si la lectura falla', async () => {
    expect(await buscarSugerencias("SELECT * FROM v_esco_jornales WHERE fecha = '2026-01-01'", async () => [])).toEqual([]);
    expect(await buscarSugerencias("SELECT * FROM v_esco_jornales WHERE lote = 'x'", async () => { throw new Error('caída'); })).toEqual([]);
  });

  it('el texto de la pista nombra la columna, el valor pedido y los que existen', () => {
    const t = textoPista([{ vista: 'v_esco_aplicaciones', columna: 'tipo', texto: 'Grinch', valores: ['Drench'] }]);
    expect(t).toContain("v_esco_aplicaciones.tipo no tiene 'Grinch'; existen: 'Drench'");
    expect(textoPista([])).toBe('');
  });
});

describe('pista en el loop', () => {
  function modelo(...respuestas: RespuestaLLM[]) {
    const solicitudes: SolicitudLLM[] = [];
    const cola = [...respuestas];
    const llm: ClienteLLM = { async completar(s) { solicitudes.push(structuredClone(s)); const r = cola.shift(); if (!r) throw new Error('sin respuestas'); return r; } };
    return { llm, solicitudes };
  }

  it('con 0 filas la respuesta de la herramienta trae la pista y no gasta una consulta del modelo', async () => {
    const { llm, solicitudes } = modelo(consulta("SELECT COUNT(*) n FROM v_esco_aplicaciones WHERE tipo = 'Grinch'"), texto('No hay.'));
    const ejecutarSql = vi.fn(async () => ok([]));
    const r = await responderPregunta({ pregunta: '¿cuántos grinch?', llm, ejecutarSql, hoy: '2026-12-10' });
    const herramienta = solicitudes[1].mensajes.find((m) => m.role === 'tool')!;
    expect(herramienta.content).toContain("existen: 'Drench'");
    expect(r.consultas).toHaveLength(1);
  });

  it('con filas no agrega pista ni lecturas', async () => {
    const { llm, solicitudes } = modelo(consulta("SELECT COUNT(*) n FROM v_esco_aplicaciones WHERE tipo = 'Drench'"), texto('3.'));
    const ejecutarSql = vi.fn(async () => ok([{ n: 3 }]));
    await responderPregunta({ pregunta: 'q', llm, ejecutarSql, hoy: '2026-12-10' });
    expect(ejecutarSql).toHaveBeenCalledTimes(1);
    expect(solicitudes[1].mensajes.find((m) => m.role === 'tool')!.content).not.toContain('Pista');
  });
});
