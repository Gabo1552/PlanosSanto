# Candidata 0.9.3 — letra, despintar, regulables, tiradores, rieles y LED

Base: 0.9.2. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.67 a la 0.9.2 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

**Una guía con la regla nueva de regulables no se abre con versiones anteriores.** No se pisa ni se pierde, pero hace falta la 0.9.3 para verla.

## Qué cambia

### Pantalla

1. Tamaño de letra: **A−**, el porcentaje y **A+** en la barra de arriba, de 100 a 160 %. También Ctrl +, Ctrl − y Ctrl 0. Vale para la ventana, la paleta de pintar (menú «···») y la barra que se dibuja en SketchUp. Se recuerda y no cambia el PDF.
2. En Muebles, la lista es desplegable: cerrada muestra el mueble elegido y «1 de N». Con la guía hecha arranca cerrada; para volver a **Generar guías** hay que abrirla.

### Pintar

3. «Sin material» en la paleta despinta la pieza que se toca. En cantos, quita el canto.
4. Hay que elegirlo a propósito. Si el material elegido desaparece del modelo, el pincel no hace nada y pide elegir.
5. La primera vez, sin un material recordado, la paleta arranca en «Sin material».

### Estantes fijos y regulables

6. En Muebles, cada estante se marca **Fijo** o **Regulable**.
7. Los agujeros arrancan del medio del hueco, 11 mm más abajo, y siguen cada 64 mm hacia arriba y hacia abajo. El primero y el último quedan entre 200 y 250 mm del piso y del techo.
8. Van a 50 mm del borde del estante, adelante y atrás. En estantes de menos de 350 mm de profundidad, a 40 mm.
9. La altura de cada agujero se puede cambiar, sumar o sacar, hueco por hueco.
10. Lo que se pone en pantalla es lo que sale en la hoja. Antes «Del borde» se medía desde el estante, pero la hoja lo imprimía desde el frente del lateral, y un número inválido volvía al anterior sin avisar.
11. Las guías guardadas antes siguen con el cálculo que tenían, con un botón para pasar a la regla nueva.

### Tiradores y cerraduras

12. En Herrajes, **Tiradores: Sí | No**, en negro o aluminio. Con «Sí» se suman a la compra, se colocan en el modelo y salen en la hoja de agujeros.
13. Van a 30 mm del borde de la puerta y a 60 mm del borde de arriba o de abajo: abajo en alacenas, arriba en bajo mesadas y frentes de cajón.
14. En puertas altas (placard, torre) van centrados a 1050 mm del piso.
15. La altura se cambia pieza por pieza, o se deja una pieza sin tirador.
16. Cerraduras: se marcan por pieza, con altura editable. No se ponen solas.
17. La herramienta de Herrajes suma las pestañas Tirador, Cerradura y LED.

### Corredizas

18. El riel va de lateral a lateral, uno en el techo y otro en el piso, uno solo por hueco aunque haya dos o tres puertas.
19. Se elige el dibujo: **Placard** (30 mm de alto) u **Oficina** (26,5 mm).

### Cajones

20. Reconoce mejor los cajones por la forma y muestra sus especificaciones: medidas de la caja, corredera, largo y carga.

### Materiales y LED

21. **Cargar herrajes sugeridos** en Materiales: 61 fichas de tiradores, golas, perfiles, bisagras, correderas, rieles, pistones, soportes y LED. Se elige cuáles sumar.
22. LED en estantes, techos y pisos, de todo el ancho. La compra suma perfil, tira, tapas, clips y fuente.

## Supuestos a confirmar

- **41 de las 61 fichas dicen «A confirmar».** Los datos salen de distribuidores y resúmenes de búsqueda: las páginas de Grupo Euro y Eurohard no se pudieron abrir. Revisar código y medida antes de comprar. Todas entran sin precio.
- No hay una «gola C» entre las fichas: se cargó el perfil C para placa de 18. Los perfiles L y U no se cargaron porque no apareció su código.
- LED: 10 W por metro, 12 V, 20 % de margen, rollos de 5 m y 2 clips por metro. Una sola fuente para toda la obra: si los muebles van separados puede hacer falta una por mueble.
- El lado libre de una hoja corrediza es el que mira hacia el extremo del mueble.

## Límites conocidos

- Cuando con pasos de 64 mm las puntas no pueden caer entre 200 y 250 mm, usa la distancia más cercana (entre 193 y 257) y lo muestra. En huecos de menos de 400 mm queda solo el agujero del medio.
- «Quitar» en una hoja corrediza saca los rieles y los tiradores de todas las hojas del hueco.
- El color del tirador es uno para toda la obra.
- En una isla o una península, tiradores y cerraduras van sobre la cara de afuera de cada frente. **Las bisagras de una puerta que mira para atrás, no:** al colocar desde la ventana quedan mal ubicadas y Herrajes avisa «no encontré el lateral». Para esas puertas conviene la herramienta de tocar. Ya pasaba antes.
- Con la letra a 160 % y la ventana achicada a mano a unos 440 px, Planos A4 se pasa unos píxeles de costado. Con el tamaño en que abre, entra.
- Si primero se despinta una placa, su canto ya no se puede quitar con el pincel; la extensión lo avisa. Lo pintado sobre el grupo entero no se toca.
- Desmarcar un mueble a mano en «Elegí los muebles» y generar no pregunta por lo que se editó en ese mueble sin guardar. Ya pasaba antes.

## Pruebas

- Resultado local: 1463 pruebas unitarias, 505 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp. **No es SketchUp:** falta comprobarlo ahí.
