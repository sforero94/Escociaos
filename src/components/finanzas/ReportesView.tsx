import { useMemo, useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Button } from '../ui/button';
import { Calculator, FileSpreadsheet, FileText, Loader2, TrendingUp, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { RoleGuard } from '../auth/RoleGuard';
import { ReportesControls } from './reportes/ReportesControls';
import { TablaPyG } from './reportes/TablaPyG';
import { TablaFlujoCaja } from './reportes/TablaFlujoCaja';
import { AdvertenciasReporte } from './reportes/AdvertenciasReporte';
import { TablaUnidades } from './reportes/TablaUnidades';
import { TablaUnidadesGlobal } from './reportes/TablaUnidadesGlobal';
import { InventarioAlCorteCard } from './reportes/InventarioAlCorteCard';
import { DetalleCifraSheet, type SeleccionCifra } from './reportes/DetalleCifraSheet';
import { GlosarioUnidadesSheet } from './reportes/GlosarioUnidadesSheet';
import { construirUnidades } from '../../utils/calculosUnidades';
import { obtenerFechaHoy } from '../../utils/fechas';
import { useReportesFinancierosData } from './hooks/useReportesFinancierosData';
import { construirPeriodos } from '../../utils/periodosReporte';
import { construirPyG } from '../../utils/calculosPyG';
import { construirFlujoCaja } from '../../utils/calculosFlujoCaja';
import type { ModoReporte, VistaReporte } from '../../types/reportesFinancieros';
import { mensajeErrorCargaDiferida } from '@/utils/errorCargaDiferida';

/** Los datos financieros arrancan en 2023. */
const PRIMER_ANIO = 2023;

function aniosDisponibles(): number[] {
  const actual = new Date().getFullYear();
  const anios: number[] = [];
  for (let a = actual; a >= PRIMER_ANIO; a -= 1) anios.push(a);
  return anios;
}

/**
 * Reportes Financieros: P&G por períodos acumulados y Flujo de Caja mensual.
 *
 * Gerencia-only por RoleGuard explícito. Las políticas RLS de `fin_gastos`,
 * `fin_ingresos` y `fin_transacciones_ganado` son Gerencia-only
 * (`es_usuario_gerencia()`), así que sin este guard un Administrador con el
 * módulo `finanzas` concedido vería un P&G lleno de ceros — indistinguible de
 * "no hay datos" — en vez de un mensaje que explique qué pasa.
 */
export function ReportesView() {
  return (
    <RoleGuard allowedRoles={['Gerencia']}>
      <ReportesContenido />
    </RoleGuard>
  );
}

function ReportesContenido() {
  const anios = useMemo(aniosDisponibles, []);
  const [anio, setAnio] = useState(anios[0]);
  const [vista, setVista] = useState<VistaReporte>('global');
  const [modo, setModo] = useState<ModoReporte>('trimestres');
  const [tab, setTab] = useState('pyg');
  const [exportando, setExportando] = useState(false);
  const [seleccion, setSeleccion] = useState<SeleccionCifra | null>(null);
  const [glosarioAbierto, setGlosarioAbierto] = useState(false);

  // El modo cosecha solo tiene sentido en aguacate: es su ciclo productivo.
  const permiteModoCosecha = vista === 'aguacate';
  const modoEfectivo: ModoReporte = permiteModoCosecha ? modo : 'trimestres';

  // ESCO-160: la Principal del año siguiente ya se vende en el segundo
  // semestre (en 2026 arrancó en septiembre), así que el P&G por cosecha
  // ofrece también el año que viene. Fuera de ese modo el año queda acotado
  // al actual: un trimestre o un flujo de caja del año que viene es vacío.
  const anioActual = anios[0];
  const permiteAnioSiguiente = modoEfectivo === 'cosecha' && (tab === 'pyg' || tab === 'unidades');
  const aniosVisibles = useMemo(
    () => (permiteAnioSiguiente ? [anioActual + 1, ...anios] : anios),
    [permiteAnioSiguiente, anioActual, anios],
  );
  const anioEfectivo = !permiteAnioSiguiente && anio > anioActual ? anioActual : anio;

  const { datos, loading, error, recargar } = useReportesFinancierosData(anioEfectivo);

  const pyg = useMemo(() => {
    if (!datos) return null;
    return construirPyG(datos, construirPeriodos(anioEfectivo, modoEfectivo), {
      vista,
      modo: modoEfectivo,
    });
  }, [datos, anioEfectivo, vista, modoEfectivo]);

  // La vista Unidades consume la salida del P&G: nunca recalcula los totales.
  const unidades = useMemo(() => {
    if (!datos || !pyg || vista === 'global') return null;
    return construirUnidades(datos, pyg.periodos, { vista, modo: modoEfectivo }, pyg);
  }, [datos, pyg, vista, modoEfectivo]);

  // Fecha de corte por defecto del inventario: fin de la última columna, sin pasar de hoy.
  const corteInventario = useMemo(() => {
    const hoy = obtenerFechaHoy();
    const fin = pyg?.periodos[pyg.periodos.length - 1]?.egresos.hasta ?? hoy;
    return fin > hoy ? hoy : fin;
  }, [pyg]);

  const flujo = useMemo(() => {
    if (!datos) return null;
    return construirFlujoCaja(datos, vista);
  }, [datos, vista]);

  const handleExportPDF = async () => {
    if (!pyg || !flujo) return;
    setExportando(true);
    try {
      const { generarPDFReportesFinancieros } = await import(
        '../../utils/generarPDFReportesFinancieros'
      );
      await generarPDFReportesFinancieros(tab === 'flujo' ? { flujo } : { pyg });
      toast.success('PDF generado');
    } catch (err) {
      console.error('[reportes finanzas] fallo generando el PDF', err);
      toast.error(mensajeErrorCargaDiferida(err, 'No se pudo generar el PDF'));
    } finally {
      setExportando(false);
    }
  };

  const handleExportExcel = async () => {
    if (!pyg || !flujo) return;
    setExportando(true);
    try {
      const { exportarExcelReportes } = await import('../../utils/exportarExcelReportes');
      await exportarExcelReportes(pyg, flujo);
      toast.success('Excel generado');
    } catch (err) {
      console.error('[reportes finanzas] fallo generando el Excel', err);
      toast.error(mensajeErrorCargaDiferida(err, 'No se pudo generar el Excel'));
    } finally {
      setExportando(false);
    }
  };

  const advertencias = tab === 'flujo' ? flujo?.advertencias ?? [] : pyg?.advertencias ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-foreground mb-2">Reportes Financieros</h1>
          <p className="text-brand-brown/70">
            Resultado del negocio y movimiento de la caja
          </p>
        </div>

        <div className="flex gap-2">
          <Button
            onClick={handleExportPDF}
            variant="outline"
            disabled={loading || exportando || !pyg}
            className="flex items-center gap-2"
          >
            <FileText className="w-4 h-4" />
            PDF
          </Button>
          <Button
            onClick={handleExportExcel}
            variant="outline"
            disabled={loading || exportando || !pyg}
            className="flex items-center gap-2"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Excel
          </Button>
        </div>
      </div>

      <ReportesControls
        anio={anioEfectivo}
        vista={vista}
        modo={modoEfectivo}
        aniosDisponibles={aniosVisibles}
        permiteModoCosecha={permiteModoCosecha}
        onAnioChange={setAnio}
        onVistaChange={setVista}
        onModoChange={setModo}
      />

      {error && (
        <div className="bg-white rounded-xl border border-red-200 p-8 text-center text-red-600">
          <p>{error}</p>
        </div>
      )}

      {loading && (
        <div className="bg-white rounded-xl border border-gray-200 p-8">
          <div className="flex items-center justify-center text-brand-brown/70">
            <Loader2 className="w-6 h-6 text-primary animate-spin mr-2" />
            <span>Cargando datos financieros…</span>
          </div>
        </div>
      )}

      {!loading && !error && pyg && flujo && (
        <>
          <AdvertenciasReporte advertencias={advertencias} />

          <Tabs value={tab} onValueChange={setTab} className="w-full">
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="pyg" className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4" />
                P&amp;G
              </TabsTrigger>
              <TabsTrigger value="flujo" className="flex items-center gap-2">
                <Wallet className="w-4 h-4" />
                Flujo de Caja
              </TabsTrigger>
              <TabsTrigger value="unidades" className="flex items-center gap-2">
                <Calculator className="w-4 h-4" />
                Unidades
              </TabsTrigger>
            </TabsList>

            <TabsContent value="pyg" className="mt-6">
              <TablaPyG reporte={pyg} onVerUnidades={() => setTab('unidades')} />
            </TabsContent>

            <TabsContent value="flujo" className="mt-6">
              <TablaFlujoCaja reporte={flujo} />
            </TabsContent>

            <TabsContent value="unidades" className="mt-6 space-y-6">
              {vista === 'global' && datos ? (
                <TablaUnidadesGlobal
                  datos={datos}
                  periodos={pyg.periodos}
                  onAbrir={setSeleccion}
                  onGlosario={() => setGlosarioAbierto(true)}
                />
              ) : (
                unidades &&
                datos && (
                  <TablaUnidades
                    datos={datos}
                    reporte={unidades}
                    onAbrir={setSeleccion}
                    onGlosario={() => setGlosarioAbierto(true)}
                  />
                )
              )}
              {vista === 'ganado' && datos && (
                <InventarioAlCorteCard key={corteInventario} datos={datos} fechaInicial={corteInventario} onRegistrado={recargar} />
              )}
            </TabsContent>
          </Tabs>

          {datos && (
            <DetalleCifraSheet datos={datos} seleccion={seleccion} onCerrar={() => setSeleccion(null)} />
          )}
          <GlosarioUnidadesSheet abierto={glosarioAbierto} onCerrar={() => setGlosarioAbierto(false)} />
        </>
      )}
    </div>
  );
}
