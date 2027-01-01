import {expect,it} from 'vitest';
import {pieceName,railName} from '../sketchup_offline/ui/bars';

// 0.9.4: qué pieza es un riel ya dibujado. Los muebles están en RAIL_CASES (rieles-093.test.ts) y en el JSON que lee Ruby; los nombres, también
// en sketchup_offline/test/hardware_plan_test.rb.
it('un riel dibujado se distingue de un tablero que lo nombra',()=>{
  const rail=(name:string)=>railName(pieceName(name));
  for(const name of ['Riel superior','RIEL INF','Rieles','Carril de abajo','Placard M01 Riel inferior','Riel M01 sup','Riel piso'])expect(rail(name),name).toBe(true);
  for(const name of ['Travesaño riel','Cenefa para riel','Listón del riel','Zócalo riel','Riel telescópico','Riel de cortina','Placard con riel M01 Techo','Techo',''])expect(rail(name),name).toBe(false);
});
