# Comprobación local de 0.8.42

1. Instalá `dist/PlanosSanto-0.8.42-candidata.rbz` y reiniciá SketchUp.
2. Trabajá sobre copias.
3. Siguen vigentes los pasos de 0.8.37 a 0.8.41.

## Salidas con los nombres de la ventana

1. Abrí un modelo sin guía guardada → Piezas → Exportar (CSV): la columna Código trae P01, P02… (o M01·P01 con módulo), igual que el PDF.
2. En Muebles, renombrá una pieza y el mueble **sin guardar**. Piezas, el CSV, «Más» → Paquete de obra y el TXT de Maderera muestran los nombres nuevos.
3. Estando en Piezas, Ctrl+S: el listado se vuelve a leer y el CSV siguiente sigue con códigos.
4. Herrajes: renombrá una pieza «Puerta» sin guardar; aparecen las bisagras. Agregá un herraje a mano, andá a Piezas y volvé: el aviso «Herrajes agregados sin guardar» sigue; Guardar guía lo apaga.

## Pincel

1. Hacé un componente con 2 piezas y copialo 2 veces. Con el pincel, clic derecho en una pieza de adentro → «Renombrar pieza…»: pregunta «…tiene 3 copias. Se va a renombrar en las 3. ¿Seguir?». Con «No» nada cambia; con «Sí» cambia en las 3 y un Ctrl+Z lo revierte. Lo mismo con «Ocultar esta pieza».
2. En ese módulo copiado, modo «Solo esta», pasá el cursor por una pieza: el globo avisa que hay que hacer único el módulo.
3. Colocá herrajes (Herrajes → Colocar). Con el pincel, «Resaltar lo que falta pintar»: las bisagras no salen en rojo. Apuntá una bisagra: dice que es un herraje.
4. Con 1 o 2 materiales recientes, apretá 5 o 6: no se instala nada.
5. Activá la transparencia (clic derecho o paleta), salí con Esc: vuelve al estado anterior. Guardá y reabrí: no quedó activada.
6. Pintá una pieza: el resultado queda unos segundos en la barra de estado de SketchUp.
7. Mantené Alt (cuentagotas), hacé Alt+Tab y volvé: al mover el mouse vuelve a pintar (si SketchUp informa Alt en Windows).

## Dibujar pieza

1. Dibujá tres piezas: en Info. de entidad, instancia y definición dicen «Pieza 1», «Pieza 2», «Pieza 3». Confirmá que SketchUp no agrega «#1» a la definición.

## PDF A4

1. Un mueble de 1200,5 mm de ancho: el PDF se genera y la medida se lee «1200,5».
2. Un mueble con lista larga (hoja 1b): el encabezado y el pie dicen «Hoja 1b (2 de 2)».
3. Paquete de obra de un mueble de 19,05 mm de alto: dice 19,05.

## Herrajes

1. Un cajón con el frente elegido como cajón (por la forma) y una pieza «Del Caj»: 1 par de correderas y 1 tirador.
2. Elegí «Derecha» en las bisagras de una puerta, andá a Piezas y volvé: sigue Derecha. Colocá: las bisagras quedan a la derecha.
3. Quitá un herraje agregado a mano: el foco pasa a la fila siguiente; «Deshacer» lo devuelve.

## Flujo

1. Generá las guías y, sin tocar nada, «Volver a analizar»: no pide «Descartar cambios».
2. Editá un nombre, «Volver a analizar» → aparece la confirmación; con ella abierta, Alt+6: va a Maderera y la confirmación se cierra; el nombre editado sigue.
3. Abrí Maderera sin guías: las genera sola (o muestra «Generar guías» sin franjas rojas).
4. Alt+1…Alt+7 recorren el riel en orden (Alt+4 Piezas, Alt+5 Herrajes, Alt+6 Maderera, Alt+7 Planos A4). Verificá en Windows que Alt no abra los menús nativos.

## Grupo abierto

1. Doble clic en un mueble para editarlo. Probá Analizar, Generar guías, Piezas, Maderera, Guardar guía, PDF y Colocar herrajes: todos dicen «Cerrá el grupo o componente que estás editando…». Cerralo y repetí: las medidas son las mismas que con el grupo cerrado.
2. Pintar con el pincel dentro del grupo abierto sigue funcionando.

## Guardado con el diálogo abierto

1. Exportá el PDF, el CSV o el TXT y dejá el diálogo de guardar abierto 10 segundos antes de aceptar: llega «guardado», no «Esperá…».

## Regresión

- Los pasos de 0.8.41 (herrajes a mano, nombre en instancia y definición, visor de placas, globo del pincel) siguen igual.
