# Diseño — principios de Escocia OS

Lee esto antes de crear o cambiar una pantalla. Son los **principios y las decisiones firmes**. Los valores y las
recetas viven en dos documentos, y aquí no se repiten:

- [`sistema-visual.md`](./sistema-visual.md) — tamaños de texto, densidad, móvil y tablas.
- [`../src/guidelines/Guidelines.md`](../src/guidelines/Guidelines.md) — cómo compila el CSS, tokens, navegación y diálogos.

## Principios

1. **Se diseña para el celular al sol.** Buena parte de la captura ocurre en el lote. En móvil el texto sube un
   escalón y lo que se toca mide 44 px o más. Una pantalla no está lista hasta verla a 375–390 px.
2. **La respuesta primero.** El dato que la persona vino a buscar va arriba y grande. Lo demás acompaña.
3. **Cinco estados, no uno.** Cargando, con datos, vacío de verdad, sin dato y error se ven distintos. Un error de
   lectura **nunca** se parece a un vacío: ofrecer «cargar inventario inicial» por un fallo de red duplicaría cabezas.
4. **`—` no es `0`.** Lo que no se midió se muestra como `—`. El cero se reserva para lo que se midió y dio cero.
5. **La edad del dato se ve.** Un número de hace 38 días no puede leerse como uno de hoy.
6. **Un recurso, un componente.** Primero `src/components/ui/` y `src/components/shared/`. Si no alcanza, mejora el
   que existe; no escribas otro al lado.
7. **La consistencia se decide, no se copia.** Si dudas, manda la regla escrita y no la pantalla vecina. Dos cosas
   pueden verse distintas cuando su contenido lo pide.
8. **Lo que destruye o cruza dinero se confirma**, y dice qué va a pasar con cifras: «saldrán 12 cabezas de…».
9. **Nada falla en silencio.** Cada acción termina en un resultado visible o en un mensaje que dice qué hacer.
10. **Sobrio.** El olivo señala acción y selección. Sin degradados en la navegación ni adornos que compitan con el dato.

## Decisiones firmes

| Tema | Decisión |
|---|---|
| Texto | Cinco escalones. En móvil no se usa el de 12 px |
| Tablas | `ui/table.tsx`. Debajo de 640 px, tarjetas. Una matriz real sí desplaza, con la primera columna fija |
| Filtros y pestañas | Si no caben en una línea a 375 px, van en un desplegable |
| Página | Nunca desborda en horizontal |
| Diálogos | `Dialog` con `size`, y el contenido dentro de `DialogBody` |
| Números | Formato colombiano: miles con punto, plata sin decimales, millones abreviados (`$95M`, `2.000M`), sin `COP`. Solo con `src/utils/format.ts` |
| Campos numéricos | El scroll no puede cambiar el valor |
| Fechas | «Hoy» es la fecha local (`obtenerFechaHoy()`), nunca UTC |
| Color | Tokens de `globals.css`, nunca hex en un componente. La paleta no cambia sin decisión del dueño |

## Cómo escribe la interfaz

- Español claro, de tú: «Elige el potrero». Nunca voseo.
- La misma palabra para la misma cosa. En Ganado es «potrero»; «lote» es otro nivel.
- El botón nombra la acción: «Registrar venta», no «Aceptar».
- Un error dice qué pasó y qué hacer. No muestra códigos ni nombres de tablas.
- Una etiqueta no promete lo que el dato no es: «Último peso», no «Peso promedio».

## Antes de dar una pantalla por terminada

1. Verifícala con la skill [`verify`](../.claude/skills/verify/SKILL.md) en escritorio y móvil.
2. Mírala vacía, con error, con muchos datos y con nombres largos.
3. Úsala solo con teclado: el foco se ve y el orden tiene sentido.
4. Mírala con el rol que menos ve.

## Preguntas abiertas

Las decide el dueño.

- **Contraste.** WCAG AA pide 4,5:1 para texto normal. Medido el 2026-12-24 sobre blanco: olivo `#73991C` 3,3:1 (y
  2,8:1 sobre el fondo del ítem activo), café al 60 % 3,9:1 y al 50 % 3,0:1. El olivo oscuro `#5f7d17` sí pasa, con
  4,7:1. ¿Se usa el oscuro para texto y botones? Al sol importa más que en una oficina.
- **Espaciado** entre secciones y tarjetas: no hay regla escrita.
- **Radios de borde**: conviven `rounded-md`, `rounded-lg` y `rounded-xl` sin criterio.
