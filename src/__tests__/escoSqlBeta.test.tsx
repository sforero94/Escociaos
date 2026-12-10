import React from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ConsultasSql } from '../components/esco2/ConsultasSql';

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

describe('Esco SQL — sin entrada propia en la app', () => {
  it('el desplegable de consultas (pantalla local de prueba) muestra propósito, SQL, filas, truncado y errores de Postgres', () => {
    const html = renderToStaticMarkup(
      <ConsultasSql consultas={[
        { sql: 'SELECT 1', proposito: 'Contar', n_filas: 500, truncado: true, error: null, filas_muestra: [{ a: 1 }] },
        { sql: 'SELECT x', proposito: 'Fallida', n_filas: null, truncado: false, error: 'no existe la columna x', filas_muestra: [] },
      ]} />,
    );
    expect(html).toContain('Consultas usadas (2)');
    expect(html).toContain('TRUNCADO a 500 filas');
    expect(html).toContain('Error de Postgres: no existe la columna x');
  });

  // Retirados 2026-12-10 a pedido de Santiago: el Esco de siempre (ChatPanel) ya corre
  // el motor SQL con VITE_ESCO_MOTOR_WEB=sql, así que la ruta, el menú y el segundo
  // botón eran una entrada duplicada.
  it('no hay ruta /esco-sql, ni entrada de menú, ni segundo botón flotante', () => {
    const app = leer('../App.tsx');
    expect(app).not.toContain('esco-sql');
    expect(app).not.toContain('EscoSqlFAB');
    expect(app).not.toContain('EscoSqlBeta');
    expect(app).toContain('<ChatFAB />');
    expect(leer('../components/Layout.tsx')).not.toContain('esco-sql');
    expect(existsSync(new URL('../components/esco2/EscoSqlFAB.tsx', import.meta.url))).toBe(false);
    expect(existsSync(new URL('../components/esco2/EscoSqlBeta.tsx', import.meta.url))).toBe(false);
  });
});
