# Candidata 0.8.59 — El material se crea aunque SketchUp no escriba la miniatura

Base: 0.8.58 (`230e292`). Estado: **pendiente de validación real; producción no aprobada**. El arreglo se probó con dobles de la API, no dentro de SketchUp.

Origen: el primer informe real de la autoprueba (SketchUp 26.2, Windows, 28/12/2026). Pasaron 8 comprobaciones, falló «Crear e instalar materiales» y otras 6 no se pudieron probar porque dependen de esa.

## Qué fallaba

Al crear un material desde una foto, la extensión le pide a SketchUp la miniatura. Con la imagen de la prueba (32 × 32 px) SketchUp no la escribió, y el material no se creaba: «No se pudo generar la miniatura del material real.»

Lo más probable es que SketchUp no escriba una miniatura más grande que la imagen. **No está confirmado**: no figura en la documentación que se pudo consultar.

## Qué cambia

1. Si SketchUp no escribe la miniatura, la extensión la arma con la misma foto, por el mismo camino que la vista previa. El material se crea igual.
2. Lo mismo al ajustar la escala o girar la textura de una foto.
3. Al sumar a la biblioteca un material que ya está en el modelo, la miniatura sale de su textura.
4. La autoprueba anota qué tamaños de miniatura escribe SketchUp, para confirmar la causa.

El TXT, las medidas, los nombres y los herrajes no cambian.

## Límites conocidos

- Si la foto tampoco se puede leer, el material no se crea y el modelo y la biblioteca quedan como estaban.
- La pintura, la veta y el TXT todavía no se probaron dentro de SketchUp: dependían de esta comprobación.
- Resultado local: 1039 pruebas unitarias, 429 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
