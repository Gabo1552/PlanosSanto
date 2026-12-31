# Candidata 0.9.2 — trabajar con lo seleccionado

Base: 0.9.1. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.67 a la 0.9.1 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

La extensión trabaja con lo que está seleccionado en SketchUp y, si no hay nada seleccionado, con todo el modelo. No cambia el formato de los archivos ni de la biblioteca.

## Qué cambia

### Con qué se trabaja

1. Con algo seleccionado, la guía es de eso. Sin nada seleccionado, es de todo el modelo, y «Elegí los muebles» lo dice.
2. Mientras no haya una guía armada, lo elegido sigue a la selección de SketchUp en vivo, sin tocar «Usar selección de SketchUp».
3. «Usar selección de SketchUp» sin nada seleccionado toma todo el modelo. Antes dejaba los mismos muebles.
4. Una pieza seleccionada adentro de un mueble cuenta como el mueble que la contiene. Una placa suelta cuenta sola.

### Aviso cuando la selección es otra

5. Con una guía armada, si se selecciona otra cosa aparece «Seleccionaste algo distinto en SketchUp», con lo seleccionado y de qué es la guía. Sale al volver a entrar y también con la ventana abierta, en todas las secciones menos Materiales.
6. **Volver a generar** cambia la guía a lo seleccionado y queda en la misma sección.
7. **Sumarlo a la guía** aparece si lo seleccionado no estaba en la guía: lo agrega sin sacar lo demás.
8. **Seguir con esta guía** saca el aviso hasta que se seleccione otra cosa.
9. Al entrar sin nada seleccionado y con una guía de una parte, ofrece **Generar todo el modelo**.
10. La guía nunca cambia sola: al entrar se abre la guardada o, si no se guardó, la última que se generó en ese SketchUp. Antes, lo seleccionado se le sumaba sin avisar.

### Lo editado

11. Si hay cambios sin guardar en un mueble que sale de la guía, pregunta antes: «Guardar y generar», «Generar sin guardar» o «Seguir editando».
12. Lo guardado de un mueble que sale de la guía queda en el modelo y vuelve al generarlo de nuevo.
13. Lo que se dejó afuera al seleccionar no se avisa como mueble faltante. En Maderera se sigue contando como afuera del TXT.

## Supuestos a confirmar

- Tocar una pieza de un mueble que ya está en la guía no cuenta como «algo distinto».
- Deseleccionar todo con la ventana abierta no ofrece el modelo entero; eso pasa solo al entrar. Tampoco con un grupo abierto para editar.
- «Todo el modelo» son los grupos y componentes con piezas. Las placas sueltas se avisan aparte, como hasta ahora.

## Límites conocidos

- Una guía generada y sin guardar se recuerda mientras SketchUp siga abierto con ese archivo.
- Desmarcar un mueble a mano en «Elegí los muebles» y generar no pregunta por lo que se editó en ese mueble sin guardar. Ya pasaba antes.

## Pruebas

- Resultado local: 1276 pruebas unitarias, 479 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp: la selección la dice la prueba. **No es SketchUp:** falta comprobarlo ahí.
