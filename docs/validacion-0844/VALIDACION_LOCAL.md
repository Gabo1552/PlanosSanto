# Comprobación local de 0.8.44

1. Instalá `dist/PlanosSanto-0.8.44-candidata.rbz` y reiniciá SketchUp.
2. Trabajá sobre copias.
3. Siguen vigentes los pasos de 0.8.37 a 0.8.43.

## CSV y paquete de obra

1. Poné el mismo nombre a dos muebles. En Piezas aparece «Revisá antes de exportar»; «Ir a nombrar» abre ese mueble en Muebles.
2. Exportá el CSV: la columna «ID mueble» separa los dos muebles. Exportá el paquete de obra: `muebles[].id` coincide con esa columna.
3. Revisá en el CSV las columnas «SKU», «Unidad» (`par` en correderas), «Veta» y las cuatro de canto por lado; compará los lados con lo pintado en el modelo.
4. Abrí el CSV en Excel: las 13 primeras columnas siguen igual.
5. Dejá un grupo con nombre por defecto («Grupo#…») y generá guías: aparece el aviso.
6. Analizá un mueble que contenga otros (o uno de más de 3 m): aparece el aviso de mueble imposible, sin bloquear.

## Maderera

1. Con piezas nombradas «M03·P01 Lateral», generá el TXT: el detalle conserva el código.
2. Motor Experto: la referencia dice «Refilado 10 mm arriba e izquierda» y el dibujo deja libre esa franja.
3. Cambiá «Sobrante de canto por tira mm» y mirá «Metros netos / Con sobrante / A comprar».
4. Dejá un canto sin ficha: el estado dice «TXT listo · 1 canto sin vincular».
5. Un pedido cuya última placa quede casi vacía: aviso con las piezas que la ocupan.
6. Importá el TXT en el sistema de la maderera.

## PDF A4

1. Un mueble con puertas y cajones: la hoja 1 muestra «HERRAJES» con las mismas cantidades que la sección Herrajes.
2. Un mueble con muchas piezas: primero se achican las notas; si faltan pocas filas, aparece la hoja 1b con «Siguen en la hoja 1b…» y cada código figura una sola vez.
3. Con «Agrupar componentes iguales», una fila que junta piezas con nombres distintos muestra «Nombre 1 / Nombre 2».
