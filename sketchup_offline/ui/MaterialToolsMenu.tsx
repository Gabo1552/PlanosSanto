import {createContext,useContext,useEffect,useRef,type ReactNode} from 'react';

/** 0.8.51: las acciones que estaban en «⋮» (actualizar, exportar, volver) van en este mismo menú. Las pone la biblioteca. */
export const MaterialToolsExtra=createContext<ReactNode>(null);

/** 0.8.41: herramientas secundarias de Materiales en un desplegable del encabezado de la biblioteca.
 *  Es un <details> (sin JS para abrir) que se cierra con Escape o con un clic afuera; mientras hay un
 *  diálogo o la paleta abiertos queda abierto, así el foco puede volver al botón que los abrió. */
export default function MaterialToolsMenu({children}:{children:ReactNode}){
  const menu=useRef<HTMLDetailsElement>(null),extra=useContext(MaterialToolsExtra);
  useEffect(()=>{
    function outside(event:PointerEvent){
      const details=menu.current,target=event.target as Element|null;
      // Solo un clic en la propia biblioteca lo cierra: paletas, diálogos y el riel lo dejan abierto
      // para que el foco pueda volver al botón que abrió la herramienta.
      if(!details?.open||details.contains(target)||!target?.closest?.('.visual-material-library')||document.querySelector('[role="dialog"],[aria-modal="true"]'))return;
      details.open=false;
    }
    document.addEventListener('pointerdown',outside);return()=>document.removeEventListener('pointerdown',outside);
  },[]);
  return <div className="ux-material-tools">
    <details ref={menu} onKeyDown={event=>{const details=menu.current;if(event.key!=='Escape'||!details?.open)return;event.preventDefault();event.stopPropagation();details.open=false;details.querySelector('summary')?.focus();}}>
      <summary title="Compatibilidades, informe, pintura por caras, actualizar y exportar la biblioteca">Herramientas</summary>
      <div role="group" aria-label="Herramientas de materiales">{children}{extra&&<div onClickCapture={()=>{const details=menu.current;if(!details)return;details.open=false;details.querySelector('summary')?.focus();}}>{extra}</div>}</div>
    </details>
  </div>;
}
