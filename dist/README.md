# Entrega 0.8.71 — barras de 3 m, patas y los tornillos que faltaban, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.71-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.70: los barrales, perfiles y golas de aluminio dibujados se compran en barras de 3 m para toda la obra, con los cortes de cada una; las patas dibujadas se cuentan; y se suman los tornillos del frente al cajón y los de una tapa de escritorio regrosada. Si un mueble ya tenía barrales o patas agregados a mano, quitar los que sobren: la tarjeta lo avisa. Validar con `docs/validacion-0871/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.70 — tornillos, agujeros y hojas anchas, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.70-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.69: cuenta los tornillos de cada unión y los suma a la compra y a una hoja de armado; la hoja de agujeros trae también correderas, pistones y puertas que abren hacia arriba; y el aviso de puerta ancha propone en cuántas hojas partirla. Las medidas de la corredera oculta y del pistón son de Häfele: compararlas con la ficha antes de agujerear. Validar con `docs/validacion-0870/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.69 — no perder trabajo si SketchUp se cierra, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.69-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.68: lo que se edita en la ventana queda copiado en la computadora y vuelve al abrir el mismo archivo si SketchUp se cerró sin guardar. No escribe en el SKP. Además, «Está bien» en Medidas del taller ya no se pierde al guardar. Validar con `docs/validacion-0869/VALIDACION_LOCAL.md`.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.68 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
