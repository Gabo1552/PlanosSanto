# Candidata 0.8.71 — barras de 3 m, patas y los tornillos que faltaban

Base: 0.8.70. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.67 a la 0.8.70 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

## Barras de 3 m

Los barrales, perfiles y golas de aluminio dibujados pasan a la lista de compra **en barras, no en tramos**.

- Junta los tramos de toda la obra y busca la menor cantidad de barras, con 4 mm por corte.
- **Lista de compra → «1 mueble y cortes»** dice qué sale de cada barra y cuánto sobra. El CSV lo trae en la columna «Cortes», que aparece solo si hay barras.
- La barra es de 3000, o del largo que diga la ficha («Barral 6 m»).
- Un tramo más largo que la barra se cuenta empalmado y se avisa.
- Cada mueble muestra sus tramos con el largo, también en la hoja A4.
- Si ya habías agregado a mano un barral, un perfil o una pata que ahora se cuenta, la tarjeta del mueble avisa para que no se compre dos veces.
- **Una gola de melamina de 18 no es una barra:** sale de la placa, como hasta ahora.

## Patas

Se cuentan las patas dibujadas en cada mueble y se suman a la compra, con la ficha de la biblioteca si hay una sola de ese alto. Una «Pata» de más de 200 mm, o que es un tablero, no se cuenta salvo que su nombre diga «regulable».

## Tornillos

| Unión | Tornillos |
|---|---|
| Caja del cajón a su frente | 4 de 30, desde adentro (**a confirmar**) |
| Tapa de escritorio regrosada | de 30: 2 por cada lado corto y 3 por cada lado largo |

- Con dos placas enteras son 10; con fajas, cada faja lleva los de su lado.
- Vale para la tapa de un mueble que se llame «Escritorio» (o con una pieza que lo diga). Otro regrosado sigue con PUR y clavos.
- Con una caja de 12 y un frente de 18, el tornillo de 30 atraviesa: no se cuenta y la hoja de armado lo avisa.
- La delantera de la caja («Del Caj») ahora suma también sus uniones con los laterales; en la 0.8.70 quedaba afuera.

- «Bajo mesada M1 Lateral» y nombres así: lo que va antes del código del módulo es el mueble y ya no saca la pieza de la cuenta.

## Supuestos a confirmar

- 4 tornillos por frente de cajón, y el de 30 en la tapa regrosada.
- «2 en el lado corto y 3 en el largo» se tomó como **por cada lado**: 10 en total.
- 4 mm por corte de barra.

## Límites conocidos

- Todo sale del nombre y la forma de lo dibujado: un barral sin dibujar no se cuenta.
- Los rieles de puertas corredizas se siguen agregando a mano.
- No se cuentan los tornillos de las patas ni los de los soportes del barral.

## Pruebas

- Resultado local: 1215 pruebas unitarias, 466 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp. **No es SketchUp:** falta comprobarlo ahí.
