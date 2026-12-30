# Candidata 0.8.70 — tornillos, agujeros y hojas anchas

Base: 0.8.69. Estado de esta candidata: **pendiente de comprobar en SketchUp**. La 0.8.67, la 0.8.68 y la 0.8.69 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

## Tornillos por unión

Se cuentan donde el canto de una pieza apoya en la cara de otra:

| Unión | Tornillos |
|---|---|
| Hasta 600 de profundidad | 2 de 50, a 60 de cada punta (40 si es corta) |
| Más de 600 | 3 de 50 |
| Piso sobre la banquina | 4 de 50, por el piso |
| Dos módulos pegados | 4 de 30 |
| Herrajes calculados | de 15: 4 por bisagra, 12 por par de correderas, 4 por pistón |

- **Herrajes** muestra el total de cada mueble y **Lista de compra** el de la obra, con la ficha de tu biblioteca si hay una sola de ese largo.
- **Hoja de armado:** se pide en Opciones, «Sumar la hoja de armado». Dice, por pieza, cuántos tornillos van en cada unión. Viene apagada.
- No cuenta frentes, estantes regulables o sueltos, fondos finos, vidrios, mesadas, patas ni barrales. Si una placa queda afuera por su nombre, la hoja de armado lo dice.
- Dos módulos de 15 pegados no suman: el tornillo de 30 atraviesa. La hoja lo avisa.

## Hoja de agujeros

Además de bisagras, trae **correderas, pistones y puertas que abren hacia arriba**. Cada lateral va una sola vez, con todo lo que lleva.

- **Corredera telescópica:** una línea en el centro de la guía, desde donde arranca. Se atornilla por sus agujeros.
- **Corredera oculta:** la línea de los tornillos y el primero marcado.
- **Puerta que abre hacia arriba y su techo:** acostados, vistos desde adentro del mueble (el techo, desde abajo), con las distancias desde la punta izquierda mirando el mueble de frente.
- Si un pistón o una corredera no se pudo ubicar, la hoja lo avisa.
- La casilla ahora aparece también en los muebles que solo tienen cajones.

## Hojas anchas

Cuando una puerta se pasa del límite, el aviso dice en cuántas hojas partirla y de qué ancho, con la luz entre frentes descontada. Un frente de 1650 va en 3 hojas de 548. Si son dos hojas anchas juntas y sin divisor detrás, se reparten entre las dos. No cambia el modelo.

## Supuestos a confirmar

- Las cantidades de 15 mm por herraje y los 4 de 30 entre módulos son estimados.
- Uniones de más de 600: siempre 3, por largas que sean.
- **Las medidas de la corredera oculta y del pistón son de Häfele.** Las de Grupo Euro no se consiguieron: antes de agujerear, compará con la ficha.

## Límites conocidos

- No se calculan los tornillos del frente al cajón, los de un regrosado, los de patas ni los de piezas inclinadas (la hoja de armado avisa cuáles).
- Los tornillos no salen en el CSV de Piezas ni en el paquete de obra.

## Pruebas

- Resultado local: 1174 pruebas unitarias, 465 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp. **No es SketchUp:** falta comprobarlo ahí.
