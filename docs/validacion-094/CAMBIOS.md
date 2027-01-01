# Candidata 0.9.4 — corrige 18 fallas de la 0.9.3

Base: 0.9.3. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.67 a la 0.9.3 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

**La 0.9.3 no se usa en una obra real.** Cinco agentes la probaron con muebles inventados y encontraron 6 fallas graves y 18 medias. Esta versión corrige las 6 graves y las 12 medias que tocan agujeros, compra o modelo.

**Islas ya trabajadas con una versión anterior:** tocar «Volver a colocar» y revisar el lado de las bisagras de atrás. La extensión no lo avisa. Ver el punto 9.

## Qué cambia

### Tiradores y cerraduras

1. **Corredizas:** el tirador va hacia la punta de su propio hueco, no del mueble. Con divisor ya no cae donde las hojas se cruzan.
2. **Tres hojas:** la del medio va sin tirador automático, con aviso: uno que sobresale choca con la vecina. Se puede pedir igual, pieza por pieza.
3. **Corredizas altas:** el tirador va centrado a 1050 mm del piso, como en una puerta alta.
4. **El nombre ya no manda sobre lo dibujado.** «Bajo mesada sobre heladera» lleva el tirador arriba. Una alacena dibujada sola en el piso lo lleva abajo. En la duda, avisa.
5. Si el tirador queda sobre la cerradura, la herramienta de tocar también lo avisa.
6. Un tirador que no entra en la pieza no se coloca ni se compra, y se avisa.
7. Con la puerta abierta para editar, la herramienta no coloca nada y pide cerrar el grupo. Antes, en un mueble girado, los herrajes podían ir al lado contrario.

### Hoja de agujeros

8. **Frentes con el mismo código:** dice cuál es cada uno («P06, el de arriba, a 482 de la base») y qué lleva o no lleva. Si entra en la hoja, lo dibuja.
9. **Puertas de atrás y de costado:** ya no salen espejadas y llevan el rótulo «cara de atrás» o el costado. Sus bisagras encuentran el lateral también desde la ventana. **En esas puertas, izquierda y derecha son las de quien mira esa puerta.**
10. Un mueble solo con corredizas tiene su hoja para tirador y cerradura.

### Herrajes

11. Cada × saca solo lo que dice su renglón. La del tirador de una corrediza ya no se lleva los rieles.
12. **Sin tirador** se elige por pieza, aunque haya otra puerta igual.
13. Avisa «Falta colocar…» cuando en el modelo faltan tiradores o cerraduras. También avisa cuando quedaron herrajes que el mueble ya no lleva, y «Volver a colocar» los limpia.
14. Un riel ya dibujado como pieza no cuenta como techo ni piso: se va el aviso falso de que no entra.

### Fichas, compra y Maderera

15. Si se corrige la medida en el nombre de una ficha, la compra usa la nueva. El campo **Largo (mm)** ahora se ve; si no coincide con el nombre, no deja aplicar.
16. «A confirmar» sale en la lista de compra y en su CSV.
17. El código que la extensión arma con el nombre **ya no sale como SKU de un herraje** en la compra, el CSV de Piezas ni el paquete de obra: queda vacío. El de las placas no cambia.
18. Las tapas y los clips de LED se eligen por el perfil de cada tramo. Si no hay uno de ese perfil, pide elegir la ficha.
19. En Maderera, los herrajes dibujados se cuentan aparte y no piden placa: «52 piezas en el modelo: 40 en el TXT y 12 herrajes».

### Estantes

20. Una altura o medida fuera de rango, tecleada, deja la que había. Antes, al escribir 3000 podía quedar guardado 300.

## Aclaraciones sobre la 0.9.3

- La regla de 200 a 250 mm se mide hasta la cara de abajo del estante. El agujero va 11 mm más abajo.
- En huecos de hasta unos 513 mm queda una sola altura. La 0.9.3 decía 400.

## Supuestos a confirmar

- Un mueble «arranca del piso» si su base está a 200 mm o menos. Un mueble con nombre de colgado, apoyado en el piso y de más de 450 mm de profundidad se avisa como dudoso. Los dos números los puso Claude.
- Con cuatro hojas, si las dos del medio corren por el mismo canal llevan tirador donde se encuentran. Si van alternadas, van sin tirador.
- 41 de las 61 fichas sugeridas siguen «A confirmar».

## Límites conocidos

- **Una guía con la regla de regulables de la 0.9.3 no se abre con versiones anteriores.**
- En un modelo colocado con la 0.9.3, el tirador de la hoja del medio sigue dibujado hasta tocar «Volver a colocar».
- Los cajones de atrás de una isla siguen sin correderas en la hoja; se avisa cuáles son. Las puertas en diagonal siguen igual.
- Un tirador pintado con una placa de su mismo espesor sigue yendo al TXT.
- Un riel llamado «Guía superior», sin «riel» ni «carril», se sigue tomando como techo.
- El color del tirador es uno para toda la obra.
- Con la ventana achicada a mano a unos 440 px y la letra a 160 %, algunos botones y desplegables se pasan de costado. Con el tamaño en que abre, entran.
- Quedan para más adelante las 6 fallas medias de uso (19 a 24), las menores y simplificar «Por mueble».

## Pruebas

- Resultado local: @@UNIT@@ pruebas unitarias, @@PW@@ de pantalla de la extensión, @@WEB@@ del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp. **No es SketchUp:** falta comprobarlo ahí.
