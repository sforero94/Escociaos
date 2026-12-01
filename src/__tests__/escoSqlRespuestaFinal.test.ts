// leerRespuestaFinal: el modelo a veces escribe prosa y DESPUÉS el JSON del contrato. Antes el
// JSON.parse del texto entero fallaba y el usuario veía el JSON crudo, sin sugerencias.
// Datos sintéticos: ninguna cifra ni nombre de la finca.
import { describe, expect, it } from 'vitest';
import { leerRespuestaFinal } from '../utils/escoSql/respuesta.ts';

const json = (texto: string, sugerencias: string[] = []) => JSON.stringify({ texto, sugerencias });

describe('leerRespuestaFinal — JSON solo', () => {
  it('lee el objeto exacto', () => {
    expect(leerRespuestaFinal(json('Listo', ['Ver detalle por lote']))).toEqual({ texto: 'Listo', sugerencias: ['Ver detalle por lote'] });
  });
  it('lee el objeto con espacios y cerca de código', () => {
    expect(leerRespuestaFinal(`  \n\`\`\`json\n${json('Listo')}\n\`\`\`\n`)).toEqual({ texto: 'Listo', sugerencias: [] });
  });
  it('conserva llaves y comillas escapadas dentro del texto', () => {
    const texto = 'Usa {lote} y "comillas" con \\ barra';
    expect(leerRespuestaFinal(json(texto)).texto).toBe(texto);
  });
});

describe('leerRespuestaFinal — prosa y luego JSON (la fuga vista en producción)', () => {
  it('usa el texto del JSON y no muestra el JSON crudo', () => {
    const bruto = `La tabla muestra el detalle.\n\n${json('La tabla muestra el detalle.', ['Ver detalle por sublote'])}`;
    const r = leerRespuestaFinal(bruto);
    expect(r.texto).toBe('La tabla muestra el detalle.');
    expect(r.texto).not.toContain('{');
    expect(r.texto).not.toContain('"texto"');
    expect(r.sugerencias).toEqual(['Ver detalle por sublote']);
  });
  it('el JSON pegado a la prosa en la misma línea también se lee', () => {
    const r = leerRespuestaFinal(`Hay datos. ${json('Hay datos.')}`);
    expect(r.texto).toBe('Hay datos.');
  });
  it('prosa y JSON dentro de una cerca de código', () => {
    const r = leerRespuestaFinal(`Prosa previa.\n\`\`\`json\n${json('Texto final', ['Comparar con el mes pasado'])}\n\`\`\``);
    expect(r).toEqual({ texto: 'Texto final', sugerencias: ['Comparar con el mes pasado'] });
  });
  it('si el JSON trae el texto vacío, se usa la prosa sin perderla', () => {
    const r = leerRespuestaFinal(`Esta es la respuesta.\n\`\`\`json\n${json('', ['Ver por mes'])}\n\`\`\``);
    expect(r).toEqual({ texto: 'Esta es la respuesta.', sugerencias: ['Ver por mes'] });
  });
  it('prosa con llaves que no son JSON antes del objeto final', () => {
    const r = leerRespuestaFinal(`Filtré {sin JSON} aquí.\n${json('Final')}`);
    expect(r.texto).toBe('Final');
  });
  it('si hay dos objetos del contrato, gana el último', () => {
    const r = leerRespuestaFinal(`${json('Primero')}\n${json('Segundo', ['Ver detalle'])}`);
    expect(r).toEqual({ texto: 'Segundo', sugerencias: ['Ver detalle'] });
  });
  it('una aclaración con el texto vacío usa la pregunta como texto', () => {
    const r = leerRespuestaFinal(JSON.stringify({ texto: '', sugerencias: [], aclaracion: { pregunta: '¿De qué período?', opciones: ['Este mes'] } }));
    expect(r.texto).toBe('¿De qué período?');
    expect(r.aclaracion).toEqual({ pregunta: '¿De qué período?', opciones: ['Este mes'] });
  });
  it('lee la aclaración del objeto final', () => {
    const r = leerRespuestaFinal(`Necesito un dato.\n${JSON.stringify({ texto: '¿De qué período?', sugerencias: [], aclaracion: { pregunta: '¿De qué período?', opciones: ['Este mes', 'Este año'] } })}`);
    expect(r.aclaracion).toEqual({ pregunta: '¿De qué período?', opciones: ['Este mes', 'Este año'] });
  });
});

describe('leerRespuestaFinal — JSON roto', () => {
  it('prosa y luego un JSON cortado: queda la prosa, nunca el JSON', () => {
    const r = leerRespuestaFinal('La respuesta completa.\n\n{"texto":"La respuesta comp');
    expect(r).toEqual({ texto: 'La respuesta completa.', sugerencias: [] });
  });
  it('solo un JSON cortado: queda lo que alcanzó a escribirse en "texto"', () => {
    const r = leerRespuestaFinal('{"texto":"Hubo lluvia en la sem');
    expect(r.texto).toBe('Hubo lluvia en la sem');
    expect(r.texto).not.toContain('{');
  });
  it('un escape cortado al final no rompe la lectura', () => {
    expect(leerRespuestaFinal('{"texto":"Línea uno\\').texto).toBe('Línea uno');
    expect(leerRespuestaFinal('{"texto":"Caf\\u00').texto).toBe('Caf');
  });
  it('un JSON sin texto no deja pasar campos del contrato', () => {
    expect(leerRespuestaFinal('{"sugerencias":["Ver').texto).toBe('');
    expect(leerRespuestaFinal('[1,2,3]').texto).toBe('');
  });
});

describe('leerRespuestaFinal — texto plano y sugerencias', () => {
  it('el texto plano sin JSON se conserva', () => {
    expect(leerRespuestaFinal('Respuesta en texto plano.')).toEqual({ texto: 'Respuesta en texto plano.', sugerencias: [] });
  });
  it('las sugerencias en voz de Esco (ofertas) se descartan; las del usuario se conservan', () => {
    const r = leerRespuestaFinal(json('Listo', ['¿Quieres el detalle por lote?', 'Ver detalle por lote', '¿Te muestro la gráfica?', 'Comparar con la ronda anterior']));
    expect(r.sugerencias).toEqual(['Ver detalle por lote', 'Comparar con la ronda anterior']);
  });
  it('una pregunta del usuario sobre los datos no es una oferta', () => {
    expect(leerRespuestaFinal(json('Listo', ['¿Qué lote tuvo más jornales?'])).sugerencias).toEqual(['¿Qué lote tuvo más jornales?']);
  });
  it('las opciones de aclaración no pasan por el filtro de ofertas', () => {
    const r = leerRespuestaFinal(JSON.stringify({ texto: '¿Cuál?', sugerencias: [], aclaracion: { pregunta: '¿Cuál?', opciones: ['Quieres ver todo'] } }));
    expect(r.aclaracion?.opciones).toEqual(['Quieres ver todo']);
  });
});
