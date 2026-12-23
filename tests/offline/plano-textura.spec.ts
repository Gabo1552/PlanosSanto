import {toPlanos} from './fixtures/modules';
import {test,expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
import {PDFDocument,PDFName,PDFRawStream} from 'pdf-lib';

// 0.8.40 El plano con la textura real, sobre la UI empaquetada y el controlador Ruby con dobles (bridge_driver.rb).
// La prueba texturiza el documento que devuelve `generate` (UV planas) y responde `material_textures` con un PNG:
// los dobles no tienen imágenes. No es SketchUp nativo: la lectura real de Texture#write y de las UV queda a validar allí.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
const MATERIAL='material-901';
type Mesh={vertices:number[][];triangles:number[][];faceMaterials?:unknown[];faceUVs?:number[][]};
type Node={mesh?:Mesh;children:Node[]};
let child:ChildProcessWithoutNullStreams,pending:Map<string,{resolve:(value:unknown)=>void;reject:(error:Error)=>void}>,calls:{action:string;data:unknown}[],errors:string[];

function png(rgb:[number,number,number]):string{
 const width=2,height=2,raw=Buffer.alloc(height*(1+width*3));
 for(let y=0;y<height;y++){raw[y*(1+width*3)]=0;for(let x=0;x<width;x++)raw.set(rgb,y*(1+width*3)+1+x*3);}
 const table=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
 const crc=(buf:Buffer)=>{let c=0xffffffff;for(const b of buf)c=table[(c^b)&0xff]^(c>>>8);return (c^0xffffffff)>>>0;};
 const chunk=(type:string,data:Buffer)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type,'ascii'),data]);const sum=Buffer.alloc(4);sum.writeUInt32BE(crc(body));return Buffer.concat([len,body,sum]);};
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=2;
 return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
/** Every piece of the generated guides painted with one textured material, UV planar per triangle (mm / 300). */
function texture(node:Node){
 if(node.mesh){
  const {vertices:v,triangles}=node.mesh;
  node.mesh.faceMaterials=triangles.map(()=>({front:{id:MATERIAL,name:'Roble foto',color:[128,128,128],opacity:1,textured:true},back:null}));
  node.mesh.faceUVs=triangles.map(tri=>{
   const [a,b,c]=tri.map(i=>v[i]),e1=[0,1,2].map(k=>b[k]-a[k]),e2=[0,1,2].map(k=>c[k]-a[k]);
   const n=[e1[1]*e2[2]-e1[2]*e2[1],e1[2]*e2[0]-e1[0]*e2[2],e1[0]*e2[1]-e1[1]*e2[0]].map(Math.abs),drop=n.indexOf(Math.max(...n)),keep=[0,1,2].filter(k=>k!==drop);
   return tri.flatMap(i=>keep.map(k=>v[i][k]/300));
  });
 }
 node.children.forEach(texture);
}
async function boot(page:Page,folder:string,answer:(ids:string[])=>unknown){
 await mkdir(folder,{recursive:true});pending=new Map();calls=[];errors=[];
 child=spawn(ruby,['sketchup_offline/test/bridge_driver.rb',folder],{stdio:'pipe'});
 child.stderr.on('data',()=>{});
 createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line),wait=pending.get(reply.id);if(wait){pending.delete(reply.id);wait.resolve(reply);}});
 child.on('exit',()=>{for(const wait of pending.values())wait.reject(new Error('El driver Ruby terminó antes de responder.'));pending.clear();});
 await page.exposeFunction('nativeRequest',async(raw:string)=>{
  const msg=JSON.parse(raw);calls.push({action:msg.action,data:msg.data});
  if(msg.action==='material_textures')return {version:1,id:msg.id,result:answer(msg.data.ids),error:null};
  const reply=await new Promise<{result:{document?:{furniture:Node[]}}|null}>((resolve,reject)=>{pending.set(msg.id,{resolve:resolve as (value:unknown)=>void,reject});if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  if(msg.action==='generate'&&reply.result?.document)reply.result.document.furniture.forEach(texture);
  return reply;
 });
 await page.addInitScript(()=>{
  const w=window as unknown as {nativeRequest:(raw:string)=>Promise<unknown>;sketchup:unknown;PlanosSantoBridge:{receive:(reply:unknown)=>void}};
  w.sketchup={request:(raw:string)=>{void w.nativeRequest(raw).then(reply=>w.PlanosSantoBridge.receive(reply));}};
 });
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{
  const name=new URL(route.request().url()).pathname.slice(1);
  if(!['index.html','app.js','app.css'].includes(name)){errors.push('Recurso inesperado: '+name);await route.abort();return;}
  await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});
 });
 await page.context().setOffline(true);
 await page.goto('https://planos-santo.test/index.html');
 await expect(page.getByRole('button',{name:'Generar guías (2)',exact:true})).toBeEnabled();
}
test.afterEach(async()=>{child?.stdin.end();child?.kill();expect(errors).toEqual([]);});

async function exportedImages(folder:string){
 const doc=await PDFDocument.load(await readFile(resolve(folder,'PlanosSanto-A4.pdf')));
 return doc.context.enumerateIndirectObjects().filter(([,o])=>o instanceof PDFRawStream&&o.dict.get(PDFName.of('Subtype'))===PDFName.of('Image')).length;
}

test('el visor de Planos A4 y el PDF exportado dibujan la textura real del material',async({page},info)=>{
 await boot(page,info.outputDir,ids=>({textures:Object.fromEntries(ids.map(id=>[id,{mime:'image/png',data:png([0,180,0])}])),skipped:[]}));
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 await expect(page.getByLabel('Nombre P01')).toBeVisible();
 await expect.poll(()=>calls.filter(call=>call.action==='material_textures').map(call=>call.data)).toEqual([{ids:[MATERIAL]}]);
 await toPlanos(page);
 const diagram=page.locator('svg.diagram').first();
 await expect(diagram.locator(`pattern[data-texture="${MATERIAL}"]`).first()).toBeAttached();
 await expect(diagram.locator(`pattern[data-texture="${MATERIAL}"] image`).first()).toHaveAttribute('href',/^data:image\/(jpeg|png);base64,/);
 const fill=await diagram.locator('polygon[data-piece]').first().getAttribute('fill');expect(fill).toMatch(/^url\(#tex/);
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 expect(await exportedImages(info.outputDir)).toBe(2); // el logotipo y la textura
});

test('si SketchUp no da la imagen, el plano sigue con el color del material y no hay aviso de error',async({page},info)=>{
 await boot(page,info.outputDir,ids=>({textures:{},skipped:ids}));
 await page.getByRole('button',{name:'Generar guías (2)',exact:true}).click();
 await expect(page.getByLabel('Nombre P01')).toBeVisible();
 await expect.poll(()=>calls.some(call=>call.action==='material_textures')).toBe(true);
 await toPlanos(page);
 const diagram=page.locator('svg.diagram').first();
 await expect(diagram.locator('polygon[data-piece]').first()).toHaveAttribute('fill',/^rgb\(/);
 await expect(diagram.locator('pattern')).toHaveCount(0);await expect(page.getByRole('alert')).toHaveCount(0);
 await page.getByRole('button',{name:'Exportar PDF A4',exact:true}).click();await expect(page.getByText('PDF guardado:',{exact:false})).toBeVisible();
 expect(await exportedImages(info.outputDir)).toBe(1); // solo el logotipo
});
