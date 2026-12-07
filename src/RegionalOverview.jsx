import React,{useEffect,useState} from 'react'
import {psaFetch} from './psaData.js'
import {ArrowUpRight} from 'lucide-react'
const fmt=new Intl.NumberFormat('en-PH',{maximumFractionDigits:1})
export default function RegionalOverview({onOpen}){
 const [result,setResult]=useState(null),[error,setError]=useState('')
 useEffect(()=>{const c=new AbortController();psaFetch('regional',{signal:c.signal}).then(r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);return r.json()}).then(t=>{const table=t.find(x=>x.id==='GRDP-1.1');if(!table||table.unit!=='In thousand Philippine Pesos')throw Error('Current-price GRDP unavailable');const rows=table.rows.filter(r=>r.item!=='Philippines'&&/^\d{4}$/.test(r.period)&&Number.isFinite(r.value)&&r.value>=0);const year=rows.map(r=>r.period).sort().at(-1);const top=rows.filter(r=>r.period===year).sort((a,b)=>b.value-a.value).slice(0,5);if(!top.length)throw Error('No regional observations');setResult({year,top})}).catch(e=>{if(e.name!=='AbortError')setError(e.message)});return()=>c.abort()},[])
 if(error)return <p role="alert">Regional data unavailable: {error}</p>
 if(!result)return <p className="body-copy">Loading regional accounts…</p>
 return <div className="regional-overview"><div className="regional-meta">{result.year} · GRDP in ₱ billions</div>{result.top.map(r=><div className="regional-row" key={r.item} title={`${r.item}: ₱${fmt.format(r.value/1e6)} billion`}><div className="regional-label"><span>{r.item==='National Capital Region'?'NCR':r.item}</span><strong>₱{fmt.format(r.value/1e6)}B</strong></div><div className="regional-track"><div className="regional-bar" style={{width:`${r.value/result.top[0].value*100}%`}}/></div></div>)}<div className="regional-footer"><span>Source: PSA regional accounts</span><button className="studio-button" onClick={onOpen}>Explore regions <ArrowUpRight size={14}/></button></div></div>
}
