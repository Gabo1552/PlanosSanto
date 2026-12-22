import type {ReactNode} from 'react';

/**
 * 0.8.45 (DIS-10): one page header for every section. Title and a short subtitle on the left, actions on the right in a
 * fixed order (primary, secondary, «Más», «?»). `className` keeps the section's own hooks (e.g. «guide-heading»).
 * Piezas and Herrajes reuse the same classes on their existing header (`page-header`, `page-header-title`, `page-header-actions`).
 */
export default function PageHeader({eyebrow,title,subtitle,actions,titleId,className='',level=2}:{eyebrow?:ReactNode;title:ReactNode;subtitle?:ReactNode;actions?:ReactNode;titleId?:string;className?:string;level?:1|2}){
  const Heading=level===1?'h1':'h2';
  return <header className={`page-header ${className}`.trim()}>
    <div className="page-header-text">{eyebrow&&<span className="eyebrow">{eyebrow}</span>}<Heading id={titleId} className="page-header-title">{title}</Heading>{subtitle&&<p className="page-header-subtitle">{subtitle}</p>}</div>
    {actions&&<div className="page-header-actions">{actions}</div>}
  </header>;
}
