# Candidata 0.8.63 — Herrajes como el pincel e interfaces más limpias

Base: 0.8.62. Estado de esta candidata: **pendiente de comprobar en SketchUp**. La 0.8.61 y la 0.8.62 tampoco se comprobaron todavía dentro de SketchUp.

## Herramienta «Herrajes»

Reemplaza a «Colocar tocando». Funciona como la de pintar placas y cantos: primero se elige y después se toca.

1. Se prende con el botón **Herrajes** de la barra de SketchUp o con «Poner tocando» en la ventana. No hace falta generar las guías.
2. Arriba en la vista se elige **Puerta**, **Cajón**, **Corrediza** o **Quitar**. Tab pasa de una a otra.
3. Al apoyar el cursor sobre una pieza se ve lo que se va a poner. Un clic lo pone:
   - **Puerta**: las bisagras, según el alto. El lado sale solo, o se elige Izquierda o Derecha (también con las flechas).
   - **Cajón**: el par de correderas más largo que entra en el mueble.
   - **Corrediza**: un riel arriba y otro abajo, del ancho del hueco.
   - **Quitar**: saca los de esa pieza.
4. No importa cómo se llame la pieza: vale lo que elegiste. Queda guardado en el modelo y cuenta para la compra.
5. Volver a tocar la misma pieza reemplaza lo que tenía. Cada clic es un solo Ctrl+Z. Esc termina.
6. Si no se puede, el cartel dice por qué antes del clic.

## Pantallas más limpias

Se revisaron todas las secciones. Las medidas, el CSV y el TXT de la maderera no cambian.

- **Herrajes**: «Poner tocando» es el botón principal. Todas las tablas tienen las mismas columnas, cada bisagra va en un renglón y solo se marca lo agregado a mano.
- **Pintar**: después de terminar el cuentagotas ya no sigue pidiendo un clic. En «Necesitan atención» vuelve a verse el color a elegir.
- **Materiales**: Duplicar, Exportar y Archivar están en «Más». «Dirección de fibra» ahora es «Veta».
- **Maderera**: el aviso del TXT guardado trae sus botones y cada medida muestra una sola cantidad.
- **Inicio**: el título es la obra, no el mueble abierto.
- **Muebles**: las medidas de cada pieza van en un renglón y entran más piezas a la vista.
- **Piezas**: encabezado de un renglón («Largo · mm», «Ancho · mm»). Si el filtro no encuentra nada, hay un botón para mostrar todas.
- **Planos A4**: «Aplicar» y «Cancelar» arriba de la lista de piezas ocultas; las alturas de estante iguales van juntas.
- **Hojas**: la línea de cada código termina en el borde de su etiqueta. Lo que escribe el taller va primero y en oscuro. El dibujito de cantos ya no pisa la línea de abajo. Los avisos de forma y de veta están en palabras del taller.

## Límites conocidos

- Los **rieles** son una guía visual con medidas genéricas. El sistema corredizo (carros, frenos, perfil) se sigue agregando a mano en la lista de compra.
- «Volver a colocar» no recalcula los rieles: los deja como están. Si cambiaste la medida de la puerta, volvé a tocarla con Corrediza.
- Con la guía generada se usan sus lados y alturas de bisagra. Sin guía, se calculan automáticamente.
- Con dos vistas en la misma hoja, el texto de la profundidad puede quedar lejos de su línea. La medida es correcta.

## Pruebas

- Resultado local: 1088 pruebas unitarias, 452 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Se probó con dobles de SketchUp y muebles sintéticos, no dentro de SketchUp. Los clics de la herramienta «Herrajes» también son simulados.
