# Entrega 0.8.69 — no perder trabajo si SketchUp se cierra, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.69-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.68: lo que se edita en la ventana queda copiado en la computadora y vuelve al abrir el mismo archivo si SketchUp se cerró sin guardar. No escribe en el SKP. Además, «Está bien» en Medidas del taller ya no se pierde al guardar. Validar con `docs/validacion-0869/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.68 — medidas del taller, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.68-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.67: compara cada mueble con los límites del taller (luz de estantes, anchos, puertas, luz entre frentes y espesores) y avisa en Muebles y en Maderera. Los límites se editan y cada aviso se puede dar por bueno. Solo avisa: el TXT no cambia. Validar con `docs/validacion-0868/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.67 — fuerza de los pistones según el peso de la puerta, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.67-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.66: en las puertas que abren hacia arriba calcula el peso, elige la fuerza de los pistones con la tabla de Häfele, avisa si no alcanza y la pasa a la compra. La ficha de un pistón tiene que decir su fuerza en el nombre. El TXT no cambia. Validar con `docs/validacion-0867/VALIDACION_LOCAL.md`.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.66 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
