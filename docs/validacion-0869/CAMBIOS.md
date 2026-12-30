# Candidata 0.8.69 — no perder trabajo

Base: 0.8.68. Estado de esta candidata: **pendiente de comprobar en SketchUp**. La 0.8.67 y la 0.8.68 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

## El problema

Nombres, notas, códigos, cotas y vistas vivían solo en la ventana hasta tocar **Guardar guía**, y en el modelo abierto hasta guardar el SKP. Si SketchUp se cerraba de golpe, se perdían.

## Qué hace ahora

| Situación | Qué pasa |
|---|---|
| Editás algo y no guardás | Un segundo después queda una copia en esta computadora |
| Abrís la ventana con ese mismo archivo | Vuelve solo, con un aviso que dice de cuándo es. **Descartar** lo saca |
| Guardaste la guía pero no el SKP | La copia queda hasta que el SKP se guarde, con la ventana o con Ctrl+S |
| La guía del archivo se guardó después que la copia | Pregunta: **Recuperar** o **Descartar** |
| Los mismos muebles en otro archivo (AutoSave, recuperado, copia) | Pregunta. Si decís que no son de ese archivo, la copia sigue para el original |
| El SKP es de antes de dibujar un mueble que ya habías editado | Vuelve lo de los demás. La copia completa queda aparte, para cuando abras el autoguardado |
| Los muebles cambiaron de medidas después de la última copia | Pregunta |
| Cerrás la ventana con cambios | La pregunta dice de qué hora es la copia que queda |

Lo que vuelve se aplica pieza por pieza sobre el modelo actual, como «Actualizar y conservar cambios». Después hay que guardar la guía.

## Dónde queda

En `%LOCALAPPDATA%\PlanosSanto\recuperacion`: hasta cuatro archivos por modelo y 60 en total; se borran a los 60 días. **Nunca escribe en el SKP** ni agrega pasos a Deshacer. Si no se puede escribir la copia, avisa una vez y todo lo demás sigue igual.

## Corrección de la 0.8.68

- **«Está bien» en Medidas del taller** se perdía cada vez que guardabas el SKP: SketchUp le cambia el identificador al modelo. Ahora se recuerda por archivo. Los avisos que diste por buenos con la 0.8.68 aparecen una vez más.
- Por el mismo motivo se perdían **Agrupar por medidas** (Planos A4) y el lado de bisagras elegido sin guardar.

## Límites conocidos

- Lo dibujado en SketchUp no está en la copia: de eso se ocupa el autoguardado de SketchUp.
- Lo escrito justo antes del cierre se puede perder: la copia se hace un segundo después de dejar de escribir, o cada cinco si seguís.
- La copia es de esa computadora: no viaja con el archivo.
- Si movés o renombrás el SKP desde Windows, «Está bien» y «Agrupar por medidas» empiezan de nuevo.
- Un modelo que nunca se guardó vuelve solo si tiene las mismas piezas con las mismas medidas.

## Supuestos a confirmar en SketchUp

- Que con el autoguardado el archivo SKP no cambie: por eso la copia recién se borra cuando el SKP se escribió de verdad.

## Pruebas

- Resultado local: 1137 pruebas unitarias, 464 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- El cierre de golpe se simuló matando el proceso de Ruby y abriendo otro con lo que tenía el archivo. **No es SketchUp:** falta comprobarlo ahí.
