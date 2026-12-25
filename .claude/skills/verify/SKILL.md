---
name: verify
description: Comprueba de punta a punta que un cambio en Escocia OS funciona, en la aplicación real y no solo con pruebas. Úsala después de cambiar código de la aplicación, edge functions o migraciones, antes de abrir un PR, y cuando pidan verificar, probar, abrir o capturar una pantalla.
---

# Verificar un cambio en Escocia OS

El objetivo es **evidencia de que el cambio hace lo que debía**, no una lista de comandos en verde.
CI ya corre lint, tipos y pruebas; lo que nadie hace es abrir la pantalla.

**Límite duro: no hay staging.** Nunca verifiques contra producción: ni sesión real, ni escrituras, ni
`.env.local` con la URL real. El navegador de esta skill usa un Supabase simulado y bloquea toda la red externa.

## 1. Mira qué cambió y elige

`git diff --stat origin/main...` más lo que esté sin commit.

| Cambió | Corre |
|---|---|
| Cualquier cosa en `src/` | Estáticas (§2) |
| Pantalla, hook, `calculos*`, `fetch*`, estilos | + Navegador (§3) sobre cada pantalla afectada |
| `src/index.css`, `globals.css`, `components/ui/` | + Navegador sobre varios módulos: afecta a toda la aplicación |
| Edge functions, o un archivo de `src/utils/` con copia en ellas | + Copias espejo (§4) |
| `src/sql/migrations/` | + Migraciones (§5) |
| Solo documentación | Que los enlaces y comandos citados existan. Nada más |

## 2. Estáticas

```bash
[ -d node_modules ] || npm ci
npm run lint & L=$!; npm run typecheck; T=$?; wait $L; echo "lint=$? tsc=$T"
node_modules/.bin/vitest run
npm run build        # si cambió src/ o una dependencia
```

- **Nunca `npx vitest`** sin `node_modules`: puede salir con código 0 sin correr una sola prueba. Confirma
  el conteo de pruebas en la salida.
- Corre la suite **sola**, no en paralelo con lint o tsc: hay pruebas que dependen del reloj.
- Lint sale con 0 errores y cientos de warnings. Compara con `main`; no agregues nuevos.
- `src/supabase/` y `supabase/` no los mira ni `tsc` ni ESLint. Verde ahí no significa nada.

## 3. Navegador

```bash
V=.claude/skills/verify
node $V/scripts/navegador.mjs --ruta /finanzas/gastos     # humo: ¿abre?
node $V/scripts/navegador.mjs $V/escenarios/ganado.mjs    # escenario con datos y pasos
```

Abre la aplicación real en 1280 px y 390 px, con sesión de Gerencia sintética. Falla con excepciones,
`console.error`, redirecciones inesperadas, cargas que no terminan y desborde horizontal. Las capturas
van a `$VERIFY_OUT` o a una carpeta temporal.

**El humo no verifica un cambio.** Solo dice que la pantalla abre: sin datos, la aplicación muestra
estados vacíos que parecen correctos. Para verificar, escribe un escenario:

```js
import assert from 'node:assert/strict';
export default {                       // o un arreglo de escenarios
  nombre: 'gastos-filtro', ruta: '/finanzas/gastos',
  rol: 'Gerencia', modulos: [],        // para probar acceso: rol + modulos + rutaFinal
  datos: { fin_gastos: [/* filas, con los embeds ya anidados */] },
  vacias: ['fin_proveedores'],         // vacías A PROPÓSITO
  rpc: { fn_x: { ok: true } },         // valor o función ({ url, metodo, cuerpo })
  funciones: { 'make-server-1ccce916/ruta': {} },
  escrituras: { 'POST fin_gastos': [{ id: 'x' }] },
  errores: { fin_gastos: { status: 500 }, 'PATCH fin_gastos': { status: 403 }, 'rpc fn_x': { status: 403 } },
  erroresEsperados: [/status of 403/],
  async pasos({ pagina, vista, registro, captura, asentar }) {
    // `pagina` es una Page de Playwright. Tras cada clic que consulta: await asentar()
    assert.equal(registro.escrituras[0].cuerpo.valor, 10);
  },
};
```

- Todo lo que la pantalla pide y no declaraste hace fallar el escenario. Declara los datos o ponlo en
  `vacias`; no lo silencies con `erroresEsperados`.
- El simulado aplica filtros simples, `order` y paginación. No arma embeds, no aplica `or=` ni filtros
  sobre embeds (los reporta) y **no simula RLS, triggers ni constraints**.
- Datos siempre inventados: el repositorio es público.

Prueba el camino normal **y** lo que se rompe aquí: lectura fallida (nunca debe verse como 0 o vacío),
escritura rechazada, «sin dato» como `—` y no `0`, un rol sin acceso, formato colombiano y móvil.

**Abre las capturas y míralas.** El script no ve texto cortado, encimado ni un número absurdo. La fuente
Visby CF y el logo se bloquean, así que los anchos de texto varían un poco.

**Comprueba que el escenario puede fallar**: quita el arreglo un momento y confirma que sale en rojo. Al
terminar, restaura y revisa `git status`.

Guarda en `escenarios/` solo los que protegen un contrato que se repetirá; el resto, en una carpeta temporal.

## 4. Edge functions y copias espejo

```bash
for g in importhato hato-alertas cria-automatica; do python3 docs/hato/regenerar-copias-$g.py --check; done
```

`regenerar-copias-servidor.py`, `regenerar-copias-liquidacion-pomar.py` y `scripts/sync-esco-consultas.py`
**no tienen `--check`: reescriben**. Córrelos solo con el árbol en commit y mira `git diff`. Las demás
paridades las cubre la suite. Nunca edites a mano una copia generada.

El comportamiento desplegado no se puede verificar desde aquí. Dilo, y marca `requiere_deploy` en el PR.
Desplegar tiene su propia regla: `CLAUDE.md`, «Edge Function Deployment».

## 5. Migraciones

Número libre en `main`, en las ramas remotas y en el ledger vivo (`CLAUDE.md`, «Migrations»). Si hay
conector, ensaya con `po_sonda` (`escociaos-po/CLAUDE.md` §6), que siempre revierte. **Verificar no
autoriza a aplicar.** Di si el código exige que la migración vaya antes del deploy.

## 6. Informe

Corto y con hechos:

- **Funciona / no funciona**, y qué hiciste para saberlo (pantalla, pasos, resultado observado).
- Fallos, con la salida. Distingue los que ya existían en `main`.
- **Sin verificar**: lo que no se pudo probar aquí (RLS, triggers, Telegram, función desplegada).
- Si hace falta deploy o migración, y en qué orden.

Nunca escribas «verificado» sobre algo que solo compiló.
