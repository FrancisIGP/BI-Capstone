import React,{useEffect,useRef,useState} from 'react'
import {ShieldCheck,Users,Database,Activity,LockKeyhole,CheckCircle2,CircleHelp,ArrowRight,ArrowLeft,ChartColumnIncreasing,SlidersHorizontal,Bookmark,Download,Moon} from 'lucide-react'
import './motion.css'
const steps=[
 {icon:ChartColumnIncreasing,title:'Welcome to GDPeso',body:'Explore Philippine GDP, inflation, sectoral growth and purchasing power using published economic data.',target:'.sidebar'},
 {icon:SlidersHorizontal,title:'Explore the data',body:'Choose a dataset, table and series in the official dataset explorer. Switch between historical trends and period comparisons.',target:'[data-tour="explorer"]'},
 {icon:Bookmark,title:'Make it yours',body:'Sign in with a username and password to bookmark indicators and save chart configurations. Find them in My Dashboard.',target:'.account-trigger'},
 {icon:Download,title:'Export your findings',body:'Signed-in users can download the filtered dataset as a CSV file for further analysis.',target:'[data-tour="export"]'},
 {icon:Moon,title:'Choose your theme',body:'Switch between light and dark mode at any time. Your preference is remembered on this browser.',target:'.theme-toggle'}
]
const adminSteps=[
 {icon:ShieldCheck,title:'Welcome, Administrator.',body:'You are entering the GDPeso Command Center. Your role gives you access to account management, dataset maintenance and platform activity.',mission:'01 / ACCESS GRANTED',task:'Your mission: keep GDPeso reliable and accessible.'},
 {icon:Users,title:'Manage your community',body:'Search member accounts, suspend or reactivate access, and reset passwords when necessary. Confirm destructive actions carefully.',mission:'02 / ACCOUNT CONTROL',task:'Protect member privacy and account security.'},
 {icon:Database,title:'Guard the data',body:'Review dataset coverage and sources. Publish prepared JSON updates only after checking table IDs, units and observations.',mission:'03 / DATA INTEGRITY',task:'Keep economic information accurate and traceable.'},
 {icon:Activity,title:'Monitor platform activity',body:'Review recorded visits, exports and calculator interactions. These are aggregate event counts, not unique visitors.',mission:'04 / INTELLIGENCE',task:'Use activity trends to improve GDPeso.'},
 {icon:CheckCircle2,title:'Command Center ready',body:'You are ready to manage GDPeso. Return to this briefing anytime using the admin help button.',mission:'05 / BRIEFING COMPLETE',task:'Maintain data quality. Protect users. Lead responsibly.'}
]
steps.splice(4,0,{icon:SlidersHorizontal,title:'Understand the numbers',body:'Read Key Insights below the explorer, expand panels using the diagonal arrow and inspect underlying data.'},{icon:ChartColumnIncreasing,title:'Peso Time Machine',body:'Compare purchasing costs across years on the Purchasing Power page.'},{icon:Bookmark,title:'Your profile',body:'Open your avatar menu to change your profile picture or access My Dashboard.'})
export default function WelcomeTour({admin=false}){
 const slides=admin?adminSteps:steps,storageKey=admin?'gdpeso-admin-tour-v2':'gdpeso-tour-v2'
 const dialog=useRef(null);const [open,setOpen]=useState(false),[step,setStep]=useState(0)
 useEffect(()=>{try{if(!localStorage.getItem(storageKey))setOpen(true)}catch{setOpen(true)}},[])
 useEffect(()=>{const d=dialog.current;if(open&&!d.open)d.showModal();else if(!open&&d.open)d.close()},[open])
 function finish(){try{localStorage.setItem(storageKey,'done')}catch{}setOpen(false)}
 const current=slides[step],Icon=current.icon
 return <><button type="button" className={"theme-toggle tour-help"+(admin?" admin-help-button":"")} title={admin?'Admin briefing':'Quick guide'} aria-label={admin?'Open admin briefing':'Open quick guide'} onClick={()=>{setStep(0);setOpen(true)}}>{admin?<><ShieldCheck size={20}/><span>Admin briefing</span></>:<CircleHelp size={19}/>}</button><dialog ref={dialog} className={"tour-dialog"+(admin?" admin-briefing":"")} aria-labelledby="tour-title" onCancel={e=>{e.preventDefault();finish()}} onClose={()=>setOpen(false)}><div className="tour-body"><div className="tour-top"><span>{admin?'GDPESO / COMMAND CENTER':'GDPESO / QUICK GUIDE'}</span><button type="button" onClick={finish}>Skip tour</button></div><div className="tour-progress" aria-label={`Step ${step+1} of ${slides.length}`}>{slides.map((_,i)=><span key={i} className={i<=step?'filled':''}/>)}</div><div key={step} className="tour-slide"><div className="tour-symbol"><Icon size={30}/></div>{admin&&<div className="briefing-mission">{current.mission}</div>}<h2 id="tour-title">{current.title}</h2><p>{current.body}</p>{admin&&<div className="briefing-task"><LockKeyhole size={16}/><span>{current.task}</span></div>}</div><div className="tour-footer"><small>{step+1} / {slides.length}</small><button type="button" className="tour-back" disabled={!step} onClick={()=>setStep(s=>s-1)}><ArrowLeft size={16}/> Back</button><button type="button" className="tour-next" onClick={()=>step===slides.length-1?finish():setStep(s=>s+1)}>{step===slides.length-1?(admin?'Enter Command Center':'Get started'):(admin?'Continue briefing':'Next')} <ArrowRight size={16}/></button></div></div></dialog></>
}
