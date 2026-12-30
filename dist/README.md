# Entrega 0.8.72 — cantidades del taller, rieles y 13 correcciones, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.72-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.71: las cantidades de tornillos, rieles y barras se cambian desde Lista de compra; los rieles de las corredizas entran solos; y se corrigen 13 fallas de la copia de recuperación, la hoja de agujeros, los tornillos y las medidas. Si hay una hoja de agujeros exportada con una versión anterior de un mueble con un lateral o divisor retirado del frente, volver a exportarla. Validar con `docs/validacion-0872/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.71 — barras de 3 m, patas y los tornillos que faltaban, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.71-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.70: los barrales, perfiles y golas de aluminio dibujados se compran en barras de 3 m para toda la obra, con los cortes de cada una; las patas dibujadas se cuentan; y se suman los tornillos del frente al cajón y los de una tapa de escritorio regrosada. Si un mueble ya tenía barrales o patas agregados a mano, quitar los que sobren: la tarjeta lo avisa. Validar con `docs/validacion-0871/VALIDACION_LOCAL.md`.

---

# Entrega 0.8.70 — tornillos, agujeros y hojas anchas, PENDIENTE DE VALIDACIÓN REAL

**Antes de instalar, exportar una copia de la biblioteca desde Materiales.** Instalar `PlanosSanto-0.8.70-candidata.rbz` sin descomprimirlo y comprobar el `.sha256`. Sobre la 0.8.69: cuenta los tornillos de cada unión y los suma a la compra y a una hoja de armado; la hoja de agujeros trae también correderas, pistones y puertas que abren hacia arriba; y el aviso de puerta ancha propone en cuántas hojas partirla. Las medidas de la corredera oculta y del pistón son de Häfele: compararlas con la ficha antes de agujerear. Validar con `docs/validacion-0870/VALIDACION_LOCAL.md`.

---

# Versiones anteriores

Las candidatas 0.8.7 a 0.8.69 y sus paquetes de validación se sacaron de `dist/` el 23/10/2026 para alivianar el repositorio. Siguen en el historial de git: `git log --diff-filter=D --name-only -- dist/` muestra el commit, y `git show <commit>^:dist/<archivo> > <archivo>` lo recupera.
