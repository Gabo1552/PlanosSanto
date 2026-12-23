# Candidata 0.8.48 — Los cantos siempre a la vista en Muebles

Base: 0.8.47 (`f1407dd`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: una captura del uso real, con la tabla de Muebles sin ningún canto.

## Qué había

La fila quedaba vacía, sin explicación, en cuatro casos:

1. Se tocaba «Actualizar desde el modelo» y se volvía a generar el mismo mueble sin cambios. **Error reproducido:** la ventana creía que ya tenía los cantos y no los pedía de nuevo.
2. La lectura de cantos fallaba. El error no se mostraba.
3. El modelo entero pasaba los topes de la lectura de materiales (por ejemplo, 100.000 caras o 600.000 puntos), aunque lo pesado estuviera fuera de los muebles elegidos. Todos los cantos quedaban sin leer, también en Maderera.
4. Los cuatro lados quedaban sin leer: canto pintado con un material que no es de tipo canto, pieza con calados o pieza sin pintar.

La captura no permite saber cuál de los cuatro fue.

## Cambio

- **Muebles** muestra el rectángulo de cantos en todas las filas, con uno de estos textos:
  - rojo: lado con canto, con su nombre;
  - ámbar cortado, «Revisar»: hay algo pintado que Maderera no toma como canto, con el nombre del material;
  - «Sin canto»: lados sin pintar o con el mismo material que la placa;
  - gris cortado, «Cantos sin leer».
- Si hay cantos pintados con un material que no es de tipo canto, una línea arriba de la tabla lo nombra y lleva a Materiales. Al volver, los cantos se leen otra vez.
- Si la lectura falla, se ve el motivo y el botón «Leer cantos».
- En una pieza con calados se muestra el canto pintado. Maderera la sigue tratando como no rectangular.
- **Muebles, Piezas y Maderera** leen solo los muebles de la guía. Lo pesado del resto del modelo ya no deja los cantos sin leer.

## Pruebas nuevas

- Ruby: `ocl_capture_test.rb` (lectura acotada a los muebles, igual a la completa para esas piezas y sin gastar topes en el resto) y `cutlist_test.rb` (motivo de cada lado sin leer, mirando frente y dorso de la cara, y copias con distinta pintura).
- vitest: textos y colores de cada caso en `muebles-0843.test.ts`.
- Playwright: volver a generar sin cambios (falla con el código de la 0.8.47), lectura que falla y reintento, y material que no es de tipo canto, en `muebles-0843.spec.ts`.
- `chromium88-compat.spec.ts` acepta `flow-start`, el nombre que Chromium 159 da a `flex-start`. La 0.8.47 falla igual con ese navegador; no cambia el producto.

## Qué se conserva

- El estado de cada lado, las tiras de canto, el CSV, el paquete de obra y las reglas del TXT. Un lado en «Revisar» sigue saliendo sin canto en el TXT.
- Única diferencia en las filas de Piezas: dos copias del mismo componente con distinta pintura en lados sin leer ahora van en filas separadas.

## Límites y pendientes

- Falta SketchUp real.
- **En un modelo que pasaba los topes, el TXT de Maderera puede cambiar:** ahora lleva cantos que antes salían en 0. Revisarlo antes de pedir.
- Si el canto se pintó con el mismo material que la placa, no se puede distinguir y dice «Sin canto».
- Siguen los topes de lectura, ahora solo sobre los muebles elegidos.
