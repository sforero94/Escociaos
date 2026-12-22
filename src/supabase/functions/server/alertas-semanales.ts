// alertas-semanales.ts — dos avisos semanales por Telegram (migración 219):
//
//   - `aguacate.monitoreo_vencido` (ESCO-194): los lunes, SOLO si algún lote
//     activo lleva más de 14 días sin monitoreo.
//   - `reportes.semanal_faltante` (ESCO-206): los martes, SOLO si el reporte
//     de la semana anterior (lunes a domingo) no existe.
//
// Decisión de Santiago, 2026-12-22. Sin nada que avisar no se manda mensaje.
//
// Puro: sin Deno, sin red. El I/O vive en `alertas-semanales-tick.ts`.
// Las fechas son cadenas AAAA-MM-DD de Bogotá; la aritmética va en UTC sobre
// esas cadenas, así que no depende de la zona del servidor.
//
// Mirrored by hand into `supabase/functions/make-server-1ccce916/` —
// `arbolEdgeFunctionParidad.test.ts` covers the pair.

export const CLAVE_MONITOREO_VENCIDO = 'aguacate.monitoreo_vencido';
export const CLAVE_REPORTE_FALTANTE = 'reportes.semanal_faltante';

/** Mismo umbral que `DIAS_MAX_LECTURA_VIGENTE` (`src/utils/priorizacionMonitoreo.ts`,
 * ESCO-184); `alertasSemanales.test.ts` compara las dos constantes. */
export const DIAS_MAX_SIN_MONITOREO = 14;

/** Un lote más pequeño que esto no dispara el aviso. Santa Rosa está activa
 * con 7 árboles y se monitorea cada varios meses: contarla haría sonar el
 * aviso todos los lunes y nadie lo leería. Los demás lotes activos pasan de
 * 1.400 árboles. */
export const MIN_ARBOLES_LOTE = 100;

export type TrabajoSemanal = 'monitoreo' | 'reporte';

export function esTrabajoSemanal(valor: unknown): valor is TrabajoSemanal {
  return valor === 'monitoreo' || valor === 'reporte';
}

export interface LoteMonitoreo {
  nombre: string;
  totalArboles: number;
  /** AAAA-MM-DD del último monitoreo; null si nunca se ha monitoreado. */
  ultimoMonitoreo: string | null;
}

export interface LoteVencido {
  nombre: string;
  ultimoMonitoreo: string | null;
  dias: number | null;
}

export interface SemanaReporte {
  /** Lunes, AAAA-MM-DD. Es `reportes_semanales.fecha_inicio`. */
  inicio: string;
  /** Domingo, AAAA-MM-DD. */
  fin: string;
  /** Número de semana ISO. */
  numero: number;
}

export interface Aviso {
  /** Clave de idempotencia en `alertas_semanales_avisos`: una por semana. */
  clave: string;
  texto: string;
}

const MS_DIA = 86_400_000;
const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

function aMs(iso: string): number {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(a, m - 1, d);
}

function sumarDias(iso: string, dias: number): string {
  return new Date(aMs(iso) + dias * MS_DIA).toISOString().slice(0, 10);
}

function diaYMes(iso: string): string {
  const [, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} de ${MESES[m - 1]}`;
}

export function fechaBogota(d: Date): string {
  // en-CA da AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function lunesDe(iso: string): string {
  const diaSemana = new Date(aMs(iso)).getUTCDay(); // 0 = domingo
  return sumarDias(iso, -((diaSemana + 6) % 7));
}

function semanaIso(lunes: string): number {
  // La semana ISO pertenece al año de su jueves.
  const jueves = aMs(sumarDias(lunes, 3));
  const primeroDeEnero = Date.UTC(new Date(jueves).getUTCFullYear(), 0, 1);
  return Math.floor((jueves - primeroDeEnero) / MS_DIA / 7) + 1;
}

/** La última semana completa (lunes a domingo) antes de `hoy`. */
export function semanaAnterior(hoy: string): SemanaReporte {
  const inicio = sumarDias(lunesDe(hoy), -7);
  return { inicio, fin: sumarDias(inicio, 6), numero: semanaIso(inicio) };
}

/** Lotes vencidos, del que lleva más tiempo al que lleva menos. */
export function lotesVencidos(lotes: readonly LoteMonitoreo[], hoy: string): LoteVencido[] {
  return lotes
    .filter((l) => l.totalArboles >= MIN_ARBOLES_LOTE)
    .map((l) => ({
      nombre: l.nombre,
      ultimoMonitoreo: l.ultimoMonitoreo,
      dias: l.ultimoMonitoreo === null ? null : Math.round((aMs(hoy) - aMs(l.ultimoMonitoreo)) / MS_DIA),
    }))
    .filter((l) => l.dias === null || l.dias > DIAS_MAX_SIN_MONITOREO)
    .sort((a, b) => (b.dias ?? Infinity) - (a.dias ?? Infinity) || a.nombre.localeCompare(b.nombre));
}

/** null = ningún lote vencido, no se manda nada. */
export function avisoMonitoreoVencido(lotes: readonly LoteMonitoreo[], hoy: string): Aviso | null {
  const vencidos = lotesVencidos(lotes, hoy);
  if (vencidos.length === 0) return null;
  const lineas = vencidos.map((l) =>
    l.ultimoMonitoreo === null
      ? `• ${l.nombre}: no tiene ningún monitoreo registrado`
      : `• ${l.nombre}: ${l.dias} días (último: ${diaYMes(l.ultimoMonitoreo)})`,
  );
  return {
    clave: `${CLAVE_MONITOREO_VENCIDO}:${lunesDe(hoy)}`,
    texto: [
      `🔍 Lotes con más de ${DIAS_MAX_SIN_MONITOREO} días sin monitoreo`,
      ...lineas,
      'Programa el monitoreo de estos lotes para esta semana.',
    ].join('\n'),
  };
}

/** null = el reporte de la semana ya existe, no se manda nada. */
export function avisoReporteFaltante(semana: SemanaReporte, existe: boolean): Aviso | null {
  if (existe) return null;
  return {
    clave: `${CLAVE_REPORTE_FALTANTE}:${semana.inicio}`,
    texto: [
      '📄 Falta el reporte semanal',
      `El reporte de la semana ${semana.numero} (${diaYMes(semana.inicio)} al ${diaYMes(semana.fin)}) no se ha generado.`,
      'Se genera en la app, en Aguacate → Reportes.',
    ].join('\n'),
  };
}
