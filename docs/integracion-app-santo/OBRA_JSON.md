# Paquete de obra (`planos-santo.obra.v1`)

Archivo que exporta Planos Santo (desde 0.8.35) para que **App Santo** muestre el proyecto en 3D con cada mueble coloreado según su etapa (cortado, canteado, armado en taller, instalado en obra).

- **Dónde se exporta:** pestaña **Piezas** → **«Más» → «Paquete de obra»**, al lado de «Exportar» (CSV). Hasta 0.8.40 era un botón suelto.
- **Nombre sugerido:** `<modelo>.obra.json`, UTF-8 sin BOM, JSON compacto.
- **Qué incluye:** **todos** los muebles generados en Muebles y todas sus piezas con geometría. No depende de filtros ni de secciones ocultas en Piezas (el CSV sí).
- **Solo lectura:** exportar no modifica el `.skp`, la guía ni el pedido.
- **CSV de Piezas:** formato y columnas en [`CSV_PIEZAS.md`](CSV_PIEZAS.md); desde 0.8.44 trae «ID mueble» = `muebles[].id`.
- **Esquema ejecutable:** [`lib/obra.ts`](../../lib/obra.ts) (Zod). Es la fuente de verdad; este documento lo explica.
- **Ejemplo:** [`ejemplo.obra.json`](ejemplo.obra.json), generado por `tests/obra.test.ts` (modelo sintético: un bajo mesada de 600 × 563 × 720 con el fondo girado y una alacena rotada 90° en planta). La prueba falla si el ejemplo deja de coincidir con lo que exporta el código; `WRITE_OBRA_EXAMPLE=1 npx vitest run tests/obra.test.ts` lo regenera.

## Estructura

```json
{
  "schema": "planos-santo.obra.v1",
  "version": "0.8.35",
  "modelo": "Cocina SINTÉTICA",
  "exportado": "2026-11-23T12:00:00.000Z",
  "unidades": "mm",
  "muebles": [
    {
      "id": "101",
      "nombre": "M01 Bajo mesada",
      "codigo": "M01",
      "medidas": { "alto": 720, "ancho": 600, "profundidad": 563 },
      "piezas": [
        {
          "id": "101/1",
          "codigo": "M01·A",
          "nombre": "Lateral",
          "material": { "nombre": "Melamina Blanca 18", "sku": "MEL-18", "color": "#f0eee6" },
          "medidas": [720, 560, 18],
          "caja": { "min": [0, 0, 0], "max": [18, 560, 720] },
          "transform": [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 100, 1]
        }
      ],
      "herrajes": [
        { "nombre": "Corredera telescópica 500", "sku": "COR-500", "cantidad": 2, "unidad": "par", "largo": 500, "piezas": ["101/3", "101/4"] }
      ]
    }
  ]
}
```

### Raíz

| Campo | Tipo | Detalle |
|---|---|---|
| `schema` | `"planos-santo.obra.v1"` | Cambia solo si se rompe la compatibilidad. Rechazar cualquier otro valor. |
| `version` | `"X.Y.Z"` | Versión de la extensión que lo exportó. Informativo. |
| `modelo` | texto (≤ 200) | Nombre del `.skp` (el mismo que en el CSV y en los PDF). |
| `exportado` | ISO 8601 UTC | Momento de la exportación. |
| `unidades` | `"mm"` | Siempre milímetros. |
| `muebles` | lista (1 a 500) | En el orden de Muebles. |

### Mueble

| Campo | Tipo | Detalle |
|---|---|---|
| `id` | texto | Ruta de `persistent_id` de SketchUp desde la raíz del modelo, separada por `/` (`"101"`, o `"7/101"` si el mueble está dentro de otro grupo). Estable mientras no se borre y se vuelva a crear el grupo. **Desde 0.8.44 es también la columna «ID mueble» del CSV de Piezas**: es la clave recomendada para emparejar (ver «Emparejamiento»). Siempre estuvo en el paquete (desde 0.8.35). |
| `nombre` | texto (1 a 120) | **Idéntico a la columna «Mueble» del CSV de Piezas.** Hasta 0.8.43 era la única clave común con el CSV. Desde 0.8.42 es el nombre que muestra la ventana (también si se editó y no se guardó la guía), igual que el PDF; antes, el de la última guía guardada. |
| `codigo` | texto (≤ 10) | Código de módulo (`M01`…) guardado en la guía o leído del nombre del mueble. Desde 0.8.44, si no hay ninguno, el que repiten los nombres de sus piezas («SP M13 Puerta», «SP M13 Lateral» → `"M13"`; más de la mitad de las piezas lo nombran y ninguna nombra otro). `""` si no tiene. |
| `medidas` | `{alto, ancho, profundidad}` mm | Las mismas cotas totales del plano A4: caja del mueble armado en su frente (alto según la vertical, profundidad según el frente). Redondeadas a 0,01 mm desde 0.8.42 (antes, a 0,1). |
| `piezas` | lista (1 a 500) | Una entrada por **pieza física** (dos laterales iguales son dos entradas). |
| `herrajes` | lista (0 a 80), opcional | Desde 0.8.36. Herrajes calculados por el nombre de las piezas y, desde 0.8.41, los agregados a mano en el módulo Herrajes (ver «Herraje»). Lista vacía si el mueble no tiene ninguno; ausente en paquetes de 0.8.35. Hasta 0.8.40 el tope era 50. |

### Pieza

| Campo | Tipo | Detalle |
|---|---|---|
| `id` | texto | Ruta de `persistent_id` de la instancia (`"101/1"`). Única en todo el archivo, aunque el mismo componente aparezca en varios muebles. |
| `codigo` | texto (≤ 40) | Código módulo·pieza del CSV (`"M01·A"`); `""` si la guía no tiene códigos. |
| `nombre` | texto | Columna «Designación» del CSV. |
| `material.nombre` | texto | Ficha de la biblioteca o material pintado; `"Sin material"` si no tiene. |
| `material.sku` | texto (≤ 160) o `null` | SKU de la ficha (desde 0.8.34 se arma solo con el nombre y el espesor, por ejemplo `MELAMINA-BLANCA-18MM`). `null` si el material no tiene ficha. |
| `material.color` | `"#rrggbb"` o `null` | Color de muestra. `null` si no se conoce: usar un gris neutro. |
| `medidas` | `[largo, ancho, espesor]` mm | Las mismas L, A y E del CSV (medidas de corte). |
| `caja` | `{min, max}` mm | Límites de la pieza **en sus ejes locales**. No siempre empieza en 0. |
| `transform` | 16 números | Matriz 4×4 local → mundo, **column-major** como `THREE.Matrix4.fromArray` (traslación en las posiciones 12, 13 y 14, en mm). Puede tener escala y espejo. |

### Herraje

Desde 0.8.36. Se calcula con el nombre de cada pieza; no se dibuja en el modelo. Desde 0.8.41 también van los herrajes **agregados a mano** por mueble en el módulo Herrajes (se guardan con la guía, hasta 30 por mueble). Es el mismo dato del módulo «Herrajes» y de las filas «Herraje» del CSV de Piezas.

| Campo | Tipo | Detalle |
|---|---|---|
| `nombre` | texto | Nombre de la ficha de herraje de la biblioteca; si no hay una sola ficha que corresponda, el nombre genérico (`"Bisagra cazoleta 35 mm"`, `"Par de correderas 450 mm"`, `"Tirador"`). Desde 0.8.44 es el mismo texto de «Material» y del comienzo de «Designación» en las filas «Herraje» del CSV. |
| `sku` | texto (≤ 160) o `null` | SKU de la ficha. `null` sin ficha. |
| `cantidad` | entero > 0 | Total del mueble, en `unidad`. |
| `unidad` | `"u"` o `"par"` | Las correderas van por par (un par por cajón). |
| `largo` | mm o `null` | Largo de la corredera; `null` en bisagras, tiradores y correderas sin largo elegido: sin profundidad conocida o, desde 0.8.53, en un cajón donde no entra ni la más corta (`"Par de correderas (largo a definir: no entra la de 300 mm)"`, sin `sku`). |
| `piezas` | lista de `id` | Piezas de este mueble que llevan el herraje: puertas o frentes de cajón por su nombre o, desde 0.8.39, elegidas por la forma («Sugeridos por la forma»). Desde 0.8.53, una puerta hecha de varias piezas (largueros, travesaños, panel) va una sola vez, por su pieza más alta. Al menos una en un herraje calculado; vacía (`[]`) en uno agregado a mano. |
| `origen` | `"manual"`, opcional | Desde 0.8.41. Solo en los agregados a mano (unidad `"u"`, `largo` `null`, `sku` de la ficha elegida o `null` si se escribió el nombre). Ausente en los calculados. Quien no lo conozca puede ignorarlo, como cualquier campo nuevo. |

Reglas (a confirmar con el taller): una pieza «Puerta» lleva bisagras según su alto en el mueble (hasta 900 mm, 2; hasta 1500, 3; hasta 2000, 4; más, 5) y un tirador. Un «Frente cajón» o «Fte» lleva un par de correderas (el largo más grande entre 300, 350, 400, 450 y 500 mm que entra en la profundidad del mueble menos 50 mm) y un tirador. Si el mueble tiene «Fte», la «Del Caj» se toma como delantera de la caja y no suma.

## Cómo dibujarlo en three.js

SketchUp usa **Z hacia arriba**; three.js, **Y hacia arriba**. Poner todo dentro de un grupo girado −90° en X.

```js
import * as THREE from 'three';

export function obraScene(obra, etapaDe /* (nombreMueble) => color */) {
  const root = new THREE.Group();
  root.rotation.x = -Math.PI / 2;          // Z de SketchUp → Y de three.js
  root.scale.setScalar(0.001);             // mm → m (opcional)
  for (const mueble of obra.muebles) {
    const grupo = new THREE.Group();
    grupo.name = mueble.nombre;            // mismo texto que ObraModulo
    const color = etapaDe(mueble.nombre);
    for (const p of mueble.piezas) {
      const size = p.caja.max.map((v, i) => v - p.caja.min[i]);
      const geo = new THREE.BoxGeometry(...size);
      geo.translate(...p.caja.min.map((v, i) => v + size[i] / 2)); // caja en ejes locales
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide }));
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray(p.transform);  // local → mundo, en mm
      mesh.userData = { id: p.id, codigo: p.codigo, material: p.material };
      grupo.add(mesh);
    }
    root.add(grupo);
  }
  return root;
}
```

- `side: DoubleSide` cubre las piezas espejadas (determinante negativo).
- Para colorear por material en vez de por etapa: `p.material.color ?? '#b0b0b0'`.
- Las piezas no rectangulares (con curvas o cortes) se dibujan como su caja: es lo esperado para un visor de avance.

## Emparejamiento con App Santo

Desde 0.8.44 el CSV de Piezas trae la columna **«ID mueble»**, el mismo texto que `muebles[].id`. Recomendado para App Santo:

1. Al importar el CSV, crear un `ObraModulo` por valor de **«ID mueble»** (no por «Mueble») y guardar ese id en el módulo. Así dos muebles llamados igual («Grupo#15» cinco veces) quedan como cinco módulos y no se mezclan sus piezas.
2. Al cargar el paquete, buscar cada `muebles[].id` entre los ids guardados. Solo si el módulo no tiene id (CSV de 0.8.43 o anterior, sin la columna), buscar `muebles[].nombre` por **igualdad exacta** de texto, como hasta ahora.
3. `codigo` (y el «Código» de las piezas en el CSV) sirve para mostrar, no para emparejar: puede repetirse o faltar.

Garantías de la extensión:

- El id y el nombre salen del mismo dato que las columnas «ID mueble» y «Mueble» del CSV (lo prueban `tests/obra.test.ts` y `tests/offline/piezas.spec.ts`, que generan los dos archivos del mismo modelo y los comparan, también con dos muebles del mismo nombre).
- Antes de abrir el diálogo, Ruby compara el paquete con los muebles generados vigentes: mismos muebles en el mismo orden, mismos nombres, cada pieza con geometría una sola vez y en el lugar del modelo. Si algo cambió, pide volver a generar Piezas.
- Desde 0.8.44, Piezas avisa **antes** de exportar (y Muebles al generar) si hay muebles con el mismo nombre, con el nombre que pone SketchUp («Grupo#N», «Componente#N»), de más de 3000 × 2800 × 1200 mm (medidas ordenadas) o con otros muebles adentro (piezas de dos módulos Mxx distintos, o dos grupos internos de 8 piezas o más). El aviso no frena la exportación (un CSV de una sección o un paquete de prueba tienen que poder salir) y trae «Ir a nombrar», que abre ese mueble en Muebles.

Límites conocidos:

- **Renombrar después de importar el CSV** rompe el emparejamiento por nombre; por id no. Exportar CSV y paquete juntos, de la misma versión del modelo.
- El id cambia si el grupo del mueble se borra y se vuelve a crear (o se copia y se borra el original): ese mueble aparece como nuevo.

## Tamaño

Matrices con 6 decimales en rotación y 2 en traslación (error < 0,01 mm a 10 m); medidas y cajas con 2. Una cocina de 30 muebles y 720 piezas pesa unos 0,5 MB (la prueba exige < 2 MB). Tope del archivo: 16 MB.

## Cambios respecto del contrato propuesto

| Propuesto | Quedó | Motivo |
|---|---|---|
| `id` = `persistentId` | Ruta de `persistent_id` (`"101/1"`) | Un componente reutilizado tiene el mismo `persistent_id` en cada aparición anidada; la ruta es única y sigue siendo estable. Es la misma clave interna de la extensión (guías, Piezas, pedido). |
| `material.sku` «si hay» | `null` cuando no hay | Tipo fijo, fácil de validar. |
| `material.color` siempre | `"#rrggbb"` o `null` | Un material pintado sin ficha o una pieza sin material no tiene color confiable. |
| `codigo` «si hay» | `""` cuando no hay | Igual que el CSV. |
| — | `herrajes` por mueble (0.8.36) | Para cargar la lista de herrajes de la cotización sin rearmarla a mano. Campo opcional: no cambia `schema`. |
| — | Herrajes agregados a mano (0.8.41): `origen: "manual"` y `piezas: []` | Lo que no se calcula por pieza (tornillos, soportes, patas). Campos opcionales: no cambia `schema`. |
| — | «ID mueble» en el CSV = `muebles[].id` (0.8.44) | Emparejar por id: los nombres repetidos mezclaban módulos en App Santo. Sin cambios en el paquete: `id` ya estaba desde 0.8.35. |
| — | Z hacia arriba | Se exporta en el sistema de SketchUp; la conversión a three.js es una rotación (ver arriba). |

## Versionado

- Agregar campos opcionales no cambia `schema`. App Santo debe ignorar campos que no conoce.
- `lib/obra.ts` es estricto a propósito: valida lo que exporta la extensión. Del lado de App Santo, validar sin rechazar campos extra (`z.object(...)` sin `.strict()`).
- Quitar o cambiar el significado de un campo pasa a `planos-santo.obra.v2`.
