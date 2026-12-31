'use client'
import {useEffect,useMemo,useRef,useState} from 'react'
import type {WbsTree,WbsBranch} from '@/lib/trackerWbs'

type Props={tree:WbsTree; selected?:WbsBranch; onSelect:(id:string)=>void}
export function WbsTrail({tree,selected,onSelect}:Props){
  return <nav className="pt-crumb" aria-label="Selected WBS path">
    <button onClick={()=>onSelect('')}>All WBS</button>
    {selected?.trail.map(id=>{
      const n=tree.nodes.get(id)!
      return <span key={id}><i>›</i><button title={'Level '+n.depth+' · '+n.name} onClick={()=>onSelect(id)}>
        {n.code&&n.code!==n.name&&<b>{n.code}</b>}{n.name}</button></span>
    })}
  </nav>
}
export default function TrackerWbs({tree,selected,onSelect}:Props){
  const start=Math.min(2,tree.depth)
  const [level,setLevel]=useState(start)
  const through=(n:number)=>new Set(tree.order.filter(id=>tree.nodes.get(id)!.depth<n))
  const [expanded,setExpanded]=useState(()=>through(start))
  const [query,setQuery]=useState('')
  const list=useRef<HTMLDivElement>(null)
  const term=query.trim().toLowerCase()
  const results=useMemo(()=>{
    const show=new Set<string>(), hits=new Set<string>()
    if(term){
      const words=term.split(/\s+/)
      for(const id of tree.order){
        const n=tree.nodes.get(id)!
        const hay=[n.code,n.name,n.path.join(' '),n.trail.map(i=>tree.nodes.get(i)?.code).join('.')].join(' ').toLowerCase()
        if(words.every(w=>hay.includes(w))){
          hits.add(id)
          n.trail.forEach(i=>show.add(i))
        }
      }
    }else{
      for(const id of tree.order){
        const n=tree.nodes.get(id)!
        if(!n.parent||(expanded.has(n.parent)&&show.has(n.parent)))show.add(id)
      }
    }
    return {shown:tree.order.filter(id=>show.has(id)),hits}
  },[term,expanded,tree])
  useEffect(()=>{
    if(!selected||term)return
    const trail=selected.trail.slice(0,-1)
    setExpanded(old=>{
      if(trail.every(id=>old.has(id)))return old
      return new Set([...Array.from(old),...trail])
    })
    setLevel(0)
    const handle=requestAnimationFrame(()=>{
      const host=list.current,active=host?.querySelector<HTMLElement>('[aria-current="true"]')
      if(host&&active){
        const rect=active.getBoundingClientRect(),bounds=host.getBoundingClientRect()
        if(rect.top<bounds.top||rect.bottom>bounds.bottom)host.scrollTop+=rect.top-bounds.top-60
      }
    })
    return ()=>cancelAnimationFrame(handle)
  },[selected,term])
  function toggle(id:string){
    setLevel(0)
    setExpanded(prev=>{const next=new Set(prev);if(!next.delete(id))next.add(id);return next})
  }
  return <aside className="pt-wbs" aria-label="P6 work breakdown structure" data-navigation-controls>
    <div className="pt-w-head"><h3>P6 work breakdown</h3>
      <p>{tree.nodes.size.toLocaleString('en-US')} branches · {tree.depth} levels</p>
      <input type="search" aria-label="Search WBS" placeholder="Find a name or WBS code" value={query} onChange={e=>setQuery(e.target.value)}/>
      {term?<div className="pt-w-tools"><span>{results.hits.size} matches</span><button className="pt-link" onClick={()=>setQuery('')}>Clear search</button></div>:
      <div className="pt-w-tools"><select aria-label="WBS depth" value={level} onChange={e=>{
        const n=+e.target.value;setLevel(n);setExpanded(through(n))
      }}><option disabled value={0}>Custom levels</option>
        {Array.from({length:tree.depth},(_,i)=><option key={i} value={i+1}>{i+1===tree.depth?'All levels':'Through level '+(i+1)}</option>)}</select>
        <button className="pt-link" onClick={()=>{setExpanded(through(tree.depth));setLevel(tree.depth)}}>Expand all</button></div>}
    </div>
    {tree.warnings.length>0&&<details className="pt-warning"><summary>Check WBS data ({tree.warnings.length})</summary>
      {tree.warnings.map((w,i)=><p key={i}>{w}</p>)}</details>}
    <div className="pt-w-list" ref={list}>
      {!term&&<button className="pt-w-all" aria-current={!selected} onClick={()=>onSelect('')}>All activities <b>{tree.byTask.size.toLocaleString('en-US')}</b></button>}
      {results.shown.map(id=>{
        const n=tree.nodes.get(id)!,open=expanded.has(id)
        return <div key={id} className="pt-w-item" data-level={n.depth} data-ancestor={selected?.trail.includes(id)}
          data-active={id===selected?.id} style={{paddingLeft:5+Math.min(9,n.depth-1)*13}}>
          {!!n.children.length&&!term?<button className="pt-w-exp" onClick={()=>toggle(id)} aria-expanded={open} aria-label={(open?'Collapse ':'Expand ')+n.name}>{open?'▾':'▸'}</button>:
          <span className="pt-w-dot">{n.children.length?'▾':'·'}</span>}
          <button className="pt-w-name" title={n.path.join(' › ')+' · '+n.direct.length+' direct activities'}
            aria-current={id===selected?.id} onClick={()=>{onSelect(id);setQuery('')}}>
            <span>{n.code&&n.code!==n.name&&<small>{n.code} </small>}{n.name}</span><b>{n.total}</b></button>
        </div>
      })}
      {!results.shown.length&&<p className="pt-notice">No matching branches</p>}
    </div>
    <p className="pt-w-foot">Counts include all lower levels before filters.</p>
  </aside>
}
