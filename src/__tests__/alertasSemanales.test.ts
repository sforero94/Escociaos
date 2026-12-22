import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  CLAVE_MONITOREO_VENCIDO,
  CLAVE_REPORTE_FALTANTE,
  DIAS_MAX_SIN_MONITOREO,
  avisoMonitoreoVencido,
  avisoReporteFaltante,
  esTrabajoSemanal,
  fechaBogota,
  lotesVencidos,
  lunesDe,
  semanaAnterior,
} from '@/supabase/functions/server/alertas-semanales';
import { DIAS_MAX_LECTURA_VIGENTE } from '@/utils/priorizacionMonitoreo';
import { JOBS_HORARIO_ALERTAS } from '@/utils/horarioAlertas';

const lote = (nombre: string, ultimoMonitoreo: string | null, totalArboles = 1500) => ({
  nombre,
  ultimoMonitoreo,
  totalArboles,
});

describe('aviso de lotes sin monitoreo', () => {
  it('usa el mismo umbral que la pantalla de monitoreo', () => {
    expect(DIAS_MAX_SIN_MONITOREO).toBe(DIAS_MAX_LECTURA_VIGENTE);
  });

  it('14 días exactos no avisa; 15 sí', () => {
    expect(avisoMonitoreoVencido([lote('A', '2026-12-14')], '2026-12-28')).toBeNull();
    expect(lotesVencidos([lote('A', '2026-12-13')], '2026-12-28')).toEqual([
      { nombre: 'A', ultimoMonitoreo: '2026-12-13', dias: 15 },
    ]);
  });

  it('caso real del lunes 14-dic: nombra los cuatro lotes, primero el más atrasado', () => {
    const aviso = avisoMonitoreoVencido(
      [
        lote('1. Piedra Paula', '2026-11-13'),
        lote('2. Salto de Tequendama', '2026-11-13'),
        lote('3. Australia', '2026-11-03'),
        lote('4. La Vega', '2026-11-03'),
        lote('10. Santa Rosa', '2026-04-25', 7),
      ],
      '2026-12-14',
    );
    expect(aviso?.clave).toBe(`${CLAVE_MONITOREO_VENCIDO}:2026-12-14`);
    expect(aviso?.texto.split('\n')).toEqual([
      '🔍 Lotes con más de 14 días sin monitoreo',
      '• 3. Australia: 41 días (último: 3 de noviembre)',
      '• 4. La Vega: 41 días (último: 3 de noviembre)',
      '• 1. Piedra Paula: 31 días (último: 13 de noviembre)',
      '• 2. Salto de Tequendama: 31 días (último: 13 de noviembre)',
      'Programa el monitoreo de estos lotes para esta semana.',
    ]);
  });

  it('Santa Rosa (7 árboles) no dispara el aviso por sí sola', () => {
    expect(avisoMonitoreoVencido([lote('10. Santa Rosa', '2026-04-25', 7)], '2026-12-28')).toBeNull();
  });

  it('un lote sin ningún monitoreo sale primero y sin inventar días', () => {
    const texto = avisoMonitoreoVencido([lote('A', '2026-11-01'), lote('B', null)], '2026-12-14')!.texto;
    expect(texto.split('\n')[1]).toBe('• B: no tiene ningún monitoreo registrado');
    expect(texto).not.toMatch(/null|NaN|Infinity/);
  });
});

describe('aviso de reporte semanal faltante', () => {
  it('la semana anterior coincide con reportes_semanales', () => {
    expect(semanaAnterior('2026-12-15')).toEqual({ inicio: '2026-12-07', fin: '2026-12-13', numero: 50 });
    expect(semanaAnterior('2026-12-22')).toEqual({ inicio: '2026-12-14', fin: '2026-12-20', numero: 51 });
  });

  it('cruza el año con la semana ISO correcta', () => {
    expect(semanaAnterior('2027-01-05')).toEqual({ inicio: '2026-12-28', fin: '2027-01-03', numero: 53 });
    expect(semanaAnterior('2027-01-12').numero).toBe(1);
  });

  it('avisa solo si falta', () => {
    const semana = semanaAnterior('2026-12-15');
    expect(avisoReporteFaltante(semana, true)).toBeNull();
    const aviso = avisoReporteFaltante(semana, false)!;
    expect(aviso.clave).toBe(`${CLAVE_REPORTE_FALTANTE}:2026-12-07`);
    expect(aviso.texto).toContain('semana 50 (7 de diciembre al 13 de diciembre)');
  });
});

describe('fechas', () => {
  it('el lunes de un domingo es el de esa misma semana', () => {
    expect(lunesDe('2026-12-20')).toBe('2026-12-14');
    expect(lunesDe('2026-12-14')).toBe('2026-12-14');
  });

  it('la fecha es la de Bogotá, no la UTC', () => {
    expect(fechaBogota(new Date('2026-12-15T02:00:00Z'))).toBe('2026-12-14');
  });
});

describe('contrato con la migración 219', () => {
  const sql = readFileSync(
    resolve(__dirname, '../sql/migrations/219_alertas_semanales_monitoreo_reporte.sql'),
    'utf8',
  );

  it('las claves y los trabajos existen en los dos lados', () => {
    expect(sql).toContain(`'${CLAVE_MONITOREO_VENCIDO}'`);
    expect(sql).toContain(`'${CLAVE_REPORTE_FALTANTE}'`);
    const trabajos = [...sql.matchAll(/"trabajo":"(\w+)"/g)].map((m) => m[1]);
    expect(trabajos).toEqual(['monitoreo', 'reporte']);
    expect(trabajos.every(esTrabajoSemanal)).toBe(true);
  });

  it('las dos funciones de horario aceptan todos los procesos de la pantalla', () => {
    for (const fn of ['listar', 'cambiar']) {
      const cuerpo = sql.split(`FUNCTION public.fn_alertas_horario_${fn}(`)[1].split('$fn$;')[0];
      for (const job of JOBS_HORARIO_ALERTAS) expect(cuerpo).toContain(`'${job}'`);
    }
  });
});
