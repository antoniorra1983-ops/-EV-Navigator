"use strict";
const $=id=>document.getElementById(id), fmt=(n,d=1)=>Number(n).toLocaleString("es-CL",{minimumFractionDigits:d,maximumFractionDigits:d}), coord=p=>p[0].toFixed(5)+", "+p[1].toFixed(5);
let map=L.map("map").setView([-33.09,-71.55],12), selectedPoint="origin", points={}, markers={}, lines=[], routes=[], chosen=0, watch=null, liveMarker=null, busy=false, lastQuery=0, history=[];
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:"© OpenStreetMap contributors"}).addTo(map);
const fields=["model","capacity","mass","cda","crr","eff","regen","regenKW","price","soc","aux","factor","maxSpeed","wind"];
function storageGet(k,fallback){try{return JSON.parse(localStorage.getItem(k))??fallback}catch{return fallback}}
function storagePut(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
const saved=storageGet("ev-settings",{});for(const id of fields)if(saved[id]!=null)$(id).value=saved[id];
function config(){const p={};for(const id of fields.slice(1)){const e=$(id),v=Number(e.value);if(e.value===""||!Number.isFinite(v)||(e.min!==""&&v<Number(e.min))||(e.max!==""&&v>Number(e.max)))throw Error("Revisa el valor de "+e.parentNode.firstChild.textContent.trim());p[id]=v}p.eff/=100;p.regen/=100;return p}
function saveConfig(){config();return storagePut("ev-settings",Object.fromEntries(fields.map(id=>[id,$(id).value])))}
function status(s,error=false){$("status").textContent=s;$("status").classList.toggle("error",error)}
function selectPoint(k){selectedPoint=k;$("maphint").textContent="Toca el mapa para seleccionar "+(k==="origin"?"el origen.":"el destino.");$("map").scrollIntoView({block:"nearest",behavior:"smooth"})}
function clearRoutes(){stopNav();routes=[];lines.forEach(l=>map.removeLayer(l));lines=[];$("routes").hidden=true}
function setPoint(k,p,label){resetAddress(k);clearRoutes();points[k]=p;if(markers[k])map.removeLayer(markers[k]);markers[k]=L.circleMarker(p,{radius:9,color:"white",weight:3,fillColor:k==="origin"?"#087f65":"#d34e4e",fillOpacity:1}).addTo(map).bindTooltip(k==="origin"?"Origen":"Destino");$(k==="origin"?"originLabel":"destLabel").textContent=label||coord(p);if(points.origin&&points.dest){map.fitBounds(L.latLngBounds([points.origin,points.dest]),{padding:[35,35],maxZoom:16});status("Origen y destino seleccionados.");$("maphint").textContent="Puntos listos. Pulsa Calcular rutas."}else{selectedPoint=k==="origin"?"dest":"origin";$("maphint").textContent="Toca el mapa para seleccionar "+(selectedPoint==="dest"?"el destino.":"el origen.");status("Selecciona el punto restante.")}}
map.on("click",e=>{if(!busy&&watch===null)setPoint(selectedPoint,[e.latlng.lat,e.latlng.lng])});
$("originBtn").onclick=()=>selectPoint("origin");$("destBtn").onclick=()=>selectPoint("dest");
$("gpsBtn").onclick=()=>{if(busy)return;if(!navigator.geolocation){status("GPS no disponible.",true);return}status("Solicitando ubicación…");navigator.geolocation.getCurrentPosition(p=>{if(!busy){setPoint("origin",[p.coords.latitude,p.coords.longitude],"Ubicación GPS");map.setView(points.origin,15)}},e=>status("No se pudo obtener GPS: "+e.message,true),{enableHighAccuracy:true,timeout:15000,maximumAge:5000})};
$("settingsBtn").onclick=()=>{$("settings").hidden=!$("settings").hidden;if(!$("settings").hidden)$("settings").scrollIntoView({behavior:"smooth",block:"start"})};
$("model").onchange=()=>{if($("model").value!=="custom")$("capacity").value=$("model").value};
$("capacity").onchange=()=>{if($("capacity").value!==$("model").value)$("model").value="custom"};
$("saveSettings").onclick=()=>{try{let saved=saveConfig();$("settings").hidden=true;status(saved?"Ajustes guardados. Recalcula la ruta para aplicarlos.":"Ajustes aplicados, pero no fue posible guardarlos.");if(routes.length)recompute()}catch(e){status(e.message,true)}};
$("clear").onclick=()=>{if(busy||addressBusy)return;resetAddress("origin");resetAddress("dest");clearRoutes();Object.values(markers).forEach(m=>map.removeLayer(m));markers={};points={};$("originLabel").textContent=$("destLabel").textContent="Sin seleccionar";selectedPoint="origin";$("maphint").textContent="Toca el mapa para seleccionar el origen.";status("Busca las direcciones o selecciona dos puntos en el mapa.")};
async function json(url,options={}){const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),25000);try{const res=await fetch(url,{...options,signal:ctrl.signal});if(!res.ok)throw Error("Servicio externo: HTTP "+res.status);return await res.json()}finally{clearTimeout(timer)}}
let addressBusy=false,lastAddressRequest=0;
const addressCache=new Map();
let suggestionTimers={},suggestionTokens={origin:0,dest:0};
function resetAddress(k){$(k+"Address").value="";$(k+"Results").replaceChildren()}
function norm(q){return String(q||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()}
function expandAddress(q){return q.trim().replace(/\b(?:av|avda)\.?\s+/gi,"Avenida ").replace(/\b(?:psje|pje|psj)\.?\s+/gi,"Pasaje ").replace(/\bsta\.?\s+/gi,"Santa ").replace(/\bsto\.?\s+/gi,"Santo ").replace(/(?:#|n[°º])\s*(?=\d)/gi,"").replace(/\s+/g," ")}
function rankAddress(rows,street,city,number){
  const words=norm(street).split(" ").filter(w=>w&&!["avenida","calle","pasaje","de","del","la","el","los","las"].includes(w));
  const locality=norm(city);
  for(const r of rows){
    const text=norm(r.label),tokens=norm(r.road||r.label).split(" "),matches=words.filter(w=>tokens.includes(w)).length;
    const cityMatch=!locality||locality.split(" ").every(w=>text.split(" ").includes(w));
    r.exactNumber=!!number&&norm(r.number)===norm(number);
    r.score=(words.length?matches/words.length*50:0)+(cityMatch?30:0)+(r.exactNumber?80:0)+(r.road?5:0);
    r.approx=!!r.interpolated||!!number&&(!r.exactNumber||matches<words.length||!cityMatch);if(r.source==="TomTom")r.score+=12;
  }
  return rows.filter(r=>Number.isFinite(r.lat)&&Number.isFinite(r.lon)).sort((a,b)=>b.score-a.score).filter((r,i,a)=>!a.slice(0,i).some(x=>norm(x.label)===norm(r.label)&&Math.abs(x.lat-r.lat)<.001&&Math.abs(x.lon-r.lon)<.001)).slice(0,10)
}
async function nominatimSearch(params){
  const delay=Math.max(0,1250-(Date.now()-lastAddressRequest));if(delay)await new Promise(r=>setTimeout(r,delay));lastAddressRequest=Date.now();
  const data=await json("https://nominatim.openstreetmap.org/search?"+new URLSearchParams({...params,format:"jsonv2",countrycodes:"cl",limit:"8",addressdetails:"1","accept-language":"es"}),{referrerPolicy:"strict-origin-when-cross-origin"});
  if(!Array.isArray(data))throw Error("Respuesta inválida");
  return data.map(f=>({lat:Number(f.lat),lon:Number(f.lon),label:f.display_name,road:f.address?.road||f.address?.pedestrian||f.name,number:f.address?.house_number,source:"Nominatim"}))
}
async function photonSearch(q){
  const data=await json("https://photon.komoot.io/api/?"+new URLSearchParams({q,countrycode:"CL",limit:"10"}));
  if(!Array.isArray(data.features))throw Error("Respuesta inválida");
  return data.features.filter(f=>f.properties?.countrycode?.toUpperCase()==="CL"&&f.geometry?.type==="Point").map(f=>{
    const p=f.properties,road=p.street||p.name||"",label=[p.name,[p.street,p.housenumber].filter(Boolean).join(" "),p.district,p.city,p.county,p.state].filter(Boolean);
    if(!p.street&&p.housenumber)label[0]=[p.name,p.housenumber].filter(Boolean).join(" ");
    return {lat:Number(f.geometry.coordinates[1]),lon:Number(f.geometry.coordinates[0]),label:[...new Set(label)].join(", "),road,number:p.housenumber,source:"Photon"}
  })
}
async function search(k){
  if(busy||addressBusy)return;clearTimeout(suggestionTimers[k]);suggestionTokens[k]++;
  const input=$(k+"Address"),raw=input.value.trim(),city=$(k+"City").value.trim(),out=$(k+"Results");
  out.replaceChildren();
  const coordinate=raw.match(/^(-?\d{1,2}(?:\.\d+)?)[,\s]+(-?\d{1,3}(?:\.\d+)?)$/);
  if(coordinate){const lat=Number(coordinate[1]),lon=Number(coordinate[2]);if(Math.abs(lat)<=90&&Math.abs(lon)<=180){setPoint(k,[lat,lon],coord([lat,lon]));input.value=raw;map.setView([lat,lon],16);return}}
  if(raw.length<3){out.textContent="Escribe una calle o lugar (al menos 3 caracteres).";return}
  const parts=expandAddress(raw).split(",").map(x=>x.trim()).filter(Boolean);
  const streetFull=parts[0]||raw,locality=city||parts.slice(1).join(", "),m=streetFull.match(/\s+(\d+[a-z]?)$/i),number=m?m[1]:"",street=m?streetFull.slice(0,m.index):streetFull;
  const q=[streetFull,locality].filter(Boolean).join(", ");
  addressBusy=true;$("searchOrigin").disabled=$("searchDest").disabled=true;out.textContent="Buscando direcciones…";
  try{
    const cacheKey=(tomtomKey()?"TomTom:":"OSM:")+norm(q);let data=addressCache.get(cacheKey),partial=false;
    if(!data){
      const results=await Promise.allSettled(tomtomKey()?[tomtomSearch(q)]:[photonSearch(q),nominatimSearch(locality&&number?{street:number+" "+street,city:locality}:{q})]);
      if(results.every(x=>x.status==="rejected"))throw Error("Buscadores temporalmente indisponibles");
      partial=results.some(x=>x.status==="rejected");
      data=results.flatMap(x=>x.status==="fulfilled"?x.value:[]);
      if(number&&!data.some(r=>norm(r.number)===norm(number))){
        try{data.push(...await (tomtomKey()?tomtomSearch([street,locality].filter(Boolean).join(", ")):photonSearch([street,locality].filter(Boolean).join(", "))))}catch{partial=true}
      }
      if(addressCache.size>=50)addressCache.delete(addressCache.keys().next().value);
      if(!partial)addressCache.set(cacheKey,data);
    }
    const ranked=rankAddress(data.map(r=>({...r})),street,locality,number);
    out.replaceChildren();
    if(!ranked.length){out.textContent="No se encontraron coincidencias. Revisa la comuna, intenta sin número o marca la ubicación en el mapa.";return}
    const note=document.createElement("p");note.className="muted";note.textContent=number&&!ranked.some(r=>r.exactNumber&&!r.approx)?"No se encontró una coincidencia completa con la numeración. Resultados aproximados; verifica el punto en el mapa.":"Selecciona el resultado correcto y verifica su ubicación en el mapa.";out.append(note);
    for(const r of ranked){
      const b=document.createElement("button");b.type="button";b.className="routecard";const label=document.createElement("div"),sub=document.createElement("span");label.textContent=r.label;sub.textContent=(r.approx?"Ubicación aproximada · número o calle no confirmados":r.exactNumber?"Numeración coincidente · verificar ubicación":r.number?"Dirección con número":"Lugar o tramo de calle")+" · "+r.source;label.append(sub);b.append(label);
      b.onclick=()=>{if(busy)return;setPoint(k,[r.lat,r.lon],r.label+(r.approx?" (aproximada)":""));input.value=r.label;out.replaceChildren();map.setView([r.lat,r.lon],16);if(r.approx)status("Punto aproximado. Revisa y corrige en el mapa antes de calcular.")};out.append(b);
    }
    status(partial?"Resultados de los servicios disponibles.":"Selecciona una dirección de la lista.");
  }catch(e){out.textContent="No se pudo buscar. Intenta nuevamente o marca el punto en el mapa.";status("Búsqueda no disponible: "+e.message,true)}
  finally{addressBusy=false;$("searchOrigin").disabled=$("searchDest").disabled=busy}
}
$("originForm").onsubmit=e=>{e.preventDefault();search("origin")};
$("destForm").onsubmit=e=>{e.preventDefault();search("dest")};
for(const k of ["origin","dest"]){
  $(k+"Address").addEventListener("input",()=>{
    clearTimeout(suggestionTimers[k]);const token=++suggestionTokens[k],q=$(k+"Address").value.trim(),city=$(k+"City").value.trim(),out=$(k+"Results");out.replaceChildren();
    if(!tomtomKey()||!$("autoSuggest").checked||q.length<4||busy||addressBusy)return;
    suggestionTimers[k]=setTimeout(async()=>{try{if(token!==suggestionTokens[k]||busy||addressBusy)return;const rows=await tomtomSearch([q,city].filter(Boolean).join(", "),true);if(token!==suggestionTokens[k]||busy||addressBusy||$(k+"Address").value.trim()!==q)return;out.replaceChildren();for(const r of rows.slice(0,6)){const b=document.createElement("button");b.type="button";b.className="routecard";b.textContent=r.label+(r.interpolated?" · aproximada":"");b.onclick=()=>{if(busy)return;suggestionTokens[k]++;setPoint(k,[r.lat,r.lon],r.label+(r.interpolated?" (aproximada)":""));$(k+"Address").value=r.label;out.replaceChildren();map.setView([r.lat,r.lon],16)};out.append(b)}}catch{if(token===suggestionTokens[k])out.textContent="Sugerencias no disponibles; pulsa Buscar."}},750)
  })
}
const TOMTOM_STORAGE="ev-tomtom-key";
let verificationRun=0;
function loadTomtomKey(){
  let local="",session="";
  try{local=localStorage.getItem(TOMTOM_STORAGE)||""}catch{}
  try{session=sessionStorage.getItem(TOMTOM_STORAGE)||""}catch{}
  const key=(local||session).trim();
  if(key&&session){
    try{localStorage.setItem(TOMTOM_STORAGE,key);sessionStorage.removeItem(TOMTOM_STORAGE)}catch{}
  }
  return key
}
function persistTomtomKey(key){
  try{localStorage.setItem(TOMTOM_STORAGE,key)}catch{
    try{sessionStorage.setItem(TOMTOM_STORAGE,key)}catch{}
    return false
  }
  try{sessionStorage.removeItem(TOMTOM_STORAGE)}catch{}
  return true
}
function removeTomtomKey(){
  let ok=true;
  for(const name of ["localStorage","sessionStorage"]){try{window[name].removeItem(TOMTOM_STORAGE)}catch{ok=false}}
  return ok
}
function providerMessage(state,message){
  const el=$("providerStatus");
  el.dataset.state=state;el.textContent=message
}
function updateProvider(){
  const enabled=!!tomtomKey();
  $("avoidTolls").disabled=$("avoidHighways").disabled=$("autoSuggest").disabled=!enabled;
  $("verifyTomtom").disabled=$("deleteTomtom").disabled=!enabled;
  if(!enabled){$("avoidTolls").checked=$("avoidHighways").checked=$("autoSuggest").checked=false}
  providerMessage(enabled?"pending":"neutral",enabled?"TomTom · clave configurada, conexión pendiente de verificar":"Modo gratuito · sin tráfico en vivo ni límites confirmados")
}
function resetProviderResults(){
  addressCache.clear();for(const k of ["origin","dest"]){clearTimeout(suggestionTimers[k]);suggestionTokens[k]++;$(k+"Results").replaceChildren()}
  clearRoutes()
}
function verificationError(e){
  const msg=String(e?.message||"");
  if(/HTTP (401|403)\b/.test(msg))return "Clave inválida o sin permiso para el servicio.";
  if(/HTTP 429\b/.test(msg))return "Cuota o límite de consultas alcanzado. Revisa tu cuenta Freemium.";
  if(/HTTP 400\b/.test(msg))return "El proveedor rechazó la solicitud de prueba (HTTP 400).";
  return "No se pudo comprobar la conexión. Revisa internet e inténtalo nuevamente."
}
async function verifyTomtom(full=false){
  const key=tomtomKey(),run=++verificationRun;
  if(!key){updateProvider();return}
  const current=()=>run===verificationRun&&key===tomtomKey();
  $("verifyTomtom").disabled=true;providerMessage("pending","Verificando conexión con TomTom…");
  let searchOK=false;
  try{
    const data=await ttRequest("https://api.tomtom.com/search/2/search/Valpara%C3%ADso.json",{countrySet:"CL",language:"es-ES",limit:"1"});
    if(!current())return;
    if(!Array.isArray(data.results))throw Error("Respuesta de búsqueda inválida");
    searchOK=true;
    if(full){
      providerMessage("pending","Búsqueda conectada · verificando servicio de rutas…");
      const data=await ttRequest("https://api.tomtom.com/routing/1/calculateRoute/-33.039,-71.628:-33.045,-71.617/json",{traffic:"true",travelMode:"car",routeType:"fastest",sectionType:"traffic"});
      if(!current())return;
      if(!Array.isArray(data.routes)||!data.routes.length)throw Error("Respuesta de rutas inválida");
      providerMessage("ok","TomTom conectado · búsqueda y rutas verificadas");
    }else providerMessage("ok","TomTom conectado · búsqueda verificada");
  }catch(e){
    if(current())providerMessage(searchOK?"warning":"error",(searchOK?"Búsqueda conectada, rutas no verificadas. ":"")+verificationError(e))
  }finally{if(current())$("verifyTomtom").disabled=false}
}
activeTomtomKey=loadTomtomKey();
$("tomtomKey").value=activeTomtomKey;
if(activeTomtomKey){let persisted=false;try{persisted=localStorage.getItem(TOMTOM_STORAGE)===activeTomtomKey}catch{}$("keyStorageStatus").textContent=persisted?"Clave recuperada de este dispositivo.":"Clave recuperada de la sesión; no se pudo confirmar el guardado permanente."}
updateProvider();
$("saveTomtom").onclick=()=>{
  if(busy||addressBusy)return;
  const key=$("tomtomKey").value.trim();
  if(!key){status("Ingresa una clave o utiliza Eliminar clave para volver al modo gratuito.",true);return}
  verificationRun++;activeTomtomKey=key;const saved=persistTomtomKey(key);resetProviderResults();updateProvider();
  $("keyStorageStatus").textContent=saved?"Guardada en este dispositivo. No tendrás que pegarla nuevamente.":"El navegador no permitió guardarla de forma permanente. Solo se mantiene en esta sesión o mientras la app esté abierta.";
  status(saved?"Clave guardada en este dispositivo.":"No fue posible guardar permanentemente la clave.",!saved);
  verifyTomtom(true)
};
$("verifyTomtom").onclick=()=>{if(!busy&&!addressBusy)verifyTomtom(true)};
$("deleteTomtom").onclick=()=>{
  if(busy||addressBusy)return;
  verificationRun++;activeTomtomKey="";$("tomtomKey").value="";
  const ok=removeTomtomKey();resetProviderResults();updateProvider();
  $("keyStorageStatus").textContent=ok?"Clave eliminada de este dispositivo.":"Clave desactivada, pero no se pudo confirmar su eliminación del almacenamiento. Borra los datos de este sitio.";
  status(ok?"Modo gratuito activado.":"No se pudo confirmar el borrado local.",!ok)
};



function hav(a,b){const r=Math.PI/180,dl=(b[0]-a[0])*r,dp=(b[1]-a[1])*r,h=Math.sin(dp/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dl/2)**2;return 6371000*2*Math.asin(Math.min(1,Math.sqrt(h)))}
function sampleRoute(route){
  const raw=[{s:0,t:0,c:route.geometry.coordinates[0]}];let s=0,t=0;
  for(const leg of route.legs)for(const step of leg.steps){
    const c=step.geometry.coordinates,ds=c.slice(1).map((x,i)=>hav(c[i],x)),length=ds.reduce((a,b)=>a+b,0);
    if(length<.01)continue;
    for(let i=1;i<c.length;i++){const d=ds[i-1];if(d<=.001)continue;s+=d;t+=Math.max(.01,step.duration*d/length);raw.push({s,t,c:c[i]})}
  }
  if(s<10||raw.length<2)throw Error("Ruta demasiado corta o sin geometría detallada.");
  const scale=route.distance/s;for(const x of raw)x.s*=scale;s=route.distance;
  const n=Math.min(400,Math.max(2,Math.ceil(s/180))),out=[];let j=1;
  for(let i=0;i<=n;i++){const target=s*i/n;while(j<raw.length-1&&raw[j].s<target)j++;const a=raw[j-1],b=raw[j],f=Math.max(0,Math.min(1,(target-a.s)/(b.s-a.s)));out.push({s:target,t:a.t+f*(b.t-a.t),c:a.c.map((v,k)=>v+f*(b.c[k]-v)),z:0})}
  return out
}
async function elevations(samples){let all=[];for(let i=0;i<samples.length;i+=100){const batch=samples.slice(i,i+100),lat=batch.map(x=>x.c[1].toFixed(5)).join(","),lon=batch.map(x=>x.c[0].toFixed(5)).join(",");const data=await json("https://api.open-meteo.com/v1/elevation?latitude="+lat+"&longitude="+lon);if(!Array.isArray(data.elevation)||data.elevation.length!==batch.length||data.elevation.some(z=>!Number.isFinite(z)))throw Error("Elevación incompleta");all.push(...data.elevation)}for(let i=0;i<samples.length;i++)samples[i].z=i===0||i===samples.length-1?all[i]:(all[i-1]+2*all[i]+all[i+1])/4}
function toggleBusy(v){busy=v;for(const id of ["calculate","clear","gpsBtn","originBtn","destBtn","searchOrigin","searchDest","saveSettings"])$(id).disabled=v;$("calculate").textContent=v?"Calculando…":"Calcular rutas"}
$("calculate").onclick=async()=>{if(busy||addressBusy)return;if(!points.origin||!points.dest){status("Selecciona origen y destino.",true);return}let p;try{p=config();saveConfig()}catch(e){status(e.message,true);return}clearRoutes();toggleBusy(true);try{
  const delay=Math.max(0,1100-(Date.now()-lastQuery));if(delay)await new Promise(r=>setTimeout(r,delay));lastQuery=Date.now();
  status("Consultando rutas de carretera…");const path=[points.origin,points.dest].map(x=>x[1]+","+x[0]).join(";");
  let available;if(tomtomKey()){available=await getTomtomRoutes(points.origin,points.dest)}else{const data=await json("https://router.project-osrm.org/route/v1/driving/"+path+"?alternatives=true&steps=true&overview=full&geometries=geojson");if(data.code!=="Ok"||!data.routes?.length)throw Error("No se encontró ruta vehicular.");available=data.routes}
  const next=[];for(const [i,r] of available.slice(0,3).entries()){status("Consultando altitud de la ruta "+(i+1)+"…");const samples=r.samples||sampleRoute(r);let elevation=true;try{await sampledElevation(samples)}catch{elevation=false;samples.forEach(x=>x.z=0)}next.push({route:r,samples,elevation,result:simulate(samples,p),p})}routes=next;
  chosen=bestIndex();render();status(routes.length+" ruta(s) calculada(s). "+(routes.every(x=>x.elevation)?"Elevación incluida.":"Hay rutas sin elevación: escenario plano."));$("maphint").textContent="Verde: ruta seleccionada · gris: alternativas.";
}catch(e){status("No se pudo calcular: "+e.message+". Intenta nuevamente o cambia los puntos.",true)}finally{toggleBusy(false)}};
function bestIndex(){const available=routes.map((r,i)=>({r,i})).filter(x=>x.r.result.unserved<1e-6);const candidates=available.length?available:routes.map((r,i)=>({r,i}));return candidates.reduce((a,b)=>b.r.result.draw+b.r.result.unserved<a.r.result.draw+a.r.result.unserved?b:a).i}
function recompute(){if(busy||!routes.length)return;try{const p=config();stopNav();routes.forEach(r=>{r.p=p;r.result=simulate(r.samples,p)});chosen=bestIndex();render();status("Estimaciones recalculadas con los ajustes actuales.")}catch(e){status(e.message,true)}}
for(const id of ["soc","aux","factor","maxSpeed","wind"])$(id).addEventListener("change",()=>{if(!busy){try{saveConfig();recompute()}catch(e){status(e.message,true)}}});
function minutes(sec){return Math.round(sec/60)+" min"}
function metric(name,value){const el=document.createElement("div");el.className="metric";const l=document.createElement("small"),v=document.createElement("strong");l.textContent=name;v.textContent=value;el.append(l,v);return el}
function metrics(id,data){$(id).replaceChildren(...data.map(([k,v])=>metric(k,v)))}
function plot(id,trace,key,unit){const w=700,h=155,pad=36,ys=trace.map(x=>x[key]),lo=key==="soc"?0:Math.min(...ys),hi=key==="soc"?100:Math.max(lo+1,...ys),max=trace.at(-1).km||1;const xy=x=>[pad+x.km/max*(w-pad-10),h-25-(x[key]-lo)/(hi-lo)*(h-40)];const line=trace.map(x=>xy(x).map(v=>v.toFixed(1)).join(",")).join(" ");$(id).innerHTML='<svg class="chart" viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+unit+' por distancia"><path d="M36 12 V130 H690" stroke="#b5c9c9" fill="none"/><polyline points="'+line+'" stroke="#087f65" stroke-width="2.5" fill="none"/><text x="3" y="18">'+fmt(hi,0)+'</text><text x="3" y="130">'+fmt(lo,0)+'</text><text x="36" y="146">0 km</text><text x="610" y="146">'+fmt(max)+' km</text><text x="43" y="18">'+unit+'</text></svg>'}
function render(){
  $("routes").hidden=false;const out=$("routeList");out.replaceChildren();lines.forEach(l=>map.removeLayer(l));lines=[];
  const best=bestIndex(),fastest=routes.reduce((a,r,i)=>r.result.elapsed<routes[a].result.elapsed?i:a,0);
  routes.forEach((r,i)=>{const b=document.createElement("button");b.className="routecard"+(chosen===i?" selected":"");const l=document.createElement("div"),sub=document.createElement("span"),v=document.createElement("strong");l.textContent="Ruta "+(i+1)+(i===best&&r.result.unserved<1e-6?" · Menor consumo":"")+(i===fastest?" · Más rápida":"");sub.textContent=fmt(r.route.distance/1000)+" km · "+minutes(r.result.elapsed)+(r.elevation?"":" · sin altitud")+(r.result.unserved>1e-6?" · batería insuficiente":"");l.append(sub);v.textContent=fmt(r.result.draw+r.result.unserved,2)+" kWh"+(r.result.unserved>1e-6?" requeridos":"");b.append(l,v);b.onclick=()=>{if(watch!==null)stopNav();chosen=i;render()};out.append(b);const line=L.geoJSON(r.route.geometry,{style:{color:chosen===i?"#087f65":"#8ca2a9",weight:chosen===i?7:4,opacity:chosen===i?.95:.65}}).addTo(map);line.on("click",e=>{L.DomEvent.stopPropagation(e);if(!busy){stopNav();chosen=i;render()}});lines.push(line)});
  lines[chosen].bringToFront();map.fitBounds(lines[chosen].getBounds(),{padding:[25,25]});
  const r=routes[chosen],x=r.result,km=r.route.distance/1000;
  metrics("metrics",[["Consumo neto",fmt(x.draw,2)+" kWh"],["Consumo medio",fmt(x.draw/km*100,1)+" kWh/100 km"],["Batería al llegar",fmt(x.soc,1)+" %"],["Tiempo simulado",minutes(x.elapsed)],["Distancia",fmt(km)+" km"],["Regeneración",fmt(x.regen,2)+" kWh"],["Desnivel positivo",r.elevation?fmt(x.up,0)+" m":"N/D"],["Costo equivalente",x.draw>=0?"$"+fmt(x.draw*r.p.price,0):"No aplica"],["Auxiliares",fmt(x.aux,2)+" kWh"]]);
  const warnings=[];if(r.route.provider!=="TomTom")warnings.push("Modo gratuito: no hay límites por tramo ni tráfico en vivo confirmados.");if(!r.elevation)warnings.push("Sin datos de altitud: cálculo en terreno plano.");if(routes.some(z=>!z.elevation)&&routes.length>1)warnings.push("La comparación energética puede no ser válida si falta altitud.");if(x.unserved>1e-6)warnings.push("La carga inicial no alcanza: faltan al menos "+fmt(x.unserved,2)+" kWh. El consumo mostrado está limitado por la batería.");const warning=$("warning");warning.textContent=warnings.join(" ");warning.className=warnings.length?"notice":"";
  if(r.elevation)plot("elevationChart",x.trace,"alt","m");else $("elevationChart").textContent="Elevación no disponible.";plot("batteryChart",x.trace,"soc","%");
  renderTraffic(r);const steps=$("steps");steps.replaceChildren();for(const leg of r.route.legs)for(const step of leg.steps){const li=document.createElement("li");li.textContent=instruction(step)+" · "+fmt(step.distance/1000,2)+" km";steps.append(li)}
}
function renderTraffic(r){
  const info=$("trafficInfo");info.replaceChildren();const route=r.route,enabled=route.provider==="TomTom";
  $("refreshTraffic").disabled=!enabled;
  const title=document.createElement("p");title.textContent=enabled?"TomTom · consulta "+new Date(route.queriedAt).toLocaleString("es-CL")+" · límites disponibles en "+fmt(route.knownDistance/route.distance*100,0)+"% del recorrido.":"Sin datos de tráfico o límites legales confirmados.";info.append(title);
  if(enabled){const delay=document.createElement("p");delay.textContent="Diferencia frente al tiempo base: "+minutes(Math.max(0,route.duration-route.baseDuration))+" · estimación del proveedor.";info.append(delay);const ul=document.createElement("ul");for(const issue of route.issues){const li=document.createElement("li");li.textContent=issue.severity+" · "+issue.text;ul.append(li)}if(route.issues.length)info.append(ul);else{const p=document.createElement("p");p.textContent="No se reportan incidencias en la respuesta. No garantiza vía despejada.";info.append(p)}
    for(const seg of route.segments){if(!seg.incident&&!seg.congestion)continue;const line=L.polyline(seg.coords.map(c=>[c[1],c[0]]),{color:seg.incident?"#b42318":"#e39816",weight:8,opacity:.85,interactive:false}).addTo(map);lines.push(line)}
  }
}
$("refreshTraffic").onclick=()=>{if(!busy&&watch===null)$("calculate").click();else status("Detén la navegación y actualiza la ruta cuando estés estacionado.",true)};
function instruction(s){if(s.instruction)return s.instruction;const m=s.maneuver||{},turn={"left":"a la izquierda","right":"a la derecha","slight left":"levemente a la izquierda","slight right":"levemente a la derecha","sharp left":"cerrado a la izquierda","sharp right":"cerrado a la derecha","straight":"recto","uturn":"en U"};const type={"depart":"Inicia el recorrido","arrive":"Llegada al destino","turn":"Gira","continue":"Continúa","merge":"Incorpórate","fork":"Toma la bifurcación","roundabout":"En la rotonda, toma la salida "+(m.exit||""),"rotary":"En la rotonda, toma la salida "+(m.exit||""),"exit roundabout":"Sal de la rotonda","on ramp":"Toma el acceso","off ramp":"Toma la salida","end of road":"Al final de la vía, gira"};return (type[m.type]||"Continúa")+" "+(m.type==="arrive"||m.type==="depart"?"":turn[m.modifier]||"")+(s.name?" · "+s.name:"")}
let lastNavPosition=null;
function stopNav(){if("speechSynthesis" in window)speechSynthesis.cancel();if(watch!==null){navigator.geolocation.clearWatch(watch);watch=null}if(liveMarker){map.removeLayer(liveMarker);liveMarker=null}$("navigation").hidden=true;$("navStart").disabled=false}
$("navStop").onclick=stopNav;
$("reroute").onclick=()=>{if(busy||!lastNavPosition)return;const pos=lastNavPosition;stopNav();setPoint("origin",pos,"Última posición GPS");status("Actualiza el porcentaje real de batería y pulsa Calcular rutas.")};
$("navStart").onclick=()=>{if(!routes.length||!navigator.geolocation)return;lastNavPosition=null;const r=routes[chosen];let prevFix=null,lastSpoken="",lastPosition=null;const maneuvers=[];let cumulative=0;for(const leg of r.route.legs)for(const step of leg.steps){maneuvers.push({s:step.offset??cumulative,step});cumulative+=step.distance}$("navigation").hidden=false;$("navStart").disabled=true;$("navStatus").textContent="Esperando señal GPS…";$("navigation").scrollIntoView({block:"nearest",behavior:"smooth"});watch=navigator.geolocation.watchPosition(pos=>{if(watch===null)return;const c=pos.coords,p=[c.latitude,c.longitude],lonlat=[c.longitude,c.latitude];if(c.accuracy<=100){lastPosition=p;lastNavPosition=p}if(!liveMarker)liveMarker=L.circleMarker(p,{radius:10,color:"white",weight:3,fillColor:"#257ae5",fillOpacity:1}).addTo(map);else liveMarker.setLatLng(p);
  let best={dist:Infinity,s:0,i:0};for(let i=1;i<r.samples.length;i++){const a=r.samples[i-1],b=r.samples[i],cos=Math.cos(c.latitude*Math.PI/180),dx=(b.c[0]-a.c[0])*cos,dy=b.c[1]-a.c[1],px=(lonlat[0]-a.c[0])*cos,py=lonlat[1]-a.c[1],f=Math.max(0,Math.min(1,(px*dx+py*dy)/(dx*dx+dy*dy||1))),near=[a.c[0]+f*(b.c[0]-a.c[0]),a.c[1]+f*(b.c[1]-a.c[1])],dist=hav(lonlat,near);if(dist<best.dist)best={dist,s:a.s+f*(b.s-a.s),i,f}}
  const speed=Number.isFinite(c.speed)&&c.speed>=0?fmt(c.speed*3.6,0)+" km/h":"N/D";
  const reliable=best.dist<Math.max(100,c.accuracy*2)&&c.accuracy<=100;let remaining="N/D",soc="N/D";if(reliable){remaining=fmt(Math.max(0,r.route.distance-best.s)/1000)+" km";const a=r.result.trace[best.i-1],b=r.result.trace[best.i];if(a&&b)soc=fmt(a.soc+best.f*(b.soc-a.soc),1)+" %"}
  let power="N/D",next="N/D";if(reliable){const a=r.samples[best.i-1],b=r.samples[best.i],v=c.speed,p=r.p;if(a&&b&&Number.isFinite(v)&&v>=0&&r.elevation){const dt=prevFix?(pos.timestamp-prevFix.time)/1000:0,acc=dt>0.5&&dt<10?Math.max(-3,Math.min(3,(v-prevFix.speed)/dt)):0,grade=Math.atan2(b.z-a.z,b.s-a.s),rel=v+p.wind/3.6,force=p.mass*(acc+9.81*(Math.sin(grade)+p.crr*Math.cos(grade)))+0.5*1.225*p.cda*rel*Math.abs(rel),mech=force*v/1000;power=fmt((mech>=0?mech/p.eff:-Math.min(-mech*p.regen,p.regenKW))+p.aux,1)+" kW";prevFix={time:pos.timestamp,speed:v}}else prevFix=null;const upcoming=maneuvers.find(m=>m.s>best.s+15)||maneuvers.at(-1);if(upcoming)next=instruction(upcoming.step)+" · "+fmt(Math.max(0,upcoming.s-best.s),0)+" m"}else prevFix=null;const limit=reliable?r.samples[best.i]?.limit:null;const speeding=Number.isFinite(limit)&&Number.isFinite(c.speed)&&c.speed*3.6>limit+3;const speedValue=Number.isFinite(limit)?fmt(limit,0)+" km/h":"N/D";$("speedWarning").textContent=speeding?"Velocidad superior al límite informado. Respeta señalización vial.":"";$("speedWarning").hidden=!speeding;if(reliable&&$("voiceNav").checked&&next!=="N/D"&&"speechSynthesis" in window){const msg=next.split(" · ").slice(0,-1).join(" · ");const distance=Number(next.match(/([\d.,]+) m$/)?.[1]?.replace(/\./g,"").replace(",","."));if(msg!==lastSpoken&&distance<400){lastSpoken=msg;const u=new SpeechSynthesisUtterance(next);u.lang="es-CL";speechSynthesis.speak(u)}}metrics("live",[["Velocidad GPS",speed],["Límite informado",speedValue],["Distancia restante",remaining],["Batería proyectada",soc],["Potencia estimada",power],["Precisión GPS",fmt(c.accuracy,0)+" m"]]);$("navStatus").textContent=reliable?"Próxima indicación: "+next+". SOC proyectado, no medido. Potencia aproximada según GPS y terreno.":"GPS impreciso o fuera de ruta; detén el seguimiento y recalcula cuando estés estacionado.";map.panTo(p,{animate:true});
},e=>{$("navStatus").textContent="Error GPS: "+e.message;}, {enableHighAccuracy:true,maximumAge:1000,timeout:15000})};
history=storageGet("ev-history",[]);if(!Array.isArray(history))history=[];
function showHistory(){const el=$("history");el.replaceChildren();if(!history.length){el.textContent="Todavía no hay viajes guardados.";return}history.forEach((h,i)=>{const row=document.createElement("div");row.className="entry";const title=document.createElement("b"),sub=document.createElement("small"),del=document.createElement("button");title.textContent=h.date+" · "+fmt(h.km)+" km · "+fmt(h.kwh,2)+" kWh";sub.textContent="Batería inicial "+fmt(h.soc,0)+" % · llegada proyectada "+fmt(h.arrival,1)+" %";del.textContent="Eliminar";del.className="ghost";del.onclick=()=>{history.splice(i,1);storagePut("ev-history",history);showHistory()};row.append(title,sub,del);el.append(row)})}
$("saveTrip").onclick=()=>{const r=routes[chosen];if(!r)return;history.unshift({date:new Date().toLocaleString("es-CL"),km:r.route.distance/1000,kwh:r.result.draw,soc:r.p.soc,arrival:r.result.soc});history=history.slice(0,100);const ok=storagePut("ev-history",history);showHistory();status(ok?"Estimación guardada en este dispositivo.":"No se pudo persistir el historial.")};
$("deleteHistory").onclick=()=>{if(confirm("¿Eliminar todo el historial local?")){history=[];storagePut("ev-history",history);showHistory()}};
showHistory();if(tomtomKey())verifyTomtom();if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
