# Candidata 0.8.64 — rieles del ancho de cada corrediza

Base: 0.8.63. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.61 a la 0.8.63 tampoco se comprobó todavía dentro de SketchUp.

## Rieles de puertas corredizas

1. Al tocar una puerta con **Corrediza**, el riel de arriba y el de abajo miden **lo mismo que esa puerta**. Antes iban de punta a punta del hueco.
2. Con dos o tres hojas, cada una lleva sus propios rieles, en su lugar y en su profundidad. Se toca una por vez.
3. Funciona igual con las hojas cerradas o abiertas una sobre la otra, sueltas o juntas en un grupo.
4. El riel se dibuja de 18 mm de ancho (antes 24), para que los de dos hojas vecinas no se pisen.

## Pintar

- El botón «Pintar» se lee con el cursor encima. Antes quedaba con letra blanca sobre fondo casi blanco justo después de tocar «Terminar».

## Límites conocidos

- Los rieles puestos con la 0.8.63 no cambian solos: volvé a tocar cada puerta con **Corrediza** y se reemplazan.
- El riel sigue siendo una guía visual con medidas genéricas. El sistema corredizo se agrega a mano en la lista de compra.
- Si cambiás la medida de la puerta, volvé a tocarla.

## Pruebas

- Resultado local: 1088 pruebas unitarias, 452 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp.
