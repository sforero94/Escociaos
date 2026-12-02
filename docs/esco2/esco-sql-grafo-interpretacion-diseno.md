# Esco SQL — grafo de interpretación, resolución y verificación (diseño)

Estado: **diseño aprobado en su forma, sin implementar** (2026-12-02). Santiago aprobó el grafo de 5 pasos y las
decisiones de la §2. Este documento fija los contratos, el enrutamiento de fallos, el glosario, las fases y los
criterios de aceptación. No autoriza código, despliegue, migración, secreto ni flag. Cada uno de esos pasos necesita
la aprobación explícita de Santiago cuando se ejecute.

El repo es público: este documento trae solo agregados y ejemplos sintéticos. Los casos del replay, las rúbricas y
las respuestas viven fuera del repo.

## 1. Por qué un cambio estructural

- Con el prompt final del PR #502, luna / none resuelve **48 %** del replay a la primera (44 % antes). Las reglas
  del prompt llegaron a su límite: cada regla nueva arregla un caso y mueve otro.
- Ningún modelo barato lo arregla solo. DeepSeek V4 Pro y V4 Flash con razonamiento dan 44 % y 54 %, con 23–38 s de
  mediana. sol / low llega a 83 % en una corrida parcial, a ~27 veces el costo
  (`esco-sql-interpretacion-2026-12-01.md`).
- Los patrones A (un ejemplo o un término tomado como filtro literal) y B (partes o desgloses omitidos) son **unas
  2/3 de los fallos** de luna con el prompt final (17 de 25 corridas fallidas).

## 2. Decisiones tomadas (no se reabren)

1. El grafo es: pregunta → 1 interpretación → 2 resolución → 3 consulta SQL → 4 verificación → 5 respuesta.
2. El paso 2 devuelve una **resolución con nivel de certeza**, no un valor único. Exacta → pasa. Varios candidatos →
   pasan todos y la respuesta dice cuál usó. Ninguno → el paso 3 recibe los valores DISTINCT reales de esa columna.
3. La verificación encuentra **el paso que falló** y vuelve a ESE paso, no siempre al 3.
4. **Máximo un reintento por paso.** Después, Esco pregunta al usuario con chips que muestran valores REALES. La
   elección se guarda en el glosario: el mismo error se arregla una sola vez.
5. La respuesta muestra **una línea de lo que Esco entendió** («Entendí: jornales por lote y tarea, Cosecha,
   oct–nov 2026»). La verificación no puede detectar un error del paso 1; esta línea deja que el usuario lo vea.
6. El paso 1 puede usar un modelo con razonamiento si lo justifica la medición (ver §9: no lo justifica).

## 3. Lección del planificador anterior (M4–M6) y cómo este diseño la evita

El motor `actual` de `esco-consultas` (planificador) extraía una intención con esquema cerrado, generaba un plan y el
servidor comparaba los dos. M6 fue **No-Go**. Los informes no están en `main`: `m6-loop-i1-resultado.md` vive en la
rama `codex/m6-loop-i1-resultados` y el resumen `m6-revision-claude-sql.md` en `codex/m6-revision-claude-sql`.

| Hecho medido en M6 | Causa | Cómo lo evita este grafo |
|---|---|---|
| 57 de 78 turnos terminaron en `error_plan`: **sin datos para el usuario** | Los contratos eran **puertas**: una intención o un plan inválido rechazaba el turno entero | Ningún paso rechaza un turno. La lista de verificación es una **guía**, no una puerta. Todo fallo termina en un reintento acotado, en chips con valores reales o en una respuesta con la parte que falta dicha en texto. No existe un estado `error_plan`. |
| 23 turnos: `intencion_no_valida:selector`; 18: `discrepancia_intencion` | Dos interpretaciones de la misma pregunta (intención y plan) que debían coincidir | Hay **una** interpretación (paso 1). El paso 3 no se compara contra ella campo a campo: la verificación solo pregunta si la respuesta **cubre** cada ítem. El SQL conserva su libertad. |
| El esquema admitía valores que el servidor rechazaba (cadenas vs UUID, agrupaciones no soportadas) | Esquema y validador escritos por separado | Un solo módulo TypeScript define cada contrato. El esquema JSON que ve el modelo se **genera** de ese módulo, y una prueba exige que todo ejemplo válido del esquema pase el validador. |
| Latencia mediana 4,1 → 7,7 s, 1,7 → 2,4 llamadas por turno | Llamadas extra en cada turno | El paso 1 es una llamada corta medida (1,8 s de mediana). El paso 2 es código. La verificación es código; la llamada de modelo del paso 4 es condicional. Presupuesto en §10. |
| El riesgo principal se midió tarde (con propuestas simuladas) | Las pruebas comprobaban el motor, no el acierto de extremo a extremo | Cada fase se mide de extremo a extremo con el modelo real sobre el replay **antes** de la siguiente (§12). La sonda del paso 1 (§9) ya se hizo antes de escribir código. |
| Rechazar «jornales y costo» cuando el plan solo traía jornales sí protegía algo | Obligación real de cubrir todas las partes | Esa obligación sigue, pero como **diagnóstico** del paso 4 con regreso al paso 3, no como rechazo. |

## 4. El grafo

```
pregunta + historial
  │
  ▼
[1] interpretación (modelo, 1 llamada corta) ──► ListaVerificacion
  │
  ▼
[2] resolución (código) ──► Resolucion[] por término; fuente obligatoria por métrica
  │                          lee catálogos vivos por la misma puerta segura + glosario
  ▼
[3] consulta SQL (bucle actual: consultar_sql, consultar_pyg, mostrar_visual)
  │   recibe la lista + las resoluciones como contexto, no como plan
  ▼
[4] verificación (código; modelo solo si el código no alcanza) ──► Diagnostico
  │      │
  │      ├── falla del paso 2 ─► [2] ampliado (1 vez) ─► [3]
  │      ├── falla del paso 3 ─► [3] con la instrucción del fallo (1 vez)
  │      └── segundo fallo del mismo paso ─► chips con valores reales, o respuesta con la parte que falta dicha
  ▼
[5] respuesta: «Entendí: …» + texto + visuales armados en el servidor + sugerencias
```

Todos los pasos son funciones puras con dependencias inyectadas (`llm`, `ejecutarSql`, `ejecutarPyg`, reloj), igual
que `responderPregunta` hoy. El orquestador nuevo vive en `src/utils/escoSql/grafo.ts` y reemplaza la llamada
directa a `responderPregunta` dentro de `manejadorSql.ts`. `responderPregunta` pasa a ser el paso 3.

## 5. Contratos de cada nodo

Un solo módulo, `src/utils/escoSql/contratosGrafo.ts`, define los tipos, el validador y el esquema JSON del paso 1.

### 5.1 Paso 1 — `ListaVerificacion` (salida del modelo)

```ts
type Agregacion = 'suma' | 'conteo' | 'promedio' | 'maximo' | 'minimo' | 'lista' | 'ultimo' | 'ninguna';
type Dimension = 'tarea' | 'tipo_tarea' | 'lote' | 'sublote' | 'producto' | 'plaga' | 'negocio'
  | 'categoria' | 'persona' | 'animal' | 'aplicacion' | 'otro';

interface ListaVerificacion {
  version: 1;
  metricas: { nombre: string; agregacion: Agregacion }[];          // texto libre: "jornales", "incidencia"
  desgloses: string[];                                              // "lote", "mes", "tarea": cada uno es obligatorio
  periodo: {
    texto: string;                                                  // "octubre y noviembre de 2026"
    desde: string | null;                                           // AAAA-MM-DD
    hasta_exclusivo: string | null;
    origen: 'pregunta' | 'historial' | 'defecto' | 'falta' | 'no_aplica';
  };
  terminos: { texto: string; rol: 'filtro' | 'ejemplo'; dimension: Dimension }[];
  partes: string[];                                                 // "ingresos", "gastos": cada una es obligatoria
  salida: { tipo: 'texto' | 'tabla' | 'grafica' | 'tarjeta'; forma: 'bar' | 'line' | 'pie' | 'area' | null; series_por: string | null };
  aclarar: string | null;                                           // pregunta corta solo si falta algo que cambia la cifra
}
```

Reglas del contrato:

- **El paso 1 no elige fuentes, vistas ni columnas.** Las métricas y los términos son texto libre. La sonda mostró
  por qué: con libertad para describir la métrica, el modelo escribió «utilidad = ingresos menos gastos» en las 6
  corridas de P&G. Decidir la fuente es del paso 2 (glosario de métricas, §7).
- Un JSON inválido **no rechaza el turno**: el grafo sigue con una lista vacía, el paso 3 trabaja como hoy y la
  verificación solo aplica las reglas que no dependen de la lista. Se registra el código `lista_invalida`.
- `aclarar` no corta el grafo si `periodo.origen` no es `falta`: el paso 1 tiende a pedir aclaraciones que la regla 3
  del prompt evita. Solo `periodo.origen = 'falta'` produce la pregunta de período (regla 4 actual).

### 5.2 Paso 2 — `Resolucion` (código)

```ts
type Certeza = 'exacta' | 'glosario' | 'candidatos' | 'ninguna';

interface Resolucion {
  termino: string;                     // como lo escribió el usuario
  rol: 'filtro' | 'ejemplo';
  dimension: Dimension;
  certeza: Certeza;
  valores: { vista: string; columna: string; valor: string; puntaje: number }[];  // 0..5, ordenados
  reales?: string[];                   // solo con certeza 'ninguna': DISTINCT de la columna en el período, máx. 40
  ampliada: boolean;                   // true si viene del reintento ampliado (§6)
}

interface ResolucionMetrica {
  metrica: string;
  fuente_obligatoria: 'consultar_pyg' | null;   // del glosario de métricas
  vistas_sugeridas: string[];                   // p. ej. ["v_esco_jornales"]
}
```

Algoritmo (puro, probado con datos sintéticos):

1. Normalizar: minúsculas, sin tildes (NFD), sin prefijo numérico («1. »), espacios colapsados.
2. Buscar en el **glosario** (§7) por `(dimension, termino_normalizado)` → `certeza: 'glosario'`.
3. Buscar en el **catálogo vivo** de la dimensión: igualdad normalizada → `exacta`; contiene / está contenido,
   o similitud de bigramas (Dice) ≥ 0,6 → `candidatos` (máx. 5, con puntaje).
4. Sin nada → `ninguna` y `reales` = DISTINCT de la columna en el período de la lista.

**Límite de la coincidencia de texto.** Los bigramas y la inclusión solo unen variantes de escritura (tildes,
prefijos, plural, un nombre más largo que contiene al corto). **No unen sinónimos semánticos**: «selección» y
«Clasificación» casi no comparten bigramas. Un sinónimo semántico sigue esta ruta: certeza `ninguna` → los valores
DISTINCT reales van al paso 3 → si el paso 3 no puede elegir, chips con valores reales (§6) → la elección del
usuario se guarda en el glosario → la próxima vez, certeza `glosario`.

**Opción medida, no supuesta: elección por modelo.** Cuando la coincidencia de texto da `ninguna`, el paso 2 puede
pedir a un modelo corto (luna / none) que elija de la lista DISTINCT el valor que significa lo mismo, o ninguno. El
resultado entra con certeza `candidatos` (nunca `exacta`), así que la respuesta dice cuál usó. F1 mide esta opción
contra la ruta sin modelo y la conserva solo si mejora el replay sin subir la latencia por encima del presupuesto.

Catálogos vivos por dimensión (siempre por la **misma puerta segura** que el paso 3: `esco_sql_consultar_v1` en web y
`esco_sql_consultar_actor_v1` en Telegram, con RLS del usuario; el paso 2 no abre otra vía a la base):

| Dimensión | Fuente |
|---|---|
| tarea, tipo_tarea, lote, persona | `v_esco_jornales` |
| sublote, plaga | `v_esco_monitoreo` |
| producto | `v_esco_inventario.nombre`, `v_esco_aplicaciones_productos.producto` |
| negocio, categoria | `v_esco_gastos`, `v_esco_ingresos` |
| animal | `v_esco_hato.nombre`, `v_esco_hato.chapeta` |
| aplicacion | `v_esco_aplicaciones.nombre_aplicacion` |

- Una consulta DISTINCT por dimensión usada, con caché en memoria del worker por (actor, dimensión) de 10 minutos.
  Las dimensiones se piden en paralelo.
- Un término con rol `ejemplo` también se resuelve: así la respuesta puede señalar dónde está lo del ejemplo dentro
  del desglose completo, o decir que no existe.

### 5.3 Paso 3 — consulta SQL

Es el bucle actual (`responderPregunta`) con una sola entrada nueva: un bloque de contexto al final del mensaje del
sistema, construido por código, por ejemplo:

```
LO QUE DEBE CUBRIR LA RESPUESTA
- Métrica: jornales (suma). Desgloses obligatorios: lote, mes, tarea.
- Período: 2026-10-01 a 2026-12-01 (exclusivo).
- "cosecha" = tipo_tarea 'Cosecha' (exacta).
- "recolección" es solo un ejemplo. Candidatos (texto): tarea 'Recolección cosecha principal' (contiene).
  Entrega el desglose completo y señala dónde está lo del ejemplo.
- "deshierbe" (filtro) no coincide con ningún valor. Valores reales de tipo_tarea en el período:
  'Cosecha', 'Guadaña', 'Plateo', 'Poda', … Elige el que significa lo mismo y di cuál usaste; si ninguno, dilo.
```

No hay plan, ni consulta obligatoria, ni comparación campo a campo. El prompt del paso 3 pierde las reglas que pasan
a código (2, 3, 5, 15, 16) y queda más corto.

### 5.4 Paso 4 — `Diagnostico` (código + modelo condicional)

```ts
type CodigoFallo =
  | 'sin_consulta'            // cerró con texto ("reviso…") sin consultar, y la lista pide datos
  | 'cero_filas_termino'      // una consulta filtró por un valor resuelto y devolvió 0 filas
  | 'termino_sin_resolver'    // un filtro quedó con certeza 'ninguna' y la respuesta no lo dice
  | 'desglose_faltante'       // un desglose de la lista no aparece como columna en ninguna consulta usada
  | 'parte_faltante'          // una parte (p. ej. ingresos) no tiene consulta ni visual
  | 'fuente_incorrecta'       // la métrica exige consultar_pyg y no se usó
  | 'series_faltantes'        // series_por pedido y la gráfica trae una sola serie
  | 'periodo_distinto'        // los literales de fecha del SQL salen del período de la lista
  | 'cobertura_dudosa';       // solo del modelo: algo de la lista no está cubierto y el código no lo pudo mapear

interface Diagnostico {
  ok: boolean;
  fallos: { codigo: CodigoFallo; paso: 2 | 3 | 5; detalle: string; termino?: string; item?: string }[];
  fuente: 'codigo' | 'modelo';
}
```

- El código revisa la traza del paso 3: SQL de cada consulta, columnas y `n_filas` de cada resultado, visuales,
  herramientas usadas. Los desgloses se mapean a columnas con una tabla fija (lote → `lote`, `lote_id`; mes → una
  columna `date_trunc('month', …)` o un alias que contenga `mes`; etc.).
- El **modelo** del paso 4 (luna / none, una llamada corta) solo corre si el código no encuentra fallos **y** la
  lista tiene ítems que el código no pudo mapear (partes o desgloses de texto libre). Recibe la lista, las columnas,
  los conteos y el texto; nunca las filas. Devuelve `Diagnostico` con `fuente: 'modelo'`.

### 5.5 Paso 5 — respuesta

- **«Entendí: …»** se arma con **código** desde la lista y las resoluciones, no con texto libre del modelo. Así
  muestra los valores resueltos («Cosecha», «Clasificación»), que es justo lo que el usuario necesita ver para
  detectar un error del paso 1. Ejemplo sintético: «Entendí: jornales por lote, mes y tarea · Cosecha ·
  oct–nov 2026».
- El contrato de respuesta v1 (`esco-sql-p2-contrato-v1.md`) gana dos campos opcionales: `entendi: string` y
  `notas: string[]` (lo que no se pudo cubrir, dicho por código: «No hay lecturas de Monalonion en la última ronda
  de Salto»). Los clientes viejos los ignoran.
- Visuales: §8.

## 6. Tabla de enrutamiento: fallo → paso al que se vuelve

| Fallo | Detecta | Vuelve a | Qué cambia en el reintento | Si el reintento también falla |
|---|---|---|---|---|
| `cero_filas_termino` | código | **2** ampliado | Sinónimos del glosario, coincidencia parcial y los DISTINCT reales del período. **Nunca** repite el paso 3 con el mismo valor | Chips con los valores reales más cercanos («¿Clasificación o Recolección?») |
| `termino_sin_resolver` | código | **2** ampliado | Igual que arriba, sin filtro de período en los DISTINCT | Chips con valores reales; la elección va al glosario |
| `sin_consulta` | código | **3** | Instrucción: «Ejecuta la consulta ahora; no anuncies» y `tool_choice: required` en la primera ronda | Respuesta: «No pude consultar esto. Reformula o elige:» + sugerencias |
| `desglose_faltante` | código | **3** | Instrucción con el desglose que falta y la consulta que lo omitió | Respuesta con lo que hay + nota «No incluí el desglose por X» |
| `parte_faltante` | código | **3** | Instrucción con la parte que falta | Respuesta con lo que hay + nota de la parte que falta |
| `fuente_incorrecta` | código | **3** | Instrucción: «Usa consultar_pyg para esta métrica» | Respuesta con nota «Para el P&G oficial ve a /finanzas/reportes» |
| `series_faltantes` | código | **5** | El servidor pivotea las filas (§8); no hace falta otra consulta si la consulta trae la columna de series | Si no la trae: vuelve a **3** una vez |
| `periodo_distinto` | código | **3** | Instrucción con el rango exacto de la lista | Respuesta con nota del período medido |
| `cobertura_dudosa` | modelo | **3** | Instrucción con el ítem que falta | Respuesta + nota |
| `lista_invalida` | código | — | El grafo sigue sin lista (comportamiento de hoy) | — |

Reglas de control:

- **Un reintento por paso y por turno.** Un contador por paso; un fallo de un paso que ya reintentó va directo a la
  última columna.
- **Tope global: 2 reintentos por turno** (p. ej. uno en 2 y uno en 3). Protege la latencia (§10).
- Un reintento del paso 3 **conserva** las consultas y visuales buenos del primer intento y solo pide lo que falta.
- Los chips se generan desde `Resolucion.valores` o `Resolucion.reales`, nunca desde texto del modelo.

## 7. Glosario de sinónimos (migración 209)

Número **209**. La 208 se reservó primero (2026-12-02), pero otra sesión aplicó `208_fin_inventario_ganado_movimientos` ese mismo día (ledger `20261202175423`). Nuevo barrido el 2026-12-02: ramas remotas, ledger vivo y esquema `respaldos` sin 209. **No se aplica** hasta que Santiago lo apruebe.

### 7.1 Tabla

```sql
CREATE TABLE public.esco_glosario (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo             text NOT NULL CHECK (tipo IN ('termino', 'metrica')),
  dimension        text NOT NULL,           -- 'tarea', 'plaga', … ; 'metrica' para tipo metrica
  termino          text NOT NULL,           -- como lo escribe el usuario
  termino_norm     text NOT NULL,           -- normalizado por el servidor (minúsculas, sin tildes, sin prefijo)
  vista            text,                    -- tipo termino: vista y columna destino
  columna          text,
  valor            text,                    -- valor exacto del catálogo
  fuente_obligatoria text CHECK (fuente_obligatoria IN ('consultar_pyg')),  -- tipo metrica
  origen           text NOT NULL CHECK (origen IN ('semilla', 'chip', 'pantalla')),
  activo           boolean NOT NULL DEFAULT true,
  created_by       uuid,                    -- explícito en el payload (contrato D-T4: el actor de Telegram no tiene auth.uid())
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK ((tipo = 'termino' AND vista IS NOT NULL AND columna IS NOT NULL AND valor IS NOT NULL)
      OR (tipo = 'metrica' AND fuente_obligatoria IS NOT NULL))
);
CREATE UNIQUE INDEX esco_glosario_unico ON public.esco_glosario (tipo, dimension, termino_norm) WHERE activo;
```

- **RLS** (patrón 120/133, predicado envuelto 093): SELECT y escritura solo Gerencia activa vía
  `(SELECT public.es_usuario_gerencia())`. Sin política DELETE: se desactiva con `activo = false` (la historia de
  qué sinónimo existía sirve para auditar respuestas viejas). `REVOKE ALL … FROM anon` (081).
- **Lectura desde el grafo**: dos RPC, `esco_glosario_leer_v1()` (web, JWT del usuario) y
  `esco_glosario_leer_actor_v1(uuid)` (Telegram, solo `service_role`, mismo patrón de actor que la 194). El modelo
  **nunca** consulta el glosario: lo lee el código del paso 2. Por eso la 209 no toca el catálogo del compilador
  (`esco_sql_privado.catalogo()`) ni las vistas `v_esco_*`.
- **Escritura**: dos RPC, mismo patrón que 194:
  - `esco_glosario_guardar_v1(p jsonb)` — `SECURITY INVOKER`, EXECUTE `authenticated`. La RLS exige Gerencia.
  - `esco_glosario_guardar_actor_v1(p_usuario uuid, p jsonb)` — EXECUTE solo `service_role`; comprueba que el actor
    sea Gerencia activa antes de escribir (igual que `esco_sql_consultar_actor_v1`).
  - Las dos **validan contra el catálogo vivo** que `valor` existe en `vista.columna` antes de insertar. Un chip no
    puede guardar un valor inventado.
- **Semilla** (dentro de la 209, filas `origen = 'semilla'`): métricas `utilidad`, `p&g`, `pyg`, `margen`,
  `estado de resultados` → `fuente_obligatoria = 'consultar_pyg'`. Los sinónimos de términos **no** se siembran por
  migración con datos de la finca: entran por chips o por la pantalla.
- **Turnos marcados** (para §14): la misma migración crea `public.esco_turnos_marcados` (`id`, `usuario_id`,
  `mensaje_id` → `chat_messages`, `motivo text NULL`, `created_at`). `chat_messages` no tiene política UPDATE
  (verificado 2026-12-02: solo INSERT y SELECT del dueño), así que el botón «No era esto» no puede escribir en
  `metadata`. RLS: INSERT `WITH CHECK (usuario_id = (SELECT auth.uid()))` y dueño del mensaje; SELECT solo Gerencia;
  sin UPDATE ni DELETE; `anon` sin grants. Patrón de `novedades_uso` (155). En Telegram el botón inserta por una RPC de
  actor `service_role`.
- **Pantalla**: Configuración → Esco → Glosario (Gerencia). Tabla editable: término, a qué valor apunta, origen,
  quién, cuándo, activar/desactivar.

### 7.2 Guardado desde los chips

1. El paso 2 o 4 agota su reintento y devuelve `aclaracion` con `opciones` = valores reales, más un campo nuevo
   `resolucion_pendiente: { termino, dimension, vista, columna }`.
2. El cliente (web o Telegram) envía la elección como mensaje **y** como campo estructurado
   `eleccion: { termino, valor }` en la siguiente solicitud a `esco-consultas`.
3. El servidor valida que `valor` estaba entre las opciones de esa aclaración (guardadas en el turno), llama a la RPC
   de guardado del canal y sigue el grafo con `certeza: 'glosario'`.
4. La respuesta dice una vez: «Guardé que "selección" es Clasificación. Lo cambias en Configuración → Esco».

## 8. Visuales armados en el servidor

`bloques.ts` sigue siendo la única fuente de datos de un visual (las filas de una consulta). Tres capacidades nuevas
en la especificación de `mostrar_visual` y en el contrato de bloque (versión 1.1, campos opcionales):

| Capacidad | Especificación | Qué hace el servidor |
|---|---|---|
| Una serie por categoría | `series_por: "negocio"` con `x` y **una** columna `y` | Pivotea las filas largas a ancho (una columna por valor de `negocio`). Máx. 6 series: el resto se suma en «Otros». El modelo ya no escribe `SUM(…) FILTER (WHERE …)` por categoría |
| Eje secundario y gráfica mixta | `y_derecha: ["litros"]`, `formas: { "litros": "line" }` | Bloque con dos ejes; cada serie con su forma (barra o línea) y su formato |
| Más de 60 puntos | (sin campo nuevo) | En vez de rechazar con `demasiados_puntos`: si `x` es fecha, agrupa por semana o mes hasta quedar ≤ 60 (suma o promedio según el formato) y rotula «agrupado por semana». Si `x` no es fecha: los 59 mayores + «Otros» |

- Las tres reglas son puras y probadas en `bloques.ts`, con las mismas funciones de formato colombiano.
- Web: `ChatChart.tsx` pasa a `ComposedChart` de recharts para el eje doble y las formas mixtas.
- Telegram: el renderizador PNG local de P5 (`esco-sql-p5-d3-spike.md`) gana eje derecho y forma por serie. El
  presupuesto de memoria y CPU de P5 (256 MB, 2 s) se vuelve a medir con gráficas mixtas.

## 9. Sonda del paso 1 (2026-12-02, USD 0,30)

Se corrió solo el paso 1 sobre los 16 casos del replay, 2 repeticiones, con tres configuraciones. Un juez (`sol` /
`low`) respondió: si el motor cumpliera exactamente esta lista, ¿la respuesta pasaría la rúbrica del caso?

| Config del paso 1 | JSON válido | Lista suficiente | Mediana | p90 | USD / llamada |
|---|---|---|---|---|---|
| luna / none | 32/32 | 41 % | 1,8 s | 2,5 s | 0,00016 |
| luna / low | 32/32 | 38 % | 4,4 s | 5,7 s | 0,00028 |
| sol / low | 32/32 | 41 % | 3,3 s | 3,9 s | 0,00389 |

- Las tres configuraciones fallan **los mismos casos**. El razonamiento no mejora el paso 1 y luna / low es la más
  lenta. **Decisión: el paso 1 usa luna / none.**
- El 41 % mide la lista contra rúbricas escritas para la **respuesta final**, así que subestima al paso 1. De las 19
  corridas fallidas con sol / low, por paso responsable:
  - **Paso 2 (resolución): 12.** Seis son el P&G: la lista dijo «ingresos menos gastos» en vez de pedir la fuente
    oficial (lo arregla el glosario de métricas). Seis son términos: un ejemplo o un sinónimo que solo un catálogo
    resuelve (el nombre coloquial de una plaga, una labor que el sistema registra con otro nombre).
  - **Paso 5 (respuesta): 4.** Rótulos y reglas de presentación ya conocidas (días con dato de lluvia, aclarar que
    una tabla no es el P&G oficial).
  - **Paso 1: 3.** Un período de inicio no fijado y una salida «tabla» que no se pidió explícitamente.
- Techo estimado si los pasos 2 y 5 hacen su parte: 29 de 32 (≈ 90 %). Es una estimación sobre una muestra chica,
  no una promesa.
- **El patrón B no nace en el paso 1.** En los casos de desgloses (una serie por negocio, cada sublote en cada ronda,
  partos y secados por mes) la lista sí trae cada desglose y cada parte. Se pierden en el paso 3. Por eso la
  verificación (paso 4) es la otra mitad de la primera fase.

## 10. Presupuesto de latencia y costo

Mediana de producción hoy: **5,6 s**. Costo de luna / none hoy: ~USD 0,001 por turno (replay).

| Paso | Mediana esperada | Costo esperado |
|---|---|---|
| 1 interpretación (luna / none) | +1,8 s | +USD 0,0002 |
| 2 resolución (código + DISTINCT en paralelo, con caché) | +0,3 s (0 s con caché) | 0 |
| 3 consulta (sin cambio) | igual que hoy | igual que hoy |
| 4 verificación por código | < 0,05 s | 0 |
| 4 verificación por modelo (condicional, ~30 % de turnos) | +1,5 s en esos turnos | +USD 0,0002 |
| Reintento (paso 2 o 3, ~25 % de turnos estimado) | +3 a +6 s en esos turnos | +USD 0,0005 |

Metas:

- **Mediana de producción ≤ 8,0 s** (≤ +2,4 s sobre hoy). **p90 ≤ 20 s.**
- **Costo ≤ USD 0,003 por turno** (unos USD 0,10 al mes con el uso real de ~35 turnos).
- El paso 1 y la lectura del glosario no dependen uno del otro: el glosario y los catálogos de las dimensiones más
  frecuentes se piden **en paralelo** con la llamada del paso 1.
- El evento de progreso SSE (`EscoTraza`) gana los estados «Entendiendo la pregunta», «Buscando nombres» y
  «Revisando la respuesta», para que la espera se vea.

## 11. Paridad web y Telegram

Los dos canales ya pasan por `esco-consultas` y comparten el contrato de respuesta. El grafo corre dentro de
`esco-consultas`; los canales solo dibujan.

| Parte | Web | Telegram |
|---|---|---|
| Lectura de catálogos y glosario | `esco_sql_consultar_v1` con el JWT del usuario | `esco_sql_consultar_actor_v1` con el actor vinculado |
| Guardado del glosario | `esco_glosario_guardar_v1` | `esco_glosario_guardar_actor_v1` |
| «Entendí: …» | Línea gris sobre la respuesta | Primera línea en cursiva |
| Chips con valores reales | `SugerenciasSql` (ya existe) | Botones en línea (ya existen) + `eleccion` en el callback |
| Eje doble, gráfica mixta, pivote | `ComposedChart` | PNG local de P5 |
| Notas de lo no cubierto | Bajo el texto | Bajo el texto |

Una prueba de paridad corre el mismo turno sintético por los dos adaptadores y compara `entendi`, `notas`, chips y
bloques.

## 12. Fases, por impacto

Cada fase termina con una medición de extremo a extremo con el modelo real sobre el replay ampliado (§14) y sobre
`dev`. Una fase que no mejora el replay no pasa a la siguiente: se diagnostica primero.

| Fase | Contenido | Por qué en este orden | Mide |
|---|---|---|---|
| **F0** | Replay a ≥ 48 casos **ya**: los reales más variantes sintéticas privadas (§14), con su partición | Con 16 casos una corrida mueve ±10 pp, y el uso real da ~12 re-preguntas en 3 semanas: esperar casos reales tomaría meses | Línea base de luna / none en `aceptacion` |
| **F1** | Paso 1 + paso 2 + migración 209 (glosario, semilla de métricas) + «Entendí» + chips con valores reales y guardado | Ataca el patrón A y el P&G (12 de 19 fallos de la sonda) | Replay A, P&G y total |
| **F2** | Paso 4 (código) + enrutamiento + reintentos acotados; modelo del paso 4 condicional | Ataca el patrón B, que nace en el paso 3 | Replay B y total; latencia |
| **F3** | Visuales en el servidor: pivote, eje doble, agrupación > 60 puntos | Ataca D y quita al modelo el SQL de pivote | Replay D; paridad de render |
| **F4** | Pantalla del glosario y limpieza del prompt (reglas que pasaron a código) | Mantenimiento y tamaño del prompt | `dev` sin regresión |

F1 y F2 forman juntas «resolución + verificación primero». Se separan solo para medir cada una.

## 13. Criterios de aceptación

Sobre el replay ampliado, **partición de aceptación** (§14), 3 repeticiones, con el juez que ve los visuales:

1. **≥ 80 % de primeras respuestas suficientes** (hoy 48 % con luna / none y el prompt final).
2. **`dev` sin regresión**: correctas ≥ 84,2 % − 2 pp e incorrectas ≤ 7,5 % + 2 pp, con 2 repeticiones de las 73
   preguntas (los ±2 pp son la variación observada entre corridas del mismo código).
3. **Latencia**: mediana ≤ 8,0 s y p90 ≤ 20 s medidas en producción durante una semana de uso real; en el banco,
   mediana ≤ banco de hoy + 3 s.
4. **0 % de fuga de JSON** y **0 % de sugerencias en voz de Esco** (lo que ya logró el PR #502 se mantiene).
5. **Ningún turno sin respuesta**: no existe un estado de error del grafo; un fallo agotado siempre termina en
   chips o en una respuesta con nota.
6. **Paridad**: la prueba de §11 en verde.

`held` del eval no se toca en ninguna fase.

## 14. Cómo crece el replay

Cada re-pregunta real se vuelve un caso:

1. **Detección** (automática, semanal, dentro de la operación PO): en `chat_messages` con `metadata.motor = 'sql'`,
   un mensaje del usuario que sigue a una respuesta de Esco SQL en la misma conversación en menos de 10 minutos y
   que corrige o repite (marcadores como «no», «pero», «te pedí», «también», «solo», o similitud alta con la
   pregunta anterior). Se suma una señal explícita: un botón «No era esto» bajo cada respuesta, que inserta una fila
   en `esco_turnos_marcados` (§7).
2. **Exportación** a la carpeta privada del replay, nunca al repo: conversación, turno, fecha del turno (que fija
   `hoy`) y el historial.
3. **Rúbrica** escrita por quien revisa (Claude en la corrida PO, revisada por Santiago cuando el caso es dudoso):
   qué debía contener la primera respuesta y qué patrón (A–F) es. Es estructural, no de cifras: el replay lee la base
   viva y las cifras cambian.
4. **Variantes sintéticas (F0, ya).** El uso real da ~12 re-preguntas en 3 semanas: esperar casos reales tomaría
   meses. F0 escribe variantes **privadas** desde los patrones reales A–D: otros términos, períodos y dimensiones,
   con la misma forma de fallo (un ejemplo entre paréntesis, un sinónimo que el sistema registra con otro nombre,
   una serie por categoría, un P&G pedido por mes, una sugerencia pulsada, un eje secundario). Cada variante lleva su
   rúbrica y su `hoy` fijo. Los controles (F) también se varían.
5. **Partición**: `aceptacion` lleva **todos los casos reales** más una parte de las variantes; `afinar` lleva solo
   variantes. `aceptacion` no se mira para afinar prompts ni reglas, igual que `held` en el eval. Los casos reales
   nuevos entran a `aceptacion` a medida que llegan.
6. **El puntaje de aceptación se informa de dos formas**: solo casos reales, y todos los casos. Si las dos cifras se
   separan mucho, las variantes no representan el uso real y se reescriben.
7. **Meta de F0**: ≥ 48 casos en total. Con 40 casos en aceptación y 3 repeticiones, un caso pesa ~0,8 pp por
   repetición en vez de 6.
8. Los agregados por patrón y por paso responsable van al repo; los casos, nunca.

## 15. Riesgos

| Riesgo | Mitigación |
|---|---|
| El paso 1 se equivoca y todo lo demás obedece la lista mala | La lista no es una puerta; el paso 3 ve la pregunta original; la línea «Entendí» muestra el error al usuario |
| Un sinónimo guardado mal contamina respuestas futuras | La RPC valida el valor contra el catálogo; la respuesta avisa que guardó; la pantalla lo desactiva; `created_by` y fecha para auditar |
| Similitud de bigramas da candidatos absurdos | Umbral 0,6, máx. 5, y la respuesta siempre dice cuál usó |
| Los reintentos suben la latencia | Tope de 2 por turno; medición por fase; meta de p90 |
| Volver a construir un planificador por la puerta de atrás | Regla de diseño: ningún nodo rechaza un turno y el SQL conserva su libertad. Una revisión de cada fase busca puertas nuevas |

## 16. Lo que este documento no decide

- El texto exacto de los prompts de los pasos 1 y 4: se escriben en F1/F2 y se miden.
- Si el paso 3 sube a sol / low: se decide después de F2 con datos, no antes.
- Roles distintos de Gerencia: fuera de alcance, como en el plan de migración (D7).
