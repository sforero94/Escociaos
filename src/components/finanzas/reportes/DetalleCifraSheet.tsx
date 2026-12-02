import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Search } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Input } from '@/components/ui/input';
import { formatCurrency, formatNumber } from '@/utils/format';
import { formatearFecha } from '@/utils/fechas';
import {
  construirDetalleCifra,
  type FilaDetalle,
  type NumeradorDetalle,
  type OrigenDetalle,
} from '@/utils/calculosUnidades';
import type { DatosCrudosReportes, ModoReporte, PeriodoDef, VistaReporte } from '@/types/reportesFinancieros';
import { VISTAS } from '@/types/reportesFinancieros';
import { etiquetaDatosAlCorte, formatearDinero } from './formatoUnidades';

export interface SeleccionCifra {
  vista: Exclude<VistaReporte, 'global'>;
  modo: ModoReporte;
  periodos: PeriodoDef[];
  indice: number;
  numerador: NumeradorDetalle;
  etiqueta: string;
  valorTexto: string;
  estimacion: boolean;
}

interface Props {
  datos: DatosCrudosReportes;
  seleccion: SeleccionCifra | null;
  onCerrar: () => void;
}

const ORIGEN: Record<OrigenDetalle, string> = {
  ingreso: 'Ingreso',
  venta_ganado: 'Transacción de ganado',
  gasto: 'Gasto',
  calculo: 'Cálculo',
};

const NUMERADOR: Record<NumeradorDetalle, string> = {
  ingresos: 'Ingresos del periodo',
  costos_directos: 'Costos directos del periodo',
  costos_totales: 'Costos directos e indirectos del periodo',
  utilidad: 'Utilidad operativa del periodo (ingresos − costos)',
  compra_animal: 'Costo de compra de los animales vendidos',
  engorde: 'Costo de engorde (directos e indirectos de Ganado sin la compra)',
  cantidad: 'Unidades vendidas',
  kilos_ganado: 'Kilos vendidos (kilos pagados)',
  cabezas_ganado: 'Cabezas vendidas',
};

const PASO = 200;

/** Valor exacto al peso (decisión 8 del 1-dic-2026: el control compara al peso). */
function exacto(v: number, cantidad: boolean): string {
  if (cantidad) return formatNumber(Math.round(v * 100) / 100, Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2);
  const r = Math.round(v);
  return r < 0 ? `-${formatCurrency(-r)}` : formatCurrency(r);
}

function valorFila(f: FilaDetalle, cantidad: boolean): string {
  if (cantidad) return f.cantidad == null ? '—' : formatNumber(Math.round(f.cantidad * 100) / 100);
  const r = Math.round(f.valor);
  return r < 0 ? `-${formatCurrency(-r)}` : `+${formatCurrency(r)}`;
}

/**
 * Detalle por cifra (RF-06, RF-07, RF-08). Lista las transacciones que
 * componen la cifra y compara su suma contra el agregado del P&G. Si no
 * cuadran, la cifra queda marcada con el monto y el motivo.
 */
export function DetalleCifraSheet({ datos, seleccion, onCerrar }: Props) {
  const [grupo, setGrupo] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [limite, setLimite] = useState(PASO);

  const detalle = useMemo(() => {
    if (!seleccion) return null;
    return construirDetalleCifra(
      datos,
      seleccion.periodos,
      { vista: seleccion.vista, modo: seleccion.modo },
      seleccion.numerador,
      seleccion.indice
    );
  }, [datos, seleccion]);

  const grupos = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of detalle?.filas ?? []) m.set(f.grupo, (m.get(f.grupo) ?? 0) + 1);
    return [...m.entries()];
  }, [detalle]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return (detalle?.filas ?? []).filter(
      (f) =>
        (!grupo || f.grupo === grupo) &&
        (!q || `${f.concepto} ${f.categoria} ${f.contraparte}`.toLowerCase().includes(q))
    );
  }, [detalle, grupo, busqueda]);

  const cerrar = () => {
    setGrupo(null);
    setBusqueda('');
    setLimite(PASO);
    onCerrar();
  };

  if (!seleccion || !detalle) {
    return (
      <Sheet open={false} onOpenChange={() => cerrar()}>
        <SheetContent side="right" />
      </Sheet>
    );
  }

  const periodo = seleccion.periodos[seleccion.indice];
  const nombreVista = VISTAS.find((v) => v.key === seleccion.vista)?.label ?? seleccion.vista;
  const esCantidad = detalle.modoSuma === 'cantidad';
  const ok = detalle.cuadra;
  const tocaCompra = ['compra_animal', 'costos_totales', 'costos_directos', 'utilidad'].includes(seleccion.numerador);

  return (
    <Sheet open onOpenChange={(v) => !v && cerrar()}>
      <SheetContent side="right" className="w-full sm:max-w-3xl p-0 gap-0">
        <SheetHeader className="border-b border-gray-200 pr-12">
          <SheetTitle className="flex flex-wrap items-center gap-2 text-lg">
            {seleccion.etiqueta}
            <span className="text-[11px] font-medium rounded-full bg-muted text-primary-dark border border-primary/25 px-2 py-0.5">
              {etiquetaDatosAlCorte(datos.leido_en)}
            </span>
          </SheetTitle>
          <SheetDescription>
            {nombreVista} · {periodo.label}
            {seleccion.modo === 'trimestres' ? ` ${datos.anio}` : ''} · {periodo.descripcion}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <div className="rounded-xl bg-muted px-4 py-3 text-sm">
            <p className="font-medium text-foreground">
              Cifra abierta: <span className="font-semibold">{seleccion.valorTexto}</span>
            </p>
            <p className="text-brand-brown/70 mt-0.5">
              La compone: {NUMERADOR[seleccion.numerador]}
              {esCantidad ? '' : ` = ${formatearDinero(detalle.agregado)}`}
            </p>
          </div>

          {seleccion.estimacion && tocaCompra && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-600 flex-shrink-0" />
              El costo de compra del animal está costeado sobre estimación: hay cabezas vendidas sin compra ni
              inventario inicial que las respalden (RF-15).
            </div>
          )}

          {!ok && (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
              <Lock className="w-4 h-4 mt-0.5 text-red-600 flex-shrink-0" />
              <div>{detalle.motivos.join(' ')}</div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setGrupo(null)}
              className={`text-xs font-medium rounded-full px-3 py-1 border ${
                grupo === null ? 'bg-primary text-white border-primary' : 'bg-white border-input'
              }`}
            >
              Todas · {detalle.filas.length}
            </button>
            {grupos.map(([g, c]) => (
              <button
                key={g}
                type="button"
                onClick={() => setGrupo(g)}
                className={`text-xs font-medium rounded-full px-3 py-1 border ${
                  grupo === g ? 'bg-primary text-white border-primary' : 'bg-white border-input'
                }`}
              >
                {g} · {c}
              </button>
            ))}
            <div className="relative ml-auto w-full sm:w-56">
              <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <Input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar concepto…"
                className="pl-8 h-9"
              />
            </div>
          </div>

          {/* Escritorio: tabla */}
          <div className="hidden md:block">
            <Table className="w-full text-xs">
              <TableHeader className="bg-gray-50 text-left">
                <TableRow>
                  <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 px-2 py-2 font-semibold w-24">Fecha</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 px-2 py-2 font-semibold">{seleccion.vista === 'ganado' ? 'Origen' : 'Negocio'}</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 px-2 py-2 font-semibold">Categoría</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 px-2 py-2 font-semibold">Concepto</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 px-2 py-2 font-semibold">Contraparte</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 px-2 py-2 font-semibold text-right">{esCantidad ? 'Cantidad' : 'Valor'}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.slice(0, limite).map((f) => (
                  <TableRow
                    key={`${f.grupo}-${f.id}`}
                    className={`border-t border-gray-100 ${f.fueraDeAlcance ? 'bg-red-50 outline outline-2 outline-red-600' : ''}`}
                  >
                    <TableCell className="whitespace-normal px-2 py-1.5 whitespace-nowrap">{formatearFecha(f.fecha)}</TableCell>
                    <TableCell className="whitespace-normal px-2 py-1.5">
                      {seleccion.vista === 'ganado' ? (
                        <span className="rounded-full bg-muted text-primary-dark px-2 py-0.5 text-[10px] font-medium whitespace-nowrap">
                          {ORIGEN[f.origen]}
                        </span>
                      ) : (
                        <span className={f.fueraDeAlcance ? 'text-red-600 font-medium' : ''}>
                          {f.negocio}
                          {f.fueraDeAlcance ? ' · otro negocio' : ''}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal px-2 py-1.5">
                      {f.categoria}
                      {f.tipoCosto && (
                        <span className="block text-[10px] text-gray-500">
                          {f.tipoCosto === 'directo' ? 'Directo' : 'Indirecto'}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-normal px-2 py-1.5">{f.concepto}</TableCell>
                    <TableCell className="whitespace-normal px-2 py-1.5">{f.contraparte}</TableCell>
                    <TableCell
                      className={`px-2 py-1.5 text-right tabular-nums whitespace-nowrap font-medium ${
                        !esCantidad && f.valor < 0 ? 'text-red-600' : ''
                      }`}
                    >
                      {valorFila(f, esCantidad)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Móvil: filas de dos líneas */}
          <ul className="md:hidden divide-y divide-gray-200">
            {visibles.slice(0, limite).map((f) => (
              <li key={`${f.grupo}-${f.id}`} className={`py-2.5 ${f.fueraDeAlcance ? 'bg-red-50' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-sm font-medium text-foreground">{f.concepto}</span>
                  <span className={`text-sm font-semibold tabular-nums ${!esCantidad && f.valor < 0 ? 'text-red-600' : ''}`}>
                    {valorFila(f, esCantidad)}
                  </span>
                </div>
                <p className="text-xs text-gray-500">
                  {formatearFecha(f.fecha)} · {f.categoria} · {f.contraparte}
                </p>
                <p className={`text-[11px] ${f.fueraDeAlcance ? 'text-red-600' : 'text-primary-dark'}`}>
                  {seleccion.vista === 'ganado' ? ORIGEN[f.origen] : f.negocio}
                  {f.fueraDeAlcance ? ' · otro negocio' : ''}
                </p>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between text-xs text-gray-500">
            <span>
              Mostrando {Math.min(limite, visibles.length)} de {visibles.length}{' '}
              {visibles.length === 1 ? 'transacción' : 'transacciones'}
            </span>
            {visibles.length > limite && (
              <button type="button" className="text-primary font-medium underline" onClick={() => setLimite((l) => l + PASO)}>
                Ver más
              </button>
            )}
          </div>

          {detalle.comprasGanado.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs space-y-1">
              <p className="text-sm font-semibold">
                Compras de ganado · línea propia{' '}
                <span className="ml-1 rounded-full border border-gray-200 px-2 py-0.5 text-[10px] font-medium text-gray-500">
                  No entra a esta suma
                </span>
              </p>
              {detalle.comprasGanado.map((c) => (
                <p key={c.id}>
                  {formatearFecha(c.fecha)} · {c.concepto} · {c.contraparte} · {formatCurrency(Math.round(-c.valor))}
                </p>
              ))}
              <p className="text-gray-500">
                Comprar ganado no es gasto: es inventario. Alimenta el costo promedio por cabeza y sale de caja en el
                Flujo de Caja.
              </p>
            </div>
          )}
        </div>

        <div
          className={`border-t-2 px-4 py-3 ${ok ? 'border-primary bg-[#EEF4E4]' : 'border-red-600 bg-red-50'}`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[9rem]">
              <p className="text-xs text-gray-500">Suma del detalle</p>
              <p className={`text-lg font-bold tabular-nums ${ok ? '' : 'text-red-900'}`}>
                {exacto(detalle.suma, esCantidad)}
              </p>
              {!esCantidad && <p className="text-[11px] text-gray-500">{formatearDinero(detalle.suma)}</p>}
            </div>
            <span className={`text-2xl font-bold ${ok ? 'text-primary' : 'text-red-600'}`}>{ok ? '=' : '≠'}</span>
            <div className="flex-1 min-w-[9rem]">
              <p className="text-xs text-gray-500">Cifra del agregado</p>
              <p className={`text-lg font-bold tabular-nums ${ok ? '' : 'text-red-900'}`}>
                {exacto(detalle.agregado, esCantidad)}
              </p>
              {!esCantidad && <p className="text-[11px] text-gray-500">{formatearDinero(detalle.agregado)} · P&amp;G</p>}
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold text-white ${
                ok ? 'bg-primary' : 'bg-red-600'
              }`}
            >
              {ok ? <CheckCircle2 className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              {ok ? 'Cuadra' : 'No cuadra'}
            </span>
          </div>
          {!ok && (
            <p className="mt-2 text-xs text-red-900">
              Diferencia: {exacto(detalle.diferencia, esCantidad)}. La cifra queda marcada en Unidades hasta corregir
              el dato.
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
