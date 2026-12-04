// Glosario de unidades (§6 del PRD «Costo de producción por unidad»).
//
// Regla: un nombre por número dentro de cada negocio, y cada negocio conserva
// su vocabulario (decisión del dueño, 1-dic-2026). Si un número nuevo no cabe
// aquí, primero se agrega con su fórmula y después se dibuja en pantalla.
// `glosarioUnidades.test.ts` exige que toda etiqueta de la vista Unidades
// tenga su entrada.

export type OrigenTermino = 'prd' | 'decidido' | 'recomendado';

export interface TerminoGlosario {
  nombre: string;
  definicion: string;
  donde: string;
  origen: OrigenTermino;
}

export interface GrupoGlosario {
  titulo: string;
  terminos: TerminoGlosario[];
}

export const GLOSARIO_UNIDADES: GrupoGlosario[] = [
  {
    titulo: 'Aguacate Hass',
    terminos: [
      { nombre: 'Kilos vendidos', definicion: 'Kilos de las ventas de aguacate del periodo (por fecha o por etiqueta de cosecha).', donde: 'Finanzas, P&G y Unidades', origen: 'recomendado' },
      { nombre: 'Precio promedio por kilo', definicion: 'Ingresos de aguacate divididos por kilos vendidos.', donde: 'Finanzas y Producción, con la misma base de kilos vendidos', origen: 'prd' },
      { nombre: 'Costo directo por kilo vendido', definicion: 'Costos directos confirmados de Aguacate Hass divididos por los kilos vendidos.', donde: 'Unidades', origen: 'recomendado' },
      { nombre: 'Costo por kilo vendido', definicion: 'Costos y gastos atribuidos al negocio Aguacate Hass en el periodo, divididos por los kilos vendidos en ese periodo.', donde: 'Finanzas, P&G y Unidades', origen: 'prd' },
      { nombre: 'Margen por kilo vendido', definicion: 'Precio promedio por kilo menos costo por kilo vendido.', donde: 'Unidades', origen: 'recomendado' },
      { nombre: 'Costo por kilo cosechado (por lote)', definicion: 'Costo agronómico por lote: mano de obra más insumos más gastos generales repartidos por árbol-día, dividido por los kilos cosechados del lote. No es el costo por kilo vendido.', donde: 'Producción, pestaña Rentabilidad', origen: 'prd' },
      { nombre: 'Costo por kilo cosechado (nivel finca)', definicion: 'El costo por kilo cosechado sin desglose por lote, para 2023–2025, cuando no hay costo por lote.', donde: 'Producción, pestaña Rentabilidad', origen: 'recomendado' },
    ],
  },
  {
    titulo: 'Ganado',
    terminos: [
      { nombre: 'Kilo pagado', definicion: 'Peso neto que se paga en una venta de ganado: peso total menos destare por cabeza multiplicado por el número de cabezas. El destare no tiene valor por defecto. En Ganado, «Kilos vendidos» son kilos pagados.', donde: 'Formulario y motor de venta de ganado', origen: 'prd' },
      { nombre: 'Kilos vendidos', definicion: 'Suma de los kilos pagados de las ventas de ganado del periodo.', donde: 'Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Precio promedio por kilo vendido', definicion: 'Ingresos de ventas de ganado divididos por los kilos vendidos.', donde: 'P&G y Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Costo de compra del animal', definicion: 'Lo que costaron los animales vendidos, por PEPS por finca: cada venta toma los lotes más viejos de su finca, a su precio de compra real. Incluye las muertes y los faltantes de conteo, y descuenta los sobrantes. Antes se llamaba «Costo de venta de ganado».', donde: 'P&G y Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Costo de compra del animal por kilo', definicion: 'Costo de compra del animal dividido por los kilos vendidos.', donde: 'Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Costo de engorde por kilo', definicion: 'Costos directos e indirectos del negocio Ganado distintos de la compra del animal, divididos por los kilos vendidos.', donde: 'Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Costo de producción por kilo', definicion: 'Costo de compra del animal por kilo más costo de engorde por kilo.', donde: 'Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Margen por kilo vendido', definicion: 'Precio promedio por kilo vendido menos costo de producción por kilo.', donde: 'Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Cabezas vendidas', definicion: 'Cabezas de las ventas de ganado del periodo.', donde: 'P&G y Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Ingreso por cabeza vendida', definicion: 'Ingresos de ventas de ganado divididos por las cabezas vendidas.', donde: 'Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Costo de compra del animal por cabeza', definicion: 'Costo de compra del animal dividido por las cabezas vendidas.', donde: 'Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Costo de engorde por cabeza', definicion: 'Costo de engorde dividido por las cabezas vendidas.', donde: 'Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Costo total por cabeza vendida', definicion: 'Costo de compra del animal más costo de engorde, por cabeza vendida.', donde: 'Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Margen por cabeza vendida', definicion: 'Ingreso por cabeza vendida menos costo total por cabeza vendida.', donde: 'P&G y Unidades de Ganado', origen: 'decidido' },
      { nombre: 'Cabezas en inventario al cierre', definicion: 'Cabezas que el motor de costo tiene en inventario el último día del periodo.', donde: 'Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Inventario de semovientes al cierre', definicion: 'Valor del inventario de ganado a la fecha de corte. Es una foto a una fecha, no un promedio del periodo.', donde: 'P&G y Unidades de Ganado', origen: 'recomendado' },
      { nombre: 'Costo promedio por cabeza en inventario', definicion: 'Valor del inventario de semovientes a la fecha de corte dividido por las cabezas en inventario a esa fecha.', donde: 'Unidades de Ganado', origen: 'prd' },
    ],
  },
  {
    titulo: 'Hato Lechero',
    terminos: [
      { nombre: 'Litros vendidos', definicion: 'Litros del ingreso de leche unido a la quincena. Las ventas de animales no cuentan.', donde: 'Finanzas, P&G y Unidades', origen: 'recomendado' },
      { nombre: 'Precio promedio por litro', definicion: 'Ingresos del Hato Lechero divididos por los litros vendidos.', donde: 'Finanzas, P&G y Unidades', origen: 'recomendado' },
      { nombre: 'Costo directo por litro', definicion: 'Costos directos confirmados del Hato Lechero divididos por los litros vendidos.', donde: 'Unidades', origen: 'recomendado' },
      { nombre: 'Costo por litro', definicion: 'Costos y gastos del Hato Lechero divididos por los litros vendidos en el periodo.', donde: 'Finanzas, P&G y Unidades', origen: 'prd' },
      { nombre: 'Margen por litro', definicion: 'Precio promedio por litro menos costo por litro.', donde: 'Unidades', origen: 'recomendado' },
    ],
  },
  {
    titulo: 'Todos los negocios',
    terminos: [
      { nombre: 'Margen % sobre ingresos', definicion: 'Margen por unidad dividido por el ingreso por unidad. Es igual a la utilidad operativa entre los ingresos del negocio. Sin ingresos es «No disponible», nunca 0%.', donde: 'Unidades', origen: 'recomendado' },
      { nombre: 'Flujo acumulado del periodo', definicion: 'Suma acumulada del flujo neto mensual del año. No es saldo de caja y no debe llamarse así.', donde: 'Finanzas, última fila del flujo de caja', origen: 'prd' },
      { nombre: 'Datos al corte', definicion: 'Fecha hasta la que la tabla leyó los datos, en la forma «Datos al corte: {fecha}». Va una vez por tabla. Los ingresos y gastos confirmados cuentan por su fecha de registro, no por fecha de pago.', donde: 'Toda la vista Unidades y el detalle por cifra', origen: 'decidido' },
    ],
  },
];

/** Todos los nombres del glosario, sin repetir. */
export function nombresGlosario(): Set<string> {
  return new Set(GLOSARIO_UNIDADES.flatMap((g) => g.terminos.map((t) => t.nombre)));
}
