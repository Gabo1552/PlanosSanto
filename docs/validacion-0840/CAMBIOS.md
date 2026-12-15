# Candidata 0.8.40 — el plano con la textura real del material

Base: 0.8.39 (`d996765`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API. Solo lee el modelo (no escribe atributos, geometría ni nombres).

## Qué había

El plano A4 (PDF y visor de Planos A4) pintaba cada cara con `material.color`. En un material con textura, ese color es el promedio que calcula SketchUp: un tono parecido, sin la veta ni el dibujo de la placa.

## Cambio

- **Coordenadas de la textura en la exportación.** El exportador manda, para cada triángulo de una cara texturada, las coordenadas UV de su lado de adelante (`faceUVs`). Aplica a la textura propia de la cara y a la heredada del grupo o componente.
  - Con textura propia, SketchUp ya da la UV en unidades de textura.
  - Con textura heredada, la UV viene en pulgadas y se divide por el tamaño de la textura.
- **La imagen de cada textura.** Una acción nueva, `material_textures` (archivo `texture_images.rb`, solo lectura), escribe la textura con `Texture#write` en una carpeta temporal propia. Se pide coloreada, como la pinta SketchUp. La devuelve si es PNG, JPEG, GIF, BMP o WebP.
  - Topes: 8 MB por imagen y 30 MB en total.
  - Lo que no cumple queda en `skipped`.
- **El editor la prepara.** Al generar las guías pide las imágenes de los materiales texturados. Las achica a 1024 px y las pasa a JPEG con fondo blanco.
- **El PDF dibuja la textura.** Cada cara texturada lleva la imagen recortada a su contorno y repetida en mosaico según sus UV. Encima va el mismo sombreado que tenía el color plano. La imagen se embebe una sola vez por material.
- **El visor de Planos A4 también:** un patrón SVG por cara con el mismo mapeo. Coincide con el PDF.
- **Siempre hay salida de color:** la cara se pinta con el color del material, como antes, en estos casos:
  - el material no tiene textura;
  - faltan las UV o vienen degeneradas;
  - SketchUp no da la imagen o el PDF no la lee;
  - la textura es tan chica frente a la cara que harían falta más de 400 repeticiones.
  
  Ninguno de estos casos bloquea las guías ni muestra un error.

## Pruebas nuevas

- `sketchup_offline/test/texture_export_test.rb` (9):
  - la pintura y las medidas piden solo geometría (sin UV);
  - UV propia dividida por Q;
  - UV heredada dividida por el tamaño de la textura;
  - triángulo invertido;
  - cara de color sin UV, aunque herede textura;
  - caras mixtas;
  - UV inservible;
  - imágenes por contenido, coloreadas, salteadas (TIFF, sin textura, inexistente);
  - pedidos inválidos y tope de tamaño.
- `tests/plano-textura.test.ts` (6):
  - la matriz lleva las UV de las esquinas a sus puntos en pantalla;
  - dos texturas corridas en un mismo plano no se funden;
  - sin UV o sin textura todo queda como antes;
  - el PDF embebe la imagen una vez, recorta cada cara y, rasterizado, muestra la textura en lugar del gris promedio;
  - imagen ilegible o textura diminuta: color plano.
- `tests/textures-loader.test.ts` (2): un pedido por material en tandas de 200, reintento de la tanda que falló, lo salteado no se vuelve a pedir, y el respaldo sin lienzo.
- `tests/offline/plano-textura.spec.ts` (2), sobre la UI empaquetada y el controlador Ruby con dobles:
  - el visor de Planos A4 y el PDF exportado dibujan la textura;
  - sin imagen, quedan el color y ningún aviso de error.
- Revisado además a ojo con una textura de vetas sintética: el PDF y el visor SVG coinciden en la orientación de la veta en cada cara.

## Encontrado por la batería antes de entregar

- Los dobles de pintura y veta con materiales texturados rechazaban el pedido de UV: los dobles compartidos ahora aceptan `Face#mesh(1)` como la API real.
- La pintura (`NativePaint`) debía pedir solo geometría, pero el parámetro quedaba tapado por una variable local del mismo nombre. Se corrigió (`with_uvs: false`) y lo cubre una prueba nueva.

## Qué se conserva

- Los materiales sin textura, el web y todo lo que no es el dibujo del plano, sin cambios. Pintar no pide UV: rinde igual que en 0.8.39.
- El documento exportado solo suma `faceUVs` en las mallas texturadas. Un modelo sin texturas exporta lo mismo que en 0.8.39.

## Límites

- **Escala de lo heredado, a validar en SketchUp:** que la UV de una cara sin material propio venga en pulgadas es lo documentado por la comunidad, no por la API. Si una pieza pintada a nivel grupo o componente sale con la veta estirada o a otra escala, avisá.
- **Texturas proyectadas o distorsionadas:** se toma el mapeo afín de cada cara. Una textura con «posición» deformada (Q distinto de 1 que varía en la cara) puede salir aproximada.
- **Peso del PDF:** cada textura usada suma su JPEG (hasta 1024 px) una vez.
- **Lado de adelante:** el plano dibuja el material del frente de cada cara, como antes.
- **Simulado:** falta probar en SketchUp real con un modelo del taller y sus texturas.

Ver `RESULTADOS.json` y `VALIDACION_LOCAL.md`.
