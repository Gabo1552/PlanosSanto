# Candidata 0.8.68 — medidas del taller

Base: 0.8.67. Estado de esta candidata: **pendiente de comprobar en SketchUp**. La 0.8.67 tampoco se comprobó todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

## Qué controla

Compara cada mueble dibujado con los límites del taller, antes de cortar. **Solo avisa:** no cambia medidas, no escribe en el modelo y no frena ninguna exportación.

| Control | Límite de fábrica | Cómo se mide |
|---|---|---|
| Luz de un estante | 800 | Entre los laterales o divisores que lo sostienen |
| Ancho sin división | 900 | Por afuera, entre laterales o divisores |
| Ancho del módulo | 1200 | Por afuera, de lateral a lateral |
| Ancho de una puerta | 600 | La hoja entera, aunque tenga varias piezas |
| Luz entre frentes | 3 | Entre puertas y frentes vecinos, con 0,5 de más o de menos |
| Espesores de placa | 18 y 36 | Todas las placas de más de 6 mm |

## Dónde se ve

1. **Muebles**, debajo del dibujo: la lista de lo que se pasa. Tocar un código elige la pieza en el dibujo y en el listado.
2. **Está bien** saca un aviso que ya miraste. Si la medida cambia, vuelve a avisar. **Volver a mostrar** los trae otra vez.
3. **Límites** cambia los valores. Un campo vacío no se controla. Valen para todas las obras de esa computadora.
4. **Maderera**: una línea con cuántas medidas quedan fuera y en qué muebles, con **Revisar**. Si no hay ninguna, no aparece.

## Supuestos a confirmar

- **Ancho de una puerta, 600:** el criterio del taller dice que 825 es demasiado y 550 está bien; el número exacto es una propuesta.
- **Tolerancia de 0,5 mm** en todos los controles.
- Un divisor cuenta si mide al menos el 40 % del alto del lateral.
- Un módulo es un piso con sus laterales y divisores. Así no se mezclan un bajo con la torre de al lado, dos cuerpos apilados ni el hueco de la cocina o de un escritorio.

## Límites conocidos

- Puertas y frentes de cajón se reconocen por el nombre. Sin nombre, no se controlan ni su ancho ni su luz.
- Un mueble sin piso no tiene control de ancho.
- No controla el ancho de corredizas ni de puertas que abren hacia arriba.
- No controla estantes de 30 mm o más, dobles o con un listón a lo largo, ni fondos finos, vidrios, mesadas y metales.
- La luz se mira entre frentes del mismo mueble, no entre dos muebles vecinos.
- Los límites y los avisos dados por buenos quedan en la computadora, no en el SKP.

## Pruebas

- Resultado local: 1132 pruebas unitarias, 459 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Los avisos son los mismos con el mueble corrido, girado o espejado.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp.
