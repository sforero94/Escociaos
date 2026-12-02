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
2. **Prompt** (`src/utils/escoSql/prompt.ts`), mismo tamaño que antes (24.111 caracteres contra 24.114; una prueba fija el tope):
   - El último mensaje es solo el JSON, sin prosa ni tablas markdown; las sugerencias van en la voz del usuario.
   - Regla 2: con cero filas tras filtrar por un texto, consultar los valores reales (`SELECT DISTINCT`), responder con los
     más cercanos y decir cuáles se usaron; nunca cambiar de período ni de ronda.
   - Regla 3: un ejemplo entre paréntesis es una pista, no un filtro.
   - Regla 5: cubrir todas las partes, dimensiones y desgloses pedidos.
   - Regla 4: una serie «por mes» sin período usa el año en curso y lo dice.
   - Regla 15: ante PyG, utilidad o margen, `consultar_pyg` primero, una vez por negocio.
   - Regla 16 (nueva): actuar en vez de ofrecer; si el usuario envía una sugerencia o dice «dale», ejecutarla; lo que no
     cabe se dice y se rotula.
   - Etiquetas de columna sin escala ni unidad: el formato la pone.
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
| luna / none | final ² | 48 | 48 % | 50 % | 33 % | 67 % | 50 % | 67 % | 0 % | 9,6 s | 0,0010 |
| DeepSeek V4 Pro / medium | final ² | 32 ³ | 44 % | 50 % | 29 % | 100 % | 25 % | 50 % | 0 % | 37,6 s | 0,0220 |
| DeepSeek V4 Flash / medium | final ² | 48 | 54 % | 17 % | 33 % | 83 % | 83 % | 89 % | 0 % | 23,1 s | 0,0021 |

¹ Parcial: una repetición de los 16 casos más dos de la segunda. Se detuvo por el tope de gasto de la corrida y no se
completó para no pasar el tope de USD 3 de la tarea. No se mezcla con otra corrida.

² Versión final del prompt (la que va en el PR). Las filas «después» se midieron con la 1.ª versión.
³ Dos repeticiones de los 16 casos, por costo y tiempo.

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

### DeepSeek con razonamiento (2026-12-02)

Santiago pidió probar DeepSeek con razonamiento en vez de luna. Se midieron `deepseek/deepseek-v4-pro` y
`deepseek/deepseek-v4-flash` con esfuerzo `medium`, sobre el mismo replay y con el prompt final. Ninguno mejora a luna:

- **V4 Pro** resuelve 44 % (luna 48 %), con una mediana de 37,6 s (p90 98,6 s) y ~22 veces el costo por turno.
  Escribe prosa antes del JSON en 44 % de las salidas y tablas markdown en el texto en 13 %.
- **V4 Flash** resuelve 54 %, dentro de la variación de luna, pero tarda 23,1 s de mediana (p90 56,8 s) y pone
  tablas markdown en el texto en 31 % de las respuestas. Falla más en A (ejemplo tomado como filtro).
- El patrón B (partes omitidas) queda en 29–33 % con los dos, igual que luna: el razonamiento no lo arregla.

No se midió `dev` con DeepSeek: con una mediana de 23–38 s frente a ~7 s, no es candidato aunque igualara la calidad.

**Luna con el prompt final.** Resuelve 48 %, no 58 %. La diferencia con la 1.ª versión está en tres casos (5 corridas
de 48) y cabe en la variación entre corridas, pero el resultado honesto es que, con el prompt final, la mejora de
interpretación de luna en el replay es pequeña (44 % → 48 %). Lo que sí se sostiene es el formato: 0 % de fuga de
JSON y 0 % de sugerencias en voz de Esco. Un fallo nuevo que vale atacar en código: en el caso «el usuario envía una
sugerencia», luna a veces cierra el turno anunciando «reviso…» sin consultar (2 de 3 corridas).

## Resultado — `dev` (regresión)

Medido con el juez que ve los visuales (tablas, gráficas, tarjetas), antes y después, 2 corridas de las 73 preguntas:

| Config | Código | Corridas `dev` | Correcta | Parcial | Incorrecta | Mediana | USD/turno |
|---|---|---|---|---|---|---|---|
| luna / none | antes | 146 | 85,6 % | 4,1 % | 10,3 % | 4,0 s | 0,0003 |
| luna / none | después, 1.ª versión | 146 | 82,9 % | 6,2 % | 11,0 % | 4,5 s | 0,0003 |
| **luna / none** | **después, versión final** | 146 | **84,2 %** | 8,2 % | **7,5 %** | 4,7 s | 0,0003 |

Versión final contra antes: −1,4 pp en total, **+0,9 pp** en las 53 preguntas cuya verdad no cambió desde el baseline,
incorrectas 10,3 % → 7,5 %. Mejoran 6 preguntas y empeoran 6: dentro de la variación entre corridas. Fuga de JSON en
`dev`: 3,4 % → 0 %.

**1.ª versión.** −2,7 pp en total y −0,9 pp en las de verdad intacta. De las 6 preguntas que empeoraban, 3 venían de las reglas nuevas:

- La regla 2 («responde con los valores más cercanos») hizo que, sin lecturas de una plaga en la última ronda, Esco
  contestara con una ronda anterior en vez de decir que no hay dato.
- La regla de actuar hizo que un cruce enorme se presentara agregado como si fuera el detalle completo, sin avisar del volumen.
- Una etiqueta de columna dice «millones» sobre una columna de moneda que la pantalla ya abrevia.

Las otras 3 eran variación entre corridas. **Versión final:** la regla 2 dice ahora «los nombres más cercanos» y «nunca
cambies de período ni de ronda»; la regla 16 pide rotular lo que no cabe; las etiquetas de columna van sin escala ni
unidad. Resultado: el caso de la ronda anterior pasa a correcto en las 2 corridas; el del cruce enorme sigue parcial
(no avisa del volumen), y el de la etiqueta sigue parcial ante el juez, que ve los valores crudos en pesos mientras la
pantalla los muestra abreviados. Las reglas nuevas entraron sin crecer el prompt (24.111 caracteres) y una prueba fija
el tope.

Una primera medición con el juez viejo, que no veía los visuales, daba 82,2 % → 76,0 %: la mayor parte de esa caída
era el juez. Esos números no se usan para decidir.

## Decisión de modelo

Se queda **luna / none**. Razones:

- Con el prompt y el lector nuevos, luna / none pasa de 44 % a 58 % en el replay, el mismo nivel que sol / low tenía
  antes, a 1/13 del costo por turno.
- En `dev`, con el juez que ve los visuales y la versión final del prompt, no hay regresión clara: −1,4 pp en total,
  +0,9 pp en las preguntas de verdad intacta y menos incorrectas.
- Con el prompt final, luna resuelve 48 % del replay (44 % antes): mejora poco en interpretación. El formato sí queda
  resuelto.
- DeepSeek V4 Pro y V4 Flash con razonamiento no mejoran a luna y tardan 3 a 5 veces más (ver arriba).
- luna / low no mejora a luna / none en ninguna medición.
- sol / low después del cambio resuelve más (83 % en una repetición), sobre todo en A y B, pero cuesta ~27 veces más por
  turno y suma ~4,5 s de mediana. A ~35 turnos por mes el costo en dinero es pequeño (del orden de USD 1 al mes), así que
  **la razón de fondo es la latencia y que no está medido en `dev`**: medir sol / low en `dev` cuesta del orden de USD 5,
  fuera del presupuesto de esta tarea. Queda como siguiente paso, con aprobación de presupuesto.

## Lo que sigue sin resolver

- Un cruce enorme se sigue presentando agregado sin avisar del volumen.
- El juez del eval ve los valores de un visual crudos; podría verlos con el mismo formato de la pantalla.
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

Unos USD 5,92 en total (modelo de Esco + juez): replay USD 1,95, DeepSeek y luna final USD 1,25 (2026-12-02), `dev` con juez viejo USD 0,94, subconjunto re-juzgado
USD 0,12, `dev` con juez nuevo USD 1,10 y `dev` de la versión final USD 0,57. Las dos últimas se aprobaron aparte,
después de llegar al tope inicial de USD 3. sol / low después del cambio quedó parcial.
