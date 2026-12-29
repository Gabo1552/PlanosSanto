# Candidata 0.8.62 — Cantos desde la pieza y herrajes tocando

Base: 0.8.61. Estado de esta candidata: **pendiente de comprobar en SketchUp**. La 0.8.61 tampoco se comprobó todavía dentro de SketchUp.

## Obra de tres caracteres

1. La abreviatura de la obra puede llevar dos o tres caracteres: «VF», «VFU» o «VF2». Empieza con una letra.
2. «M1» o «M01» no valen como obra: se confunden con un módulo.

## Listones

1. «Proponer nombres por geometría» reconoce los listones: tiras de 40 a 120 de ancho que van de un lateral al otro, acostadas o de canto.
2. También propone, para confirmar, los que van contra el fondo para amurar y los de apoyo pegados a un lateral.
3. Un zócalo, un frente de cajón, una puerta angosta o un estante poco profundo no se proponen como listón.

## Cantos en la fila de la pieza (Muebles)

1. Al lado del dibujo de los lados dice **qué canto lleva cada uno**, no solo que está canteado.
2. «Cambiar» abre un menú en la misma fila: se elige el canto, se tocan los lados y «Aplicar» lo pinta en SketchUp.
3. Cambia en **todas las piezas iguales**. Con «Solo esta pieza» cambia una sola.
4. Es una sola operación: un Ctrl+Z la deshace.

## Herrajes tocando la pieza

1. En Herrajes, **«Colocar tocando»** prende una herramienta en SketchUp, como la de pintar.
2. Tocás una puerta y se colocan solo sus bisagras. Tocás un frente de cajón y se colocan solo sus correderas. Lo demás del mueble queda como estaba.
3. Volver a tocar la misma pieza reemplaza lo suyo. Sirve después de cambiar el lado o la altura de una bisagra.
4. Si la pieza no tiene nombre de puerta ni de frente, la ventana pregunta qué es. La respuesta queda guardada en el modelo.
5. Si no puede colocar nada, dice por qué: la puerta es corrediza, falta un lateral, no entra ninguna corredera o el mueble no está en las guías.
6. Termina con Esc, con «Terminar» o al salir de Herrajes. Cada pieza es un Ctrl+Z.

## Límites conocidos

- Una guía guardada con una obra de **tres** caracteres no abre en versiones anteriores a la 0.8.62. Con dos, sí.
- «Colocar tocando» necesita las guías generadas y el frente del mueble confirmado, igual que «Colocar en el modelo».
- «Volver a colocar en el modelo» sigue colocando los herrajes de todos los muebles a la vista, no solo los que tocaste.
- Si la extensión no puede leer qué cara es cada lado de una pieza, el menú de cantos lo dice y hay que usar el pincel.

## Pruebas

- Resultado local: 1082 pruebas unitarias, 441 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp. Los clics de «Colocar tocando» también son simulados.
