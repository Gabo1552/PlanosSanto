// 0.9.3 · «Tamaño de letra» agranda la ventana con `zoom` en <html>. Hasta Chromium 127 (SketchUp 2022–2024) los rectángulos
// y la matriz de un SVG salen sin agrandar, y el mouse y el tamaño de la ventana sí; desde el 128 (SketchUp 2025) salen todos
// agrandados. No se mira la versión: se mide. Sin zoom, todo esto devuelve lo mismo que el navegador.
export type Box={left:number;top:number;right:number;bottom:number;width:number;height:number};
export const cssZoom=():number=>typeof document==='undefined'?1:Number(document.documentElement.style.zoom)||1;

/** Cuántas veces agrandado sale un getBoundingClientRect: 1 o el zoom entero. */
function rectScale(zoom:number):number{
  const root=document.documentElement,width=root.getBoundingClientRect().width,layout=root.offsetWidth;
  return layout>0&&width/layout>(1+zoom)/2?zoom:1; // los tamaños de letra son siempre mayores que 1
}
function boxOf(element:Element,factor:number):Box{
  const r=element.getBoundingClientRect();
  return {left:r.left*factor,top:r.top*factor,right:r.right*factor,bottom:r.bottom*factor,width:r.width*factor,height:r.height*factor};
}
/** Rectángulo en los px de la hoja de estilo: lo que se escribe en left, top o scrollTop. */
export function layoutBox(element:Element):Box{const zoom=cssZoom();return zoom===1?element.getBoundingClientRect():boxOf(element,1/rectScale(zoom));}
/** Rectángulo en los px del mouse (clientX, clientY). */
export function pointerBox(element:Element):Box{const zoom=cssZoom();return zoom===1?element.getBoundingClientRect():boxOf(element,zoom/rectScale(zoom));}
/** Lugar de la ventana en px de la hoja de estilo. */
export function layoutViewport():{width:number;height:number}{const zoom=cssZoom();return {width:window.innerWidth/zoom,height:window.innerHeight/zoom};}

let measured:{zoom:number;scale:number}|undefined;
/** getScreenCTM se mide aparte: no cambió junto con los rectángulos en todos los motores. */
function matrixScale(zoom:number):number{
  if(measured?.zoom===zoom)return measured.scale;
  const probe=document.createElementNS('http://www.w3.org/2000/svg','svg');
  probe.setAttribute('width','10');probe.setAttribute('height','10');probe.setAttribute('style','position:absolute;left:0;top:0;visibility:hidden');
  document.body.appendChild(probe);const scale=probe.getScreenCTM()?.a||1;probe.remove();
  measured={zoom,scale};return scale;
}
/** Punto del mouse en las unidades del dibujo de `svg`. */
export function svgPoint(svg:SVGSVGElement,event:{clientX:number;clientY:number}):DOMPoint{
  const zoom=cssZoom(),factor=zoom===1?1:matrixScale(zoom)/zoom,p=svg.createSVGPoint();
  p.x=event.clientX*factor;p.y=event.clientY*factor;return p.matrixTransform(svg.getScreenCTM()!.inverse());
}
