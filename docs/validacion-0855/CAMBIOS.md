# Candidata 0.8.55 — Compra y armado

Base: 0.8.54 (`57ef2df`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: dos faltas de la revisión de la 0.8.52. La lista de herrajes no servía para comprar, y el plano no decía a qué altura va cada estante.

## Herrajes

1. **Lista de compra de toda la obra.** En Herrajes, «Por mueble / Lista de compra»: un renglón por ficha, largo y unidad, con cantidad, SKU, proveedor y en qué muebles va. Suma lo calculado y lo agregado a mano. Lo que falta definir queda marcado.
2. «Exportar lista» guarda `Compra-<modelo>.csv`. No va en el CSV de Piezas ni en el paquete de obra: App Santo contaría los herrajes dos veces. Esos dos archivos no cambian de formato.
3. **El largo de la corredera sale del lugar real detrás del frente,** hasta el fondo o el final de los laterales. Una mesada que sobresale ya no lo agranda. Si no se ven los dos laterales, se calcula como antes. Nunca da un largo mayor que antes.
4. **Puerta o cajón sin tirador:** la × del renglón «Tirador» saca solo el tirador. Se vuelve a poner en «Elegidos por pieza» y se guarda con la guía.
5. Las bisagras se proponen del lado que tiene un lateral o divisor donde atornillar.
6. Los herrajes dibujados de un mueble borrado, o metido en otro grupo, se listan y se quitan con confirmación y un solo Deshacer.

## Planos A4

7. **Altura de cada estante y posición de cada divisor,** debajo del nombre en el listado. La altura va de la base del mueble, con patas o zócalo, a la cara de abajo de la pieza. La posición va de la cara de afuera del lateral izquierdo a la cara izquierda del divisor, mirando el frente. La hoja lo explica al pie del listado.
8. Lo que no se puede medir con seguridad (piezas inclinadas, un dibujo que no mira el frente) sale sin valor. Puertas, patas y piezas de cajón no llevan.
9. Las alturas nunca suman una hoja: si no entran en el listado van a las notas, y si tampoco entran se avisa.
10. **En Interior, los códigos van a los costados del dibujo, con una línea a su pieza,** si entran todos. Si con ellos la hoja no sale, se imprime sin códigos. Una línea de trazos marca una pieza tapada. «Mostrar IDs» los prende o los apaga, y lo que una guía ya eligió no cambia.
11. Las columnas Corte y Cantos salen solo con esa opción prendida. El aviso de forma no rectangular sale una sola vez. La flecha de una nota ya no queda bajo su círculo.

## Límites conocidos

- Una guía guardada con alguna pieza sin tirador **no se abre en versiones anteriores**, que la rechazan sin modificarla. Las demás guías sí.
- Una guía vieja que nunca eligió «Mostrar IDs» ahora muestra los códigos en Interior.
- Con «Exterior + interior» los códigos casi nunca entran solos; se prenden a mano.
- La lista de compra usa los muebles generados. Si falta alguno del modelo, se avisa arriba.

## Pruebas

- El TXT de la maderera no cambia: esta versión no toca su código.
- Las alturas y posiciones se compararon con una cuenta a mano en un placard, un bajo mesada con patas, una alacena y un vestidor de 53 piezas; los dos primeros también corridos, girados 37° y espejados.
- Pruebas anteriores que cambiaron: las que fijaban la columna Corte vacía y los códigos apagados por defecto en Interior, y una de cotas sin lugar, que ahora usa un mueble más grande.
- Resultado local: 947 pruebas unitarias, 417 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan. En la primera pasada una unitaria superó su límite de tiempo; se quitó un dibujo repetido y se repitió la serie completa. La revisión encontró que los códigos automáticos podían trabar una hoja con observaciones muy largas; se corrigió y se volvió a repetir.
