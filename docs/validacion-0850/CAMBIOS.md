# Candidata 0.8.50 — Trabas y confusión de la revisión por sección, y zócalos a lo largo

Base: 0.8.49 (`bfac7fe`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: la segunda parte de la revisión de las ocho secciones (lo que traba o confunde), más el pedido del taller de que la veta de los zócalos vaya a lo largo.

## Zócalos

1. **Veta a lo largo** por el nombre visible de la pieza en SketchUp («Zócalo», «Zócalos», «VF M7 Zócalo»; «contrazócalo» no). Vale en Piezas, pedido, TXT, optimización, textura y PDF. La veta elegida a mano manda.

## Muebles y actualización

2. **«Actualizar desde el modelo»**, «Marcar todos» y «Usar selección» releen la guía abierta sin cerrarla. Piezas, Herrajes y Maderera hacen la misma actualización; antes podían pedir que se actualizara y no hacer nada.
3. **«Generar guías»** conserva lo editado sin preguntar, y relee el modelo si estaba desactualizado.
4. **Pieza renombrada en SketchUp después de guardar:** la guía toma el nombre nuevo, lo avisa y permite volver. Antes se pisaba al guardar. Un nombre escrito en la ventana gana.
5. La tabla de piezas empieza más arriba, la pieza tapada se resalta sola y «Revisar» va primero en los cantos.

## Materiales

6. El aviso de un material pintado en cantos abre directamente su ficha, o la crea ya como Canto.
7. Traer los materiales del modelo a la biblioteca no duplica fichas.
8. Los cantos compatibles se eligen en la ficha de la placa. La ficha desde foto lleva SKU automático y solo el espesor escrito (sin escribirlo, la lista estándar), y conserva los datos al cambiar la foto.
9. Cerrar una ficha con cambios pregunta antes de descartar. La descripción acepta varios renglones.

## Planos A4

10. **«Guardar y exportar»** cuando el PDF necesita la guía guardada. Nunca guarda solo.
11. Cada error de la hoja lleva al control que hay que corregir, si existe. Los consejos salen solo si alcanzan.
12. Una nota sobre una pieza que no se ve ya no frena el PDF: sale con la aclaración y se avisa cuál es.
13. Queda claro qué exporta todos los muebles y qué solo el que está a la vista.
    La hoja espera a leer los herrajes: antes podía mostrar una versión previa sin ese cuadro.

## Pintar y Dibujar pieza

14. Los errores salen debajo del material activo. El cuentagotas pasa solo a pintar, sin pintar hasta el próximo clic. El buscador no exige acentos, orden ni espacios. «Vista» y «Cuentagotas» pasaron al menú «···».
15. Dibujar pieza redondea el mouse a 1 mm, acepta el espesor con Enter o doble clic, entiende `600x400` y avisa si el módulo está copiado. En un grupo espejado la pieza sale para arriba.

## Piezas, Herrajes y Maderera

16. El CSV filtrado lleva solo los herrajes de sus piezas, y no sale con un listado sin releer.
17. Una pieza que solo entra girada lo dice y lleva a su fila. Nunca se gira sola.
18. **Correderas siempre por par**, también las agregadas a mano. El largo no supera la caja del cajón, si se puede medir.
19. Maderera se actualiza sin cerrar el material abierto y avisa qué TXT guardado quedó viejo.

## Pruebas

- Nuevas: `muebles-0850`, `planos-0850`, `hardware-0850`, `smart-paint-model`, `actualizar-0850`, `materiales-0850`, `pintar-0850` y `piezas-maderera-0850`, más casos en Ruby.
- Cambiadas las que fijaban lo anterior: cierre de la guía al actualizar, pregunta al generar, textos de la hoja A4, totales de Piezas y Herrajes, y menú de la paleta.
- 44 casos de TXT comparados contra la 0.8.49: 40 iguales. En los otros 4 cambia solo la línea del zócalo con veta (`100 2000` → `2000 100`, con su canto).

## Límites

- **Una corredera agregada a mano con cantidad 2 ahora se lee como 2 pares.** No se convirtió nada: hay que revisar las cargadas por unidad.
- Un zócalo ya pintado no se reorienta solo. Renombrar solo en la guía, sin pasar el nombre a SketchUp, no cambia la veta.
- Las fichas que ya estaban duplicadas siguen ahí.
- El aviso de TXT viejo se pierde al salir de Maderera.
- En Interior, la profundidad total incluye las puertas, como antes.
- Falta confirmar en SketchUp para Windows que, al elegir una muestra, el teclado vuelva al modelo; el orden entre Enter y lo escrito en Dibujar pieza; y el grupo espejado.
