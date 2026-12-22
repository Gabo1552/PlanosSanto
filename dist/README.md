# Entrega 0.8.46 — robustez: guardado, modelos grandes y archivos, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.46-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.45: guardar la guía ya no falla por un objeto pesado fuera del mueble, se conservan los datos de otra versión u otra PC, abrir Materiales no escribe en el modelo y los nombres ya puestos pasan a la definición cuando es seguro; el pincel admite hasta 50.000 apariciones y el análisis 20.000, Piezas y Herrajes no releen si nada cambió, las texturas grandes se achican y los respaldos se podan; al releer el modelo se pueden conservar los cambios sin guardar y ninguna exportación pisa un archivo sin preguntar. Sigue el tope de 200.000 vértices o triángulos del análisis. Validar con `docs/validacion-0846/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.45). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.45 — sistema visual, pantallas y vocabulario, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.45-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.44: un solo color de botón principal y un solo juego de colores, distintivos y controles iguales en todos los módulos, foco único y casillas que se ven bien en SketchUp 2022; Planos A4 muestra la hoja primero y deja los ajustes en otra pestaña, un mismo encabezado en cada sección, menos «?», layout de alto completo y dos columnas a 1000 px, avisos de a uno que se van al navegar; «Actualizar desde el modelo» como única acción para releer, sin textos de «pedido», un glosario fijo, y el PDF propone el nombre de la obra con botones para abrir lo exportado. Validar con `docs/validacion-0845/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.44). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.44 — salidas: CSV, paquete de obra, Maderera y PDF A4, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.44-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.43: el CSV suma «ID mueble» (el mismo id que el paquete de obra), SKU, Unidad, Veta y el canto de cada lado, y avisa nombres repetidos o por defecto y muebles imposibles antes de exportar; el paquete toma el código de módulo de las piezas; el TXT de la maderera conserva el código de módulo, Experto respeta el refilado, el canto suma un sobrante por tira y se avisan los cantos sin vincular y la última placa casi vacía; el PDF A4 muestra los herrajes de cada mueble, compacta el listado antes de pasarlo a otra hoja y muestra todos los nombres de una fila agrupada. Validar con `docs/validacion-0844/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.43). Producción no aprobada; SketchUp 2022 sin probar.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.43 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
