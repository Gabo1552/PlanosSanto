# Entrega 0.8.55 — compra y armado, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.55-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.54: Herrajes suma una lista de compra de toda la obra, que se exporta para Excel; el largo de las correderas sale del lugar real detrás del frente; una puerta puede ir sin tirador; la hoja A4 dice a qué altura va cada estante y a qué distancia cada divisor; y en Interior los códigos salen a los costados del dibujo cuando entran. El TXT no cambia. Una guía con alguna pieza sin tirador no se abre en versiones anteriores. Validar con `docs/validacion-0855/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.55-Validacion-Local.zip`).

---

# Entrega 0.8.54 — arreglos pendientes, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.54-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.53: las barras del pincel miden bien con la pantalla de Windows escalada; el resaltado y la veta son correctos con un mueble abierto; una biblioteca dañada se restaura desde Materiales; dos SketchUp abiertos ya no se pisan una ficha; en Exterior, las notas y los códigos van solo sobre lo que se ve; un nombre largo no se recorta en SketchUp; y al volver al modelo se puede seguir con lo que no estaba guardado. El TXT solo puede cambiar en piezas con nombre de más de 80 caracteres. Validar con `docs/validacion-0854/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.54-Validacion-Local.zip`).

---

# Entrega 0.8.53 — que no falte ninguna pieza, PENDIENTE DE VALIDACIÓN REAL

Instalar `PlanosSanto-0.8.53-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.52: la placa de cada pieza la deciden sus caras grandes, así que una pieza repintada ya no queda fuera del TXT; una obra con un pedido viejo pide la placa que está pintada; Maderera muestra cuántas piezas del modelo van en el TXT y cuáles quedan afuera; un mueble que no está en la guía se avisa; una nota fuera de su pieza ya no traba guardar ni el PDF; y los nombres propuestos dan bien los herrajes de cajones y corredizos. **El TXT puede cambiar en obras donde antes faltaba una pieza o iba en otra placa.** Una guía guardada después de borrar la pieza de código más alto no se abre en versiones anteriores. Validar con `docs/validacion-0853/VALIDACION_LOCAL.md` (también dentro de `PlanosSanto-0.8.53-Validacion-Local.zip`).

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.52 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
