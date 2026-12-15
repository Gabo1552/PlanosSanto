// 0.8.40: el cargador de texturas del editor offline pide cada material una vez, reintenta lo que falló y deja
// afuera lo que no se puede leer (la cara queda con su color). Sin lienzo (Node), PNG y JPEG pasan tal cual.
import {expect,it} from 'vitest';
import {loadTextures,prepareTexture,resetTextures} from '../sketchup_offline/ui/textures';

const PNG=Buffer.from([0x89,0x50,0x4e,0x47]).toString('base64');
it('pide una vez por material, en tandas de 200, y reintenta la tanda que falló',async()=>{
 resetTextures();const asked:string[][]=[];let fail=true;
 const fetch=async(ids:string[])=>{asked.push(ids);if(fail&&ids.includes('material-2')){fail=false;throw new Error('caída');}return {textures:Object.fromEntries(ids.filter(id=>id!=='material-3').map(id=>[id,{mime:'image/png',data:PNG}])),skipped:['material-3']};};
 const ids=Array.from({length:250},(_,i)=>`material-${i}`);
 const first=await loadTextures(ids,fetch);
 expect(asked.map(batch=>batch.length)).toEqual([200,50]);
 expect(first.has('material-2')).toBe(false);expect(first.has('material-3')).toBe(false);expect(first.get('material-249')?.mime).toBe('image/png');
 const second=await loadTextures(['material-1','material-2','material-3'],fetch);
 expect(asked.slice(2)).toEqual([['material-1','material-2','material-3']]); // la tanda que falló se pide de nuevo
 expect([...second.keys()]).toEqual(['material-1','material-2']);
 await loadTextures(['material-3'],fetch);expect(asked).toHaveLength(3); // lo que SketchUp salteó no se vuelve a pedir
 resetTextures();await loadTextures(['material-1'],fetch);expect(asked.at(-1)).toEqual(['material-1']);
});
it('sin poder decodificar, solo PNG y JPEG sirven tal cual para el PDF',async()=>{
 expect((await prepareTexture('image/jpeg','/9j/'))?.bytes).toEqual(new Uint8Array([0xff,0xd8,0xff]));
 expect(await prepareTexture('image/bmp','Qk0=')).toBeUndefined();
});
