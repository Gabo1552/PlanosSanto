import {decode64} from './pdf';
import type {TextureImage,TextureImages} from '../../lib/textures';

/**
 * 0.8.40 El plano con la textura real: pide a SketchUp la imagen de cada material texturado (`material_textures`) y la
 * deja lista para el visor y el PDF: achicada a MAX_SIDE px y en JPEG (PNG si el lienzo no está disponible y ya lo era).
 * Lo que no se puede leer queda afuera y la cara se pinta con su color. Nunca bloquea las guías.
 */
export const MAX_SIDE=1024;
export type TextureReply={textures?:Record<string,{mime:string;data:string}>;skipped?:string[]};
/** The `material_textures` request (App passes the bridge; tests a double). */
export type TextureFetch=(ids:string[])=>Promise<TextureReply>;

/** Decodes and downsizes one image; undefined when the editor cannot read it. */
export async function prepareTexture(mime:string,data:string):Promise<TextureImage|undefined>{
  const url=`data:${mime};base64,${data}`;
  try{
    const image=new Image();image.src=url;await image.decode();
    const width=image.naturalWidth,height=image.naturalHeight;
    if(!width||!height)return undefined;
    const scale=Math.min(1,MAX_SIDE/Math.max(width,height)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
    const context=canvas.getContext('2d');if(!context)throw new Error('Sin lienzo');
    // A transparent texture prints over white paper, as the plan does.
    context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
    const jpeg=canvas.toDataURL('image/jpeg',0.85);
    if(!jpeg.startsWith('data:image/jpeg;base64,'))throw new Error('Sin JPEG');
    return {url:jpeg,bytes:decode64(jpeg.slice(jpeg.indexOf(',')+1)),mime:'image/jpeg'};
  }catch{
    return mime==='image/jpeg'||mime==='image/png'?{url,bytes:decode64(data),mime}:undefined;
  }
}

const cache=new Map<string,Promise<TextureImage|undefined>>();
/** A new generation of the guides reads the textures again (the image of a material may have changed in SketchUp). */
export function resetTextures(){cache.clear();}
/** The images of `ids`, fetched once per id (in batches of 200, the Ruby limit); a failed request is retried next time. */
export async function loadTextures(ids:readonly string[],fetch:TextureFetch):Promise<TextureImages>{
  const missing=[...new Set(ids)].filter(id=>!cache.has(id));
  for(let i=0;i<missing.length;i+=200){
    const batch=missing.slice(i,i+200),reply=fetch(batch);
    for(const id of batch){
      cache.set(id,reply.then(r=>{const t=r.textures?.[id];return t?prepareTexture(t.mime,t.data):undefined;},()=>{cache.delete(id);return undefined;}));
    }
  }
  const entries=await Promise.all(ids.map(async id=>[id,await cache.get(id)] as const));
  return new Map(entries.filter((entry):entry is readonly [string,TextureImage]=>!!entry[1]));
}
