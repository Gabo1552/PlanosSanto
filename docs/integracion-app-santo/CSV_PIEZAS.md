# CSV de Piezas

Planilla que exporta Planos Santo desde la pestaña **Piezas → «Exportar»** (o «Exportar CSV de esta sección» en el menú de una sección). La usan el taller (Excel, lista de corte y de compras) y **App Santo** (importa un `ObraModulo` por mueble). Va junto al [paquete de obra](OBRA_JSON.md).

- **Formato:** UTF-8 **con BOM**, separador `;`, coma decimal sin separador de miles (`609,6`), fin de línea CRLF, una fila de encabezado. Lo arma `cutlistCsv` en [`sketchup_offline/ui/cutlistModel.ts`](../../sketchup_offline/ui/cutlistModel.ts) y Ruby lo escribe tal cual (`Cutlist.write_csv`).
- **Qué incluye:** lo que se ve en Piezas. El filtro de mueble, la búsqueda y las secciones ocultas quedan afuera. El botón «Exportar» suma los herrajes (calculados y agregados a mano) del mueble elegido; el CSV de una sección, no.
- **Texto protegido:** una celda que empieza con `=`, `+`, `-`, `@`, tabulación o retorno lleva un `'` adelante (para que Excel no la tome como fórmula). Las que tienen `;`, comillas o saltos de línea van entre comillas dobles.
- **Solo lectura:** exportar no modifica el `.skp`, la guía ni el pedido.

## Filas

| «Tipo» | Una fila por | Orden |
|---|---|---|
| `Placa` | pieza (o grupo de piezas iguales, con «Cant.») de cada placa con ficha | por sección de material y espesor, como en Piezas |
| `Sin tipo` | pieza sin material o con un material que no es placa | después de las placas |
| `Canto` | tira de canto: un lado de una pieza | por canto, en el orden de las piezas |
| `Herraje` | herraje calculado de cada pieza (puerta, frente de cajón) y herraje agregado a mano en el módulo Herrajes | al final |

«No.» es la letra de la fila dentro de su sección (A, B… Z, AA…); en los herrajes, dentro de cada herraje.

## Columnas

Las 13 primeras son las de 0.8.43 y anteriores, **en el mismo orden**. Las 8 de 0.8.44 van al final para no correr las que ya leen App Santo y las planillas.

| # | Columna | Placa / Sin tipo | Canto | Herraje |
|---|---|---|---|---|
| 1 | Tipo | `Placa` o `Sin tipo` | `Canto` | `Herraje` |
| 2 | Material | ficha o material pintado; `Sin material` | canto | nombre de la ficha de herraje; sin ficha, el genérico. Desde 0.8.53, un cajón donde no entra ninguna corredera lleva igual su par: `Par de correderas (largo a definir: no entra la de 300 mm)`, sin SKU ni largo |
| 3 | Espesor material (mm) | espesor de la sección | espesor del canto (vacío sin dato) | vacío |
| 4 | No. | letra de la fila | letra de la fila | letra de la fila |
| 5 | Designación | nombre de la pieza | `Pieza – Largo superior` (lado, ver abajo) | `Herraje – Pieza`, o `Herraje – agregado a mano`; el herraje con el mismo nombre de «Material» (desde 0.8.44) |
| 6 | Mueble | nombre del mueble (el de la ventana, igual que el PDF y `muebles[].nombre` del paquete) | ídem | ídem |
| 7 | Código | códigos módulo·pieza (`M01·P01, P02`) | los de la pieza | los de la pieza; vacío a mano |
| 8 | Cant. | piezas | tiras | cantidad en «Unidad» |
| 9 | L (mm) | largo de corte | largo de la tira (largo del lado) | largo de la corredera; vacío en el resto |
| 10 | A (mm) | ancho de corte | ancho de la tira (ancho de la ficha; sin él, el espesor de la pieza) | vacío |
| 11 | E (mm) | espesor de la pieza | espesor del canto | vacío |
| 12 | Aproximada | `Sí` si la pieza no es rectangular (L × A es su caja) | `Sí` si la pieza no es rectangular. Desde 0.8.44 **no** marca el ancho estimado | `No` |
| 13 | Aviso de la ficha | lo que le falta a la ficha (`Veta no definida`, `SKU no definido`…); desde 0.8.52 también el motivo de cada lado `Sin leer` (ver abajo) | ídem; desde 0.8.44 también `A estimado con el espesor de la pieza` | `Sin ficha en la biblioteca` o `2 fichas posibles…` |
| 14 | **ID mueble** (0.8.44) | ruta de `persistent_id` del mueble (`101`, `7/101`), la misma que `muebles[].id` del paquete | ídem | ídem; en lo agregado a mano, el del mueble |
| 15 | **SKU** (0.8.44) | SKU de la ficha de placa; vacío sin ficha | SKU de la ficha de canto | SKU de la ficha de herraje |
| 16 | **Unidad** (0.8.44) | `u` | `u` (tiras) | `par` en correderas (un par por cajón); `u` en el resto |
| 17 | **Veta** (0.8.44) | `A lo largo (L)`, `A lo ancho (A)`, `Sin veta` (la placa no tiene); vacío si la ficha no lo dice | vacío | vacío |
| 18 | **Canto largo sup** (0.8.44) | canto del lado superior (a lo largo de L): nombre de la ficha o del material pintado; vacío sin canto; `Sin leer` si no se pudo leer | vacío | vacío |
| 19 | **Canto largo inf** (0.8.44) | lado inferior (a lo largo de L) | vacío | vacío |
| 20 | **Canto ancho izq** (0.8.44) | lado izquierdo (a lo largo de A) | vacío | vacío |
| 21 | **Canto ancho der** (0.8.44) | lado derecho (a lo largo de A) | vacío | vacío |

### Lados de canto

Desde 0.8.44 los lados se llaman como en la tabla de Muebles (contorno de cantos de cada pieza) y como el TXT de la maderera (Arr·Aba·Izq·Der): **Largo superior**, **Largo inferior**, **Ancho izquierdo**, **Ancho derecho**. Los largos corren a lo largo de L y los anchos a lo largo de A. Hasta 0.8.43 eran «Longitud del borde 1/2» y «Ancho del borde 1/2» (mismo orden: superior = borde 1).

### Motivo de «Sin leer»

Desde 0.8.52, si un lado sale `Sin leer`, «Aviso de la ficha» dice por qué, después de lo que le falte a la ficha y separado con `, `: `Sin leer largo superior / ancho derecho: Retazo (no es de tipo canto)`. Va un aviso por motivo y material, con sus lados separados por ` / ` (`los 4 lados` si son todos). Las columnas, su orden y el texto `Sin leer` de las 18 a 21 no cambian.

| Motivo | Qué pasó |
|---|---|
| `sin pintar` | el lado no tiene material |
| `mismo material que la placa` | pintado igual que las caras grandes |
| `X (no es de tipo canto)` | el material pintado no tiene tipo canto |
| `X (es otra placa)` | pintado con una placa distinta de la de la pieza |
| `X (canto en una parte del lado o más de uno)` | canto solo en una parte, o más de un canto |
| `X (no se pudo tomar para Maderera)` | tiene canto, pero el pedido no lo resolvió |
| `X (la pieza no es rectangular)` | tiene canto, pero una pieza no rectangular no va al pedido |
| `no hay una cara plana en ese lado` | la forma de la pieza no deja leer el lado |
| `no se pudo leer la pieza` | la lectura del modelo no llegó a la pieza |

`X` es el nombre del material pintado (`Material sin nombre` si no tiene).

### Unidad

«Unidad» dice en qué se cuenta «Cant.». Los metros de canto salen de L × Cant. de las filas `Canto` (en mm). No hay filas en metros ni en m²: cada fila es una pieza, una tira o un herraje.

## App Santo

- Emparejar los módulos por **«ID mueble»** y no por «Mueble»: con nombres repetidos («Grupo#15» en cinco muebles) el nombre mezcla los módulos. Ver «Emparejamiento» en [OBRA_JSON.md](OBRA_JSON.md).
- Un CSV de 0.8.43 o anterior no trae las columnas 14 a 21: leer las columnas por su encabezado y tomar las que falten como vacías.
- Si el CSV se abre en Excel, importar «ID mueble» como texto: un id como `12/5` se puede leer como fecha.

## Avisos antes de exportar

Desde 0.8.44, Piezas muestra «Revisá antes de exportar» (y lo repite al guardar el CSV o el paquete) si hay muebles con el mismo nombre, con el nombre de SketchUp («Grupo#N», «Componente#N», «Sin nombre»), de más de 3000 × 2800 × 1200 mm en sus medidas ordenadas o con otros muebles adentro. No frena: «Ir a nombrar» abre el mueble en Muebles. Lógica en [`sketchup_offline/ui/exportChecks.ts`](../../sketchup_offline/ui/exportChecks.ts).
