# Candidata 0.8.59 — El material se crea aunque SketchUp no escriba la miniatura

Base: 0.8.58 (`230e292`). Estado: **la autoprueba pasó completa en SketchUp 26.2 (15 de 15, 28/12/2026); faltan las comprobaciones a mano y la producción no está aprobada**.

Origen: el primer informe real de la autoprueba (SketchUp 26.2, Windows, 28/12/2026). Pasaron 8 comprobaciones, falló «Crear e instalar materiales» y otras 6 no se pudieron probar porque dependen de esa.

## Qué fallaba

Al crear un material desde una foto, la extensión le pide a SketchUp la miniatura. Con la imagen de la prueba (32 × 32 px) SketchUp no la escribió, y el material no se creaba: «No se pudo generar la miniatura del material real.»

La causa no se conoce. Se supuso que SketchUp no escribía miniaturas más grandes que la imagen, pero en la segunda corrida tampoco la escribió a 32 px, el mismo tamaño. No se midió con fotos grandes. El arreglo no depende de la causa.

## Qué cambia

1. Si SketchUp no escribe la miniatura, la extensión la arma con la misma foto, por el mismo camino que la vista previa. El material se crea igual.
2. Lo mismo al ajustar la escala o girar la textura de una foto.
3. Al sumar a la biblioteca un material que ya está en el modelo, la miniatura sale de su textura.
4. La autoprueba anota qué tamaños de miniatura escribe SketchUp.

El TXT, las medidas, los nombres y los herrajes no cambian.

## Límites conocidos

- Si la foto tampoco se puede leer, el material no se crea y el modelo y la biblioteca quedan como estaban.
- La autoprueba usa piezas simples y materiales de prueba: no reemplaza comparar las medidas de un mueble real.

## Pruebas

- Dentro de SketchUp 26.2.243, Windows, plantilla en milímetros: 15 pasan, 0 fallan. Incluye pintar placas y cantos, quitar cantos, girar la veta y el TXT, que en la 0.8.58 no habían podido correr.
- Resultado local: 1039 pruebas unitarias, 429 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
