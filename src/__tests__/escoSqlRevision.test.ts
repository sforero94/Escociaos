// Esco SQL — revisión antes de responder (revision.ts + su uso en el loop).
import { describe, expect, it, vi } from 'vitest';
import type { ClienteLLM, RespuestaLLM, SolicitudLLM } from '../utils/esco2/llm.ts';
import { MAX_CONSULTAS, responderPregunta, type ResultadoSql } from '../utils/escoSql/loop.ts';
import { CONSULTAS_EXTRA_REVISION, leerVeredicto, mensajeCorreccion, mensajesRevision } from '../utils/escoSql/revision.ts';

const USO = { entrada: 10, salida: 5, razonamiento: 0, costoUsd: 0.001 };
const consulta = (sql: string): RespuestaLLM => ({ texto: '', llamadas: [{ nombre: 'consultar_sql', argumentos: JSON.stringify({ sql, proposito: 'p' }) }], uso: USO, ms: 1, modelo: 'm', finishReason: 'tool_calls' });
const texto = (t: string): RespuestaLLM => ({ texto: t, llamadas: [], uso: USO, ms: 1, modelo: 'm', finishReason: 'stop' });
const ok = (filas: Record<string, unknown>[]): ResultadoSql => ({ filas, n_filas: filas.length, truncado: false });
const HOY = '2026-12-10';
const APRUEBA = texto('{"ok": true, "problemas": []}');
const RECHAZA = texto('{"ok": false, "problemas": ["Respondió solo para Aguacate Hass: repite sin filtrar por negocio"]}');

function modelo(...respuestas: RespuestaLLM[]) {
  const solicitudes: SolicitudLLM[] = [];
  const cola = [...respuestas];
  const llm: ClienteLLM = {
    async completar(s) {
      solicitudes.push(structuredClone(s));
      const r = cola.shift();
      if (!r) throw new Error('el modelo simulado se quedó sin respuestas');
      return r;
    },
  };
  return { llm, solicitudes };
}
const esRevision = (s: SolicitudLLM) => s.mensajes[0].content.startsWith('Eres el revisor de Esco');

describe('revision.ts — puro', () => {
  it('lee un veredicto aprobado, uno con problemas y uno envuelto en prosa', () => {
    expect(leerVeredicto('{"ok": true, "problemas": []}')).toEqual({ ok: true, problemas: [] });
    expect(leerVeredicto('Veredicto:\n```json\n{"ok": false, "problemas": ["falta el total"]}\n```')).toEqual({ ok: false, problemas: ['falta el total'] });
  });

  it('lo ilegible, o un rechazo sin problemas concretos, cuenta como aprobado', () => {
    for (const bruto of ['', 'no sé', '{ok:false}', '{"ok": false, "problemas": []}', '{"ok": false, "problemas": [3, "  "]}', '[1,2]']) {
      expect(leerVeredicto(bruto)).toEqual({ ok: true, problemas: [] });
    }
  });

  it('acota a 4 problemas de 300 caracteres', () => {
    const v = leerVeredicto(JSON.stringify({ ok: false, problemas: Array.from({ length: 9 }, () => 'x'.repeat(500)) }));
    expect(v.problemas).toHaveLength(4);
    expect(v.problemas.every((p) => p.length === 300)).toBe(true);
  });

  it('le muestra al revisor la pregunta, cada consulta con su estado y la respuesta', () => {
    const m = mensajesRevision({
      pregunta: '¿Cuánto gastamos?',
      hoy: HOY,
      respuesta: 'Gastamos $10M.',
      consultas: [
        { sql: 'select 1', proposito: 'total', n_filas: 1, truncado: false, error: null, filas_muestra: [{ total: 10 }] },
        { sql: 'select x', proposito: 'detalle', n_filas: null, truncado: false, error: 'columna_no_admitida', filas_muestra: [] },
      ],
    });
    expect(m).toHaveLength(2);
    const u = m[1].content;
    expect(u).toContain('¿Cuánto gastamos?');
    expect(u).toContain('Consulta 1 (total) → 1 fila(s)');
    expect(u).toContain('{"total":10}');
    expect(u).toContain('Consulta 2 (detalle) → ERROR: columna_no_admitida');
    expect(u).toContain('Gastamos $10M.');
  });

  it('el mensaje de corrección dice cuántas consultas quedan, o que no quedan', () => {
    expect(mensajeCorreccion(['a'], 2)).toContain('Tienes 2 consulta(s) más');
    expect(mensajeCorreccion(['a'], 0)).toContain('No te quedan consultas');
  });
});

describe('revisión en el loop', () => {
  it('apagada por defecto: no hace ninguna llamada extra', async () => {
    const { llm, solicitudes } = modelo(consulta('select 1'), texto('Listo.'));
    const r = await responderPregunta({ pregunta: 'q', llm, ejecutarSql: async () => ok([{ a: 1 }]), hoy: HOY });
    expect(solicitudes).toHaveLength(2);
    expect(solicitudes.some(esRevision)).toBe(false);
    expect(r.revision).toBeUndefined();
  });

  it('si aprueba, entrega la misma respuesta y suma una llamada al uso', async () => {
    const { llm, solicitudes } = modelo(consulta('select 1'), texto('Listo.'), APRUEBA);
    const r = await responderPregunta({ pregunta: 'q', llm, ejecutarSql: async () => ok([{ a: 1 }]), hoy: HOY, revision: true });
    expect(r.texto).toBe('Listo.');
    expect(r.revision).toEqual({ ok: true, problemas: [] });
    expect(r.uso.llamadas).toBe(3);
    expect(solicitudes[2].herramientas).toBeUndefined();
    expect(esRevision(solicitudes[2])).toBe(true);
  });

  it('si rechaza, el modelo recibe los problemas, puede consultar y entrega la corrección; nunca se revisa dos veces', async () => {
    const { llm, solicitudes } = modelo(
      consulta('select 1'),
      texto('Solo Aguacate: $5M.'),
      RECHAZA,
      consulta('select 2'),
      texto('Toda la finca: $9M.'),
    );
    const ejecutarSql = vi.fn(async () => ok([{ a: 1 }]));
    const r = await responderPregunta({ pregunta: '¿Cuánto gastamos?', llm, ejecutarSql, hoy: HOY, revision: true });
    expect(r.texto).toBe('Toda la finca: $9M.');
    expect(r.revision?.ok).toBe(false);
    expect(ejecutarSql).toHaveBeenCalledTimes(2);
    expect(solicitudes.filter(esRevision)).toHaveLength(1);
    const correccion = solicitudes[3].mensajes.at(-1)!;
    expect(correccion.role).toBe('user');
    expect(correccion.content).toContain('REVISIÓN INTERNA');
    expect(correccion.content).toContain('Respondió solo para Aguacate Hass');
  });

  it('con las consultas agotadas, la corrección recibe consultas extra', async () => {
    const consultas = Array.from({ length: MAX_CONSULTAS }, (_, i) => consulta(`select ${i}`));
    const { llm, solicitudes } = modelo(...consultas, texto('Parcial.'), RECHAZA, consulta('select extra'), texto('Completa.'));
    const ejecutarSql = vi.fn(async () => ok([{ a: 1 }]));
    const r = await responderPregunta({ pregunta: 'q', llm, ejecutarSql, hoy: HOY, revision: true });
    expect(r.texto).toBe('Completa.');
    expect(ejecutarSql).toHaveBeenCalledTimes(MAX_CONSULTAS + 1);
    const correccion = solicitudes.find((s) => s.mensajes.at(-1)?.content.includes('REVISIÓN INTERNA'))!;
    expect(correccion.mensajes.at(-1)!.content).toContain(`Tienes ${CONSULTAS_EXTRA_REVISION} consulta(s) más`);
  });

  it('no revisa una pregunta de aclaración', async () => {
    const aclaracion = texto(JSON.stringify({ texto: '¿De qué período?', aclaracion: { pregunta: '¿De qué período?', opciones: ['Este mes', 'Este año'] } }));
    const { llm, solicitudes } = modelo(aclaracion);
    const r = await responderPregunta({ pregunta: '¿Cuánto gastamos?', llm, ejecutarSql: async () => ok([]), hoy: HOY, revision: true });
    expect(solicitudes).toHaveLength(1);
    expect(r.revision).toBeUndefined();
  });

  it('si la llamada de revisión falla, entrega la respuesta que había', async () => {
    let n = 0;
    const llm: ClienteLLM = {
      async completar() {
        n++;
        if (n === 1) return texto('Listo.');
        throw new Error('proveedor caído');
      },
    };
    const r = await responderPregunta({ pregunta: 'q', llm, ejecutarSql: async () => ok([]), hoy: HOY, revision: true });
    expect(r.texto).toBe('Listo.');
    expect(r.revision).toBeUndefined();
  });
});
