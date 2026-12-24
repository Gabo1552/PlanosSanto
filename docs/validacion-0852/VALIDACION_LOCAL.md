# Comprobación local de 0.8.52

1. Instalá `dist/PlanosSanto-0.8.52-candidata.rbz` y reiniciá SketchUp.
2. Trabajá sobre copias.
3. Siguen vigentes los pasos de 0.8.37 a 0.8.51.

## Lo primero: la autoprueba

1. Archivo > Nuevo. No dibujes nada y no abras la ventana de Planos Santo.
2. Extensiones > Planos Santo > «Probar en este SketchUp…» y aceptá.
3. No toques SketchUp hasta que aparezca el resumen (alrededor de un minuto).
4. Guardá el informe y mandalo, aunque haya pasado todo.
5. Cerrá ese modelo sin guardar.
6. Probala también con una obra abierta: tiene que negarse a empezar.

Si SketchUp se cuelga o no aparece el informe, abrí Extensiones > Desarrollador > Consola Ruby y copiá lo que diga.

## Lo que la autoprueba no puede ver

1. En Pintar, elegí una muestra y apretá las flechas o Shift sin tocar antes el modelo: tienen que responder.
2. En Dibujar pieza, escribí una medida y Enter, y después otra: la segunda corrige la misma pieza.

## Maderera

1. Exportá el TXT de una placa, andá a Muebles, cambiá una medida en SketchUp y volvé: dice que ese TXT quedó viejo.
2. Compará el TXT de una obra contra el de la 0.8.51: tiene que ser igual.

## Piezas

1. Plegá una sección e imprimí: sale con todas sus filas.
2. Ocultá una sección e imprimí: arriba dice «Listado parcial» y cuál falta.
3. Pintá un canto con un material que no sea de tipo canto y exportá el CSV: «Aviso de la ficha» dice el lado y el motivo.
