# Candidata 0.8.51 — Limpieza visual de todas las secciones

Base: 0.8.50 (`8016b0d`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: la tercera parte de la revisión de las ocho secciones: datos repetidos, botones y títulos distintos en cada una, ventanas angostas que desbordan y un listado de Piezas que gastaba papel.

## En todas las secciones

1. «Sin guardar» se ve una sola vez, en la barra de arriba. El nombre de la sección no se repite debajo.
2. Los buscadores, bordes y botones tienen el mismo aspecto. Cada sección tiene un solo botón oscuro propio: su acción principal.
3. Nada desborda a 440 px de ancho y la barra angosta ocupa dos renglones.

## Muebles e Inicio

4. La lista va siempre a la izquierda del dibujo. El código y el nombre de la pieza elegida ya no se repiten arriba de la tabla.
5. Herramientas del visor en un renglón, con la instrucción larga en «?». «Restablecer» aparece solo si se movió la vista.
6. Codificar muestra solo las piezas que cambian.
7. «Guía guardada…» se borra si después se cambia o se deshace algo en SketchUp. Una pieza sin nombre avisa una sola vez.
8. Inicio pierde el título de presentación.

## Materiales

9. Buscador y acciones en una fila, filtros en una sola franja debajo. Un solo menú «Herramientas».
10. Tarjetas más bajas: medida y SKU en un renglón. Un filtro con resultados en la biblioteca plegada la abre.
11. **Corrección:** el SKU automático de una ficha creada desde un material del modelo ahora sigue al nombre. Antes quedaba fijo, como si se hubiera escrito a mano.

## Piezas

12. Resumen y acciones en un renglón, con «Exportar CSV» como acción principal. Cada fila dice pieza, código y mueble.
13. **Impresión:** las secciones siguen en la hoja actual, repiten el encabezado y no cortan filas. El listado de prueba de 34 piezas pasó de 6 hojas A4 a 2 (3 en Carta).
14. Un volumen que daría 0,000 m³ se ve «—». El resumen avisa cuántas piezas no tienen material.

## Herrajes y Maderera

15. Herrajes dice una sola vez qué herrajes no tienen ficha, con «Cargar en Materiales». Un mueble sin herrajes ocupa un renglón.
16. Los totales de herrajes cuentan unidades también en lo agregado a mano: 200 tornillos son 200, no 1.
17. Maderera no repite modo, formato de placa ni cantidad de materiales, y muestra los totales en una franja. El buscador entiende «3 mm», «3mm» y nombres sin acento.
18. **El TXT no cambia:** 29 archivos idénticos a los de la 0.8.50 byte a byte.

## Planos A4

19. La franja de arriba de la hoja ocupa la mitad y sus botones son secundarios: el oscuro es «Exportar PDF A4».
20. Cuando la hoja no entra, el motivo sale una sola vez, con «Ir a corregir».
21. **Profundidad en Interior:** la medida no cambia. El pie aclara «PROF. CON PUERTAS» (o FRENTES) si las puertas o frentes ocultos la modifican. El resto de la hoja es idéntico: 28 hojas comparadas píxel a píxel contra la 0.8.50.

## Pintar y Dibujar pieza

22. Las muestras van en una grilla que usa todo el alto de la paleta, y la ventana no se corta en tamaños chicos.
23. **«Quitar canto» sobre pintura suelta:** si el borde señalado tiene un material de SketchUp sin ficha ni tipo de OpenCutList, el clic lo devuelve a su placa con un solo Deshacer. Solo con 1 canto y «Solo esta», y si la pieza tiene una única placa. En los demás casos avisa, como antes.
24. El mensaje final de Dibujar pieza es más corto.

## Pruebas

- Nuevas: `planos-0851`, `planos-0851-avisos` y `piezas-0851`, más casos en Materiales, Herrajes, Maderera, Pintar, visor de Muebles y Ruby (SKU automático y «Quitar canto»).
- Cambiadas las que fijaban el aspecto anterior: textos, posición de la lista de Muebles a 1000 px, solapa de Piezas y avisos de la hoja A4.

## Límites

- La cantidad de hojas al imprimir se midió en Chromium con márgenes de 10 mm: la impresora puede cambiarla.
- Una sección plegada de Piezas se imprime solo con su título, como antes; el CSV la lleva entera.
- Faltan confirmar en SketchUp para Windows «Quitar canto» sobre pintura suelta, con un solo Deshacer, y lo pendiente de la 0.8.50: el teclado al elegir una muestra, Enter en Dibujar pieza y el grupo espejado.
