import type {Project} from './model';
/**
 * 0.8.40 El plano con la textura real: la imagen de cada material texturado, lista para dibujar. `url` es la data URI
 * del visor SVG y `bytes` el mismo JPEG o PNG para el PDF. Sin imagen, la cara se pinta con el color del material.
 */
export type TextureImage={url:string;bytes:Uint8Array;mime:'image/jpeg'|'image/png'};
export type TextureImages=ReadonlyMap<string,TextureImage>;
export const NO_TEXTURES:TextureImages=new Map();
/** Material ids whose texture some face of the project can draw (textured front material with its UV). */
export function texturedMaterialIds(project:Pick<Project,'furniture'>):string[]{
  const ids=new Set<string>();
  for(const f of project.furniture)for(const p of f.pieces){
    const uvs=p.mesh.faceUVs;if(!uvs)continue;
    p.mesh.faceMaterials?.forEach((m,i)=>{if(m.front?.textured&&uvs[i])ids.add(m.front.id);});
  }
  return [...ids].sort();
}
