# Candidata 0.8.67 — fuerza de los pistones

Base: 0.8.66. Estado de esta candidata: **pendiente de comprobar en SketchUp**. La 0.8.66 pasó su autoprueba en SketchUp 2026 (26.2.243, Windows) el 30/12/2026: 15 de 15. Falta comparar sus medidas con los herrajes reales del taller.

## Fuerza de los pistones

1. En una puerta que abre hacia arriba, la extensión calcula cuánto pesa y elige el pistón más chico que la sostiene: 60, 80, 100, 120 o 150 N.
2. Herrajes muestra el peso estimado y cuánto sostienen los pistones elegidos.
3. El selector **Fuerza** deja elegir otra. Si no alcanza, avisa cuánto falta y cuál va.
4. Si con un pistón no alcanza y con dos sí, dice **poné dos**. Si tampoco alcanzan dos de 150 N, dice que hace falta otro elevador.
5. La herramienta muestra la fuerza y el mismo aviso al pasar por la puerta.

## Compra

1. Cada fuerza va en su renglón: «Pistón a gas 120 N para rebatible».
2. Si no hay una que alcance, el renglón dice **fuerza a definir** y queda pendiente en la lista de compra.
3. La ficha de la biblioteca tiene que decir la fuerza en el nombre, en newtons («100 N») o en kilos («10 kg»). **Una ficha que no la dice deja de usarse sola:** Herrajes pide agregarla al nombre.

## De dónde sale cada número

| Dato | Fuente |
|---|---|
| Kilos que sostiene cada pistón según el alto de la puerta | Häfele, catálogo del Reino Unido, 9.276, puerta solapada a 90°. La hoja 9.258 da lo mismo o más |
| Entre dos altos de la tabla | Cálculo de la extensión, por el momento (kilos por alto) |
| Peso: 720 kg/m³ | La melamina MDP de 18 está entre 630 y 680 y la de MDF llega a 720, según fichas de fabricantes. Se usa la mayor para no quedar corto |
| Tirador de 200 g | Supuesto de la extensión: a confirmar |

## Corrección

- En Piezas, los herrajes no se recalculaban al cambiar solo el lado de las bisagras. Ahora sí.

## Límites conocidos

- El peso es el de una hoja de melamina. Una puerta de vidrio o de aluminio pesa distinto: elegí la fuerza a mano. Con más de 45 mm de espesor no se calcula.
- La tabla llega a puertas de 610 de alto y es para abrir a 90° con las puntas en las medidas de la ficha. Con otras puntas, avisa que hay que probar.
- Otro fabricante puede sostener distinto con la misma fuerza.
- Cambiar la fuerza no cambia lo dibujado: no hace falta volver a colocar.
- Si elegís la fuerza a mano, una versión anterior abre el SKP igual: no la muestra ni la borra.

## Pruebas

- Resultado local: 1115 pruebas unitarias, 456 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- La ventana y la herramienta dan la misma fuerza y los mismos avisos en una grilla de casi 600 puertas.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp.
