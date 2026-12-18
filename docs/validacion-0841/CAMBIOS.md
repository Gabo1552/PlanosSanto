# Candidata 0.8.41 — Herrajes aparte, nombre en instancia y definición, visor de placas, pintura que muestra el material actual e interfaz más limpia

Base: 0.8.40 (`220ef27`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API.

## 1. Módulo «Herrajes» y herrajes agregados a mano

- **Qué había:** los herrajes vivían dentro de Piezas (sección «Herrajes según el nombre de las piezas») y solo se calculaban por el nombre o la forma de las piezas.
- **Cambio:** módulo propio en el riel, después de Piezas. Una tarjeta por mueble con lo calculado y lo agregado a mano, marcados por su origen. «+ Agregar herraje» por mueble: ficha de la biblioteca (tipo herraje) u «Otro» con nombre libre, y cantidad (1 a 9999, hasta 30 por mueble). La cantidad se edita y se quita con ✕. Se conserva todo lo de 0.8.36 a 0.8.39 (cálculo, sugeridos por la forma, elección por pieza, colocación en 3D y lado de bisagras). Acción principal: «Colocar en el modelo»; «Quitar del modelo» y «Volver a leer las piezas» en «Más».
- **Datos:** campo opcional `hardware: [{id, name, quantity, catalogId?}]` por mueble en la guía (`lib/model.ts`, `guide.ts`, `guide_store.rb`). Una guía sin herrajes a mano queda igual que antes (Ruby nunca guarda la lista vacía) y una guía vieja carga sin cambios. Se guarda con «Guardar guía».
- **Salidas:** el CSV de Piezas suma filas «Herraje» con «– agregado a mano». El paquete de obra lleva esas líneas con `origen: "manual"` y `piezas: []`; el tope de herrajes por mueble pasa de 50 a 80 (ver `docs/integracion-app-santo/OBRA_JSON.md`). Revisado en App Santo: `ObraModulo` (importado desde el paquete) no guarda herrajes y `ObraHerraje` no tiene registros, así que hoy App Santo no consume esa lista.
- **Piezas:** menos botones (Imprimir y Paquete de obra en «Más», opciones en un ícono, un solo botón plegar/expandir, cada sección con plegar y «⋮») y un renglón con el total de herrajes y «Ver herrajes →».

## 2. Nombre en la instancia y en la definición

- **Qué había (0.8.38):** el nombre iba a la definición solo si era seguro; si la definición la compartían piezas con nombres distintos, o ya existía otra definición con ese nombre, quedaba solo en la instancia con un aviso.
- **Cambio:** todos los caminos que nombran una pieza componente (Guardar guía, nombres rápidos, «Renombrar pieza…» del pincel y Dibujar pieza) dejan el mismo nombre en la instancia y en la definición.
  - **Solo se tocan las piezas que se renombran** (decisión del usuario). Una pieza que conserva su nombre no cambia de definición aunque la comparta con piezas de otro nombre; un guardado sin cambios de nombre no escribe nada en definiciones.
  - **Definición compartida:** si todas las copias quedan con el mismo nombre se renombra la definición; si no, las renombradas se separan con `make_unique` (las renombradas con el mismo nombre comparten una definición nueva) y la original queda intacta. Se completan los atributos de la definición que falten, sin pisar ninguno.
  - **Otra definición ya tiene ese nombre:** la definición toma «Nombre#n» y la instancia queda con el nombre exacto, sin aviso. La otra definición no se toca.
  - Todo en la misma operación: un Ctrl+Z lo revierte.
  - Dibujar pieza: la instancia también queda nombrada «Pieza».

## 3. Maderera: visor de placas

- Placa grande a escala con medidas en los bordes, refilado, sobrante rayado y huecos reales del disco. Piezas con letra y medida (o globo), color por letra igual en diagrama, leyenda y miniaturas, ↻ en las giradas y veta marcada.
- Tira de miniaturas con el % de aprovechamiento de cada placa (reemplaza el selector «Distribución»), resumen arriba (placas a comprar, aprovechamiento con barra, m², piezas), leyenda al costado y resaltado en los dos sentidos. «Ver en el modelo» sigue igual.
- Ajustes de corte (método, disco, refilado, girar, valores sugeridos) en un panel plegable que arranca cerrado y se recuerda. Textos largos a los «?». Se quitó «Volver al inicio» (el riel ya lleva a Inicio) y el párrafo repetido de la introducción.
- No cambian los algoritmos ni el formato de los TXT.

## 4. Pintura: material actual bajo el cursor

- El globo muestra la pieza, el modo y el alcance; **lo que tiene hoy** con muestra de color o textura (ficha con espesor y SKU, «heredado», «Sin pintar», «sin ficha», o el canto actual en modo canto); y **lo que aplica el clic** («→ …» en verde, «✓ Ya tiene este material» o el motivo en rojo). El cuentagotas usa el mismo formato. La paleta muestra el material actual al pie.
- Las fichas se leen al activar o cambiar opciones, nunca durante el movimiento; el material actual se calcula una vez por pieza/cara apuntada. Solo lectura.
- Visual: barras y tira en azul marino de la marca (el naranja queda para lo activo), globo con franja de estado y muestras, marco naranja alrededor de las caras que pinta el clic, en píxeles enteros según la escala de pantalla.

## 5. Interfaz más limpia

- **Inicio:** una línea bajo el título y pasos compactos (incluye Herrajes).
- **Elegí los muebles:** ayuda de la abreviatura al «?», sin la tarjeta «Modelo abierto» ni textos repetidos.
- **Muebles:** el visor 3D con los botones agrupados (arrastre, separar, orientación, zoom, restablecer), el aviso de frente como etiqueta y textos en una línea.
- **Materiales:** «Crear» como acción principal, «Herramientas ▾» en el encabezado y «Actualizar biblioteca» en «⋯».
- **Planos A4:** sin el botón duplicado de nota, «Abrir PDF» como acción principal y párrafos a los «?».
- **Menú Opciones y diálogos:** explicaciones a los «?».

## Pruebas nuevas o ampliadas

- `tests/offline/herrajes.spec.ts` (7), `tests/hardware-manual.test.ts`, pruebas de guía con y sin herrajes a mano en `guide_store_coverage_test.rb`.
- `definition_names_test.rb` (14), más pruebas del pincel y de Dibujar pieza.
- `PavHoverMaterialTest` (17) y prueba de controlador de fichas del pincel.
- Visor de placas en `optimizer-material-navigation.spec.ts` y ajustes plegables en `maderera-placas.spec.ts`.
- Specs de UI actualizados a los textos y ubicaciones nuevas; ninguno salteado ni debilitado.

## Límites

- Todo probado con dobles: `make_unique`, el sufijo «#n», el Ctrl+Z único, el dibujo del globo (alineación del texto, texturas, nitidez a 125/150 %) y el `<details>` de Materiales no se ejecutaron en SketchUp.
- Al separar piezas renombradas, «Todas las iguales» del pincel, «Agrupar componentes iguales» y OpenCutList pasan a tratarlas como componentes distintos (es lo buscado).
- App Santo no consume hoy los herrajes del paquete; si en el futuro los valida, debe aceptar `origen: "manual"`, `piezas: []` y hasta 80 por mueble.
