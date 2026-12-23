import type {ReactNode} from 'react';

/**
 * 0.8.45 (DIS-10): one page header for every section. Title and a short subtitle on the left, actions on the right in a
 * fixed order (primary, secondary, «Más», «?»). `className` keeps the section's own hooks (e.g. «guide-heading»).
 * 0.8.51: `quiet` keeps the title for screen readers only, because the top bar already names the section (or the tab the
 * furniture); without subtitle or actions the row takes no space.
 * Piezas and Herrajes reuse the same classes on their existing header (`page-header`, `page-header-title`, `page-header-actions`).
 */
export default function PageHeader({eyebrow,title,subtitle,actions,titleId,className='',level=2,quiet=false}:{eyebrow?:ReactNode;title:ReactNode;subtitle?:ReactNode;actions?:ReactNode;titleId?:string;className?:string;level?:1|2;quiet?:boolean}){
  const Heading=level===1?'h1':'h2';
  return <header className={`page-header ${quiet?'is-quiet':''} ${className}`.replace(/ +/g,' ').trim()}>
    <div className="page-header-text">{eyebrow&&<span className="eyebrow">{eyebrow}</span>}<Heading id={titleId} className="page-header-title">{title}</Heading>{subtitle&&<p className="page-header-subtitle">{subtitle}</p>}</div>
    {actions&&<div className="page-header-actions">{actions}</div>}
  </header>;
}
