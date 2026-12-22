# Candidata 0.8.46 — Robustez: guardado, modelos grandes y archivos

Base: 0.8.45 (`aa748c1`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: los hallazgos RB-01, RB-04…11, RB-13…17, FUN-04, FUN-10 y UX-04 de la revisión integral de la 0.8.41.

## 1. Guardado, atributos y nombres (RB-01, RB-05…09, FUN-04)

- **Guardar guía con objetos pesados (RB-01).** La revisión de nombres ya no cuenta la geometría de todo el modelo. Si igual se llega a un tope (apariciones, niveles o tiempo), el mensaje dice cómo guardar sin sincronizar nombres.
- **Datos que esta PC no reconoce (RB-05).** Se conservan las funciones de herrajes de otra versión y los materiales de proyecto de otra biblioteca. Un atributo dañado no se sobrescribe: se avisa y no se modifica.
- **Abrir Materiales no escribe (RB-06).** Muestra los materiales que se pueden vincular y espera «Vincular N materiales», en un solo paso de Deshacer. Elegir un material en la bandeja vincula solo ese.
- **Definiciones que SketchUp no separa (RB-07).** Esas piezas se saltean con un aviso y conservan el nombre en la instancia; el resto se guarda. El intercambio de nombres tiene tope.
- **Renombrar desde el pincel (RB-08).** Comprueba la operación y actualiza la guía guardada en el mismo paso.
- **Nombres ya puestos (FUN-04).** Al guardar pasan a la definición (lo que lista OpenCutList) si todas las instancias se llaman igual y nada está bloqueado. Nunca separa una definición para esto.
- **Dobles más fieles (RB-09).** Cubren la rama real de `make_unique` y los nombres de definición repetidos.

## 2. Modelos grandes y rendimiento (RB-04, RB-10, RB-11, RB-13, RB-14, FUN-10)

- **Topes (RB-04).** Pincel y nombres: de 5.000 a 50.000 apariciones, con 20 s de máximo. Análisis: de 5.000 a 20.000. Los mensajes explican qué hacer.
- **Menos recorridas (RB-10, RB-11).** Con el análisis ya desactualizado, un cambio no vuelve a recorrer el modelo; solo Deshacer/Rehacer lo revisa. Cambiar la veta y leer la biblioteca también leen menos.
- **Piezas y Herrajes (FUN-10).** Volver a entrar reutiliza la última lectura si no cambió el modelo, la guía ni la biblioteca. «Actualizar desde el modelo» siempre relee.
- **Texturas (RB-13).** Las de más de 1024 px se achican antes de escribirse; las de más de 25 megapíxeles no se leen.
- **Respaldos (RB-14).** Por tipo quedan los 20 más nuevos más los de menos de 14 días, hasta 100. Nunca se borra el más nuevo ni las copias previas a una migración.

## 3. Flujo y archivos (UX-04, RB-15, RB-16, RB-17)

- **«Actualizar y conservar cambios» (UX-04).** Con cambios sin guardar es la opción principal; «Descartar y actualizar» queda como secundaria. Conserva nombres, códigos, notas, frente marcado, vistas, piezas ocultas y herrajes agregados a mano. Una pieza nueva toma su nombre de SketchUp y el código libre siguiente; una borrada sale de la guía y se avisa si se pierden notas. Si cambió el modelo activo no se ofrece conservar: los cambios son de la otra obra y solo se pueden descartar.
- **Materiales mientras carga.** Cambiar de sección mientras se lee la biblioteca ya no se bloquea con un aviso falso de cambios sin guardar (venía de versiones anteriores).
- **Sin pisar archivos (RB-15).** Si al agregar la extensión el archivo ya existe, PDF, CSV, paquete de obra y TXT preguntan antes de reemplazarlo. «No» cancela. Un archivo abierto en otro programa, una carpeta que falta o el disco lleno dan un mensaje claro.
- **Rutas con acentos (RB-16).** Rutas y lecturas en UTF-8 para Ruby 2.7 en Windows.
- **Herrajes 3D (RB-17).** Colocar o quitar borra solo lo generado; lo que se agregó a mano al grupo se conserva.

## Pruebas nuevas

- Ruby: `definition_names_api_test.rb`, `guardado_robustez_test.rb`, `rendimiento_0846_test.rb`, `cache_piezas_0846_test.rb`; casos nuevos en `export_open_test.rb`, `windows_io_test.rb`, `hardware_model_test.rb` y `pincel_avanzado_tool_test.rb`.
- vitest: `tests/actualizar-conservando.test.ts`.
- Playwright: `actualizar-conservando.spec.ts` y `materiales-vincular.spec.ts`. Se corrigieron dos carreras de las propias pruebas en `photo-experience`, `piezas` y `herrajes`.

## Qué se conserva

- Claves guardadas, formato del CSV y del paquete de obra, y «Abrir» / «Abrir carpeta» de la 0.8.45.

## Límites y pendientes

- Todo probado con dobles. Falta SketchUp real, sobre todo: Deshacer después de renombrar con el pincel, `make_unique` y nombres de definición, el achicado de texturas, Windows con usuario acentuado y archivos abiertos en otro programa.
- **El análisis sigue cortando en 200.000 vértices o triángulos de todo el modelo.** Con tornillos 3D detallados o electrodomésticos importados puede no analizar aunque haya pocas instancias. Cambiarlo toca el análisis, el visor y el PDF: queda para otra versión.
- La reutilización de Piezas depende de que SketchUp avise los cambios. Si otra extensión cambia algo y no se refleja, «Actualizar desde el modelo» relee.
- Un atributo dañado de herrajes o materiales de proyecto queda bloqueado; no hay botón para repararlo.
- Revertir un cambio a mano, sin Deshacer, deja el análisis como desactualizado.
