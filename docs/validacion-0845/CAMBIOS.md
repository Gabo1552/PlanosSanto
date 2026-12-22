# Candidata 0.8.45 — Sistema visual, pantallas y vocabulario

Base: 0.8.44 (`a073415`). Estado: **pendiente de validación real; producción no aprobada**. No se ejecutó SketchUp: las pruebas usan dobles de la API y el controlador Ruby sintético.

Origen: los hallazgos DIS- (diseño) y UX-05…09, UX-13 y UX-14 de la revisión integral de la 0.8.41.

## 1. Sistema visual (DIS-01…03, 05…09, 12, 15, 17…19)

- **Un solo botón principal (DIS-01, DIS-02).** Azul marino en todos los módulos (Piezas, Herrajes, Materiales, diálogos, paleta, Maderera). Materiales ya no se pone naranja al pasar el mouse.
- **Un solo juego de colores (DIS-03).** Nuevo `ui/tokens.css`; los juegos de cada módulo y los nombres viejos de `style.css` son alias de él. Se sacaron los grises verdosos y los hover verdes.
- **Distintivos (DIS-05, DIS-17).** Una sola pastilla en cuatro tonos: aviso (ámbar), neutro, información y listo (verde). «Sin ficha en la biblioteca» pasa de rojo sólido a ámbar y ya no se repite en cada barra de sección de Piezas; el rojo queda para lo que bloquea.
- **Controles iguales en todos lados (DIS-06, DIS-07, DIS-08).** Segmentados y filtros activos en azul con texto blanco; cabeceras de tabla con fondo claro y texto gris; botones desactivados con un mismo aspecto.
- **Tipografía (DIS-09).** Solo Segoe UI; títulos de página en negrita (24 px); nada por debajo de 11 px.
- **Tamaños de botón (DIS-12).** 28 y 36 px (44 en los estados vacíos).
- **Foco y fondos de diálogo (DIS-15).** Un solo anillo de foco azul (claro sobre fondos oscuros) y un solo fondo para los diálogos.
- **Colores de categoría (DIS-18).** Placa madera, canto azul pizarra, herraje gris, todos con contraste AA.
- **SketchUp 2022 (DIS-19).** Casillas, opciones y deslizadores dibujados sin `accent-color`, que Chromium 88 ignora.

## 2. Pantallas (UX-13, UX-14, DIS-04, 10, 11, 13, 14, 16, 20)

- **Planos A4 con la hoja primero (UX-13, DIS-04).** Dos pestañas: «Hoja A4» (abre siempre acá) y «Ajustar vistas» (visor 3D, vistas, cotas, piezas ocultas). Con un problema en la hoja, «Ajustar vistas» dice «La hoja A4 necesita un ajuste. [Ver la hoja]». «Observaciones de armado» pasa al panel «Indicaciones», al lado de la hoja. Sin doble scroll.
- **Un solo encabezado de página (DIS-10).** Etiqueta, título, subtítulo y acciones a la derecha, en Inicio, Muebles, Planos, Maderera, Materiales, Piezas y Herrajes.
- **Menos «?» (DIS-11).** La ayuda de cada campo es un «i» chico; «Zoom» y «Cotas del plano» pasan a secciones de «Vistas configurables».
- **Alto completo (DIS-13).** El pie queda abajo; en ventanas de menos de 860 px el riel se compacta.
- **1000 px (DIS-14).** Hasta 1180 px Muebles usa dos columnas y la lista de muebles se abre con «Elegir muebles» (se cierra con Esc, clic afuera o «Generar guías»).
- **«×» de «Codificar piezas» (DIS-16).** Cuadrado de 36 px.
- **Estados vacíos (DIS-20).** Sin botones duplicados; Materiales vacío ofrece «Crear ficha» e «Importar SKM»; «Mostrar todos» solo con filtros activos.
- **Avisos (UX-14).** Los de Pintar y Dibujar pieza aparecen abajo a la derecha, se cierran a los 6 s o al navegar; nunca más de dos a la vez.

## 3. Vocabulario y exportaciones (UX-05, UX-06, UX-07, UX-09)

- **«Actualizar desde el modelo» (UX-05).** Reemplaza a «Volver a analizar», «Reanalizar», «Generar» (Piezas) y «Analizar de nuevo». «Analizar el modelo» queda solo para la primera lectura.
- **Sin «pedido» en pantalla (UX-06).** Cada texto pasó a Maderera, TXT para la maderera, placa y cantos o listado, según el caso. No cambian claves guardadas ni nombres internos.
- **Glosario (UX-07).** `docs/GLOSARIO.md`. «Código» en vez de «ID», «Nombre del mueble», «Codificar piezas», «PLANO A4», «Exportar CSV». En el PDF la columna pasa a «Cód.». El CSV mantiene «ID mueble» para App Santo.
- **Exportar y abrir (UX-09).** El PDF propone `<obra>-<mueble>-A4-AAAA-MM-DD.pdf` (o `Planos-A4.pdf`) en lugar de pisar siempre `PlanosSanto-A4.pdf`. Los avisos muestran solo el nombre del archivo, con «Abrir» y «Abrir carpeta» (PDF y CSV) o solo «Abrir carpeta» (paquete de obra y TXT). Ruby solo abre rutas que acaba de exportar (las últimas 20); la ventana nunca manda una ruta.

## Pruebas nuevas

- Ruby: `sketchup_offline/test/export_open_test.rb` (9 pruebas).
- vitest: `tests/export-open.test.ts`.
- Playwright: axe de «Ajustar vistas» a 1500 y 1000 px y del cajón de muebles; prueba de «Abrir» y nombre propuesto en `a4.spec.ts`; ayudante `planosTab` en los specs que entran a Planos A4.

## Qué se conserva

- Todas las opciones siguen disponibles; no cambian atributos del modelo, claves JSON ni el formato del CSV.
- La marca Santo Carpintero; nada tomado de OpenCutList.

## Límites y pendientes

- Todo probado con dobles y con el Chromium de Playwright. Falta SketchUp real y Chromium 88 real: casillas y deslizadores, el cajón y los avisos flotantes, y sobre todo «Abrir» / «Abrir carpeta» en Windows y Mac con rutas con espacios, acentos o letra de unidad.
- Planos A4 no recuerda la última pestaña.
- Quedan fuera de escala: pestañas de muebles (38 px) y el enlace «Marcar el frente en Muebles». Sin hacer: aviso agregado de «N materiales sin ficha» e indicador único de guardado.
