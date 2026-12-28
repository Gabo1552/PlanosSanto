# Candidata 0.8.60 — Más simple

Base: 0.8.59 (`ebdc377`), con la autoprueba completa en SketchUp 26.2 (15 de 15) y Largo y Ancho comparados a mano en Piezas, Planos A4, PDF y TXT (28/12/2026). Estado de esta candidata: **pendiente de comprobar en SketchUp**.

Mismo trabajo, con menos texto y menos botones. El TXT, las medidas, los nombres y los herrajes no cambian.

## La hoja impresa

1. El corte se imprime solo cuando no es el Largo × Ancho de la fila. Antes se repetía en todas: «2400 · 580 · … · corte 2400 × 580».
2. En la hoja 2, la columna «Corte» aparece solo si algún corte es distinto. El lugar queda para el nombre.
3. «Medidas en mm» va una vez, arriba, y «Imprimir al 100 % · No medir sobre el dibujo» una vez, abajo.
4. Debajo del dibujo queda solo lo que el dibujo no dice: cotas ocultas, profundidad que incluye puertas o frentes, y línea de trazos de una pieza tapada. Si ocultás a mano una sola cota, la hoja ya no cuenta cuántas quedan («2 TOTALES»); si las ocultás todas, lo sigue avisando.
5. Si no hay notas, avisos ni cantos que explicar, no sale el título suelto y el dibujo usa ese lugar.

## Las pantallas

1. Un solo botón oscuro por sección, el del paso que sigue: «Generar guías» en Muebles (con la guía hecha, «Guardar guía»), «Exportar CSV» en Piezas, «Colocar en el modelo» en Herrajes, «Exportar todos los TXT…» en Maderera y «Exportar PDF A4» en Planos A4. Los otros botones siguen, en blanco.
2. «Actualizar desde el modelo» pasa a **⋯ Opciones**. La extensión ya se actualiza sola; el botón queda para cuando algo no coincide.
3. Ese botón aparece a la vista cuando es lo que toca hacer: si cambiaste de archivo en SketchUp, si falló una lectura o si un aviso lo pide.
4. Si no se pudo volver a leer el modelo, Piezas no exporta ni imprime el listado viejo. Antes pasaba solo con el botón de Piezas; ahora, también cuando falla la actualización automática. Se destraba al actualizar o al generar las guías de nuevo.

## Planos A4

1. Al abrirla arma las guías de los muebles elegidos, como ya hacían Piezas, Herrajes y Maderera.
2. Si no hay muebles elegidos o algo falla, lo dice y ofrece el botón ahí mismo.

## Límites conocidos

- En Planos A4 ya no se ve la lista de muebles antes de generar: se eligen en Muebles.
- Con cambios sin guardar, «Actualizar desde el modelo» pregunta siempre si los conservás o los descartás. En Piezas, Herrajes y Maderera antes los conservaba sin preguntar.

## Pruebas

- Resultado local: 1044 pruebas unitarias, 435 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Las pantallas y el PDF se probaron con dobles de SketchUp, no dentro de SketchUp.
