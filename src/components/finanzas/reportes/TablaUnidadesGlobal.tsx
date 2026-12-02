import { useMemo, useState } from 'react';
import { BookOpen, ChevronRight } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import {
  construirUnidadesGlobal,
  type FilaUnidadesGlobal,
  type NumeradorDetalle,
} from '@/utils/calculosUnidades';
import type { DatosCrudosReportes, PeriodoDef } from '@/types/reportesFinancieros';
import { etiquetaDatosAlCorte, formatearCifraUnidad, formatearDinero } from './formatoUnidades';
import type { SeleccionCifra } from './DetalleCifraSheet';

interface Props {
  datos: DatosCrudosReportes;
  periodos: PeriodoDef[];
  onAbrir: (s: SeleccionCifra) => void;
  onGlosario: () => void;
}

type Columna = {
  titulo: string;
  numerador: (f: FilaUnidadesGlobal) => NumeradorDetalle;
  texto: (f: FilaUnidadesGlobal) => string;
  valor: (f: FilaUnidadesGlobal) => number | null;
};

const COLUMNAS: Columna[] = [
  {
    titulo: 'Unidades vendidas',
    numerador: (f) => (f.vista === 'ganado' ? 'kilos_ganado' : 'cantidad'),
    valor: (f) => f.unidadesVendidas,
    texto: (f) => formatearCifraUnidad('cantidad', f.unidadesVendidas, f.sufijo),
  },
  { titulo: 'Ingresos', numerador: () => 'ingresos', valor: (f) => f.ingresos, texto: (f) => (f.ingresos ? formatearDinero(f.ingresos) : '—') },
  {
    titulo: 'Costo total por unidad',
    numerador: () => 'costos_totales',
    valor: (f) => f.costoTotalUnidad,
    texto: (f) => formatearCifraUnidad('moneda', f.costoTotalUnidad),
  },
  {
    titulo: 'Margen por unidad',
    numerador: () => 'utilidad',
    valor: (f) => f.margenUnidad,
    texto: (f) => formatearCifraUnidad('moneda', f.margenUnidad),
  },
  { titulo: 'Margen %', numerador: () => 'utilidad', valor: (f) => f.margenPct, texto: (f) => formatearCifraUnidad('porcentaje', f.margenPct) },
  { titulo: 'Utilidad operativa', numerador: () => 'utilidad', valor: (f) => f.utilidad, texto: (f) => formatearDinero(f.utilidad) },
];

/**
 * Vista Global de Unidades (RF-02, RF-05): una fila por negocio con su
 * unidad, para el período elegido. Caballos y Agrícola no tienen unidad
 * definida en este alcance; Oficina Central solo existe aquí, sin prorrateo.
 */
export function TablaUnidadesGlobal({ datos, periodos, onAbrir, onGlosario }: Props) {
  const [indice, setIndice] = useState(Math.max(0, periodos.length - 1));
  const reporte = useMemo(() => construirUnidadesGlobal(datos, periodos[indice]), [datos, periodos, indice]);

  const abrir = (f: FilaUnidadesGlobal, c: Columna) => {
    if (!f.vista || c.valor(f) == null) return;
    onAbrir({
      vista: f.vista,
      modo: 'trimestres',
      periodos,
      indice,
      numerador: c.numerador(f),
      etiqueta: `${c.titulo} · ${f.negocio}`,
      valorTexto: c.texto(f),
      estimacion: f.estimacion,
    });
  };

  const selector = (
    <div className="flex rounded-xl bg-muted p-1 gap-1 overflow-x-auto">
      {periodos.map((p, i) => (
        <button
          key={p.key}
          type="button"
          onClick={() => setIndice(i)}
          className={`whitespace-nowrap rounded-lg px-3 h-8 text-sm font-medium ${i === indice ? 'bg-white shadow-sm' : ''}`}
        >
          {p.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="flex flex-col lg:flex-row lg:items-center gap-3 p-4 border-b border-gray-200">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-foreground">Unidades · Global · {datos.anio}</h3>
            <span className="text-[11px] font-medium rounded-full bg-muted text-primary-dark border border-primary/25 px-2 py-0.5">
              {etiquetaDatosAlCorte(datos.leido_en)}
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            Cada negocio con su unidad. Sin prorrateo: cada negocio carga solo sus gastos.
          </p>
        </div>
        {selector}
        <Button variant="outline" onClick={onGlosario} className="flex items-center gap-2 self-start lg:self-auto">
          <BookOpen className="w-4 h-4" />
          Glosario
        </Button>
      </div>

      {/* Escritorio */}
      <div className="hidden md:block p-3">
        <Table className="w-full text-sm">
          <TableHeader className="bg-gray-50">
            <TableRow>
              <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 text-left font-semibold px-3 py-2">Negocio · unidad</TableHead>
              {COLUMNAS.map((c) => (
                <TableHead key={c.titulo} className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 text-right font-semibold px-3 py-2">
                  {c.titulo}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {reporte.filas.map((f) => (
              <TableRow key={f.negocioId ?? f.negocio} className={`border-t border-gray-200 ${f.soloGlobal ? 'bg-gray-50' : ''}`}>
                <TableCell className="whitespace-normal px-3 py-2">
                  <span className="font-medium text-foreground">{f.negocio}</span>
                  {f.soloGlobal && (
                    <span className="ml-2 text-[10px] font-semibold uppercase rounded bg-muted px-1.5 py-0.5">Solo en Global</span>
                  )}
                  <span className={`block text-xs ${f.unidad ? 'text-gray-500' : 'text-amber-900 italic'}`}>
                    {f.unidad ?? (f.soloGlobal ? 'Gasto compartido. Sin prorrateo entre negocios.' : 'Sin unidad definida en este alcance')}
                  </span>
                </TableCell>
                {COLUMNAS.map((c) => {
                  const v = c.valor(f);
                  const abrible = f.vista != null && v != null;
                  const texto = c.texto(f);
                  const negativo = v != null && v < 0 && c.titulo !== 'Unidades vendidas';
                  return (
                    <TableCell key={c.titulo} className="px-3 py-2 text-right tabular-nums">
                      {abrible ? (
                        <button
                          type="button"
                          onClick={() => abrir(f, c)}
                          className={`underline decoration-dotted underline-offset-4 hover:text-primary ${negativo ? 'text-red-600' : ''}`}
                        >
                          {texto}
                        </button>
                      ) : (
                        <span className={negativo ? 'text-red-600' : v == null ? 'text-gray-500' : ''}>{texto}</span>
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            <TableRow className="border-t-2 border-primary bg-[#EEF4E4] font-semibold">
              <TableCell className="whitespace-normal px-3 py-2">Total Global</TableCell>
              <TableCell className="px-3 py-2 text-right">—</TableCell>
              <TableCell className="px-3 py-2 text-right tabular-nums">{formatearDinero(reporte.total.ingresos)}</TableCell>
              <TableCell className="px-3 py-2 text-right">—</TableCell>
              <TableCell className="px-3 py-2 text-right">—</TableCell>
              <TableCell className="px-3 py-2 text-right tabular-nums">{formatearCifraUnidad('porcentaje', reporte.total.margenPct)}</TableCell>
              <TableCell className={`px-3 py-2 text-right tabular-nums ${reporte.total.utilidad < 0 ? 'text-red-600' : ''}`}>
                {formatearDinero(reporte.total.utilidad)}
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>

      {/* Móvil */}
      <div className="md:hidden p-3 space-y-2">
        {reporte.filas.map((f) => (
          <button
            key={f.negocioId ?? f.negocio}
            type="button"
            disabled={!f.vista}
            onClick={() => abrir(f, COLUMNAS[3])}
            className="w-full text-left rounded-xl border border-gray-200 bg-white p-3 flex items-center gap-3"
          >
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">{f.negocio}</p>
              <p className={`text-xs ${f.unidad ? 'text-gray-500' : 'text-amber-900 italic'}`}>
                {f.unidad ?? (f.soloGlobal ? 'Solo en Global, sin prorrateo' : 'Sin unidad definida en este alcance')}
              </p>
              <p className="text-sm mt-1 tabular-nums">
                Margen por unidad: <span className="font-semibold">{formatearCifraUnidad('moneda', f.margenUnidad)}</span> ·
                Utilidad: <span className={`font-semibold ${f.utilidad < 0 ? 'text-red-600' : ''}`}>{formatearDinero(f.utilidad)}</span>
              </p>
            </div>
            {f.vista && <ChevronRight className="w-5 h-5 text-gray-400" />}
          </button>
        ))}
      </div>

      <div className="px-4 py-3 bg-gray-50 border-t border-gray-200">
        <p className="text-xs text-gray-500">
          Las unidades no se suman entre negocios: un kilo de aguacate, un kilo de ganado y un litro de leche no son
          comparables. Sin ingresos, el margen % es «No disponible», nunca 0%.
        </p>
      </div>
    </div>
  );
}
