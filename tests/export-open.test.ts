import {describe,expect,it} from 'vitest';
import {exportedFile,exportedName} from '../sketchup_offline/ui/exportOpen';
import {previewFileName} from '../sketchup_offline/ui/pdf';
import type {Project} from '../lib/model';

// 0.8.45 (UX-09): el aviso de éxito muestra el nombre del archivo, no la ruta, y solo ofrece abrir lo que Ruby anotó.
describe('Aviso de exportación',()=>{
  it('muestra el nombre del archivo y no la carpeta (rutas de Windows y de Mac)',()=>{
    expect(exportedName({path:'C:\\Obras\\Cocina SINTÉTICA\\Piezas-Cocina.csv'})).toBe('Piezas-Cocina.csv');
    expect(exportedName({path:'/Users/taller/Obras/Bajo-A4-2026-12-22.pdf'})).toBe('Bajo-A4-2026-12-22.pdf');
    expect(exportedName({path:'/x/y.pdf',fileName:'y.pdf'})).toBe('y.pdf');
    expect(exportedName({directory:'C:\\Obras\\Obra-maderera-20261222-1200'})).toBe('Obra-maderera-20261222-1200');
    expect(exportedName({})).toBe('');
  });
  it('sin el id de Ruby no hay botones; una carpeta exportada solo ofrece abrir la carpeta',()=>{
    expect(exportedFile({path:'/x/y.pdf'})).toBeUndefined();
    expect(exportedFile({path:'/x/y.pdf',openId:'a1',fileName:'y.pdf'})).toEqual({openId:'a1',fileName:'y.pdf',folderOnly:false});
    expect(exportedFile({path:'/x/y.txt',openId:'a2'},true)).toEqual({openId:'a2',fileName:'y.txt',folderOnly:true});
    expect(exportedFile({directory:'/x/Obra-maderera',openId:'a3',fileName:'Obra-maderera'})).toEqual({openId:'a3',fileName:'Obra-maderera',folderOnly:true});
  });
  it('el PDF propone el nombre de la obra (y del mueble si es uno solo), no siempre PlanosSanto-A4.pdf',()=>{
    const day=new Date(2026,11,22);
    expect(previewFileName({name:'Cocina SINTÉTICA',furniture:[{name:'Bajo mesada'}]} as Project,day)).toBe('Cocina-SINTÉTICA-Bajo-mesada-A4-2026-12-22.pdf');
    expect(previewFileName({name:'Cocina SINTÉTICA',furniture:[{name:'A'},{name:'B'}]} as Project,day)).toBe('Cocina-SINTÉTICA-A4-2026-12-22.pdf');
  });
});
