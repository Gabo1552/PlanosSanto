# Candidata 0.8.58 — Medidas, herrajes y nombres que confundían

Base: 0.8.57 (`2979754`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: una revisión de los recorridos completos (medir, nombrar, comprar, cortar y armar) con muebles sintéticos. Estos siete puntos podían terminar en una pieza mal cortada o en herrajes de más.

## Planos A4

1. **Largo y Ancho van en el mismo orden en todos lados.** En una pieza con veta más ancha que larga (un frente de cajón con la veta vertical), la hoja decía 596 × 200 y el TXT 200 × 596. Ahora Muebles, Planos A4, el PDF, la planilla y las etiquetas ponen primero el lado que sigue la veta, como Piezas y el TXT. La geometría y los códigos no cambian.
2. Si no se puede leer la veta, la hoja lo dice y deja reintentar.
3. **Dos piezas iguales con el recorte en distinto lugar ya no salen como «×2».** Cada una tiene su código y su dibujo. Dibujadas giradas siguen siendo la misma.
4. Las piezas que pasan a la hoja siguiente del listado van bajo el nombre de su placa.

## Estantes regulables

5. Los estantes se eligen de **una lista con el código y la altura de cada uno**, además de tocarlos en el dibujo. Los marcados llevan ✓.
6. «Dejar todos fijos» los desmarca de una vez.
7. En la hoja, **FRENTE va escrito a lo largo del canto del frente**, que se dibuja más grueso. El código de cada estante es el mismo en la pantalla y en la hoja.

## Herrajes

8. Una puerta o un frente **fijo, falso o ciego** no suma bisagras, correderas ni tirador. «Puerta con vidrio fijo» o «Frente cajón fondo falso» siguen contando: ahí lo fijo es otra cosa.
9. **Puertas que parecen corredizas** y se llaman solo «Puerta»: avisa y ofrece «Sacar bisagras y tiradores». El sistema corredizo se agrega a mano.
10. Los cajones que miran para el otro lado o al costado (islas y penínsulas) **miden el lugar que tienen detrás**, no la profundidad de todo el mueble. Si no se puede medir, el largo queda a definir y se dice.
11. El CSV de Piezas y el paquete de obra incluyen los soportes de estantes aunque el mueble no tenga puertas ni cajones.
12. Un herraje escrito a mano con el mismo nombre que una ficha, con otras mayúsculas o espacios, es ese artículo.

## Nombres

13. En un esquinero en L, la puerta que mira al costado se proponía como «Divisor» y perdía bisagras y tirador. Ahora se propone como «Puerta» y va a «Revisar». Lo mismo con las puntas de península.

## Maderera

14. **Dos muebles con el mismo módulo** dejan sus piezas sin código en el TXT. Antes no se decía; ahora Maderera avisa qué muebles son, con un botón para ir a cambiarlo.

## Límites conocidos

- El aviso de corredizas necesita el frente del mueble marcado, y no se puede ocultar si las puertas son de abrir.
- «Sacar bisagras y tiradores» saca las dos cosas: si las hojas llevan tirador, se agrega a mano.
- «Colocar en el modelo» no se revisó para cajones que miran a otro lado.
- Las hojas ya impresas de una pieza con la veta vertical tienen Largo y Ancho al revés que las nuevas.

## Pruebas

- Medidas en Muebles, Planos A4 y el PDF comparadas para un frente con la veta vertical, también cuando falla la lectura.
- Recortes corridos, girados y de a dos, contra piezas iguales y sin recorte.
- 11.562 muebles sintéticos con cajones comunes: las correderas no cambian respecto de la 0.8.57.
- Resultado local: 1039 pruebas unitarias, 429 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
