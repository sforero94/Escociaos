# Producto — principios de Escocia OS

Lee esto antes de proponer, diseñar o cambiar una función. Dice **para quién es, qué problema resuelve y cómo
se decide**. El detalle de cada módulo vive en su contrato (ver [`README.md`](./README.md)). Si un plan viejo
contradice este documento, pregunta: no elijas por tu cuenta.

## Qué es

El sistema operativo de una empresa agropecuaria familiar en Colombia: aguacate Hass con certificación GlobalGAP,
un hato lechero, ganado de ceba y las finanzas de todo. Lo usa un equipo interno pequeño. **No es un producto para
vender**, así que no se construye para clientes imaginarios.

Un número equivocado en Finanzas o un chequeo perdido es peor que una pantalla fea. Esa es la vara para toda
prioridad y toda severidad.

## Para quién

| Quién | Dónde está | Qué necesita |
|---|---|---|
| **Gerencia** | Escritorio y celular | Decidir. Entra a mirar, no a capturar. Es la única que ve todo |
| **Administración** | Oficina y campo | Capturar gastos, ganado y hato sin digitar dos veces |
| **Campo** (monitoreo, labores, ordeño, bodega) | En el lote, al sol, con mala señal | Reportar en segundos, casi siempre por Telegram |
| **Verificador** | Finca | Comprobar que lo registrado es cierto, sin depender de quien lo registró |

## Principios

1. **El sistema se adapta al trabajo real.** Si un proceso en papel funciona, se captura sin deformarlo. El conteo
   mensual de bodega ya era bueno: por eso entra por nota de voz y no por un formulario de 226 productos.
2. **Cero carga nueva para quien captura.** Si falta un dato, el sistema se lo pregunta a quien está en el sitio.
   No agrega columnas al trabajo de otra persona.
3. **«Sin dato» nunca es cero.** «No vendimos» y «no lo registramos» son hechos distintos y llevan a decisiones
   distintas. Aplica a pantallas, reportes, alertas y a Esco.
4. **Una pregunta, un número.** Dos pantallas no pueden contestar distinto sobre lo mismo. La regla vive en un solo
   motor; si hay copias, una prueba de paridad las amarra.
5. **La máquina propone, la persona confirma.** Fotos, voz y archivos pasan por una vista previa. Una celda ilegible
   queda vacía y marcada, nunca adivinada.
6. **Quien cuenta no es quien custodia ni quien aprueba.** Ningún atajo puede juntar esos tres papeles.
7. **Todo registro dice quién y cuándo ocurrió.** La fecha del hecho y la fecha de captura son dos datos.
8. **Una alerta existe solo si alguien puede actuar.** Si no hay nada que reportar, no hay mensaje. Una alerta con
   datos malos cuesta la confianza de quien la recibe.
9. **Las reglas contables y agronómicas son del dueño.** Cambiarlas es una decisión de negocio, no un refactor.
10. **Se mide y se retira.** Lo que nadie usa sale. «Acciones recomendadas» se retiró y la reemplazó Novedades.

## Cómo se decide si algo se construye

Cuatro respuestas, por escrito, antes del código:

1. **¿Quién lo va a usar, y qué decisión o tarea cambia?** Nombra el papel, no «los usuarios».
2. **¿Qué evidencia hay?** Una medición en producción o algo que el dueño contó. Una suposición se dice como tal.
3. **¿De dónde sale el dato, y quién lo captura hoy?** Si nadie lo captura, ese es el problema por resolver primero.
4. **¿Qué se ve cuando falta el dato?** Si la respuesta es «0» o «vacío», el diseño no está listo.

Las funciones nuevas las aprueba Gerencia. Las automatizaciones no crean superficies nuevas sin esa aprobación.

## Lo que no hacemos

- No prorrateamos gastos entre negocios para que una utilidad «cierre».
- No fabricamos una historia que el modelo de datos no guarda. Ejemplo: la etapa del ganado no tiene historia.
- No mezclamos el hato lechero con el ganado de ceba: son negocios distintos.
- No duplicamos una captura para llenar un reporte.
- No ponemos en el tablero algo que se lee una vez y después es ruido.

## Preguntas abiertas

Las responde Gerencia. Mientras tanto, nadie las da por resueltas.

- ¿Cuál es la **medida de éxito** del sistema? Hoy hay métricas por módulo, ninguna general.
- ¿Qué debe funcionar **sin señal** en la finca? Hoy la respuesta es papel, foto y Telegram.
- ¿Qué parte de la evidencia de **GlobalGAP** debe salir del sistema y cuál sigue en papel?
