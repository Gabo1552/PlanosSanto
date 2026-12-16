# Comprobación local de 0.8.41

1. Instalá `dist/PlanosSanto-0.8.41-candidata.rbz` y reiniciá SketchUp.
2. Trabajá sobre copias.
3. Siguen vigentes los pasos de 0.8.37 a 0.8.40.

## Herrajes

1. En el riel aparece «Herrajes» después de Piezas. Abrilo con un mueble que tenga una Puerta y un Frente cajón: están las bisagras, correderas y tiradores calculados.
2. «+ Agregar herraje»: agregá una ficha de la biblioteca y un «Otro» con nombre libre («Tornillo 4 × 16», 24). Cambiá una cantidad y quitá uno con ✕.
3. «Guardar guía» (Ctrl+S), cerrá y volvé a abrir el modelo: lo agregado sigue ahí.
4. Piezas → Exportar (CSV): están las filas «– agregado a mano». «Más» → Paquete de obra: el archivo se genera.
5. «Colocar en el modelo» y «Más» → «Quitar del modelo» funcionan como en 0.8.37.

## Nombre en instancia y definición

1. Componente único: renombralo desde la guía. En Info. de entidad, Instancia y Definición muestran el mismo nombre. Ctrl+Z lo revierte.
2. Cuatro copias del mismo componente: renombrá solo una. Esa queda con definición propia con el nombre nuevo; las otras tres siguen con la original y su nombre. Un solo Ctrl+Z deja todo como estaba.
3. Guardá la guía sin cambiar nombres: ninguna definición cambia.
4. Nombre ocupado por otra definición: la definición queda «Nombre#1» y la instancia con el nombre exacto, sin aviso.
5. Pincel → «Renombrar pieza…» y Dibujar pieza: instancia y definición con el mismo nombre.
6. Después de renombrar y separar: los herrajes colocados y la guía siguen reconociendo las piezas; OpenCutList lista el nombre nuevo.

## Maderera

1. Con placas pintadas de Materiales, abrí Maderera y un material: la placa se ve grande, con medidas, refilado, sobrante y piezas con letra y medida.
2. Con varias placas: las miniaturas con % saltan de placa. Clic en una letra de la leyenda la resalta en la placa.
3. «Ajustes de corte» arranca cerrado; cambiá el disco y verificá que el resultado se recalcula.
4. Exportar TXT por placa y «Exportar todos los TXT…»: iguales que en 0.8.40.

## Pintura

1. Pintar piezas: pasá el cursor sobre una pieza ya pintada. El globo muestra «Placa: <material actual>» con muestra y debajo «→ <material elegido>».
2. Pieza sin material: «Sin pintar». Grupo pintado entero: «· heredado». Material sin ficha: «· sin ficha». Misma placa: «✓ Ya tiene este material».
3. Pintar cantos: muestra el canto actual del borde apuntado.
4. El globo se lee nítido al 100, 125 y 150 % de escala y no tapa la barra ni la tira; se da vuelta cerca de los bordes.
5. El movimiento sigue fluido en un modelo grande con texturas.
6. Barras y tira en azul marino: decidir si gusta frente al marrón anterior.

## Interfaz

1. Recorré Inicio, Materiales, Muebles y Planos A4 a 1000 y 1366 px: sin scroll horizontal, una acción principal por sección.
2. Materiales → «Herramientas ▾» abre las herramientas de materiales.
3. Muebles: los botones agrupados del visor 3D (girar, mover, orientación, zoom) funcionan.

## Regresión

- Generar guías, PDF A4, CSV, paquete de obra y TXT, iguales que en 0.8.40.
- Pintar placas y cantos aplica igual que antes.
