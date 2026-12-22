# Candidata 0.8.43 — Pincel en vista y sección Muebles

Base: 0.8.42 (`190a721`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: los hallazgos HER- de la revisión integral de la 0.8.41 que quedaban para el pincel en vista, y un pedido del taller para la sección Muebles.

## 1. Pincel en la vista (HER-01, HER-02, HER-03, HER-08, HER-09, HER-13, HER-14, HER-15)

- **Ctrl+clic = «Todas las iguales» (HER-02).** Antes, en la vista el alcance era siempre «Solo esta»; «Todas las iguales» existía solo en la paleta. Ahora Ctrl+clic pinta todas las copias en una operación (un Ctrl+Z). El permiso vale solo para ese clic: no se guarda ni se recuerda. Mientras se sostiene Ctrl, el globo, el resaltado de las copias y la barra de estado dicen «Todas las iguales (N)». Si Ctrl no viene en el clic, se pinta solo esa pieza, para que una tecla pegada nunca pinte todas las copias.
- **Módulo copiado (HER-03).** Dentro de un módulo con copias, el clic común sigue sin escribir y ahora dice qué hacer: «Está dentro de «Bajo 60» (2 copias): Ctrl+clic pinta las 2.». Ctrl+clic pinta la definición compartida.
- **Aviso de copias (HER-01).** Con «Solo esta» y una pieza con copias, el globo muestra en ámbar «Se separa de sus N−1 copias · Ctrl+clic pinta las N». No aparece si la pieza ya tiene ese material.
- **Quitar canto (HER-08).** Sobre un borde sin canto: «Este borde no tiene canto.», cursor bloqueado, y el clic dice «No había canto para quitar.» sin escribir. Con canto: «→ Vuelve a <placa>», con la placa que se va a restaurar. Si la pieza tiene más de una placa, lo avisa antes del clic.
- **Barra de estado con atajos (HER-09).** Muestra los atajos del modo activo, por ejemplo «Clic pinta · Ctrl+clic todas las iguales · Alt toma material · ↑↓ pieza de atrás · ←→ material · Clic derecho: más». Se mantiene lo de la 0.8.42: el resultado de cada acción queda 3 s.
- **Aviso de espesor (HER-13).** Si la pieza y la placa difieren en más de 0,5 mm: «La pieza mide 15 mm, la placa es de 18 mm», en ámbar y sin bloquear. Solo al pintar placas.
- **Globo más limpio (HER-14).** «(de N)» solo si hay copias; el SKU aparece solo si dos fichas comparten nombre.
- **Cuentagotas (HER-15).** Con Alt marca solo el contorno de la cara, en cian, sin rellenarla con el color del pincel.

## 2. Muebles

- **Proponer nombres en la tabla.** Ya no abre otra ventana: «Proponer nombres por geometría» completa las filas de «02 Grupos y piezas». Las propuestas seguras quedan escritas; las dudosas dicen «Revisar · Sugerido: X» con «Usar». Cada fila muestra cómo va a quedar el nombre («Quedará: …») y tiene «Aplicar» y «Descartar». «Aplicar todas» guarda la guía y renombra en SketchUp en una operación (Ctrl+Z), igual que antes. Teclas: Enter y Mayús+Enter recorren filas, Esc deshace la fila, Ctrl+Enter aplica todas.
- **Marcar frente** pasa al visor del mueble (botón «Marcar frente»: tocás la cara exterior del frente). Las propuestas abiertas se recalculan y lo escrito a mano se conserva. Los enlaces de Planos A4 llevan a este mismo flujo.
- **Lista de la izquierda en dos.** Arriba, «Seleccionados»: lo que estaba seleccionado en SketchUp al analizar y los muebles elegidos. El resto queda en «Resto del modelo (N)», cerrado por defecto. Reemplaza al filtro «Mostrar en el listado».
- **Grupos y piezas sueltas.** Cada lista se divide en «Grupos» y «Piezas sueltas». Una pieza fuera de su grupo dice dónde está («· en Bajo Mesada»).
- **Canto de cada pieza.** Junto a las medidas, un rectángulo chico marca en rojo los lados con canto (el largo horizontal) y muestra el nombre del canto, abreviado (completo al pasar el cursor). Sin canto: rectángulo vacío. Un lado sin leer va punteado. Si no se pudo leer el listado, no se muestra nada.

- **Marcar frente (revisión del PR):** la cara se marca al soltar el clic y solo si no se arrastró; girar o desplazar el dibujo desde una cara ya no la guarda como frente.

## Pruebas nuevas

- Ruby: `PavPincelEnVista0843Test` (14 pruebas) en `pincel_avanzado_tool_test.rb`; textos actualizados en `hito2_pincel_test.rb`.
- vitest: `tests/muebles-0843.test.ts` (propuestas, cantos por lado, listas de elección).
- Playwright: `tests/offline/muebles-0843.spec.ts` (listas partidas, canto en la tabla, axe). Los specs de nombres pasaron del diálogo al flujo en la tabla.

## Qué se conserva

- Contratos JSON con la paleta: los campos nuevos del globo son opcionales. No se agregan atributos al modelo; las guías guardadas cargan igual.
- La regla del pincel: el permiso para todas las copias nunca sobrevive al gesto que lo da.

## Límites y pendientes

- Todo probado con dobles. Falta SketchUp real, en especial: que SketchUp informe Ctrl en el clic en Windows; Mac (Opción es a la vez el modificador de copia y el cuentagotas, así que ahí Ctrl+clic no se anuncia y queda «Todas las iguales» de la paleta); marcar el frente sobre geometría real; la lectura extra del listado en modelos grandes; cómo se leen las listas con muchos grupos.
- Lo que se sacó del diálogo de nombres: su dibujo propio («Ocultar frente», «Girar 90°», «Rotar»), los filtros por confianza y «Agrupar piezas iguales en las sugerencias». El visor de Muebles ya rota y separa piezas.
- Una fila agrupada que mezcla funciones (un lateral y una división del mismo componente) queda para revisar, sin nombre escrito.
- Quedan para después: la tira limitada a 24 materiales, achicar las bandas del pincel, el rendimiento por clic y lo pendiente de Dibujar pieza y de los herrajes 3D.
