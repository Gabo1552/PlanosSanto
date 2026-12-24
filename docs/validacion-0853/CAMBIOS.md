# Candidata 0.8.53 — Que no falte ninguna pieza

Base: 0.8.52 (`4b9772a`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: seis recorridos de punta a punta sobre la 0.8.52. El problema de fondo era que podían faltar piezas en el TXT sin un aviso claro.

## La placa de cada pieza

1. **La deciden las dos caras grandes,** con la misma regla en Maderera, Piezas, Muebles y «Quitar canto». Antes contaban también los lados y el dorso: una pieza repintada, o con un lado de otra placa, quedaba fuera del TXT. Ahora entra, con ese lado sin canto y en «Revisar».
2. Dos materiales vinculados a la misma ficha son la misma placa.
3. Si las dos caras grandes a la vista muestran placas distintas, la pieza sigue afuera y se dice cuáles son.
4. **«Pintar pieza» pasa al color nuevo también los lados que tenían la placa anterior,** con un solo Deshacer. No toca cantos, otros materiales ni lados sin pintar.
5. **Una obra con un pedido guardado antes de la 0.8.20** ya no pide la placa vieja: manda la que está pintada. El pedido guardado no se borra ni se cambia.
6. «Quitar canto» funciona aunque la ficha del canto o de la placa no esté en esta computadora.
7. Piezas agrupa los espesores con el mismo redondeo que Maderera.
8. Un listón más angosto que el espesor de su placa (700 × 18 × 10 en placa de 18) sale como placa de 18. También con canto en sus dos caras de 18.

## Control antes de exportar

9. **Maderera muestra siempre la cuenta:** «33 piezas en el modelo: 27 en el TXT y 6 afuera», con la lista de cuáles, de qué mueble y por qué. El mensaje después de exportar lo repite.
10. **Un mueble del modelo que no está en la guía se avisa** en Maderera, Piezas, Herrajes y Planos, con «Sumarlo» y «Dejar afuera».
11. **Agrupar un mueble y deshacer ya no lo pierde:** vuelve solo a la guía, con lo editado sin guardar.
12. El CSV con filtro dice «Listado parcial» y qué se filtró. El contenido y las columnas no cambian.
13. La Maderera que se abre desde el aviso de Planos se actualiza sola, como la otra.

## Notas y códigos

14. **Achicar una pieza con una nota ya no traba Guardar, el PDF ni Piezas.** La nota va al borde de la pieza y se dice cuál revisar.
15. El código de una pieza borrada no se vuelve a dar a otra, aunque fuera el más alto.
16. Deshacer en SketchUp un giro de veta hecho desde Piezas actualiza el listado.

## Nombres y herrajes

17. **Los nombres propuestos distinguen frente, delantera y trasera de cajón, puertas y hojas corredizas** por lo que tienen detrás. En seis muebles típicos, aceptar todo daba 22 bisagras, 8 pares de correderas y 19 tiradores; ahora da 8, 10 y 16, igual que la cuenta a mano.
18. Corregir un nombre se copia solo a piezas de igual función, medidas y posición.
19. «Tornillo para bisagra» o «para tirador» ya no reemplaza a la bisagra ni al tirador cuando falta esa ficha.
20. Un cajón donde no entra ninguna corredera figura igual, como «Par de correderas (largo a definir)», sin SKU ni largo.
21. «Guía telescópica» y «Riel telescópico» cuentan como correderas.
22. Una puerta hecha de varias piezas cuenta una sola vez, y dos vecinas siguen siendo dos aunque estén armadas distinto.

## TXT de la maderera

En el modelo de prueba, los TXT de antes y después salen iguales, salvo la línea de la pieza repintada que antes faltaba. El formato no cambia. Un TXT puede cambiar respecto de la 0.8.52 si la obra tiene alguno de los casos 1, 2, 5 u 8.

## Pruebas

- Nuevas: `tests/offline/control-0853.spec.ts` (12 recorridos con el controlador Ruby), `tests/control-0853.test.ts` y `tests/nombres-herrajes-0853.test.ts`, más casos en placa, pincel, guía, notas y huella del modelo.
- La autoprueba suma repintar una pieza pintada entera.
- Resultado local: 881 pruebas unitarias, 396 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan. En la primera pasada una de pantalla falló porque leía el color de un botón a mitad de su transición; se corrigió la prueba y se repitió completo ese tercio.

## Límites

- **Nada se probó dentro de SketchUp.** El Deshacer y el agrupado están simulados.
- **Una guía guardada después de borrar la pieza de código más alto no se abre en versiones anteriores a la 0.8.53.** La rechazan sin modificarla.
- Si se guarda la guía mientras falta un mueble, lo que se le editó sin guardar queda solo en la ventana, y se avisa.
- Una nota corrida al borde no vuelve a su lugar si después se deshace el achique y ya había otros cambios sin guardar.
- Los cantos elegidos a mano en un pedido viejo siguen valiendo.
- Una pieza de más de 50 mm de ancho con las dos caras grandes pintadas de canto queda «sin placa»: se toma como mal pintada.
- Se siguen proponiendo como «Puerta», en «Revisar»: el panel ciego de un esquinero, el esquinero en L y la mesa de luz de un cajón sin la caja dibujada.
- Una puerta de varias piezas se junta solo si sus nombres empiezan con «Puerta».
- Pendiente para la próxima: tamaño de las barras del pincel con la pantalla de Windows al 125 % o más, el resaltado con un grupo abierto y las notas de piezas tapadas en Exterior.
