# Entrega 0.8.45 — sistema visual, pantallas y vocabulario, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.45-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.44: un solo color de botón principal y un solo juego de colores, distintivos y controles iguales en todos los módulos, foco único y casillas que se ven bien en SketchUp 2022; Planos A4 muestra la hoja primero y deja los ajustes en otra pestaña, un mismo encabezado en cada sección, menos «?», layout de alto completo y dos columnas a 1000 px, avisos de a uno que se van al navegar; «Actualizar desde el modelo» como única acción para releer, sin textos de «pedido», un glosario fijo, y el PDF propone el nombre de la obra con botones para abrir lo exportado. Validar con `docs/validacion-0845/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.44). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.44 — salidas: CSV, paquete de obra, Maderera y PDF A4, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.44-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.43: el CSV suma «ID mueble» (el mismo id que el paquete de obra), SKU, Unidad, Veta y el canto de cada lado, y avisa nombres repetidos o por defecto y muebles imposibles antes de exportar; el paquete toma el código de módulo de las piezas; el TXT de la maderera conserva el código de módulo, Experto respeta el refilado, el canto suma un sobrante por tira y se avisan los cantos sin vincular y la última placa casi vacía; el PDF A4 muestra los herrajes de cada mueble, compacta el listado antes de pasarlo a otra hoja y muestra todos los nombres de una fila agrupada. Validar con `docs/validacion-0844/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.43). Producción no aprobada; SketchUp 2022 sin probar.

---

# Entrega 0.8.43 — pincel en vista y sección Muebles, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.43-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.42: en el pincel en vista, Ctrl+clic pinta todas las copias iguales sin separarlas (también dentro de un módulo copiado), el globo avisa cuando una pieza se separa de sus copias y cuando el espesor no coincide con la placa, «Quitar canto» no promete nada sobre un borde sin canto, la barra de estado muestra los atajos y el cuentagotas solo marca el contorno. En Muebles, los nombres se proponen en la misma tabla, el frente se marca en el visor, la lista de la izquierda separa lo seleccionado en SketchUp del resto y los grupos de las piezas sueltas, y cada pieza muestra sus cantos dibujados. Validar con `docs/validacion-0843/VALIDACION_LOCAL.md` (más los pasos de 0.8.26 a 0.8.42). Producción no aprobada; SketchUp 2022 sin probar.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.42 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
