# Candidata 0.8.57 — Estantes regulables

Base: 0.8.56 (`dbc03ba`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: pedido del taller. La altura de los agujeros para estantes regulables se calculaba a mano en cada lateral.

## Planos A4: marcar el estante

1. **Se toca un estante en el dibujo y se elige «Fijo» o «Regulable».** El agujero del medio queda donde apoya el estante como está dibujado (su cara de abajo).
2. De fábrica son 5 agujeros por columna: el del medio, 2 hacia arriba y 2 hacia abajo; 32 mm entre alturas; a 37 mm del frente y del fondo del estante; Ø5 y 10 mm de profundidad. Todo se cambia ahí mismo.
3. Cuántos van hacia arriba y hacia abajo es de cada estante; las otras medidas valen para todo el mueble. **Lo último que se usó queda para el próximo mueble**, en esa computadora.
4. «Usar en todos los estantes del mueble» copia la cantidad del estante elegido a los demás.
5. Un estante que se llama «regulable», «móvil» o «ajustable» se propone para marcar. No se marca solo.
6. No se ofrecen pisos, techos, tapas, travesaños ni piezas de cajón.

## Hoja de agujeros

7. La guía suma una hoja al final del mueble con **cada lateral y divisor visto por la cara que se agujerea**. De cada estante dice solo la altura del primer agujero y la del último («286 a 414»), y abajo las distancias de las dos columnas. Cada cuánto van, el diámetro y la profundidad se dicen una sola vez, arriba.
8. **Las alturas se miden desde el canto de abajo de esa pieza** y las distancias desde su canto del frente, para marcar antes de armar. No son las alturas de estantes de la hoja 1, que se miden desde la base del mueble.
9. Dos piezas con los mismos agujeros salen en un solo dibujo, que dice si la otra va espejada.
10. La hoja 1 dice en qué hoja están los agujeros. Un mueble sin estantes marcados imprime lo mismo que antes.

## Avisos, en la pantalla y en la hoja

11. El estante mide lo mismo que el hueco: necesita algo de juego para entrar.
12. Divisor con estantes regulables de los dos lados: los agujeros se encuentran dentro de la placa, y qué profundidad usar.
13. Una altura donde el estante choca con otra pieza o queda del otro lado de un estante fijo o del piso, o donde el agujero cae fuera del lateral, se saca y se avisa.
14. Un estante sin lateral de un lado, torcido o con poco fondo no se calcula, y se dice por qué.

## Herrajes

15. Suma 4 soportes por estante regulable en Herrajes, en la lista de compra y en la hoja A4. Toma el nombre y el SKU de la ficha de soporte para estante **solo si su nombre dice el mismo diámetro** («Soporte para estante Ø5»): uno de otro diámetro no entra en el agujero.

## Límites conocidos

- **Una guía con estantes regulables no se abre en versiones anteriores.** Sin ninguno marcado, sí.
- No dibuja los agujeros en el modelo ni los manda a la maderera: el TXT no cambia.
- Si se mueve el estante en SketchUp, las alturas cambian al actualizar la guía. Una hoja ya impresa queda vieja.
- Solo estantes horizontales y derechos respecto del frente, con un lateral o divisor de cada lado.

## Pruebas

- Alturas y distancias comparadas con cuentas hechas a mano: mueble derecho, corrido, girado y espejado; con patas, con zócalo y con divisores que arrancan más arriba que el lateral.
- PDF real de un vestidor de 43 estantes: cada estante tiene impresas sus alturas y sus distancias.
- Resultado local: 993 pruebas unitarias, 425 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan. Antes, las revisiones encontraron que se podía tomar una ficha de soporte de otro diámetro, que con muchos agujeros alguno caía del otro lado de un estante fijo, que un lateral con muchísimos estantes no entraba en la hoja y que no se avisaba si las alturas quedaban demasiado juntas. Se corrigieron y se corrió la serie completa después.
