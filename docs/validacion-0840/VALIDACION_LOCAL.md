# Comprobación local de 0.8.40

1. Instalá `dist/PlanosSanto-0.8.40-candidata.rbz` y reiniciá SketchUp.
2. Trabajá sobre copias.
3. Siguen vigentes los pasos de 0.8.37 a 0.8.39.

## El plano con la textura real

1. **Textura propia de la cara.** En un mueble con placas pintadas con un material de foto (melamina con veta), generá las guías y abrí Planos A4.
   - El visor y la hoja muestran la veta, no un color liso.
   - La veta va en la misma dirección que en SketchUp, en el frente y en los laterales.
2. **Textura heredada.** Pintá un grupo o componente entero (no sus caras) con una textura y generá. La veta tiene que verse a la misma escala que en SketchUp.
3. **Veta girada.** En una pieza con la veta girada con «Veta» de Piezas o con Posición de textura, el plano la muestra girada igual.
4. **Exportar PDF A4.** El PDF guardado muestra las texturas. Imprimilo al 100 % y revisá que la veta se lea.
5. **Sin textura.** Un material de color liso se ve igual que en 0.8.39.
6. **Textura que no se puede leer.** Una textura TIFF o muy pesada (más de 8 MB) queda con su color y sin aviso de error.
7. **Peso.** Anotá el tamaño del PDF de un mueble con 2 o 3 texturas.

## Regresión

- Las guías, las cotas, las notas y la tabla de piezas del PDF, iguales que en 0.8.39.
- Generar las guías no se vuelve notablemente más lento con varias texturas.
