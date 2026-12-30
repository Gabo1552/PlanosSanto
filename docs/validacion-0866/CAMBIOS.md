# Candidata 0.8.66 — codo de las bisagras, control de la caja y medidas de ficha

Base: 0.8.65. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.61 a la 0.8.65 tampoco se comprobó todavía dentro de SketchUp.

## Codo 0, 9 y 18

1. Cada puerta lleva el codo que sale de cuánto tapa del lateral, del lado de las bisagras: desde 12 mm, **0** (solapada); de 3 a 12, **9** (media solapa); metida entre los laterales, **18** (inserta).
2. En Herrajes, cada puerta tiene un selector **Codo**. En automático cambia solo al cambiar el lado de las bisagras; si elegís uno, vale ese.
3. La compra, el CSV, la hoja A4 y el paquete de obra separan las bisagras por codo. La hoja de agujeros dice cuál va en cada puerta y el modelo dibuja cada una distinta.
4. La ficha de la biblioteca tiene que decir el codo en el nombre. Una que no lo dice se usa solo para codo 0.
5. Una puerta que va por delante y no tapa nada queda sin codo: elegilo a mano.

## Control de la caja del cajón

1. Si la caja está modelada, se compara con la corredera elegida y Herrajes avisa cuántos milímetros sobran o faltan.
2. **Telescópica:** ancho interior del mueble menos 25,4, con 1 mm de más o de menos.
3. **Oculta:** el ancho interior de la caja es el del mueble menos 42 con laterales de hasta 16, o menos 50 con laterales de hasta 19. También avisa por el largo.
4. Con laterales de **18 mm** avisa que hace falta una oculta para caja de 19: la común es hasta 16.
5. La herramienta muestra el mismo aviso al pasar por el frente.

## Corredera oculta y pistón con medidas de ficha

1. La oculta va 10 mm por debajo de la caja y arranca a 4 mm del frente del lateral. Necesita su largo más 28 mm detrás del frente.
2. Herrajes y la herramienta dicen dónde se atornilla la oculta en el lateral, según la Häfele Dynapro. **En otro modelo, aun de la misma marca, esa altura cambia.**
3. El pistón va a 238 mm por debajo del techo y a 25 del frente del lateral; en la puerta, a 80 de su canto de arriba. Es para abrir a 90°.
4. Avisa si la puerta mide menos de 305 o más de 610 de alto, o si no es solapada: la ficha no cubre esos casos.

## De dónde sale cada medida

| Medida | Fuente |
|---|---|
| Oculta con laterales de hasta 16 | Häfele Dynapro, catálogo de Estados Unidos, FC 8.63 |
| Oculta con laterales de hasta 19 | Häfele Dynapro, catálogo de Estados Unidos, FC 8.66 (menos 50). La Matrix UM A50 pide menos 49: se admite 1 mm |
| Lugar detrás del frente | Häfele Matrix UM A50, catálogo del Reino Unido, 10.227B: la más exigente de las dos |
| Pistón | Häfele 373.82.906 a 910, FC 9.149. La hoja 9.276 del Reino Unido da casi lo mismo: 25, 236 y 80 |
| Telescópica, menos 25,4; codo 0, 9 y 18 | Criterio del taller |
| Límites de 12 y 3 mm para el codo; tolerancia de 1 mm | Supuesto de la extensión: a confirmar |

**No se consiguió la ficha de Grupo Euro:** sus dos sitios no respondieron. Si usás sus correderas ocultas o sus pistones, compará con su plantilla antes de perforar.

## Límites conocidos

- La extensión no cambia las medidas de la caja: solo avisa.
- No calcula la fuerza del pistón: depende del peso y del alto de la puerta.
- La hoja de agujeros no incluye correderas, pistones ni puertas que abren hacia arriba.
- Las ocultas y los pistones dibujados con la 0.8.65 quedan en el lugar viejo hasta **Volver a colocar**; Herrajes lo avisa.
- Una bisagra agregada a mano sin codo en el nombre queda en otro renglón de la compra.

## Pruebas

- Resultado local: 1107 pruebas unitarias, 456 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- La ventana y la herramienta calculan lo mismo en los muebles de prueba, también girados y espejados.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp.
