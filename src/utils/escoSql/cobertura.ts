// Esco SQL — aviso automático de cobertura.
//
// Por qué: Esco respondía cifras incompletas sin avisar. En la evaluación del 2026-12-22 contó las
// compras y ventas de ganado de 2026 desde los movimientos de potrero, que empiezan en abril, y omitió
// 11 transacciones. Una regla más en el prompt no lo evita: el modelo no sabe desde cuándo hay datos.
// La herramienta sí lo puede saber, así que lo dice junto al resultado: el rango real de fechas de cada
// vista usada (leído en el momento, nunca escrito a mano) y los huecos conocidos de las columnas usadas.
//
// El aviso sale una vez por vista y por pregunta. Si la lectura falla, no hay aviso: nunca es un error.

import { CATALOGO_CONSULTA } from './consultaSegura.ts';

type Fila = Record<string, unknown>;

/** La columna de fecha de negocio cuando no se llama `fecha`. null = la vista no tiene serie de tiempo. */
const COLUMNA_FECHA: Readonly<Record<string, string | null>> = {
  v_esco_hato_produccion_quincenal: 'fecha_inicio',
  v_esco_hato_tratamientos: 'fecha_inicio',
  v_esco_monitoreo: 'fecha_ultima',
  v_esco_aplicaciones: 'fecha_inicio_ejecucion',
  v_esco_clima_hoy: null,
};

/** Huecos que el rango de fechas no muestra. `si` exige que la consulta use alguna de esas columnas. */
const HUECOS: readonly { vista: string; si?: RegExp; aviso: string }[] = [
  {
    vista: 'v_esco_ganado_movimientos',
    si: /\bcompra\b|\bventa\b|es_cambio_real/i,
    aviso: 'faltan compras y ventas que Finanzas sí tiene; para contarlas usa v_esco_ganado_transacciones',
  },
  {
    vista: 'v_esco_jornales',
    si: /registrado_por/i,
    aviso: 'más de la mitad de los registros no guardó quién los capturó: registrado_por NULL no es una persona',
  },
  {
    vista: 'v_esco_gastos',
    si: /registrado_por/i,
    aviso: 'quién registró el gasto se guarda desde abril de 2026; antes está casi siempre vacío',
  },
];

function vistasUsadas(sql: string): string[] {
  const sinTextos = sql.replace(/'(?:[^']|'')*'/g, "''").toLowerCase();
  const usadas = new Set(sinTextos.match(/\bv_esco_\w+/g) ?? []);
  return CATALOGO_CONSULTA.views.map((v) => v.name).filter((n) => usadas.has(n));
}

export function columnaFecha(vista: string): string | null {
  if (vista in COLUMNA_FECHA) return COLUMNA_FECHA[vista];
  const definicion = CATALOGO_CONSULTA.views.find((v) => v.name === vista);
  return definicion?.columns.some((c) => c.name === 'fecha') ? 'fecha' : null;
}

/** `yaAvisadas` se comparte en el turno: cada aviso se paga una sola vez. */
export async function textoCobertura(
  sql: string,
  yaAvisadas: Set<string>,
  leer: (sql: string) => Promise<Fila[]>,
): Promise<string> {
  const avisos = await Promise.all(
    vistasUsadas(sql).map(async (vista) => {
      const partes: string[] = [];
      const fecha = columnaFecha(vista);
      if (fecha && !yaAvisadas.has(vista)) {
        yaAvisadas.add(vista);
        try {
          const [fila] = await leer(`SELECT MIN(${fecha}) AS desde, MAX(${fecha}) AS hasta FROM ${vista}`);
          if (fila?.desde && fila.hasta) partes.push(`hay datos del ${String(fila.desde).slice(0, 10)} al ${String(fila.hasta).slice(0, 10)}`);
        } catch (e) {
          if (e instanceof DOMException && e.name === 'AbortError') throw e;
        }
      }
      for (const [i, h] of HUECOS.entries()) {
        const clave = `hueco_${i}`;
        if (h.vista !== vista || yaAvisadas.has(clave) || (h.si && !h.si.test(sql))) continue;
        yaAvisadas.add(clave);
        partes.push(h.aviso);
      }
      return partes.length ? `${vista}: ${partes.join('; ')}` : '';
    }),
  );
  const conTexto = avisos.filter(Boolean);
  return conTexto.length ? `\nCobertura — ${conTexto.join(' | ')}.` : '';
}
