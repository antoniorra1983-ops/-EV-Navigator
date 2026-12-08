"use strict";
let activeTomtomKey="";
function tomtomKey(){return activeTomtomKey}
async function ttRequest(url,params,options={}){const q=new URLSearchParams(params);q.set("key",tomtomKey());try{return await json(url+"?"+q,options)}catch(e){throw Error("TomTom: "+e.message+". Revisa la clave o cuota gratuita.")}}
async function tomtomSearch(q,suggest=false){
 const data=await ttRequest("https://api.tomtom.com/search/2/search/"+encodeURIComponent(q)+".json",{countrySet:"CL",language:"es-ES",limit:"8",typeahead:String(suggest)});
 return (data.results||[]).filter(x=>x.position&&Number.isFinite(x.position.lat)&&Number.isFinite(x.position.lon)).map(x=>({lat:x.position.lat,lon:x.position.lon,label:[x.poi?.name,x.address?.freeformAddress].filter(Boolean).join(" · "),road:x.address?.streetName||x.poi?.name,number:x.address?.streetNumber,source:"TomTom",interpolated:x.type==="Address Range"}))
}
function tomtomRouteShape(r){
 const c=r.legs.flatMap((l,i)=>l.points.slice(i?1:0).map(p=>[p.longitude,p.latitude]));if(c.length<2)throw Error("Geometría incompleta");
 const cum=[0];for(let i=1;i<c.length;i++)cum.push(cum[i-1]+hav(c[i-1],c[i]));
 const distance=r.summary.lengthInMeters,duration=r.summary.travelTimeInSeconds,scale=distance/cum.at(-1);
 if(!(distance>0&&duration>0&&Number.isFinite(scale)))throw Error("Ruta inválida");
 const sec=r.sections||[],limits=Array(c.length).fill(null),traffic=Array(c.length).fill(null),segments=[],issues=[];
 const categories={JAM:"Congestión",ROAD_WORK:"Obras",ROAD_CLOSURE:"Cierre vial",ACCIDENT:"Accidente",OTHER:"Incidencia vial"};
 for(const s of sec){const a=Math.max(0,s.startPointIndex),b=Math.min(c.length-1,s.endPointIndex);if(!(b>a))continue;
  if(s.sectionType==="SPEED_LIMIT"&&s.maxSpeedLimitInKmh>0)for(let i=a+1;i<=b;i++)limits[i]=s.maxSpeedLimitInKmh;
  if(s.sectionType==="TRAFFIC"){for(let i=a+1;i<=b;i++)if(Number.isFinite(s.effectiveSpeedInKmh)&&s.effectiveSpeedInKmh>=0)traffic[i]=s.effectiveSpeedInKmh;
   const text=(categories[s.simpleCategory]||s.simpleCategory||"Incidencia vial")+(s.delayInSeconds>0?" · demora "+Math.round(s.delayInSeconds/60)+" min":"");issues.push({text,severity:s.magnitudeOfDelay>=3?"alta":"informada"});
   segments.push({coords:c.slice(a,b+1),incident:s.simpleCategory!=="JAM",traffic:s.effectiveSpeedInKmh,congestion:s.simpleCategory==="JAM"})}
  if(["TOLL_ROAD","CARPOOL","LOW_EMISSION_ZONE","UNPAVED","FERRY"].includes(s.sectionType))issues.push({text:({TOLL_ROAD:"Tramo con peaje",CARPOOL:"Tramo con restricción de ocupación",LOW_EMISSION_ZONE:"Zona de bajas emisiones",UNPAVED:"Camino sin pavimentar",FERRY:"Transbordador"})[s.sectionType],severity:"informada"})
 }
 const progress=(r.progress||[]).filter(x=>Number.isFinite(x.pointIndex)&&Number.isFinite(x.travelTimeInSeconds)).sort((a,b)=>a.pointIndex-b.pointIndex);
 const anchors=progress.length>=2?progress:[{pointIndex:0,travelTimeInSeconds:0},{pointIndex:c.length-1,travelTimeInSeconds:duration}];
 let j=1,knownDistance=0;
 const samples=c.map((coord,i)=>{while(j<anchors.length-1&&anchors[j].pointIndex<i)j++;const a=anchors[j-1],b=anchors[j],f=Math.max(0,Math.min(1,(cum[i]-cum[a.pointIndex])/(cum[b.pointIndex]-cum[a.pointIndex]||1)));const s=cum[i]*scale;if(i&&limits[i]!==null)knownDistance+=(cum[i]-cum[i-1])*scale;return {c:coord,s,t:a.travelTimeInSeconds+f*(b.travelTimeInSeconds-a.travelTimeInSeconds),z:0,limit:limits[i],traffic:traffic[i]}});
 const instructions=(r.guidance?.instructions||[]).filter(x=>Number.isFinite(x.routeOffsetInMeters));const steps=instructions.map((x,i)=>({distance:Math.max(0,(instructions[i+1]?.routeOffsetInMeters??distance)-x.routeOffsetInMeters),offset:x.routeOffsetInMeters,instruction:x.message||x.maneuver||"Continúa",maneuver:{type:x.maneuver||"",modifier:x.turnAngle>30?"right":x.turnAngle< -30?"left":""},name:x.street||""}));
 return {distance,duration,baseDuration:r.summary.noTrafficTravelTimeInSeconds??duration,geometry:{type:"LineString",coordinates:c},legs:[{steps}],samples,segments,knownDistance,issues:[...new Map(issues.map(x=>[x.text,x])).values()],provider:"TomTom",queriedAt:new Date().toISOString()}
}
async function getTomtomRoutes(origin,dest,options={}){
 const q=new URLSearchParams({traffic:"true",travelMode:"car",routeType:"fastest",maxAlternatives:options.single?"0":"2",instructionsType:"text",language:"es-ES",computeTravelTimeFor:"all",routeRepresentation:"polyline"});
 for(const v of ["traffic","speedLimit","tollRoad","carpool","lowEmissionZone","unpaved","ferry"])q.append("sectionType",v);
 for(const v of ["travelTime","distance"])q.append("extendedRouteRepresentation",v);
 if(document.getElementById("avoidTolls").checked)q.append("avoid","tollRoads");if(document.getElementById("avoidHighways").checked)q.append("avoid","motorways");
 const data=await ttRequest("https://api.tomtom.com/routing/1/calculateRoute/"+origin.join(",")+":"+dest.join(",")+"/json",q,{timeout:options.single?12000:25000});
 if(!data.routes?.length)throw Error("No se encontró ruta");return data.routes.map(tomtomRouteShape)
}
async function sampledElevation(samples){
 if(samples.length<=401)return elevations(samples);
 const indexes=[...new Set(Array.from({length:401},(_,i)=>Math.round(i*(samples.length-1)/400)))],subset=indexes.map(i=>({...samples[i]}));await elevations(subset);
 for(let k=1;k<indexes.length;k++){const a=indexes[k-1],b=indexes[k],x=subset[k-1],y=subset[k];for(let i=a;i<=b;i++){const f=(samples[i].s-x.s)/(y.s-x.s||1);samples[i].z=x.z+f*(y.z-x.z)}}
}