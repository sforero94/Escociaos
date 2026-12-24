// Escenario de referencia: contratos de visualización de /ganado (CLAUDE.md
// raíz, "Cattle Inventory Module"). Todos los datos son inventados.
import assert from 'node:assert/strict';

const haceDias = (n) => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

const ubicacion = { id: 'u1', nombre: 'Ubicación Demo' };
const finca = { id: 'f1', nombre: 'Finca Demo', hectareas: 20, activa: true, ubicacion_id: 'u1', ubicacion };
const lote = { id: 'l1', nombre: 'Lote Demo', finca_id: 'f1', activo: true };
const potrero = (id, nombre, etapa, novillos, toros) => ({
  id, nombre, etapa, activo: true, finca_id: 'f1', lote_id: 'l1', finca, lote,
  inventario: { novillos, toros, updated_at: '2026-01-01T00:00:00Z' },
});
const movimiento = (id, tipo, novillos_delta) => ({
  id, tipo, estado: 'confirmado', fecha: haceDias(5), created_at: `${haceDias(5)}T12:00:00Z`,
  novillos_delta, toros_delta: 0, origen: null, destino: null, transaccion: null,
});

const datos = {
  gan_ubicaciones: [ubicacion],
  gan_fincas: [finca],
  gan_lotes: [lote],
  gan_potreros: [potrero('p1', 'Potrero Ceba', 'ceba', 30, 2), potrero('p2', 'Potrero Nuevo', null, 8, 0)],
  gan_pesos_historico: [{ potrero_id: 'p1', fecha: haceDias(3), peso_promedio_kg: 412 }],
  gan_movimientos: [
    movimiento('m1', 'compra', 10), movimiento('m2', 'venta', -4),
    // Ninguno de los dos cuenta en la variación: uno es interno, el otro corrige datos.
    movimiento('m3', 'traslado_entrada', 50), movimiento('m4', 'ajuste', 100),
  ],
};

const tarjeta = (pagina, rotulo) => pagina.getByText(rotulo, { exact: true }).locator('..');

async function abrirFinca(pagina) {
  const fila = pagina.getByText('Potrero Nuevo', { exact: true });
  if (!await fila.isVisible()) await pagina.getByRole('button', { name: /Finca Demo/ }).click();
  await fila.waitFor();
}
async function elegirLevante(pagina) {
  await abrirFinca(pagina);
  await pagina.getByRole('button', { name: 'Cambiar etapa de Potrero Nuevo' }).last().click();
  await pagina.getByRole('menuitem', { name: 'Levante' }).click();
}

export default [
  {
    nombre: 'ganado-inventario',
    ruta: '/ganado',
    datos,
    escrituras: { 'PATCH gan_potreros': [] },
    async pasos({ pagina, registro, captura, asentar }) {
      assert.match(await tarjeta(pagina, 'Total Cabezas').innerText(), /\n40\n+38 novillos · 2 toros/);
      assert.match(await tarjeta(pagina, 'Variación 30 días').innerText(), /\+6\b/, 'la variación solo cuenta compra, venta y muerte');
      const sinClasificar = pagina.getByText('Sin clasificar', { exact: true }).first().locator('..');
      assert.match(await sinClasificar.innerText(), /\n8\n+1 potrero/);

      await elegirLevante(pagina);
      await asentar();
      assert.deepEqual(registro.escrituras.map(({ metodo, tabla, filtro, cuerpo }) => ({ metodo, tabla, filtro, cuerpo })),
        [{ metodo: 'PATCH', tabla: 'gan_potreros', filtro: '?id=eq.p2', cuerpo: { etapa: 'levante' } }]);
      assert.match(await sinClasificar.innerText(), /\n0\n+0 potreros/);
      await captura('etapa-cambiada');
    },
  },
  {
    // Si la base rechaza la escritura, la pantalla no puede quedarse mintiendo.
    nombre: 'ganado-escritura-rechazada',
    ruta: '/ganado',
    datos,
    errores: { 'PATCH gan_potreros': { status: 403, code: '42501', message: 'permission denied' } },
    erroresEsperados: [/status of 403/],
    async pasos({ pagina, captura }) {
      await elegirLevante(pagina);
      await pagina.getByText(/No se pudo cambiar la etapa/).waitFor();
      const sinClasificar = pagina.getByText('Sin clasificar', { exact: true }).first().locator('..');
      assert.match(await sinClasificar.innerText(), /\n8\n+1 potrero/, 'la etapa debe revertirse');
      await captura('revertida');
    },
  },
  {
    // Una lectura fallida nunca se muestra como inventario vacío.
    nombre: 'ganado-lectura-fallida',
    ruta: '/ganado',
    datos,
    errores: { gan_potreros: { status: 400, code: '42703', message: 'column does not exist' } },
    erroresEsperados: [/status of 400/],
    async pasos({ pagina }) {
      await pagina.getByText('No se pudo leer el inventario').waitFor();
      assert.equal(await pagina.getByText('Aún no hay inventario registrado').count(), 0);
      assert.equal(await pagina.getByRole('button', { name: 'Inventario inicial' }).isDisabled(), true);
    },
  },
  {
    nombre: 'ganado-sin-modulo',
    ruta: '/ganado', rutaFinal: '/',
    rol: 'Verificador', modulos: ['aguacate'],
    // Solo importa la redirección; las tablas del Tablero General van vacías a propósito.
    vacias: ['registros_trabajo', 'monitoreos', 'movimientos_diarios', 'clima_resumen_diario', 'clima_lecturas', 'aplicaciones'],
  },
];
