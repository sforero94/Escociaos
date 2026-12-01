# Esco SQL — interpretación y formato (2026-12-01)

Medición y arreglo de cómo Esco SQL entiende las preguntas de la gerencia y cómo da forma a su respuesta.
Este documento trae **solo agregados**. Los turnos reales, el set de replay, las rúbricas, las respuestas y el
banco del eval viven fuera del repo (el repo es público).

## Diagnóstico de partida (uso real, 2026-11-10 → 2026-12-01)

- 33 turnos de Esco SQL (32 web, 1 Telegram). Ninguna cifra revisada estaba mal: lo débil es la interpretación y el formato.
- En ~12 de 31 mensajes el usuario tuvo que volver a pedir o corregir. Cuatro patrones:
  - **A.** Un ejemplo tomado como filtro literal y luego «no hay registros».
  - **B.** Partes del pedido omitidas (un desglose, una serie por categoría, ingresos en un P&G, la evolución completa).
  - **C.** Una oferta en vez de una acción: la sugerencia salía como pregunta de Esco y, al pulsarla, Esco contestaba «Sí, puedo…».
  - **D.** Límites de las herramientas (eje secundario, 60 puntos por gráfica, P&G).
- El JSON del contrato se filtraba al usuario en 12 de 33 respuestas: el modelo escribía prosa y **después** el JSON,
  y `leerRespuestaFinal` hacía `JSON.parse` del texto entero, que fallaba.

## Qué cambió

1. **`leerRespuestaFinal`** (`src/utils/escoSql/respuesta.ts`) busca el objeto JSON del contrato que cierra la respuesta,
   aunque venga después de prosa o dentro de una cerca de código. Si el JSON trae el texto vacío, usa la prosa. Un JSON
   cortado nunca se muestra: queda la prosa que lo precede o lo que alcanzó a escribirse en `texto`. Descarta las
   sugerencias en voz de Esco («¿Quieres…?», «¿Te muestro…?»). 18 pruebas nuevas en `escoSqlRespuestaFinal.test.ts`.
2. **Prompt** (`src/utils/escoSql/prompt.ts`), mismo tamaño que antes (24.113 caracteres contra 24.114):
   - El último mensaje es solo el JSON, sin prosa ni tablas markdown; las sugerencias van en la voz del usuario.
   - Regla 2: con cero filas tras filtrar por un texto, consultar los valores reales (`SELECT DISTINCT`), responder con los
     más cercanos y decir cuáles se usaron.
   - Regla 3: un ejemplo entre paréntesis es una pista, no un filtro.
   - Regla 5: cubrir todas las partes, dimensiones y desgloses pedidos.
   - Regla 4: una serie «por mes» sin período usa el año en curso y lo dice.
   - Regla 15: ante PyG, utilidad o margen, `consultar_pyg` primero, una vez por negocio.
   - Regla 16 (nueva): actuar en vez de ofrecer; si el usuario envía una sugerencia o dice «dale», ejecutarla.
   - Gráficas: para comparar categorías, pivotear a lo ancho (una columna por categoría); si pasa de 60 filas, una tabla.
   - Para no crecer se recortó texto duplicado (detalle de la regla 12, lista de tipos del parser, explicación de lluvia
     repetida en la regla 8).
3. **Modelo:** `CONFIG_SQL` **no cambia** (`openai/gpt-6-luna`, esfuerzo `none`). Ver «Decisión de modelo».

## Cómo se midió

- **Replay (interpretación):** 16 casos sacados de los turnos reales con re-pregunta, más controles, leídos de
  producción en solo lectura (`chat_messages` con `metadata.motor = 'sql'`), cada uno con su historial y la fecha del turno.
  Motor real (`responderPregunta`), base de producción en solo lectura vía Composio, `consultar_pyg` con el cálculo real.
  Un juez (`openai/gpt-6-sol`, esfuerzo `low`) responde con una rúbrica por caso: **¿la primera respuesta habría bastado,
  sin volver a pedir?** Dos casos de gráfica y tres de P&G suman además una comprobación estructural (número de series,
  uso de `consultar_pyg`). Se leyeron a mano las razones del juez en los fallos: coherentes con la rúbrica.
- **Regresión:** split `dev` del eval de Esco SQL (`scripts/esco-sql-eval/`, 73 preguntas, 2 repeticiones).
  El banco privado se reconstruyó desde su script original; la verdad se recalculó el 2026-12-01 solo para `dev`.
  **`held` no se tocó.** Los seguimientos de `dev` arrastran antecesoras `held`: esas corridas se excluyen del puntaje.
- Latencia: mediana medida en el banco de prueba, que lee la base por Composio (más lento que producción, donde la
  mediana real es 5,6 s). Sirve para comparar configuraciones entre sí, no como cifra de producción.
- Costo: USD por turno del modelo de Esco (sin el juez), según OpenRouter.

## Resultado — replay (primera respuesta suficiente)

| Config | Código | Corridas | Resuelve | A | B | C | D | F (controles) | Fuga JSON | Mediana | USD/turno |
|---|---|---|---|---|---|---|---|---|---|---|---|
| luna / none (actual) | antes | 48 | 44 % | 0 % | 38 % | 67 % | 67 % | 56 % | 31 % | 7,1 s | 0,0010 |
| luna / low | antes | 48 | 38 % | 0 % | 24 % | 83 % | 50 % | 56 % | 33 % | 6,6 s | 0,0007 |
| sol / low | antes | 48 | 58 % | 67 % | 29 % | 100 % | 67 % | 89 % | 42 % | 6,9 s | 0,0138 |
| **luna / none** | **después** | 48 | **58 %** | 50 % | 43 % | 100 % | 67 % | 67 % | **0 %** | 7,2 s | 0,0011 |
| luna / low | después | 48 | 50 % | 0 % | 38 % | 100 % | 50 % | 78 % | 0 % | 8,1 s | 0,0009 |
| sol / low | después | 18 ¹ | 83 % ¹ | 100 % | 71 % | 50 % | 100 % | 100 % | 0 % | 11,7 s | 0,0296 |

¹ Parcial: una repetición de los 16 casos más dos de la segunda. Se detuvo por el tope de gasto de la corrida y no se
completó para no pasar el tope de USD 3 de la tarea. No se mezcla con otra corrida.

Otras señales del replay con luna / none:

| | antes | después |
|---|---|---|
| Prosa antes del JSON en la salida cruda del modelo | 31 % | 6 % |
| Fuga de JSON visible al usuario | 31 % | 0 % |
| Tabla markdown en `texto` | 4 % | 0 % |
| Sugerencia escrita como pregunta de Esco | 19 % | 0 % |
| Respuestas con sugerencias | 21 % | 17 % |

La fuga de JSON baja a 0 % en **todas** las configuraciones con el lector nuevo, aun releyendo las salidas crudas de
antes del cambio: es el arreglo del lector, no del modelo.

## Resultado — `dev` (regresión)

| Config | Código | Corridas `dev` | Correcta | Parcial | Incorrecta | Mediana | USD/turno |
|---|---|---|---|---|---|---|---|
| luna / none | antes | 146 | 82,2 % | 5,5 % | 12,3 % | 3,9 s | 0,0003 |
| luna / none | después | 146 | 76,0 % | 13,0 % | 11,0 % | 4,9 s | 0,0003 |

**La caída es sobre todo un artefacto del juez, pero no toda.** El juez de `dev` solo veía `texto`. El contrato nuevo
manda las tablas a un visual («El detalle está en la tabla»), y el juez, sin ver el visual, marcaba la respuesta como
incompleta: los fallos «faltante» pasaron de 7 a 17. Con el presupuesto restante se volvieron a correr, 1 vez antes y
1 vez después, **solo las 15 preguntas de `dev` que cambiaron**, con el juez ya mostrando los visuales:

| Subconjunto de 15 preguntas que cambiaron (juez con visuales, 1 corrida) | Correctas |
|---|---|
| antes | 11 de 14 ² |
| después | 7 de 13 ² |

² Faltan 1 y 2 corridas: el tope de gasto de la corrida las omitió. No se repitieron.

De los 6 fallos de «después»: 2 son artefactos de esa primera vista del juez (cortaba las tablas en 15 filas y mostraba
pesos sin formato; corregido en `run.mts`, sin volver a correr), 2 también fallaban antes (redondeo, criterio de conteo) y
**2 son reales**: una tabla con filas sueltas en vez de la incidencia agregada por lote y ronda, y un conteo de cabezas que
miró un solo negocio. Este subconjunto está sesgado (se eligió porque cambió) y es de 1 corrida: **no alcanza para
afirmar que `dev` no baja.**

## Decisión de modelo

Se queda **luna / none**. Razones:

- Con el prompt y el lector nuevos, luna / none pasa de 44 % a 58 % en el replay, el mismo nivel que sol / low tenía
  antes, a 1/13 del costo por turno.
- En `dev` la caída medida (82,2 % → 76,0 %) es en gran parte del juez, pero quedan 2 regresiones reales y no se pudo
  volver a medir completo dentro del tope de USD 3. **Antes de desplegar hay que correr `dev` completo con el juez nuevo,
  antes y después (unos USD 1).** Si confirma una caída, se ajusta la regla de tablas (agregar al nivel pedido) antes de
  desplegar.
- luna / low no mejora a luna / none en ninguna medición.
- sol / low después del cambio resuelve más (83 % en una repetición), sobre todo en A y B, pero cuesta ~27 veces más por
  turno y suma ~4,5 s de mediana. A ~35 turnos por mes el costo en dinero es pequeño (del orden de USD 1 al mes), así que
  **la razón de fondo es la latencia y que no está medido en `dev`**: medir sol / low en `dev` cuesta del orden de USD 5,
  fuera del presupuesto de esta tarea. Queda como siguiente paso, con aprobación de presupuesto.

## Lo que sigue sin resolver

- **Antes de desplegar:** `dev` completo con el juez que ve los visuales, antes y después, 2 corridas.
- Una tabla en un visual a veces trae filas sueltas en vez del agregado pedido (incidencia por lote y ronda).
- El lector nuevo también corrige un caso que el prompt nuevo hacía más frecuente: una aclaración con `texto` vacío
  mostraba «No pude armar una respuesta»; ahora el texto es la pregunta de aclaración.

- **A** a medias con luna: el caso de «selección» (que en el sistema se registra como Clasificación) todavía falla.
- **B**: «una barra por negocio» sigue sin pivotear con luna; la evolución por sublote en todas las rondas y la tabla
  combinada de ingresos/gastos por negocio también fallan.
- **D**: no hay eje secundario ni gráfica mixta barra + línea; Telegram no ofrece `consultar_pyg` (el camino de actor usa
  el service role, por diseño).
- Despliegue: el cambio solo surte efecto al redesplegar `esco-consultas` (prompt y lector) y `make-server-1ccce916`
  (el lector también lo usa el bot). Ninguno se desplegó.

## Gasto de la medición

Unos USD 3,00 en total (modelo de Esco + juez): replay USD 1,95, `dev` USD 0,94, subconjunto re-juzgado USD 0,12.
Se llegó al tope de USD 3 de la tarea; por eso sol / low después del cambio quedó parcial y el `dev` completo con el
juez nuevo queda pendiente.
