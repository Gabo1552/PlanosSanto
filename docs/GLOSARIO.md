# Glosario de Planos Santo

Las palabras que usa la ventana, una sola por concepto. Vale para botones, títulos, avisos, ayudas y lo que se imprime. No cambia identificadores del código, claves JSON, formatos de archivo ni atributos guardados en el modelo.

Origen: UX-05, UX-06 y UX-07 de la revisión de la 0.8.41. Aplicado en 0.8.45.

## Palabras que se usan

| Palabra | Qué es | Dónde aparece |
|---|---|---|
| **Mueble** | El grupo o componente de SketchUp que se elige en Muebles y tiene su guía. | «Nombre del mueble», «Elegí los muebles», «Ir a Muebles». |
| **Pieza** | Cada placa (o parte) de un mueble. | Muebles, Piezas, Planos A4. |
| **Código** | Lo que identifica a una pieza en el plano: P01, o M03·P01 con el módulo. En pantalla no se dice «ID». | «Código o nombre de la pieza», columna «Código», «Código actual → nuevo», «Codificar piezas». En el PDF la columna dice «Cód.» por espacio. |
| **Módulo** | El código Mxx de un mueble (M01, M02…). | Muebles, TXT, paquete de obra. |
| **Obra** | La abreviatura de la obra que encabeza los nombres. | Muebles. |
| **Guía** | Lo que se genera por mueble y se guarda dentro del SKP: nombres, códigos, notas y vistas. | «Generar guías», «Guardar guía». |
| **Plano A4** | La hoja que se imprime (PDF). | Sección «Planos A4», «Exportar PDF A4», eyebrow «PLANO A4». |
| **Listado de piezas** | La tabla de Piezas con material, medidas y cantos. | Piezas, «Exportar CSV», hoja 2 del PDF («listado completo»). |
| **Ficha** | Solo la ficha de un material en Materiales (placa, canto, herraje). | «Ficha completa», «Para Maderera falta: …». |
| **Maderera** | La sección que agrupa las piezas por placa y arma un TXT por placa para el portal de la maderera. | «TXT para la maderera», «pendiente en Maderera», «Imprimir placa y cantos de cada pieza (según Maderera)». |
| **Placa / Canto / Herraje** | Los tipos de material. | En todas las secciones. |
| **Paquete de obra** | El JSON de todos los muebles para App Santo. | Piezas › Más. |
| **Actualizar desde el modelo** | La única acción para volver a leer el modelo de SketchUp. Desde la 0.8.60 está en «⋯ Opciones», y a la vista solo cuando es lo que toca: otro modelo activo, una lectura que falló, la franja de análisis desactualizado, un aviso que la pide o la revisión de Materiales. En un aviso: «Actualizá desde el modelo». | Botones, avisos de error y mensajes de Ruby. |
| **Analizar** | Solo la primera lectura, cuando el modelo todavía no se analizó. | «Analizar el modelo», franja «Modelo sin analizar». |
| **Guardar / Exportar** | «Guardar» escribe dentro del SKP (la guía); «Exportar» escribe un archivo aparte (PDF, CSV, TXT, paquete). | Encabezado, Piezas, Maderera. |
| **Abrir / Abrir carpeta** | Después de exportar, abren el archivo recién escrito o su carpeta. | Aviso de éxito del PDF, CSV, paquete y TXT. |

## Palabras que no se usan en pantalla

| No usar | Usar | Por qué |
|---|---|---|
| pedido | Maderera, TXT para la maderera, placa y cantos | El pedido pieza por pieza se sacó en 0.8.20; el usuario buscaba algo que no existe. |
| ID (de una pieza) | código | «ID» y «código» eran lo mismo con dos nombres. |
| grupo (por mueble) | mueble | «Grupo» queda solo para hablar de objetos de SketchUp: «Cerrá el grupo o componente», «Agrupá las placas», «Sincronizar nombres de grupos y piezas en SketchUp». |
| ficha de armado | plano A4 | «Ficha» es solo la de Materiales. |
| despiece | listado de piezas; codificar piezas | Una sola palabra para la lista. |
| Reanalizar, Volver a analizar, Analizar de nuevo, Volver a leer, Generar (en Piezas) | Actualizar desde el modelo | Cinco nombres para la misma acción; «Generar» se confundía con «Generar guías». |

## Excepciones a propósito

- **«ID mueble»** sigue como nombre de columna del CSV: es un dato para App Santo (el id persistente de SketchUp), no el código de la pieza, y cambiarlo rompería a quien lee el CSV.
- Lo que sale en archivos (encabezados del CSV, columnas del TXT, claves del paquete de obra) no cambia con este glosario: son formatos.
- En el código, las acciones de Ruby, las claves JSON y el diccionario del modelo (`PlanosSantoPedidos`, `order_references_partial`, `order`…) conservan sus nombres.
