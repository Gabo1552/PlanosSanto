// 0.8.40 El plano con la textura real: las caras texturadas guardan su mapeo UV→plano y el PDF A4 dibuja la imagen
// (recortada a la cara, en mosaico) en lugar del color promedio. Sin imagen o sin UV, todo sigue como antes.
import {expect,it,describe} from 'vitest';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {deflateSync} from 'node:zlib';
import {PDFArray,PDFDocument,PDFRawStream,decodePDFRawStream,PDFName} from 'pdf-lib';
import {createDemo} from '../lib/demo';
import {makeScene} from '../lib/scene';
import {texturedMaterialIds,type TextureImage} from '../lib/textures';
import {createOfflinePdf,MAX_TEXTURE_TILES} from '../sketchup_offline/ui/pdf';
import type {Piece,Project} from '../lib/model';

const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
const ROBLE={id:'material-7',name:'Roble',color:[128,128,128] as [number,number,number],opacity:1,textured:true};

/** PNG RGB 2×2 de un solo color, armado a mano. */
function png(rgb:[number,number,number]):Uint8Array{
 const width=2,height=2,raw=Buffer.alloc(height*(1+width*3));
 for(let y=0;y<height;y++){raw[y*(1+width*3)]=0;for(let x=0;x<width;x++)raw.set(rgb,y*(1+width*3)+1+x*3);}
 const table=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
 const crc=(buf:Buffer)=>{let c=0xffffffff;for(const b of buf)c=table[(c^b)&0xff]^(c>>>8);return (c^0xffffffff)>>>0;};
 const chunk=(type:string,data:Buffer)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type,'ascii'),data]);const sum=Buffer.alloc(4);sum.writeUInt32BE(crc(body));return Buffer.concat([len,body,sum]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
 return new Uint8Array(Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
}
const GREEN=png([0,200,0]);
const textures=(bytes=GREEN)=>new Map<string,TextureImage>([[ROBLE.id,{url:'data:image/png;base64,',bytes,mime:'image/png'}]]);

/** UV planar per triangle: drops the local axis the triangle faces (what SketchUp does for an unrotated texture). */
function texture(p:Piece,size=600):Piece{
 const {vertices,triangles}=p.mesh;
 const faceUVs=triangles.map(tri=>{
  const [a,b,c]=tri.map(i=>vertices[i]),e1=[0,1,2].map(k=>b[k]-a[k]),e2=[0,1,2].map(k=>c[k]-a[k]);
  const n=[e1[1]*e2[2]-e1[2]*e2[1],e1[2]*e2[0]-e1[0]*e2[2],e1[0]*e2[1]-e1[1]*e2[0]].map(Math.abs),drop=n.indexOf(Math.max(...n)),keep=[0,1,2].filter(k=>k!==drop);
  return tri.flatMap(i=>keep.map(k=>vertices[i][k]/size)) as [number,number,number,number,number,number];
 });
 return {...p,mesh:{...p.mesh,faceMaterials:triangles.map(()=>({front:ROBLE,back:null})),faceUVs}};
}
function sample(size?:number):Project{
 const project=createDemo();project.furniture=[project.furniture[0]];
 const f=project.furniture[0];f.presentation={guide:{mode:'exterior',hiddenPieceIds:[],sharedCamera:true,observations:''}};
 f.pieces=f.pieces.map(p=>texture(p,size));
 return project;
}
const parse=(points:string)=>points.split(' ').map(pair=>pair.split(',').map(Number));

describe('Escena: mapeo de la textura por cara',()=>{
 it('cada cara texturada lleva la matriz que lleva las UV de sus esquinas a sus puntos en pantalla',()=>{
  const project=sample(),f=project.furniture[0],scene=makeScene(f,{layout:'sheet',view:'front'});
  expect(scene.faces.length).toBeGreaterThan(0);
  for(const face of scene.faces){
   expect(face.texture?.id).toBe(ROBLE.id);
   const piece=f.pieces.find(p=>p.id===face.pieceId)!,tri=Number(face.key.slice(piece.id.length+1)),uv=piece.mesh.faceUVs![tri]!,points=parse(face.points);
   const [a,b,c,d,e,g]=face.texture!.matrix;
   for(let k=0;k<3;k++){
    const x=a*uv[2*k]+c*uv[2*k+1]+e,y=b*uv[2*k]+d*uv[2*k+1]+g;
    expect(Math.min(...points.map(([px,py])=>Math.hypot(px-x,py-y)))).toBeLessThan(1e-6);
   }
   expect(face.texture!.shade).toBeGreaterThanOrEqual(0);expect(face.texture!.shade).toBeLessThan(0.4);
   expect(face.fill).toMatch(/^rgb\(/);
  }
 });
 it('dos triángulos del mismo plano con la textura corrida no se funden en un polígono',()=>{
  const project=sample(),f=project.furniture[0],first=makeScene(f,{layout:'sheet'}),before=first.faces.length;
  const index=f.pieces.findIndex(p=>p.id===first.faces[0].pieceId),p=f.pieces[index],tri=Number(first.faces[0].key.slice(p.id.length+1));
  const uvs=[...p.mesh.faceUVs!];uvs[tri]=uvs[tri]!.map((v,i)=>i%2?v:v+0.37) as typeof uvs[0];
  f.pieces[index]={...p,mesh:{...p.mesh,faceUVs:uvs}};
  expect(makeScene(f,{layout:'sheet'}).faces.length).toBeGreaterThan(before);
 });
 it('sin UV, sin textura en el material o con UV degeneradas la cara queda con su color, como antes',()=>{
  const project=sample(),f=project.furniture[0];
  const plain={...f,pieces:f.pieces.map(p=>({...p,mesh:{...p.mesh,faceUVs:undefined}}))};
  expect(makeScene(plain,{layout:'sheet'}).faces.every(face=>!face.texture)).toBe(true);
  const colored={...f,pieces:f.pieces.map(p=>({...p,mesh:{...p.mesh,faceMaterials:p.mesh.faceMaterials!.map(()=>({front:{...ROBLE,textured:false},back:null}))}}))};
  expect(makeScene(colored,{layout:'sheet'}).faces.every(face=>!face.texture)).toBe(true);
  const flat={...f,pieces:f.pieces.map(p=>({...p,mesh:{...p.mesh,faceUVs:p.mesh.faceUVs!.map(()=>[0,0,0,0,0,0] as [number,number,number,number,number,number])}}))};
  expect(makeScene(flat,{layout:'sheet'}).faces.every(face=>!face.texture)).toBe(true);
  expect(texturedMaterialIds(project)).toEqual([ROBLE.id]);
  expect(texturedMaterialIds({furniture:[plain]})).toEqual([]);
 });
});

function images(doc:PDFDocument){return doc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))===PDFName.of('Image')).length;}
function content(doc:PDFDocument){
 return doc.getPages().map(page=>{const c=page.node.Contents()!;const list=c instanceof PDFArray?c.asArray().map(r=>doc.context.lookup(r)):[c];
  return list.map(s=>new TextDecoder().decode(decodePDFRawStream(s as PDFRawStream).decode())).join('\n');}).join('\n');
}
/** Pixels clearly green (the texture) in the rendered page, at 40 dpi. */
function greenPixels(bytes:Uint8Array){
 const dir=mkdtempSync(join(tmpdir(),'ps-textura-'));
 try{
  writeFileSync(join(dir,'a4.pdf'),bytes);execFileSync('pdftoppm',['-r','40','-singlefile',join(dir,'a4.pdf'),join(dir,'page')]);
  const ppm=readFileSync(join(dir,'page.ppm')),header=ppm.toString('latin1',0,40).match(/^P6\s+(\d+)\s+(\d+)\s+255\s/)!,start=header[0].length;
  let green=0;for(let i=start;i+2<ppm.length;i+=3)if(ppm[i+1]>120&&ppm[i]<60&&ppm[i+2]<60)green++;
  return green;
 }finally{rmSync(dir,{recursive:true,force:true});}
}

describe('PDF A4 con la textura real',()=>{
 it('dibuja la imagen recortada a cada cara: la hoja muestra la textura y no el gris promedio',async()=>{
  const project=sample(),withTexture=await createOfflinePdf(project,regular,mono,undefined,undefined,{textures:textures()});
  const doc=await PDFDocument.load(withTexture),ops=content(doc);
  expect(images(doc)).toBe(1);
  expect(ops).toMatch(/(^|\s)W\s+n(\s|$)/m);expect((ops.match(/\/Image-\d+ Do/g)||[]).length).toBeGreaterThan(0);
  expect(greenPixels(withTexture)).toBeGreaterThan(500);
 });
 it('sin imagen (o una que el PDF no lee) imprime el color del material como antes',async()=>{
  const project=sample(),plain=await createOfflinePdf(project,regular,mono);
  expect(images(await PDFDocument.load(plain))).toBe(0);expect(greenPixels(plain)).toBe(0);
  const broken=await createOfflinePdf(project,regular,mono,undefined,undefined,{textures:textures(new Uint8Array([1,2,3]))});
  expect(images(await PDFDocument.load(broken))).toBe(0);expect(greenPixels(broken)).toBe(0);
 });
 it('una textura mucho más chica que la cara (más de MAX_TEXTURE_TILES mosaicos) queda en su color promedio',async()=>{
  const project=sample(1),bytes=await createOfflinePdf(project,regular,mono,undefined,undefined,{textures:textures()});
  expect(MAX_TEXTURE_TILES).toBe(400);
  expect(content(await PDFDocument.load(bytes))).not.toMatch(/\/Image-\d+ Do/);expect(greenPixels(bytes)).toBe(0);
 });
});
