import { useMemo, useState } from 'react';
import { BookOpen, ChevronRight, Lock } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import {
  construirDetalleCifra,
  type FilaUnidades,
  type NumeradorDetalle,
  type ReporteUnidades,
} from '@/utils/calculosUnidades';
import type { DatosCrudosReportes } from '@/types/reportesFinancieros';
import { VISTAS } from '@/types/reportesFinancieros';
import { etiquetaDatosAlCorte, formatearCifraUnidad } from './formatoUnidades';
import type { SeleccionCifra } from './DetalleCifraSheet';

interface Props {
  datos: DatosCrudosReportes;
  reporte: ReporteUnidades;
  onAbrir: (s: SeleccionCifra) => void;
  onGlosario: () => void;
}

const SUBTITULO: Record<ReporteUnidades['vista'], string> = {
  aguacate: 'Cada cifra subrayada abre sus transacciones. Solo gastos confirmados.',
  hato: 'Los litros salen del ingreso unido a la quincena. Cada cifra subrayada abre sus transacciones.',
  ganado:
    'La unidad es el kilo vendido (kilo pagado). El costo total se separa en compra del animal y engorde. Cada cifra subrayada abre sus transacciones.',
};

/**
 * Tabla de la vista Unidades para un negocio (RF-02). En escritorio es una
 * tabla con una columna por período; en móvil, una tarjeta por métrica con
 * un selector de período. La etiqueta «Datos al corte» va una sola vez.
 */
export function TablaUnidades({ datos, reporte, onAbrir, onGlosario }: Props) {
  const [periodoMovil, setPeriodoMovil] = useState(Math.max(0, reporte.periodos.length - 1));
  const nombreVista = VISTAS.find((v) => v.key === reporte.vista)?.label ?? reporte.vista;

  // Control de cierre por cifra (RF-08): una pasada por numerador y período.
  const bloqueos = useMemo(() => {
    const set = new Set<string>();
    const numeradores = new Set<NumeradorDetalle>();
    for (const s of reporte.secciones) for (const f of s.filas) if (f.detalle) numeradores.add(f.detalle);
    for (const num of numeradores) {
      reporte.periodos.forEach((_, i) => {
        const det = construirDetalleCifra(datos, reporte.periodos, { vista: reporte.vista, modo: reporte.modo }, num, i);
        if (!det.cuadra) set.add(`${num}|${i}`);
      });
    }
    return set;
  }, [datos, reporte]);

  const abrir = (fila: FilaUnidades, i: number) => {
    const v = fila.valores[i];
    if (!fila.detalle || v == null) return;
    onAbrir({
      vista: reporte.vista,
      modo: reporte.modo,
      periodos: reporte.periodos,
      indice: i,
      numerador: fila.detalle,
      etiqueta: fila.etiqueta,
      valorTexto: formatearCifraUnidad(fila.formato, v, fila.sufijo),
      estimacion: fila.estimacion,
    });
  };

  const celda = (fila: FilaUnidades, i: number, interactiva = true) => {
    const v = fila.valores[i];
    const texto = formatearCifraUnidad(fila.formato, v, fila.sufijo);
    const bloqueada = fila.detalle != null && bloqueos.has(`${fila.detalle}|${i}`);
    const abrible = fila.detalle != null && v != null;
    return (
      <div className={`flex flex-col items-end gap-0.5 ${bloqueada ? 'rounded-lg ring-2 ring-red-600 bg-red-50 px-1.5 py-0.5' : ''}`}>
        {abrible && interactiva ? (
          <button
            type="button"
            onClick={() => abrir(fila, i)}
            className={`inline-flex items-center gap-1 tabular-nums underline decoration-dotted underline-offset-4 hover:text-primary ${
              bloqueada ? 'text-red-900 font-semibold' : fila.resaltada ? 'font-semibold' : ''
            }`}
          >
            {bloqueada && <Lock className="w-3.5 h-3.5 text-red-600" />}
            {texto}
          </button>
        ) : (
          <span
            className={`inline-flex items-center gap-1 tabular-nums ${v == null ? 'text-gray-500' : ''} ${
              abrible ? 'underline decoration-dotted underline-offset-4' : ''
            } ${bloqueada ? 'text-red-900 font-semibold' : ''}`}
          >
            {bloqueada && <Lock className="w-3.5 h-3.5 text-red-600" />}
            {texto}
          </span>
        )}
        {bloqueada && (
          <span className="rounded-full border border-red-200 bg-red-50 px-1.5 text-[10px] font-semibold text-red-900">
            detalle ≠ agregado
          </span>
        )}
        {fila.estimacion && v != null && (
          <span className="rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-900">
            ≈ sobre estimación
          </span>
        )}
      </div>
    );
  };

  const encabezado = (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-4 border-b border-gray-200">
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold text-foreground">
            Unidades · {nombreVista} · {reporte.modo === 'cosecha' ? `por cosecha ${reporte.anio}` : reporte.anio}
          </h3>
          <span className="text-[11px] font-medium rounded-full bg-muted text-primary-dark border border-primary/25 px-2 py-0.5">
            {etiquetaDatosAlCorte(datos.leido_en)}
          </span>
        </div>
        <p className="text-sm text-gray-500 mt-0.5">{SUBTITULO[reporte.vista]}</p>
      </div>
      <Button variant="outline" onClick={onGlosario} className="flex items-center gap-2 self-start sm:self-auto">
        <BookOpen className="w-4 h-4" />
        Glosario
      </Button>
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      {encabezado}

      {/* Escritorio */}
      <div className="hidden md:block p-3">
        <Table className="w-full text-sm">
          <TableHeader className="bg-gray-50">
            <TableRow>
              <TableHead className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 text-left font-semibold px-3 py-2 w-[42%]">Indicador</TableHead>
              {reporte.periodos.map((p) => (
                <TableHead key={p.key} className="normal-case tracking-normal text-foreground text-xs sm:text-sm h-10 text-right font-semibold px-3 py-2" title={p.descripcion}>
                  {p.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {reporte.secciones.map((s, si) => (
              <SeccionFilas key={si} titulo={s.titulo} columnas={reporte.periodos.length}>
                {s.filas.map((f) => (
                  <TableRow key={f.id} className={`border-t border-gray-200 ${f.resaltada ? 'bg-[#EEF4E4]' : ''}`}>
                    <TableCell className={`whitespace-normal px-3 py-2 align-middle ${f.sangria ? 'pl-8' : ''}`}>
                      <span className={`text-foreground ${f.resaltada ? 'font-semibold' : 'font-medium'}`}>{f.etiqueta}</span>
                      {f.ayuda && <span className="block text-xs text-gray-500">{f.ayuda}</span>}
                    </TableCell>
                    {reporte.periodos.map((p, i) => (
                      <TableCell key={p.key} className="px-3 py-2 text-right align-middle">
                        {celda(f, i)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </SeccionFilas>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Móvil */}
      <div className="md:hidden p-3 space-y-3">
        <div className="flex rounded-xl bg-muted p-1 gap-1 overflow-x-auto">
          {reporte.periodos.map((p, i) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPeriodoMovil(i)}
              className={`flex-1 whitespace-nowrap rounded-lg px-2 h-9 text-sm font-medium ${
                i === periodoMovil ? 'bg-white shadow-sm' : ''
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {reporte.secciones.map((s, si) => (
          <div key={si} className="space-y-2">
            {s.titulo && <p className="text-xs font-bold uppercase tracking-wide text-brand-brown/70 pt-1">{s.titulo}</p>}
            {s.filas.map((f) => {
              const abrible = f.detalle != null && f.valores[periodoMovil] != null;
              return (
                <button
                  key={f.id}
                  type="button"
                  disabled={!abrible}
                  onClick={() => abrir(f, periodoMovil)}
                  className={`w-full text-left rounded-xl border bg-white p-3 flex items-center gap-3 ${
                    f.resaltada ? 'border-primary border-2' : 'border-gray-200'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground">{f.etiqueta}</p>
                    <div className="mt-1 flex">{celda(f, periodoMovil, false)}</div>
                    {f.ayuda && <p className="text-xs text-gray-500 mt-1">{f.ayuda}</p>}
                  </div>
                  {abrible && <ChevronRight className="w-5 h-5 text-gray-400 flex-shrink-0" />}
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div className="px-4 py-3 bg-gray-50 border-t border-gray-200">
        <p className="text-xs text-gray-500">
          Ingresos y gastos confirmados por su fecha de registro, no por fecha de pago. Los indicadores no se suman
          entre sí. Una cifra sin dato se muestra «—» o «No disponible», nunca 0.
        </p>
      </div>
    </div>
  );
}

function SeccionFilas({
  titulo,
  columnas,
  children,
}: {
  titulo: string | null;
  columnas: number;
  children: React.ReactNode;
}) {
  return (
    <>
      {titulo && (
        <TableRow className="bg-gray-50 border-t border-gray-200">
          <TableCell colSpan={columnas + 1} className="px-3 py-2 text-xs font-bold uppercase tracking-wide text-foreground">
            {titulo}
          </TableCell>
        </TableRow>
      )}
      {children}
    </>
  );
}
