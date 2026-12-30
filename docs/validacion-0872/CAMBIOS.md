# Candidata 0.8.72 — cantidades del taller, rieles y 13 correcciones de la revisión

Base: 0.8.71. Estado de esta candidata: **pendiente de comprobar en SketchUp**. De la 0.8.67 a la 0.8.71 tampoco se comprobaron todavía dentro de SketchUp; la 0.8.66 pasó su autoprueba el 30/12/2026.

## Lo nuevo

- **Cantidades del taller** (Herrajes → Lista de compra): se cambian los tornillos por bisagra, por par de correderas, por pistón, por frente de cajón y entre módulos; los rieles por hoja corrediza; el largo de la barra y lo que come cada corte. Valen para todas las obras de esa computadora y no se guardan en el modelo.
- **Rieles de corredizas:** entran solos en la compra, dos por hoja (arriba y abajo), del ancho de la hoja y repartidos en barras.
- **Autoprueba:** 18 comprobaciones; suma pistones, la copia por si se cierra SketchUp y las cuentas de la ventana.

## Correcciones

Salieron de revisar con agentes lo hecho de la 0.8.67 a la 0.8.71.

### Copia por si se cierra SketchUp

1. Abrir un archivo que todavía no tiene los muebles de la copia ya no la pisa: avisa y manda a abrir el autoguardado. Descartar ese aviso no borra lo que se haya editado después.
2. Con el aviso «los muebles cambiaron de medidas» sin contestar, lo nuevo también se copia, y «Guardar guía» no da por contestado el aviso.
3. Lo editado de un mueble borrado o agrupado sigue en la copia.

### Agujeros

4. Con un lateral o divisor retirado del frente, los agujeros se corren lo mismo. Antes la base de la bisagra se imprimía a 37 cuando iba a 17.
5. Un pistón forzado que no sostiene la puerta sale avisado en la hoja y en la compra.
6. En un cajón embutido o detrás de una puerta, las correderas van a los laterales del mueble y no a la caja del cajón.
7. Una altura elegida a mano que deja de servir porque cambió la puerta se avisa.
8. Con un techo de dos tablas, cada base de bisagra sale en la tabla que tiene arriba; donde no hay techo, avisa.

### Tornillos, barras y medidas

9. Un módulo con un cajón suelto adentro ya no se toma entero como cajón: no pierde tornillos.
10. En un esquinero, el lateral que mira al frente lleva sus tornillos.
11. Entre módulos que ya se hermanan con tornillos de 30 no se suman además de 50.
12. El largo de la barra se lee también en milímetros («Perfil J 6000 mm»).
13. Una puerta de más de 500 de alto y muy ancha (1650) avisa. Quedaba afuera por ser más ancha que alta.

## Supuestos a confirmar

- **Un lateral más atrás que el otro, con guía telescópica:** las dos correderas arrancan a la par, desde el lateral más retirado, y en la caja van corridas lo mismo. Con guía oculta se pide emparejar los laterales.
- Un retiro de hasta 3 mm se toma como juego del dibujo.
- Siguen sin confirmar: 4 tornillos de 30 por frente de cajón, 10 en la tapa regrosada y 4 mm por corte de barra.

## Límites conocidos

- Una puerta de más de 500 de alto marcada como «abre hacia arriba» solo en Herrajes puede dar el aviso de puerta ancha. «Está bien» lo quita.
- La misma revisión dejó otras 19 fallas menores o menos frecuentes, propuestas para la 0.8.73.

## Pruebas

- Resultado local: 1248 pruebas unitarias, 469 de pantalla de la extensión, 35 del editor web y todas las de Ruby (3.x y 2.7) pasan.
- Son pruebas con muebles sintéticos y dobles de SketchUp. **No es SketchUp:** falta comprobarlo ahí.
