let lastPage='', lastTime=0;
export function track(event,detail){
  if (import.meta.env.PROD) return;
 if(event==='page' && detail===lastPage && Date.now()-lastTime<1500)return;
 if(event==='page'){lastPage=detail;lastTime=Date.now()}
 fetch('/api/admin-event',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({event,detail})}).then(async r=>{if(!r.ok)throw Error(`HTTP ${r.status}`);const d=await r.json();if(!d.ok)throw Error("Event not accepted")}).catch(e=>console.warn("GDPeso activity tracking failed:",event,detail,e.message));
}
