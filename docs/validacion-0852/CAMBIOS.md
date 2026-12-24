# Candidata 0.8.52 — Autoprueba dentro de SketchUp y pendientes que pueden costar material

Base: 0.8.51 (`ceb32d4`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: la última validación dentro de SketchUp registrada en el repositorio es la de la 0.8.8. Desde entonces todo se probó con dobles. Esta versión trae la prueba que corre en el SketchUp del taller y devuelve un informe.

## Probar en este SketchUp

1. **Dónde:** Extensiones > Planos Santo > «Probar en este SketchUp…». Tarda alrededor de un minuto y termina pidiendo dónde guardar un `.txt`.
2. **Solo en un modelo nuevo y vacío.** No empieza si el modelo está guardado, tiene algo dibujado (salvo la figura de escala), tiene datos de Planos Santo o si la ventana de la extensión está abierta.
3. **Qué hace:** arma un mueble de prueba y comprueba 14 cosas: archivos instalados, lectura de medidas, Dibujar pieza (también en un grupo espejado), materiales con foto y color, pintura de placa, de 1, 2 y 4 cantos, «Quitar canto», «solo esta» en una copia, nombres en instancia y definición, giro de veta, TXT de la maderera, herrajes y avisos de cambio del modelo. En ocho de ellas comprueba que un solo Deshacer vuelva todo atrás.
4. **Qué no toca:** usa una biblioteca de materiales temporal, no la del taller. No abre, cierra ni guarda modelos. Al terminar borra lo que dibujó.
5. **Si cambiás de modelo mientras corre,** se detiene sin tocar el otro.
6. **El informe** dice PASA, FALLA o NO SE PUDO PROBAR en cada punto, con el motivo. Lleva versión de SketchUp, sistema y escala de pantalla; no lleva rutas, nombre de usuario ni datos de la biblioteca.

## Maderera

7. **El aviso de TXT viejo ya no se pierde al salir de Maderera.** Antes, ir a otra sección y volver lo borraba, aunque el modelo hubiera cambiado. Se borra al analizar otro modelo.
8. El aviso también aparece si la ficha de la placa pasó de sin veta a con veta, o al revés, después de guardar el TXT: cambia si la máquina puede girar las piezas.
9. El TXT no cambia.

## Piezas

10. **Una sección plegada se imprime entera.** Antes salía solo su título.
11. Con un filtro, una búsqueda o una sección oculta, la hoja impresa empieza con «Listado parcial» y dice qué falta.
12. «Imprimir» se apaga mientras el listado se está releyendo o si no se pudo releer, como ya pasaba con el CSV.
13. **El CSV dice por qué un canto quedó «Sin leer»,** en «Aviso de la ficha» y con el lado: `Sin leer largo superior: Retazo (no es de tipo canto)`. Las columnas y su orden no cambian.

## Muebles

14. Enter en el nombre de una pieza pasa a la siguiente sin robarle el foco a otro campo elegido en ese instante. Antes, lo escrito podía caer en la pieza equivocada.

## Pruebas

- Nuevas: `self_test_test.rb`, que corre la autoprueba contra un doble sano y contra dobles con fallas puestas a propósito (Deshacer, «Hacer único», nombre de definición, textura y avisos de selección): en cada caso falla la comprobación que corresponde.
- Nuevos casos en Maderera, Piezas impresa, CSV, menú, instalación y controlador.

## Límites

- **La autoprueba nunca corrió en SketchUp.** Una FALLA en el informe puede ser de la extensión o de la propia prueba; el detalle sirve para distinguirlas.
- No puede comprobar el foco del teclado al elegir una muestra, Enter en Dibujar pieza ni la impresión: siguen como pasos a mano.
- El aviso de TXT viejo se pierde al cerrar la ventana de Planos Santo.
- Un canto pintado con el material de otra placa sale vacío en el CSV, igual que «sin canto». En pantalla Piezas dice «Revisar».
