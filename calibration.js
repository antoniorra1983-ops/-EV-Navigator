"use strict";
const CAL_GRID=Array.from({length:14},(_,i)=>(30+i*5)/100);
const CAL_KEY="ev-calibration-v1";
const CAL_MODES={standard:"Estándar",high:"Alto"};
function calLegacySignature(p){return JSON.stringify([p.capacity,p.mass,p.cda,p.crr,p.eff,p.regenKW])}
function calSignature(p){return JSON.stringify([p.vehicleId||"custom",p.capacity,p.mass,p.cda,p.crr,p.eff,p.regenKW])}
function calSnapshot(r,mode){
 const p=r.p,x=r.result;
 return {id:Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8),date:new Date().toISOString(),mode,vehicleId:p.vehicleId,signature:calSignature(p),capacity:p.capacity,km:r.route.distance/1000,initial:p.soc,arrival:x.soc,predicted:x.draw,regen:x.regen,down:x.down,up:x.up,elevation:r.elevation,baseline:p.regen,curve:CAL_GRID.map(regen=>{const z=simulate(r.samples,{...p,regen});return z.unserved>1e-6?null:z.draw}),origin:$("originLabel").textContent,destination:$("destLabel").textContent}
}
function calActual(s,method,value,km,final){
 if(!Number.isFinite(km)||km<=0||!Number.isFinite(value))throw Error("Revisa la distancia y el dato real.");
 let actual;
 if(method==="soc"){if(value<0||value>100)throw Error("Batería final entre 0 y 100%.");actual=(s.initial-value)*s.capacity/100}
 else if(method==="average"){if(Math.abs(value)>100)throw Error("Revisa el consumo medio ingresado.");actual=value*km/100}
 else{if(Math.abs(value)>s.capacity)throw Error("Revisa la energía neta ingresada.");actual=value}
 if(final!==null&&(!Number.isFinite(final)||final<0||final>100))throw Error("Batería final entre 0 y 100%.");
 const comparable=Math.abs(km-s.km)<=Math.max(.3,s.km*.1);
 return {actual,km,method,final:method==="soc"?value:final,comparable}
}
function calFit(records,mode,signature,current){
 const eligible=records.filter(r=>r.mode===mode&&r.signature===signature&&r.elevation&&r.comparable&&r.sameRoute&&r.km>=3&&r.curve?.length===CAL_GRID.length&&r.curve.every(Number.isFinite)&&Number.isFinite(r.actual)&&(r.method!=="soc"||Math.abs((r.realInitial??r.initial)-r.final)>=5));
 const informative=eligible.filter(r=>Math.abs(r.curve[0]-r.curve.at(-1))>=.25);
 const base={count:eligible.length,informative:informative.length,recommendation:null};
 if(eligible.length<6||informative.length<3||!CAL_GRID.some(v=>Math.abs(v-current)<.00001))return base;
 const loss=(rows,i)=>rows.reduce((a,r)=>a+Math.abs(r.curve[i]-r.actual)*(r.method==="soc"?.5:1),0)/rows.reduce((a,r)=>a+(r.method==="soc"?.5:1),0);
 const nearest=CAL_GRID.reduce((a,v,i)=>Math.abs(v-current)<Math.abs(CAL_GRID[a]-current)?i:a,0);
 const best=CAL_GRID.reduce((a,v,i)=>loss(eligible,i)<loss(eligible,a)?i:a,nearest);
 const before=loss(eligible,nearest),after=loss(eligible,best);
 // Leave-one-out validation guards against accepting a fit that only improves the training set.
 let cvBefore=0,cvAfter=0,weight=0;
 for(let j=0;j<eligible.length;j++){const test=eligible[j],train=eligible.filter((_,i)=>i!==j),fit=CAL_GRID.reduce((a,v,i)=>loss(train,i)<loss(train,a)?i:a,nearest),w=test.method==="soc"?.5:1;cvBefore+=w*Math.abs(test.curve[nearest]-test.actual);cvAfter+=w*Math.abs(test.curve[fit]-test.actual);weight+=w}
 cvBefore/=weight;cvAfter/=weight;
 return {...base,before,after,cvBefore,cvAfter,recommendation:best!==nearest&&before-after>=.05&&cvAfter<cvBefore*.95?CAL_GRID[best]:null}
}
let calData=storageGet(CAL_KEY,{pending:[],records:[],applied:{}});if(!calData||!Array.isArray(calData.pending)||!Array.isArray(calData.records))calData={pending:[],records:[],applied:{}};calData.applied=calData.applied||{};
if(!calData.vehicleMigration){try{const p=config();if(["49.92","60.48"].includes(String(saved.model))||saved.model==null){const old=calLegacySignature(p),next=calSignature(p);for(const r of [...calData.pending,...calData.records])if(!r.vehicleId&&r.signature===old){r.vehicleId=p.vehicleId;r.signature=next}for(const mode of Object.keys(CAL_MODES)){const key=old+"|"+mode;if(Number.isFinite(calData.applied[key])){calData.applied[next+"|"+mode]=calData.applied[key];delete calData.applied[key]}}}calData.vehicleMigration=true;storagePut(CAL_KEY,calData)}catch{}}
function calSave(){return storagePut(CAL_KEY,calData)}
function calStatus(message,error=false){$("calStatus").textContent=message;$("calStatus").classList.toggle("error",error)}
function calMode(){return $("regenMode").value==="high"?"high":"standard"}
function calApplyMode(){const p=config(),key=calSignature(p)+"|"+calMode(),v=calData.applied[key];$("regen").value=Number.isFinite(v)?Math.round(v*100):Number($("regen").value);$("calModeLabel").textContent=vehicleName(p.vehicleId)+" · Modo "+CAL_MODES[calMode()]+" · "+$("regen").value+"% · "+(Number.isFinite(v)&&Math.round(v*100)===Number($("regen").value)?"ajuste aplicado desde calibración":"valor referencial/manual")}
function calCapture(silent=false){
 const r=routes[chosen];if(!r||r.elevationPending||busy||watch!==null){if(!silent)calStatus("Calcula una ruta antes de guardarla.",true);return false}
 if(r.result.unserved>1e-6){if(!silent)calStatus("La batería estimada no alcanza para este viaje.",true);return false}
 const snapshot=calSnapshot(r,r.p.regenMode==="high"?"high":"standard");
 const existing=calData.pending.find(x=>x.baseline===snapshot.baseline&&x.signature===snapshot.signature&&x.mode===snapshot.mode&&x.origin===snapshot.origin&&x.destination===snapshot.destination&&Math.abs(x.km-snapshot.km)<.05&&Math.abs(x.initial-snapshot.initial)<.01&&Date.now()-Date.parse(x.date)<600000);
 if(existing){if(!silent){calRender(existing.id);calStatus("Este viaje ya está guardado para ingresar el dato real.");$("calibration").scrollIntoView({behavior:"smooth",block:"start"})}return existing.id}
 if(calData.pending.length>=30){if(!silent)calStatus("Completa o elimina un viaje pendiente antes de guardar otro.",true);return false}
 calData.pending.unshift(snapshot);const ok=calSave();calRender(snapshot.id);
 calStatus(ok?"Viaje guardado. Completa los datos reales al llegar.":"No se pudo guardar localmente; no cierres la app.",!ok);
 if(!silent)$("calibration").scrollIntoView({behavior:"smooth",block:"start"});return snapshot.id
}
function calMarkRerouted(id){const s=calData.pending.find(x=>x.id===id);if(s){s.rerouted=true;calSave()}}
function calOpenTrip(id,message){calRender(id);if(message)calStatus(message);$("calibration").scrollIntoView({behavior:"smooth",block:"start"});}
function calComparison(s,actual,km,final){
 const delta=actual===null?null:actual-s.predicted;
 return {theory:s.predicted,actual,delta,pct:delta!==null&&Math.abs(s.predicted)>.05?100*delta/Math.abs(s.predicted):null,theoryAvg:s.predicted/(s.plannedKm||s.km)*100,realAvg:actual===null||!(km>0)?null:actual/km*100,theorySoc:s.arrival,realSoc:final,km,plannedKm:s.plannedKm||s.km}
}
function calPaintComparison(s,result){
 const box=$("calComparison");box.hidden=!s;if(!s)return;
 const c=calComparison(s,result?.actual??null,result?.km??null,result?.final??null),v=(x,n=2)=>Number.isFinite(x)?fmt(x,n):"—",signed=x=>Number.isFinite(x)?(x>0?"+":"")+fmt(x,2):"—";
 $("compareTheory").textContent=v(c.theory)+" kWh";$("compareReal").textContent=Number.isFinite(c.actual)?v(c.actual)+" kWh":"—";
 $("compareDelta").textContent=c.delta===null?"—":signed(c.delta)+" kWh"+(c.pct===null?"":" ("+(c.pct>0?"+":"")+fmt(c.pct,1)+"%)");
 $("compareAvgTheory").textContent=v(c.theoryAvg,1);$("compareAvgReal").textContent=v(c.realAvg,1);
 $("compareSocTheory").textContent=v(c.theorySoc,1)+"%";$("compareSocReal").textContent=c.realSoc===null?"—":v(c.realSoc,1)+"%";
 $("compareKmTheory").textContent=v(c.plannedKm,1);$("compareKmReal").textContent=v(c.km,1);
 $("compareNote").textContent=s.rerouted?"Ruta original frente al viaje real con desvío: solo referencia.":result&&(!result.comparable||result.sameRoute===false)?"Ruta, distancia o batería inicial distintas: comparación orientativa.":c.delta===null?"Ingresa los datos del tablero para ver la diferencia.":"Diferencia = real − teórico. El resultado depende de la ruta, tráfico y mediciones.";
}
function calReadForm(s){
 if(!$("calValue").value.trim()||!$("calKm").value.trim())throw Error("Completa el consumo y la distancia reales.");
 const initial=Number($("calInitial").value);if(!$("calInitial").value.trim()||!Number.isFinite(initial)||initial<0||initial>100)throw Error("Batería inicial entre 0 y 100%.");
 const result=calActual({...s,initial},$("calMethod").value,Number($("calValue").value),Number($("calKm").value),$("calFinal").value===""?null:Number($("calFinal").value));
 return {...result,realInitial:initial,sameRoute:$("calSame").checked&&!s.rerouted,comparable:result.comparable&&Math.abs(initial-s.initial)<=1&&!s.rerouted}
}
function calLiveComparison(){const s=calSelected();if(!s)return;try{calPaintComparison(s,calReadForm(s))}catch{calPaintComparison(s,null)}}
function calSelected(){return calData.pending.find(x=>x.id===$("calPending").value)}
function calShowSelected(){const s=calSelected();$("calForm").hidden=!s;$("calPendingDelete").disabled=!s;if(!s){$("calPreview").textContent="No hay viajes pendientes. Calcula una ruta o inicia navegación para guardar un viaje.";if(!calData.records.length)calPaintComparison(null);return}
 $("calPreview").textContent=s.origin+" → "+s.destination+" · "+fmt(s.km,1)+" km · "+fmt(s.predicted,2)+" kWh estimados · "+CAL_MODES[s.mode]+" · batería inicial "+fmt(s.initial,1)+"%";
 $("calInitial").value=s.initial.toFixed(1);$("calKm").value="";$("calKm").placeholder=s.km.toFixed(2)+" (estimado)";$("calValue").value="";$("calFinal").value="";$("calSame").checked=false;$("calSame").disabled=!!s.rerouted;calPaintComparison(s,null)
}
function calRender(selected){
 const old=selected||$("calPending").value;$("tripPendingCount").textContent=String(calData.pending.length);$("calEmpty").hidden=calData.pending.length>0;const out=$("calPending");out.replaceChildren();for(const s of calData.pending){const o=document.createElement("option");o.value=s.id;o.textContent=new Date(s.date).toLocaleDateString("es-CL")+" · "+(s.vehicleId?vehicleName(s.vehicleId):"Vehículo anterior sin identificar")+" · "+s.destination+" · "+fmt(s.km,1)+" km";out.append(o)}
 if(calData.pending.some(x=>x.id===old))out.value=old;calShowSelected();
 const rows=$("calHistory");rows.replaceChildren();
 for(const r of calData.records.slice(0,100)){const row=document.createElement("div");row.className="entry";const b=document.createElement("b"),detail=document.createElement("small"),del=document.createElement("button");b.textContent=r.destination+" · "+fmt(r.km,1)+" km · "+(r.vehicleId?vehicleName(r.vehicleId):"Vehículo anterior sin identificar");detail.textContent=CAL_MODES[r.mode]+" · simulado "+fmt(r.predicted,2)+" kWh · real "+fmt(r.actual,2)+" kWh · diferencia "+fmt(r.actual-r.predicted,2)+" kWh"+(!r.comparable||!r.sameRoute?" · solo referencia":"");del.className="ghost";del.textContent="Eliminar";del.onclick=()=>{if(!confirm("¿Eliminar este registro real?"))return;calData.records=calData.records.filter(x=>x.id!==r.id);calSave();calRender()};const view=document.createElement("button");view.type="button";view.className="ghost";view.textContent="Ver comparación";view.onclick=()=>{calPaintComparison(r,r);$("calComparison").scrollIntoView({behavior:"smooth",block:"center"})};row.append(b,detail,view,del);rows.append(row)}
 if(!calData.records.length)rows.textContent="Todavía no hay mediciones reales.";else if(!calSelected())calPaintComparison(calData.records[0],calData.records[0]);
 calRefreshFit()
}
function calRefreshFit(){
 let fit;try{const p=config();fit=calFit(calData.records,calMode(),calSignature(p),p.regen)}catch{fit={count:0,informative:0,recommendation:null}}
 $("calCount").textContent=fit.count+" / 6";$("calDownCount").textContent=fit.informative+" / 3";
 $("calRecommendation").textContent=fit.recommendation===null?(fit.count<6||fit.informative<3?"Aún faltan viajes comparables con suficiente sensibilidad a la regeneración.":"No hay evidencia suficiente para cambiar el valor actual."):"Eficiencia regenerativa efectiva sugerida: "+Math.round(fit.recommendation*100)+"% · error de validación "+fmt(fit.cvBefore,2)+" → "+fmt(fit.cvAfter,2)+" kWh";
 $("calApply").disabled=fit.recommendation===null;$("calApply").dataset.value=fit.recommendation??"";
 $("calReset").disabled=!Object.keys(calData.applied).some(k=>{try{return k.startsWith(calSignature(config())+"|")}catch{return false}})&&Number($("regen").value)===65
}
function calMethodUI(){const method=$("calMethod").value;$("calValueLabel").textContent=method==="soc"?"Batería final real (%)":method==="average"?"Consumo medio del auto (kWh/100 km)":"Energía neta real (kWh)";$("calFinalWrap").hidden=method==="soc";$("calValue").value="";calLiveComparison()}
$("calPending").onchange=calShowSelected;$("calMethod").onchange=calMethodUI;
$("calForm").onsubmit=e=>{e.preventDefault();const s=calSelected();if(!s)return;try{
 const result=calReadForm(s);
 if(calData.records.length>=100)throw Error("Elimina un registro antiguo para continuar.");
 const record={...s,...result,km:result.km,plannedKm:s.km,sameRoute:$("calSame").checked&&!s.rerouted};calData.records.unshift(record);calData.pending=calData.pending.filter(x=>x.id!==s.id);const ok=calSave();calRender();calPaintComparison(record,record);calStatus(ok?"Medición guardada. "+(result.comparable&&record.sameRoute?"":"Registro solo referencial: ruta, distancia o batería inicial no confirmadas."):"No fue posible guardar permanentemente.",!ok)
 }catch(e){calStatus(e.message,true)}};
$("calPendingDelete").onclick=()=>{const s=calSelected();if(s&&confirm("¿Eliminar este viaje pendiente?")){calData.pending=calData.pending.filter(x=>x.id!==s.id);calSave();calRender()}};
$("calCapture").onclick=()=>calCapture();$("tripQuick").onclick=()=>calOpenTrip(null,"Selecciona un viaje pendiente o revisa tus comparaciones.");for(const id of ["calInitial","calKm","calValue","calFinal"])$(id).addEventListener("input",calLiveComparison);$("calSame").addEventListener("change",calLiveComparison);
for(const id of ["openWaze","openGoogleMaps","openAppleMaps"])$(id).addEventListener("click",()=>calCapture(true));
$("calApply").onclick=()=>{if(busy||watch!==null)return;const p=config(),fit=calFit(calData.records,calMode(),calSignature(p),p.regen);if(fit.recommendation===null)return;calData.applied[calSignature(p)+"|"+calMode()]=fit.recommendation;$("regen").value=Math.round(fit.recommendation*100);saveConfig();calSave();calApplyMode();if(routes.length)recompute();calRefreshFit();calStatus("Ajuste aplicado al modo seleccionado. No es una eficiencia oficial del fabricante.")};
$("calReset").onclick=()=>{if(busy||watch!==null||!confirm("¿Restaurar 65% y eliminar ajustes aplicados a esta configuración? Se conservan los viajes."))return;const prefix=calSignature(config())+"|";for(const key of Object.keys(calData.applied))if(key.startsWith(prefix))delete calData.applied[key];$("regen").value=65;saveConfig();calSave();calApplyMode();if(routes.length)recompute();calRefreshFit();calStatus("Restaurado el valor referencial de 65%.")};
$("regenMode").onchange=()=>{if(busy||watch!==null)return;const p=config(),v=calData.applied[calSignature(p)+"|"+calMode()];$("regen").value=Number.isFinite(v)?Math.round(v*100):65;saveConfig();calApplyMode();if(routes.length)recompute();calRefreshFit()};
$("calModeLabel").textContent="Modo "+CAL_MODES[calMode()]+" · "+$("regen").value+"% estimado";calMethodUI();calRender();
$("saveSettings").addEventListener("click",()=>calRefreshFit());
