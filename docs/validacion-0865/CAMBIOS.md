# Candidata 0.8.65 — correderas ocultas, cierre, alturas y pistones

Base: 0.8.64. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.61 a la 0.8.64 tampoco se comprobó todavía dentro de SketchUp.

## Correderas

1. **Telescópica** y **Oculta** son dos tipos distintos. La telescópica va al costado de la caja; la oculta, debajo. Cada una tiene su forma, su altura y su renglón en la compra.
2. El largo de la oculta se elige 10 mm más largo que la caja del cajón.
3. La **altura** se puede cambiar. Se mide del canto de abajo del frente al borde de abajo de la corredera. Si nadie la cambia, la telescópica va a 30 mm y la oculta a 10.

## Cierre

1. Cada puerta y cada cajón lleva cierre **común** o **suave**. Se ve en Herrajes, la lista de compra, el CSV, la hoja A4 y el paquete de obra.
2. Con el cierre elegido, la ficha de la biblioteca tiene que ser de ese cierre: su nombre dice «suave», «soft», «amortiguada» o «freno». Sin elegirlo, todo sale como antes.
3. En Herrajes, un selector lo pone en todas las puertas y cajones del mueble de una vez.

## Pistones

1. La herramienta suma **Pistón**: al tocar una puerta que abre hacia arriba, dibuja las bisagras en el canto de arriba y uno o dos pistones contra los laterales.
2. En Herrajes es la opción **Arriba** de cada puerta. Los pistones se cuentan en la compra.
3. Las dos puntas del pistón se pueden cambiar: a cuánto va en el lateral y a cuánto en la puerta, desde el canto de arriba.

## Alturas desde la herramienta

- Con **A mano** en la franja de abajo, al tocar una puerta, un cajón o una rebatible pregunta la altura. Vacío vuelve a la automática. También con clic derecho, **Poner a otra altura…**.
- Las alturas de bisagras escritas así mandan sobre las de la guía y suman la hoja de agujeros. Si después las cambiás en Herrajes, valen esas.

## Límites conocidos

- Las medidas de las correderas ocultas y de los pistones son **una guía general, no las de una marca**. Confirmalas con la ficha antes de perforar.
- La extensión no calcula la fuerza del pistón: depende del peso y del alto de la puerta.
- La extensión no cambia las medidas de la caja del cajón al pasar de telescópica a oculta.
- La hoja de agujeros no incluye correderas, pistones ni puertas que abren hacia arriba.
- Las correderas sin tipo elegido ahora dicen «telescópicas» en la compra. Una agregada a mano con el nombre viejo queda en otro renglón.
- El tipo, el cierre y las alturas de correderas y pistones se guardan en el SKP. La 0.8.64 y las anteriores no los leen.

## Pruebas

- Resultado local: 1099 pruebas unitarias, 454 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- La ventana y la herramienta calculan lo mismo en los muebles de prueba con las opciones nuevas, también girados y espejados.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp.
