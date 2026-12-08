"use strict";
function projectRoute(samples,position,lastS=null,accuracy=20){
 let near=null,global=null;const cos=Math.cos(position[1]*Math.PI/180);
 for(let i=1;i<samples.length;i++){const a=samples[i-1],b=samples[i],dx=(b.c[0]-a.c[0])*cos,dy=b.c[1]-a.c[1],px=(position[0]-a.c[0])*cos,py=position[1]-a.c[1],f=Math.max(0,Math.min(1,(px*dx+py*dy)/(dx*dx+dy*dy||1))),s=a.s+f*(b.s-a.s),dist=hav(position,[a.c[0]+f*(b.c[0]-a.c[0]),a.c[1]+f*(b.c[1]-a.c[1])]),candidate={i,f,s,dist};
 if(!global||dist<global.dist)global=candidate;
 if(lastS!==null&&s>=lastS-150&&s<=lastS+1500&&(!near||dist<near.dist))near=candidate;
 }
 return near&&near.dist<=Math.max(45,accuracy*1.5)?near:global
}
function nextManeuver(maneuvers,s){return maneuvers.find(m=>m.s>s+12)||maneuvers.at(-1)||null}
function arrowFor(step){const s=((step?.maneuver?.modifier||"")+" "+(step?.maneuver?.type||"")+" "+(step?.instruction||"")).toLowerCase();if(/arrive|destination|destino|llegada/.test(s))return "⚑";if(/uturn|u.turn|en u/.test(s))return "↶";if(/roundabout|rotary|rotonda/.test(s))return "↻";if(/left|izquierda/.test(s))return "↰";if(/right|derecha/.test(s))return "↱";return "↑"}
function driveDistance(m){return m>=1000?(m/1000).toFixed(1).replace(".",",")+" km":Math.max(0,Math.round(m/10)*10)+" m"}
function shouldReroute(state,now){return state.offCount>=3&&now-state.offSince>=5000&&now-state.lastRequest>=30000&&state.requests.filter(t=>now-t<3600000).length<8}
function driveRemaining(r,best){const a=r.result.trace[best.i-1],b=r.result.trace[best.i];if(!a||!b)return null;const f=best.f,lerp=(x,y)=>x+(y-x)*f;const soc=lerp(a.soc,b.soc),kwh=lerp(a.kwh,b.kwh),t=lerp(a.elapsed??0,b.elapsed??0);return {soc,kwh:Math.max(0,r.result.draw-kwh+r.result.unserved),sec:Math.max(0,r.result.elapsed-t),km:Math.max(0,r.route.distance-best.s)/1000}}
let drive=null,wakeLock=null,lastNavPosition=null,driveGeneration=0;
function setText(id,value){$(id).textContent=value}
function speakDrive(message){if(!$("voiceNav").checked||!("speechSynthesis" in window))return;try{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(message);u.lang="es-CL";speechSynthesis.speak(u)}catch{}}
async function requestScreen(){if(!drive||document.visibilityState!=="visible"||!navigator.wakeLock||wakeLock)return;const generation=driveGeneration;try{const lock=await navigator.wakeLock.request("screen");if(!drive||generation!==driveGeneration){await lock.release();return}wakeLock=lock;lock.addEventListener("release",()=>{if(wakeLock===lock)wakeLock=null})}catch{}}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&drive)requestScreen()});
function stopNav(){
 driveGeneration++;drive=null;if("speechSynthesis" in window)speechSynthesis.cancel();if(wakeLock){wakeLock.release().catch(()=>{});wakeLock=null}
 if(watch!==null){navigator.geolocation.clearWatch(watch);watch=null}
 if(liveMarker){map.removeLayer(liveMarker);liveMarker=null}
 $("navigation").hidden=true;$("reroute").disabled=false;document.body.classList.remove("driving");$("navStart").disabled=false;map.invalidateSize();
 if(routes.length&&lines[chosen]?.getBounds)map.fitBounds(lines[chosen].getBounds(),{padding:[25,25]});
}
function routeManeuvers(r){let cumulative=0;const all=[];for(const leg of r.route.legs)for(const step of leg.steps){all.push({s:step.offset??cumulative,step});cumulative+=step.distance||0}return all.sort((a,b)=>a.s-b.s)}
function driveCenter(p,zoom){if(!drive||!drive.follow)return;const z=zoom??Math.max(16,map.getZoom()),size=map.getSize(),center=map.unproject(map.project(p,z).subtract([0,Math.min(90,size.y*.10)]),z);map.setView(center,z,{animate:false})}
function showDrivePlan(r){
 setText("navArrival",r.elevationPending?"Calculando…":r.result.unserved>0?"No alcanza":fmt(r.result.soc,0)+"%");
 setText("navEnergy",r.elevationPending?"—":fmt(Math.max(0,r.result.draw+r.result.unserved),1)+" kWh");
 setText("navKm",fmt(r.route.distance/1000,1)+" km");setText("navTime",minutes(r.result.elapsed));setText("navEta",new Date(Date.now()+r.result.elapsed*1000).toLocaleTimeString("es-CL",{hour:"2-digit",minute:"2-digit"}));
 const delay=Math.max(0,r.route.duration-(r.route.baseDuration??r.route.duration));
 setText("navTraffic",r.route.provider==="TomTom"?"TomTom · demora informada "+minutes(delay)+" · "+(r.route.issues?.length||0)+" avisos en ruta":"Sin tráfico en vivo ni límites confirmados");
}
function startDrive(){
 if(!routes.length||busy||watch!==null)return;if(!navigator.geolocation){status("GPS no disponible.",true);return}
 const r=routes[chosen];if(r.elevationPending){status("Espera la actualización de energía antes de iniciar otro viaje.",true);return}if(r.result.unserved>1e-6){status("La carga indicada no alcanza para esta ruta. Revisa el SOC antes de navegar.",true);return}
 const tripId=calCapture(true);lastNavPosition=null;driveGeneration++;
 drive={r,tripId,rerouted:false,maneuvers:routeManeuvers(r),follow:true,lastS:null,lastFix:null,lastSoc:r.p.soc,offCount:0,offSince:0,lastRequest:0,requests:[],rerouting:false,lastSpoken:"",arrived:false,manual:false,energyWarning:false};
 $("navigation").querySelector(".drive-details").open=false;$("navigation").hidden=false;document.body.classList.add("driving");$("navStart").disabled=true;$("autoReroute").disabled=!tomtomKey();$("autoReroute").checked=!!tomtomKey();
 setText("navInstruction","Esperando una ubicación precisa");setText("navDistance","GPS");setText("navArrow","↑");setText("navStatus","Buscando señal GPS");setText("navSpeed","—");setText("navLimit","—");setText("navPower","—");$("speedWarning").hidden=true;
 drawDriveRoute(r);showDrivePlan(r);map.invalidateSize();requestAnimationFrame(()=>{map.invalidateSize();if(drive&&lines[chosen]?.getBounds)map.fitBounds(lines[chosen].getBounds(),{padding:[35,35]})});
 requestScreen();speakDrive("Navegación iniciada");
 watch=navigator.geolocation.watchPosition(updateDrive,e=>{if(drive)setText("navStatus","GPS: "+e.message)},{enableHighAccuracy:true,maximumAge:1000,timeout:15000});
}
async function rerouteDrive(pos,automatic){
 const d=drive;if(!d||d.rerouting||busy||!points.dest)return;
 if(automatic&&(!tomtomKey()||!$("autoReroute").checked))return;
 const now=Date.now();if(automatic&&!shouldReroute(d,now))return;if(d.requests.filter(t=>now-t<3600000).length>=8){setText("navStatus","Límite de recálculos por hora alcanzado. Revisa la ruta al estacionar.");return}
 d.rerouting=true;d.lastRequest=now;d.requests=d.requests.filter(t=>now-t<3600000);d.requests.push(now);setText("navStatus","Buscando nueva ruta…");$("reroute").disabled=true;setText("navInstruction","Sigue la señalización vial");setText("navDistance","Desvío");setText("navArrow","↑");setText("navLimit","—");setText("navArrival","—");setText("navEnergy","—");setText("navEta","—");setText("navKm","—");setText("navTime","—");
 try{
  let available;if(tomtomKey())available=await getTomtomRoutes(pos,points.dest,{single:true});else{const path=[pos,points.dest].map(x=>x[1]+","+x[0]).join(";");const data=await json("https://router.project-osrm.org/route/v1/driving/"+path+"?alternatives=false&steps=true&overview=full&geometries=geojson",{timeout:12000});available=data.routes||[]}
  if(drive!==d)return;if(!available.length)throw Error("No hay ruta disponible");
  const raw=available[0],samples=(raw.samples||sampleRoute(raw)).map(s=>({...s,z:0})),p={...d.r.p,soc:Math.max(0,Math.min(100,d.lastSoc))};
  const newRoute={route:raw,samples,elevation:false,elevationPending:true,result:simulate(samples,p),p};
  routes=[newRoute];chosen=0;d.r=newRoute;d.maneuvers=routeManeuvers(newRoute);d.lastS=null;d.lastFix=null;d.offCount=0;d.offSince=0;d.lastSpoken="";d.arrived=false;d.rerouted=true;d.energyWarning=false;
  if(d.tripId)calMarkRerouted(d.tripId);
  points.origin=pos;markers.origin?.setLatLng(pos);$("originLabel").textContent="Posición GPS de recálculo";
  drawDriveRoute(newRoute);showDrivePlan(newRoute);if(d.follow)driveCenter(lastNavPosition||pos);
  setText("navStatus","Ruta actualizada · calculando energía");speakDrive("Ruta actualizada");
  updateRouteElevation(d,newRoute);

 }catch(e){if(drive===d){setText("navStatus","No se pudo recalcular. Mantén la conducción segura y revisa al detenerte.");setText("navInstruction","Ruta sin actualizar");setText("navDistance","Desvío");speakDrive("No se pudo actualizar la ruta")}}
 finally{if(drive===d){d.rerouting=false;$("reroute").disabled=false}}
}
async function updateRouteElevation(d,r){
 const samples=r.samples.map(s=>({...s}));let elevation=true;
 try{await sampledElevation(samples)}catch{elevation=false;samples.forEach(s=>s.z=0)}
 if(!routes.includes(r)||d.r!==r)return;
 r.samples=samples;r.elevation=elevation;r.elevationPending=false;r.result=simulate(samples,r.p);
 if(drive!==d){if(!drive&&!busy&&routes[chosen]===r)render();return}
 d.energyWarning=r.result.unserved>1e-6;
 if(d.energyWarning)speakDrive("Atención. La batería estimada no alcanza para la nueva ruta.");
 setText("navStatus",d.energyWarning?"Batería estimada insuficiente.":elevation?"Energía actualizada":"Sin altitud · energía estimada en plano");
 if(d.lastS===null)showDrivePlan(r);else if(d.latestFix)updateDrive(d.latestFix);
}
function updateDrive(pos){
 const d=drive;if(!d)return;d.latestFix=pos;const c=pos.coords,p=[c.latitude,c.longitude],now=Date.now(),r=d.r,valid=Number.isFinite(c.accuracy)&&c.accuracy<=60&&Number.isFinite(pos.timestamp)&&now-pos.timestamp<15000;
 if(!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude))return;
 if(!liveMarker)liveMarker=L.marker(p,{icon:L.divIcon({className:"vehicle-marker",html:'<span>▲</span>',iconSize:[38,38],iconAnchor:[19,19]}),zIndexOffset:1000,interactive:false}).addTo(map);else liveMarker.setLatLng(p);
 if(valid){lastNavPosition=p;driveCenter(p);const el=liveMarker.getElement()?.querySelector("span");if(el&&Number.isFinite(c.heading))el.style.transform="rotate("+c.heading+"deg)"}
 const v=Number.isFinite(c.speed)&&c.speed>=0?c.speed:null;setText("navSpeed",v===null?"—":fmt(v*3.6,0));if(d.rerouting)return;
 const best=valid?projectRoute(r.samples,[c.longitude,c.latitude],d.lastS,c.accuracy):null;
 const matched=best&&best.dist<=Math.max(45,c.accuracy*1.5),off=best&&best.dist>Math.max(80,c.accuracy*2);
 if(!matched){
  setText("navEta","—");setText("navKm","—");setText("navTime","—");setText("navEnergy","—");setText("navArrival","—");setText("navLimit","—");setText("navPower","—");$("speedWarning").hidden=true;setText("navInstruction",valid?"Sigue las señales de tránsito":"Buscando ubicación precisa");setText("navDistance",valid?"Fuera de ruta":"GPS");setText("navArrow","↑");d.lastFix=null;
  if(off){if(!d.offCount)d.offSince=now;d.offCount++;setText("navStatus","Posible desvío · verificando ubicación");if(tomtomKey()&&$("autoReroute").checked&&shouldReroute(d,now))rerouteDrive(p,true)}
  else{d.offCount=0;d.offSince=0;setText("navStatus",valid?"Ubicación no confirmada en ruta":"GPS impreciso · "+fmt(c.accuracy||0,0)+" m")}
  return
 }
 d.offCount=0;d.offSince=0;d.lastS=best.s;
 const remaining=driveRemaining(r,best);if(remaining){if(!r.elevationPending)d.lastSoc=remaining.soc;setText("navKm",fmt(remaining.km,1)+" km");setText("navEnergy",r.elevationPending?"—":fmt(remaining.kwh,1)+" kWh");setText("navTime",minutes(remaining.sec));setText("navEta",new Date(now+remaining.sec*1000).toLocaleTimeString("es-CL",{hour:"2-digit",minute:"2-digit"}))}
 setText("navArrival",r.elevationPending?"Calculando…":r.result.unserved>0?"No alcanza":fmt(r.result.soc,0)+"%");
 const limit=r.samples[best.i]?.limit;setText("navLimit",Number.isFinite(limit)?fmt(limit,0):"—");
 const speeding=Number.isFinite(limit)&&v!==null&&v*3.6>limit+3;$("speedWarning").hidden=!speeding;if(speeding)setText("speedWarning","Reduce la velocidad · límite informado "+fmt(limit,0)+" km/h");
 let power=null;if(v!==null&&r.elevation){const a=r.samples[best.i-1],b=r.samples[best.i],dt=d.lastFix?(pos.timestamp-d.lastFix.time)/1000:0,acc=dt>.5&&dt<10?Math.max(-3,Math.min(3,(v-d.lastFix.speed)/dt)):0,grade=Math.atan2(b.z-a.z,b.s-a.s),p=r.p,rel=v+p.wind/3.6,force=p.mass*(acc+9.81*(Math.sin(grade)+p.crr*Math.cos(grade)))+.5*1.225*p.cda*rel*Math.abs(rel),mech=force*v/1000;power=(mech>=0?mech/p.eff:-Math.min(-mech*p.regen,p.regenKW))+p.aux;d.lastFix={time:pos.timestamp,speed:v}}else d.lastFix=null;
 setText("navPower",power===null?"—":fmt(power,1)+" kW");
 const destination=r.samples.at(-1).c,arrived=r.route.distance-best.s<35&&hav([c.longitude,c.latitude],destination)<40;
 if(arrived){setText("navArrow","⚑");setText("navDistance","Llegada");setText("navInstruction","Has llegado al destino");setText("navStatus","Batería proyectada · confirma el SOC real al estacionar");if(!d.arrived){d.arrived=true;speakDrive("Has llegado a tu destino")}return}
 const upcoming=nextManeuver(d.maneuvers,best.s),dist=upcoming?Math.max(0,upcoming.s-best.s):Math.max(0,r.route.distance-best.s),msg=upcoming?instruction(upcoming.step):"Continúa por la ruta";setText("navArrow",arrowFor(upcoming?.step));setText("navDistance",driveDistance(dist));setText("navInstruction",msg);setText("navStatus",d.energyWarning?"Batería estimada insuficiente · detente en un lugar seguro.":r.elevationPending?"Calculando energía…":r.elevation?"GPS activo · energía estimada":"GPS activo · energía en plano");
 const threshold=dist<=55?"now":dist<=250?"near":null;if(threshold&&upcoming){const token=upcoming.s+":"+threshold;if(token!==d.lastSpoken){d.lastSpoken=token;speakDrive((threshold==="now"?"Ahora, ":"En "+Math.round(dist/10)*10+" metros, ")+msg)}}
}
$("navStart").onclick=startDrive;$("navStop").onclick=()=>{
 const id=drive?.tripId,arrived=drive?.arrived,rerouted=drive?.rerouted;stopNav();
 if(routes.length)render();
 if(id)calOpenTrip(id,arrived?"Viaje finalizado. Ingresa los datos del tablero.":rerouted?"Viaje con desvíos. Compara con la ruta original; no se usará para calibrar.":"Navegación finalizada. Registra el recorrido real al estacionar.")
};
$("navFollow").onclick=()=>{if(drive){drive.follow=true;if(lastNavPosition)driveCenter(lastNavPosition,17)}};
$("navOverview").onclick=()=>{if(drive){drive.follow=false;map.fitBounds(L.geoJSON(drive.r.route.geometry).getBounds(),{padding:[40,40]})}};
$("navMute").onclick=()=>{$("voiceNav").checked=!$("voiceNav").checked;$("navMute").textContent=$("voiceNav").checked?"🔊":"🔇";if(!$("voiceNav").checked&&"speechSynthesis" in window)speechSynthesis.cancel()};
$("voiceNav").onchange=()=>{$("navMute").textContent=$("voiceNav").checked?"🔊":"🔇";if(!$("voiceNav").checked&&"speechSynthesis" in window)speechSynthesis.cancel()};
$("reroute").onclick=()=>{if(drive&&lastNavPosition&&!drive.rerouting){if(Date.now()-drive.lastRequest<10000){setText("navStatus","Espera a que la nueva ruta se estabilice.");return}rerouteDrive(lastNavPosition,false)}};
$("mapGps").onclick=()=>{if(drive){drive.follow=true;if(lastNavPosition)driveCenter(lastNavPosition,17)}else $("gpsBtn").click()};
map.on("dragstart",()=>{if(drive)drive.follow=false});
