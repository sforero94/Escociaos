// Eliminar una aplicación devuelve el inventario (ESCO-208 / ESCO-210, migración 222).
// La pantalla anticipa qué vuelve y borra con un solo RPC. Todos los datos son inventados.
import assert from 'node:assert/strict';

// Aviso de React 18 que `ui/dialog.tsx` produce en todos los diálogos, no solo en este.
const REF_DIALOGO = /Function components cannot be given refs/;
const LARGO = 'Fertilizante foliar de nombre muy largo para comprobar el ajuste de línea 20-20-20';
const app = {
  id: 'app-1', codigo_aplicacion: 'X-1', nombre_aplicacion: 'Aplicación Demo', tipo_aplicacion: 'Fumigación',
  estado: 'Cerrada', proposito: 'Prueba', blanco_biologico: '[]', created_at: '2026-01-01T12:00:00+00:00',
  updated_at: '2026-01-01T12:00:00+00:00', fecha_recomendacion: '2026-01-01', aplicaciones_lotes: [],
};
const mov = (id, producto_id, nombre, cantidad, tipo_movimiento, created_at, unidad_medida = 'Litros') => ({
  id, producto_id, cantidad, tipo_movimiento, created_at,
  aplicacion_id: tipo_movimiento === 'Ajuste' ? null : 'app-1', productos: { nombre, unidad_medida },
});
const SALIDA = 'Salida por Aplicación';
const datos = {
  aplicaciones: [app],
  movimientos_inventario: [
    mov('m1', 'p1', 'Producto Uno', 0.04, SALIDA, '2026-01-10T10:00:00+00:00'),
    mov('m2', 'p2', LARGO, 1250, SALIDA, '2026-01-10T10:00:00+00:00', 'Kilos'),
    mov('m3', 'p3', 'Producto Ajustado', 3, SALIDA, '2026-01-10T10:00:00+00:00'),
    mov('m4', 'p3', 'Producto Ajustado', 1, 'Ajuste', '2026-01-12T10:00:00+00:00'),
  ],
};
const respuesta = {
  aplicacion_id: 'app-1', devueltos: [{ nombre: 'Producto Uno' }, { nombre: LARGO }],
  revisar_a_mano: [{ nombre: 'Producto Ajustado' }],
};

async function abrir(pagina) {
  await pagina.locator('button[aria-label^="Más acciones"]:visible').click();
  await pagina.getByRole('menuitem', { name: 'Eliminar' }).click();
  await pagina.getByRole('dialog').waitFor();
}
const boton = (pagina) => pagina.getByRole('dialog').getByRole('button', { name: 'Eliminar', exact: true });

export default [
  {
    nombre: 'eliminar-aplicacion',
    ruta: '/aplicaciones',
    datos,
    rpc: { fn_eliminar_aplicacion: respuesta },
    erroresEsperados: [REF_DIALOGO],
    async pasos({ pagina, registro, captura, asentar }) {
      await abrir(pagina);
      const dialogo = pagina.getByRole('dialog');
      await dialogo.getByText('Vuelve al inventario', { exact: true }).waitFor();
      const texto = await dialogo.innerText();
      assert.match(texto, /0,04 litros/);
      assert.match(texto, /1\.250 kilos/);
      assert.match(texto.split('Revisa a mano')[1], /Producto Ajustado\s+3 litros/);
      await pagina.waitForTimeout(400); // termina la animación de entrada
      await captura('antes-de-confirmar');
      await boton(pagina).click();
      await asentar();
      await pagina.getByText(/Revisa a mano el saldo de: Producto Ajustado/).waitFor();
      assert.equal(await pagina.getByText('Aplicación Demo').count(), 0, 'sale de la lista');
      assert.equal(registro.escrituras.length, 0, 'ningún borrado suelto');
      await captura('eliminada');
    },
  },
  {
    // Sin saber qué vuelve, no se elimina. Un fallo de lectura no se ve como «no cambia nada».
    nombre: 'eliminar-aplicacion-lectura-fallida',
    ruta: '/aplicaciones',
    datos,
    errores: { movimientos_inventario: { status: 400, code: '42703', message: 'fallo' } },
    erroresEsperados: [REF_DIALOGO, /status of 400/],
    async pasos({ pagina, captura }) {
      await abrir(pagina);
      await pagina.getByText(/No se pudo revisar qué vuelve/).waitFor();
      assert.equal(await boton(pagina).isDisabled(), true);
      assert.equal(await pagina.getByText(/El inventario no cambia/).count(), 0);
      await captura('error');
    },
  },
  {
    nombre: 'eliminar-aplicacion-rechazada',
    ruta: '/aplicaciones',
    datos: { ...datos, movimientos_inventario: [] },
    vacias: ['movimientos_inventario'],
    errores: { 'rpc fn_eliminar_aplicacion': { status: 403, code: '42501', message: 'Solo Gerencia o Administrador pueden eliminar aplicaciones.' } },
    erroresEsperados: [REF_DIALOGO, /status of 403/],
    async pasos({ pagina, captura }) {
      await abrir(pagina);
      await pagina.getByText(/El inventario no cambia/).waitFor();
      await boton(pagina).click();
      await pagina.getByText('Solo Gerencia o Administrador pueden eliminar aplicaciones.').waitFor();
      assert.equal(await boton(pagina).isEnabled(), true);
      await captura('rechazada');
    },
  },
];
