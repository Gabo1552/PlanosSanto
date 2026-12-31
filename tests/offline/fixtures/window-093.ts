import {expect,type Page} from '@playwright/test';
import {spawn,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {existsSync} from 'node:fs';
// 0.9.3 · Ventana empaquetada + controlador Ruby real con dobles de la API (names_bridge_driver.rb): no es SketchUp.
const ruby=process.env.RUBY_BIN||(existsSync('/workspace/.tools/ruby/bin/ruby')?'/workspace/.tools/ruby/bin/ruby':'ruby');
type Reply={version:1;id:string;result:unknown;error:string|null};
export type Call={action:string;data:Record<string,unknown>};
export async function openWindow(page:Page,folder:string,selected:string[]=[]){
 await mkdir(folder,{recursive:true});const pending=new Map<string,(reply:Reply)=>void>(),calls:Call[]=[],errors:string[]=[];
 const child:ChildProcessWithoutNullStreams=spawn(ruby,['sketchup_offline/test/names_bridge_driver.rb',folder,'materials-cutlist'],{stdio:'pipe',env:{...process.env,PLANOS_SANTO_DATA_DIR:resolve(folder,'catalog-data')}});
 child.stderr.on('data',()=>{});createInterface({input:child.stdout}).on('line',line=>{const reply=JSON.parse(line);pending.get(reply.id)?.(reply);pending.delete(reply.id);});
 await page.exposeFunction('ventanaRequest',async(raw:string)=>{const msg=JSON.parse(raw);calls.push({action:msg.action,data:msg.data});
  const reply=await new Promise<Reply>(done=>{pending.set(msg.id,done);if(!child.stdin.writableEnded)child.stdin.write(raw+'\n');});
  if(msg.action==='selection')reply.result={paths:selected,inside:false};if(msg.action==='scan'&&reply.result)(reply.result as {selected:string[]}).selected=selected;return reply;});
 await page.addInitScript({content:'window.sketchup={request(raw){window.ventanaRequest(raw).then(reply=>window.PlanosSantoBridge.receive(reply));}};'});
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('https://planos-santo.test/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!['index.html','app.js','app.css'].includes(name))throw Error('Unexpected asset');await route.fulfill({body:await readFile(resolve('sketchup_offline/build/planos_santo/ui',name)),contentType:name.endsWith('.html')?'text/html':name.endsWith('.js')?'text/javascript':'text/css'});});
 await page.context().setOffline(true);await page.goto('https://planos-santo.test/index.html');
 const idle=async()=>{await expect.poll(()=>calls.some(call=>call.action==='scan')).toBe(true);await expect(page.locator('.ux-busy')).toHaveCount(0);};
 await idle();
 const rail=async(name:string)=>{await page.getByRole('navigation',{name:'Módulos de Planos Santo'}).getByRole('button',{name,exact:true}).click();await idle();};
 return {calls,errors,idle,rail,close:()=>{child.stdin.end();child.kill();}};
}
