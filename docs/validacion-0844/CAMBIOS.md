# Candidata 0.8.44 — Salidas: CSV, paquete de obra, Maderera y PDF A4

Base: 0.8.43 (`6bdaa90`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: los hallazgos SAL- y FUN- de la revisión integral de la 0.8.41 que tocan lo que sale de la extensión (CSV, paquete de obra, TXT para la maderera y PDF A4).

## 1. CSV y paquete de obra (SAL-02, SAL-04, SAL-05, SAL-13, SAL-17)

- **ID mueble estable (SAL-02).** El CSV suma la columna «ID mueble», el mismo valor que `muebles[].id` del paquete de obra (el id persistente de SketchUp). App Santo debe emparejar por ese id y usar el nombre solo para CSV viejos; está documentado en `docs/integracion-app-santo/CSV_PIEZAS.md` y `OBRA_JSON.md`. El paquete no cambia de esquema.
- **Código de módulo desde las piezas.** Si el mueble no tiene código en la guía ni en el nombre, el paquete toma el Mxx que repiten más de la mitad de sus piezas (y ninguna dice otro).
- **Avisos de nombres.** Nombres de mueble repetidos y nombres por defecto de SketchUp («Grupo#3», «Componente#1», «Sin nombre», vacío) se avisan en un bloque «Revisá antes de exportar» en Piezas, con «Ir a nombrar» que abre ese mueble en Muebles; también después de guardar el CSV o el paquete y después de «Generar guías». No bloquean.
- **SKU y Unidad (SAL-04).** Columnas «SKU» (de la ficha de placa, canto o herraje) y «Unidad» (`par` para correderas, `u` para el resto). La designación de herrajes usa el nombre de la ficha.
- **Veta y canto por lado (SAL-05, SAL-13).** Columna «Veta» («A lo largo (L)», «A lo ancho (A)», «Sin veta») y cuatro columnas de canto: «Canto largo sup», «Canto largo inf», «Canto ancho izq», «Canto ancho der». Las tiras de canto usan el vocabulario de la tabla de Muebles (Largo superior, Largo inferior, Ancho izquierdo, Ancho derecho). «Aproximada» queda solo para piezas no rectangulares; un ancho de canto estimado va a «Aviso de la ficha».
- **Muebles imposibles (SAL-17).** Aviso si un mueble supera 3000 × 2800 × 1200 mm o parece contener otros (piezas con dos códigos Mxx distintos, o dos o más grupos internos de 8 piezas o más). Un cajón no lo dispara. No bloquea.
- Las 13 primeras columnas del CSV quedan en el mismo orden; las nuevas van al final.

## 2. Maderera (SAL-03, SAL-06, SAL-07, SAL-15, FUN-08)

- **Código de módulo en el TXT (SAL-03).** El detalle de cada pieza dice «M03·P01 Lateral» cuando hay código. Máximo 80 caracteres: se acorta el nombre y se conserva el código.
- **Zona útil de Experto (SAL-06).** El área útil de la placa empieza en el refilado; la referencia dice «Refilado 10 mm arriba e izquierda».
- **Sobrante de canto (SAL-07).** Campo nuevo «Sobrante de canto por tira mm» (30 por defecto, de 0 a 200). Columnas «Metros netos / Con sobrante / A comprar». Experto mantiene el 15 %.
- **Cantos sin vincular (FUN-08).** Si hay cantos sin ficha, el estado dice «TXT listo · N cantos sin vincular» en tono de aviso, con una fila «Sin vincular».
- **Última placa casi vacía (SAL-15).** Si la última placa usa menos del 15 %, un aviso lista hasta 4 piezas que la ocupan.

## 3. PDF A4 (FUN-07, SAL-08, SAL-09)

- **Herrajes por mueble (FUN-07).** La hoja 1 de cada mueble muestra un recuadro «HERRAJES» con el mismo cálculo que Herrajes, el CSV y el paquete (por nombre o por la función elegida, más los agregados a mano). Si no entra, va a una hoja 1b «HERRAJES DEL MUEBLE». Si la lectura de herrajes falla, el PDF sale igual.
- **Listado que se compacta (SAL-08).** Primero se achican las notas (hasta 15 mm; el listado puede llegar a 147 mm en lugar de 127). Si todavía faltan pocas filas (hasta un tercio), solo esas pasan a la hoja 1b «LISTADO DE PIEZAS · CONTINUACIÓN», con el aviso «Siguen en la hoja 1b: N filas más (E22 a E24)…». Una lista mucho más larga pasa entera a la hoja 2, agrupada por placa, como antes.
- **Filas agrupadas con nombres distintos (SAL-09).** Muestran todos los nombres: «Base / Tapa». Vale para el listado, la hoja 2, «Copiar tabla» y las etiquetas.

## Pruebas nuevas

- vitest: `tests/export-checks.test.ts`, `tests/salidas-0844.test.ts`, `tests/pdf-a4-0844.test.ts`; casos nuevos en `cutlist-model`, `hardware`, `hardware-manual`, `obra` y `sheet-optimizer`.
- Ruby: `sketchup_offline/test/maderera_placas_test.rb`; etiquetas de tiras actualizadas en `cutlist_test.rb` y `grain_order_test.rb`.
- Playwright: `tests/offline/maderera-placas.spec.ts`; casos nuevos en `piezas.spec.ts` (ID mueble, «Ir a nombrar»), `cutlist-model-material.spec.ts` y `a4-hoja2.spec.ts`.

## Qué se conserva

- El formato del CSV (BOM, `;`, coma decimal, CRLF) y el orden de las 13 primeras columnas.
- El esquema del paquete de obra (`id` ya era obligatorio desde 0.8.35).
- No se agregan atributos al modelo; las guías guardadas cargan igual.

## Límites y pendientes

- Todo probado con dobles. Falta SketchUp real: el PDF con herrajes leídos de un modelo, el TXT importado en la maderera y el CSV abierto en Excel y en App Santo.
- App Santo todavía empareja por nombre: necesita su propio cambio para usar «ID mueble».
- Los umbrales de mueble imposible (3000 × 2800 × 1200 mm, grupos de 8 piezas) son heurísticos; un falso positivo solo avisa.
- Excel puede leer un id corto como fecha; está anotado en `CSV_PIEZAS.md`.
- Con el listado A4 más alto, algunas listas que antes pasaban a la hoja 2 ahora quedan en la hoja 1.
