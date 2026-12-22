# Candidata 0.8.47 — Una sola vista, código solo de la pieza elegida y actualización automática

Base: 0.8.46 (`bbb1c12`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: tres capturas del uso real de la 0.8.46.

## 1. Muebles: solo el código de la pieza elegida

- El visor 3D muestra un único código, el de la pieza seleccionada. Antes ponía hasta 90 a la vez y tapaban el mueble.
- Tocar una pieza la selecciona, muestra su código y lleva al nombre en el listado.
- Con «Agrupar componentes iguales», el código aparece sobre la pieza que se tocó. Antes la selección saltaba a la primera del grupo.

## 2. Planos A4: un solo selector e interior con cotas por defecto

- «Interior / Exterior / Exterior + interior» está una sola vez, en la barra del dibujo. Define lo que se ve y lo que se imprime.
- El plano abre y se imprime en **Interior con las cotas totales** de alto, ancho y profundidad.
- Con «Exterior + interior» aparece un botón para mirar la otra vista. Los totales siguen yendo una vez, en el exterior.
- Las guías anteriores guardadas con dos vistas pasan a Interior al abrirlas, porque ese era el valor de fábrica y no se puede distinguir de una elección. Si se elige de nuevo «Exterior + interior», queda guardado (`modeChosen`).
- La sección de abajo pasa a llamarse «Frente y piezas ocultas».
- El editor web usa el mismo selector y el mismo valor por defecto, también al imprimir.

## 3. Actualización automática

- Un cambio en SketchUp se lee solo, también con cambios sin guardar. Conserva nombres, códigos, notas, frente, vistas, piezas ocultas y herrajes agregados a mano.
- Una pieza renombrada en SketchUp toma el nombre nuevo, salvo que se haya editado su nombre en la ventana sin guardar.
- Al salir de Materiales el modelo se analiza solo.
- Piezas, Herrajes y Maderera se releen después de cada actualización.
- Espera mientras se escribe, se arrastra, se pinta o hay una pregunta abierta, y también con la ventana plegada o en Materiales. En un modelo lento espera más entre lecturas (hasta 15 s).
- La franja «Análisis desactualizado» solo aparece si falla tres veces seguidas; ahí ofrece hacerlo a mano. Cada cambio posterior en el modelo da un intento más, sin sacar la franja hasta que funcione. Si nunca se pudo leer el modelo desde que se abrió la ventana, hay que tocar «Analizar».
- Si algo no se pudo conservar, se avisa.

## Pruebas nuevas

- Ruby: `modeChosen` en `guide_store_coverage_test.rb`.
- vitest: `tests/vista-interior-0847.test.ts`; se ajustaron las que daban por hecho las dos vistas por defecto.
- Playwright: en `actualizar-conservando.spec.ts`, actualización sin clics, espera mientras se escribe, tres intentos antes de avisar y generación que falla después de leer; se adaptaron las pruebas que tocaban la franja, el selector doble o los códigos de Muebles.

## Qué se conserva

- «Actualizar desde el modelo» a mano, «Descartar y actualizar» con su pregunta, el formato del CSV y del paquete de obra.

## Límites y pendientes

- Falta SketchUp real, sobre todo el tiempo que tarda cada lectura en un modelo grande y si molesta mientras se modela.
- **Una guía guardada con «Exterior + interior» en la 0.8.47 no la abre la 0.8.46 ni una anterior.** Actualizar todas las PC del taller.
- Si la guía ya estaba guardada, su nombre sigue ganando sobre un cambio posterior en SketchUp, como en versiones anteriores.
- Sigue el tope de 200.000 vértices o triángulos del análisis.
