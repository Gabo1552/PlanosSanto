import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {createA4Demo} from '../lib/a4Demo';
import {longNameNote} from '../sketchup_offline/ui/guide';
import {composeA4,createOfflinePdfPages,metricFont} from '../sketchup_offline/ui/pdf';

// 0.8.54: SketchUp admite nombres de más de 80 caracteres. La guía los muestra acortados por el medio (exporter.rb) y
// avisa en su fila; guardar no los toca en SketchUp (definition_names_test.rb).
const regular=readFileSync('sketchup_offline/assets/DejaVuSans.ttf'),mono=readFileSync('sketchup_offline/assets/DejaVuSansMono.ttf');
const start='Bajo mesada de cocina con cajonera a la izquierda y lugar para lavavajillas de 60, módulo';
const shown=(end:string)=>`Bajo mesada de cocina con cajonera a la…para lavavajillas de 60, módulo ${end}`;

describe('Nombres de más de 80 caracteres',()=>{
  it('avisa mientras nadie lo editó y se calla cuando se escribe otro',()=>{
    expect(longNameNote(`${start} M5`,shown('M5'))).toBe(`En SketchUp es «${start} M5». Acá se ve acortado porque pasa de 80 caracteres; guardar no lo cambia allá.`);
    // El corte de las versiones anteriores, sin el final.
    expect(longNameNote(`${start} M5`,`${start} M5`.slice(0,80))).not.toBe('');
    expect(longNameNote(`${start} M5`,'Bajo M5')).toBe('');
    expect(longNameNote('Lateral izquierdo','Lateral izquierdo')).toBe('');expect(longNameNote(undefined,'Lateral')).toBe('');
  });
  it('dos muebles que solo difieren al final se distinguen en el encabezado del A4, que entra en un renglón',async()=>{
    const fonts={regular:metricFont(regular),mono:metricFont(mono)};
    for(const end of ['M5','M6']){
      const project=createA4Demo();project.furniture[0].name=project.furniture[0].groupName=shown(end);
      expect(composeA4(project,project.furniture[0],fonts).scenes).toHaveLength(2);
      const {pages}=await createOfflinePdfPages(project,regular,mono);expect(pages[0].name).toBe(shown(end));
    }
  });
});
