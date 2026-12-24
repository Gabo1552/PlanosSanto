# Candidata 0.8.56 — Cambios de obra

Base: 0.8.55 (`317f698`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: dos faltas de la revisión de la 0.8.52. Cuando el cliente cambiaba de color había que pintar pieza por pieza, y cuando el modelo cambiaba después de mandar el pedido no se sabía qué volver a pedir.

## Materiales: cambiar un material por otro

1. **«Cambiar por otro…», al pie de la ficha de una placa o un canto.** Se elige el material nuevo y, antes de aplicar, se ve cuántas piezas cambian y de qué muebles. Se aplica con un solo Deshacer. Si el material nuevo no estaba en el modelo, se instala en la misma operación.
2. Una placa se cambia por otra placa y un canto por otro canto. Al cambiar una placa se listan los cantos que quedan puestos: siguen como están, salvo que elijas otro en ese paso.
3. Alcance: toda la obra o solo algunos muebles.
4. **Lo que no se puede cambiar se cuenta y se nombra, con el motivo:** piezas bloqueadas, textura proyectada, caras grandes con dos placas distintas, o un componente repetido con copias que quedarían afuera. No se hacen únicas las copias.
5. Avisa si el espesor de la placa nueva no coincide con el de las piezas: las medidas del modelo no cambian.
6. La placa de cada pieza se decide como en Piezas y Maderera (0.8.53), y la veta como con el pincel.
7. Piezas, Maderera y Planos se actualizan solos. Hasta que terminan de leer el modelo dicen «Cambió un material del modelo», y ya no «Primero generá las guías».

## Maderera: qué cambió desde el último TXT

8. **Una línea dice si el pedido sigue igual** («Igual al TXT del 12/12.») o qué cambió («Cambió desde el TXT del 12/12: 1 nueva y 1 sacada.»). «Ver qué cambió» muestra el detalle por placa: nuevas, sacadas, cambiadas («Largo 720 → 700») y las que pasaron a otra placa.
9. No cuenta como cambio mover o agrupar un mueble, renombrar una pieza, darla vuelta, ni girarla en una placa sin veta.
10. Las piezas se emparejan por su identidad, no por el nombre. Si hay dos candidatas no adivina: salen una nueva y una sacada.
11. **Sigue después de cerrar SketchUp.** Se guarda en la carpeta de datos de Planos Santo, en `pedidos/`, un archivo por SKP. Exportar un TXT no escribe nada en el modelo.
12. Si no hay certeza de que es la misma obra, no compara y lo dice.
13. Reemplaza al aviso «El TXT guardado quedó viejo», que se perdía al cerrar la ventana.

## Pintar

14. Tocar Tab justo cuando la paleta terminaba de aplicar un material ya no se pierde.

## Límites conocidos

- Renombrar o mover el SKP, o «Guardar como», corta la comparación hasta el próximo TXT.
- Se recuerdan 100 obras durante un año.
- Las piezas de muebles que hoy no están en la guía no se comparan, y se avisa.
- Las piezas ocultas también cambian de material, y se avisa antes.
- Solo se parte de un material con ficha en la biblioteca.

## Pruebas

- Mismo modelo sintético de 40 y de 500 piezas en la 0.8.55 y la 0.8.56: los TXT salen idénticos byte a byte.
- Al cambiar la placa, el TXT manda la nueva con las mismas medidas y cantos; tras Deshacer vuelve idéntico.
- 500 piezas: contar o cambiar tarda cerca de un segundo; comparar con el último TXT, unos 50 ms.
- Resultado local: 969 pruebas unitarias, 422 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan. En la primera pasada falló «Quitar canto» del pincel en Ruby 3 (SketchUp 2024 en adelante), por un cambio de esta versión; en la segunda, el Tab de Pintar. Se corrigieron los dos. La revisión encontró que las copias de un mismo mueble se confundían entre sí en «qué cambió desde el último TXT»; se corrigió y se repitió la serie completa.
