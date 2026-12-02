// Grafo de Esco SQL, fase F1: interpretación, resolución, glosario, «Entendí» y chips con valores reales.
// Datos sintéticos: ningún nombre ni cifra de la finca.
import { describe, expect, it, vi } from 'vitest';
import type { ClienteLLM, SolicitudLLM } from '../utils/esco2/llm.ts';
import { AGREGACIONES, DIMENSIONES, ESQUEMA_LISTA, validarLista, type ListaVerificacion, type Resolucion } from '../utils/escoSql/grafo/contratos.ts';
import { eleccionAGlosario, normalizarTermino, resolverMetricas, SEMILLA_METRICAS, type EntradaGlosario } from '../utils/escoSql/grafo/glosario.ts';
import { puntuar, resolver, similitudDice, sqlCatalogo } from '../utils/escoSql/grafo/resolucion.ts';
import { chipsConValoresReales, construirContextoPaso3, construirEntendi, responderConGrafo } from '../utils/escoSql/grafo/grafo.ts';
import { construirPrompt } from '../utils/escoSql/prompt.ts';

const lista = (p: Partial<ListaVerificacion> = {}): ListaVerificacion => ({
  version: 1,
  metricas: [{ nombre: 'jornales', agregacion: 'suma' }],
  desgloses: ['lote'],
  periodo: { texto: 'marzo de 2030', desde: '2030-03-01', hasta_exclusivo: '2030-04-01', origen: 'pregunta' },
  terminos: [],
  partes: [],
  salida: { tipo: 'tabla', forma: null, series_por: null },
  aclarar: null,
  ...p,
});

const uso = { entrada: 10, salida: 5, razonamiento: 0, costoUsd: 0.0001 };
function llmFalso(respuestas: string[], vistas: SolicitudLLM[] = []): ClienteLLM {
  return {
    async completar(s) {
      vistas.push(s);
      return { texto: respuestas.shift() ?? '{"texto":"Listo","sugerencias":[]}', llamadas: [], uso, ms: 1, modelo: s.modelo, finishReason: 'stop' };
    },
  };
}

/** Catálogo sintético: la consulta DISTINCT devuelve filas según la columna pedida. */
function catalogoFalso(valores: Record<string, string[]>, falla: string[] = []) {
  const sqls: string[] = [];
  const ejecutar = async (sql: string) => {
    sqls.push(sql);
    const col = /SELECT DISTINCT (\w+) AS valor FROM (\w+)/.exec(sql)!;
    const clave = `${col[2]}.${col[1]}`;
    if (falla.includes(clave)) throw new Error('fallo');
    return { filas: (valores[clave] ?? []).map((valor) => ({ valor })), n_filas: 0, truncado: false };
  };
  return { ejecutar, sqls };
}

describe('contratos: un esquema, un validador', () => {
  it('el esquema usa exactamente las listas del validador', () => {
    expect(ESQUEMA_LISTA.properties.metricas.items.properties.agregacion.enum).toEqual([...AGREGACIONES]);
    expect(ESQUEMA_LISTA.properties.terminos.items.properties.dimension.enum).toEqual([...DIMENSIONES]);
  });
  it('tolera campos raros sin rechazar la lista entera', () => {
    const l = validarLista({ metricas: [{ nombre: 'kilos', agregacion: 'rara' }], terminos: [{ texto: 'Lote X', rol: '??', dimension: 'nave' }], periodo: { desde: 'ayer' } });
    expect(l?.metricas[0].agregacion).toBe('ninguna');
    expect(l?.terminos[0]).toEqual({ texto: 'Lote X', rol: 'filtro', dimension: 'otro' });
    expect(l?.periodo.desde).toBeNull();
  });
  it('sin métricas, términos ni desgloses devuelve null (el grafo sigue sin lista)', () => {
    expect(validarLista({ metricas: [] })).toBeNull();
    expect(validarLista('texto')).toBeNull();
  });
});

describe('resolución por texto', () => {
  it('normaliza tildes (también la ñ), mayúsculas y prefijo numérico', () => {
    expect(normalizarTermino('3. Lote Ñandú Grande')).toBe('lote nandu grande');
  });
  it('igualdad = 1; inclusión = 0,8; palabra compartida = 0,6', () => {
    expect(puntuar('lote norte', '7. Lote Norte')).toBe(1);
    expect(puntuar('podas', 'Podas de formación')).toBe(0.8);
    expect(puntuar('recoleccion de fruta', 'Recolección cosecha')).toBe(0.6);
  });
  it('los bigramas NO unen sinónimos semánticos (por eso existe la ruta de valores reales y chips)', () => {
    expect(similitudDice('seleccion', 'clasificacion')).toBeLessThan(0.6);
    expect(puntuar('seleccion', 'Clasificación')).toBe(0);
  });
});

describe('resolver()', () => {
  const valores = {
    'v_esco_jornales.tipo_tarea': ['Cosecha', 'Clasificación', 'Guadaña'],
    'v_esco_jornales.tarea': ['Recolección lote norte', 'Guadaña contrato'],
  };
  it('exacta, candidatos y ninguna con valores reales del período', async () => {
    const { ejecutar, sqls } = catalogoFalso(valores);
    const r = await resolver({
      lista: lista({ terminos: [
        { texto: 'cosecha', rol: 'filtro', dimension: 'tipo_tarea' },
        { texto: 'recolección', rol: 'ejemplo', dimension: 'tarea' },
        { texto: 'deshierbe', rol: 'filtro', dimension: 'tarea' },
      ] }),
      ejecutarSql: ejecutar, glosario: [],
    });
    expect(r.resoluciones.map((x) => x.certeza)).toEqual(['exacta', 'candidatos', 'ninguna']);
    expect(r.resoluciones[0].valores[0]).toMatchObject({ columna: 'tipo_tarea', valor: 'Cosecha', puntaje: 1 });
    expect(r.resoluciones[2].reales?.valores).toEqual(valores['v_esco_jornales.tipo_tarea']);
    expect(sqls.some((s) => s.includes("fecha >= '2030-03-01' AND fecha < '2030-04-01'"))).toBe(true);
  });
  it('el glosario gana a la coincidencia de texto', async () => {
    const { ejecutar } = catalogoFalso(valores);
    const glosario: EntradaGlosario[] = [{ tipo: 'termino', dimension: 'tipo_tarea', termino: 'Selección', vista: 'v_esco_jornales', columna: 'tipo_tarea', valor: 'Clasificación' }];
    const r = await resolver({ lista: lista({ terminos: [{ texto: 'seleccion', rol: 'filtro', dimension: 'tarea' }] }), ejecutarSql: ejecutar, glosario });
    expect(r.resoluciones[0]).toMatchObject({ certeza: 'glosario', valores: [{ valor: 'Clasificación', origen: 'glosario' }] });
  });
  it('un catálogo que falla se trata como vacío y no tumba el turno', async () => {
    const { ejecutar } = catalogoFalso(valores, ['v_esco_jornales.tipo_tarea', 'v_esco_jornales.tarea']);
    const r = await resolver({ lista: lista({ terminos: [{ texto: 'cosecha', rol: 'filtro', dimension: 'tarea' }] }), ejecutarSql: ejecutar, glosario: [] });
    expect(r.resoluciones[0].certeza).toBe('ninguna');
  });
  it('la elección por modelo solo acepta un valor de la lista real, y entra como candidato', async () => {
    const { ejecutar } = catalogoFalso(valores);
    const r = await resolver({
      lista: lista({ terminos: [{ texto: 'seleccion', rol: 'filtro', dimension: 'tarea' }, { texto: 'deshierbe', rol: 'filtro', dimension: 'tarea' }] }),
      ejecutarSql: ejecutar, glosario: [],
      elegirConModelo: { llm: llmFalso(['{"seleccion":"Clasificación","deshierbe":"Valor inventado"}']) },
    });
    expect(r.resoluciones[0]).toMatchObject({ certeza: 'candidatos', valores: [{ valor: 'Clasificación', origen: 'modelo', puntaje: 0.5 }] });
    expect(r.resoluciones[1].certeza).toBe('ninguna');
  });
  it('la consulta de catálogo es un SELECT DISTINCT acotado', () => {
    expect(sqlCatalogo({ vista: 'v_esco_jornales', columna: 'tarea' })).toBe('SELECT DISTINCT tarea AS valor FROM v_esco_jornales WHERE tarea IS NOT NULL ORDER BY valor LIMIT 300');
  });
});

describe('glosario de métricas: P&G → consultar_pyg', () => {
  it('detecta el P&G en la pregunta aunque el paso 1 lo reescriba como ingresos menos gastos', () => {
    const m = resolverMetricas('haz un PyG por negocio', ['ingresos menos gastos'], SEMILLA_METRICAS);
    expect(m).toEqual([{ metrica: 'pyg', fuente_obligatoria: 'consultar_pyg' }]);
  });
  it('una pregunta de gastos no activa el P&G', () => {
    expect(resolverMetricas('cuánto gastamos por mes', ['gasto'], SEMILLA_METRICAS)).toEqual([]);
  });
});

describe('«Entendí», contexto y chips', () => {
  const resoluciones: Resolucion[] = [
    { termino: 'cosecha', rol: 'filtro', dimension: 'tipo_tarea', certeza: 'exacta', valores: [
      { vista: 'v_esco_jornales', columna: 'tipo_tarea', valor: 'Cosecha', puntaje: 1, origen: 'texto' },
      { vista: 'v_esco_otra', columna: 'tipo_tarea', valor: 'Cosecha', puntaje: 1, origen: 'texto' },
    ] },
    { termino: 'deshierbe', rol: 'filtro', dimension: 'tarea', certeza: 'ninguna', valores: [], reales: { vista: 'v_esco_jornales', columna: 'tipo_tarea', valores: ['Guadaña', 'Plateo', 'Poda', 'Riego'] } },
  ];
  it('la línea «Entendí» la arma el código con los valores resueltos, sin repetir', () => {
    expect(construirEntendi(lista(), resoluciones)).toBe('Entendí: jornales por lote · Cosecha · deshierbe (sin coincidencia) · marzo de 2030');
  });
  it('el contexto del paso 3 da los valores reales del término sin coincidencia y la fuente del P&G', () => {
    const c = construirContextoPaso3(lista(), resoluciones, [{ metrica: 'utilidad', fuente_obligatoria: 'consultar_pyg' }]);
    expect(c).toContain("'Guadaña', 'Plateo', 'Poda', 'Riego'");
    expect(c).toContain('SOLO con consultar_pyg');
    expect(c).toContain('Desgloses obligatorios, todos en la misma respuesta: lote');
  });
  it('las opciones de una aclaración pasan a ser valores reales, y la elección solo se guarda si fue ofrecida', () => {
    const { aclaracion, pendiente } = chipsConValoresReales({ pregunta: '¿Cuál labor?', opciones: ['Algo inventado'] }, resoluciones);
    expect(aclaracion?.opciones).toEqual(['Guadaña', 'Plateo', 'Poda']);
    expect(eleccionAGlosario(pendiente, 'Plateo')).toMatchObject({ ok: true, entrada: { termino: 'deshierbe', valor: 'Plateo', columna: 'tipo_tarea' } });
    expect(eleccionAGlosario(pendiente, 'Riego')).toEqual({ ok: false, motivo: 'valor_no_ofrecido' });
    expect(eleccionAGlosario(undefined, 'Plateo')).toEqual({ ok: false, motivo: 'sin_pendiente' });
  });
});

describe('responderConGrafo()', () => {
  const ejecutarSql = vi.fn(async () => ({ filas: [], n_filas: 0, truncado: false }));
  it('si el paso 1 no da JSON, el paso 3 corre igual que hoy, sin contexto extra', async () => {
    const vistas: SolicitudLLM[] = [];
    const llm = llmFalso(['no es json', '{"texto":"Respuesta","sugerencias":[]}'], vistas);
    const r = await responderConGrafo({ pregunta: 'hola', llm, ejecutarSql, hoy: '2030-03-15' });
    expect(r.texto).toBe('Respuesta');
    expect(r.entendi).toBe('');
    expect(vistas[1].mensajes[0].content).toBe(construirPrompt('2030-03-15', { pyg: false }));
  });
  it('una elección válida de chip se guarda y se usa en el mismo turno', async () => {
    const guardar = vi.fn(async () => {});
    const lista1 = JSON.stringify({ metricas: [{ nombre: 'jornales', agregacion: 'suma' }], desgloses: [], periodo: { texto: '', desde: null, hasta_exclusivo: null, origen: 'no_aplica' }, terminos: [{ texto: 'deshierbe', rol: 'filtro', dimension: 'tarea' }], partes: [], salida: { tipo: 'texto', forma: null, series_por: null }, aclarar: null });
    const vistas: SolicitudLLM[] = [];
    const r = await responderConGrafo({
      pregunta: 'Plateo', llm: llmFalso([lista1, '{"texto":"Listo","sugerencias":[]}'], vistas), ejecutarSql, hoy: '2030-03-15',
      eleccion: { pendiente: { termino: 'deshierbe', dimension: 'tarea', vista: 'v_esco_jornales', columna: 'tipo_tarea', opciones: ['Guadaña', 'Plateo'] }, valor: 'Plateo' },
      guardarGlosario: guardar,
    });
    expect(guardar).toHaveBeenCalledWith(expect.objectContaining({ termino: 'deshierbe', valor: 'Plateo' }));
    expect(r.grafo.glosario_guardado).toBe(true);
    expect(r.grafo.resoluciones[0].certeza).toBe('glosario');
    expect(vistas[1].mensajes[0].content).toContain("\"deshierbe\" = tipo_tarea 'Plateo'");
  });
});
