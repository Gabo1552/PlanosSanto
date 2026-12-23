import type {Scene} from '../../lib/scene';

function inside(x:number,y:number,polygon:readonly (readonly number[])[]){
  let odd=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const [xi,yi]=polygon[i],[xj,yj]=polygon[j];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)odd=!odd;
  }
  return odd;
}
/** 0.8.50: otra pieza tapa el punto donde va el código de la elegida (el estante detrás de la puerta): el código parecería
 * de esa otra. `faces` viene en orden de dibujo: lo que está después de la última cara de la pieza se dibuja encima. */
export function pieceCovered({faces,labels}:Pick<Scene,'faces'|'labels'>,pieceId:string|undefined):boolean{
  const at=labels.find(label=>label.pieceId===pieceId)?.anchor;
  if(!pieceId||!at)return false;
  for(let i=faces.length-1;i>=0&&faces[i].pieceId!==pieceId;i--)if(inside(at.x,at.y,faces[i].points.split(' ').map(pair=>pair.split(',').map(Number))))return true;
  return false;
}
