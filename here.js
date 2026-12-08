"use strict";
const HERE_ALPHABET="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function decodeHerePolyline(s){
  let i=0;function read(){let value=0,mul=1,count=0;while(i<s.length){const n=HERE_ALPHABET.indexOf(s[i++]);if(n<0||++count>10)throw Error("Geometría HERE inválida");value+=(n&31)*mul;if(n<32)return value;mul*=32}throw Error("Geometría HERE incompleta")}
  const version=read(),header=read();if(version!==1)throw Error("Formato HERE no compatible");const precision=header&15,third=(header>>4)&7,scale=10**precision,coords=[];let lat=0,lon=0;
  const signed=n=>n%2?-(n+1)/2:n/2;
  while(i<s.length){lat+=signed(read());lon+=signed(read());if(third)read();coords.push([lon/scale,lat/scale])}return coords
}
function hereKey(){return document.getElementById("hereKey").value.trim()}
async function hereRequest(base,params){try{return await json(base+"?"+new URLSearchParams({...params,apiKey:hereKey()}))}catch(e){throw Error("HERE: "+e.message)}}
async function hereSearch(q,suggest=false){
  const base=suggest?"https://autosuggest.search.hereapi.com/v1/autosuggest":"https://geocode.search.hereapi.com/v1/geocode";
  const center=map.getCenter(),params={q,in:"countryCode:CHL",lang:"es",limit:"8"};
  if(suggest)params.at=center.lat+","+center.lng;
  const data=await hereRequest(base,params);
  return (data.items||[]).filter(x=>x.position&&Number.isFinite(x.position.lat)&&Number.isFinite(x.position.lng)).map(x=>({lat:x.access?.[0]?.lat??x.position.lat,lon:x.access?.[0]?.lng??x.position.lng,label:x.address?.label||x.title,road:x.address?.street||x.title,number:x.address?.houseNumber,source:"HERE",quality:x.resultType,interpolated:x.houseNumberType==="interpolated"}))
}
function hereRouteShape(data){
  let distance=0,duration=0,baseDuration=0,knownDistance=0,coordinates=[],samples=[],steps=[],issues=[],segments=[];
  for(const sec of data.sections||[]){
    if(!sec.polyline)continue;const c=decodeHerePolyline(sec.polyline);if(c.length<2)continue;
    const cumulative=[0];for(let j=1;j<c.length;j++)cumulative.push(cumulative[j-1]+hav(c[j-1],c[j]));
    const geomLength=cumulative.at(-1);if(geomLength<=0)continue;
    const sectionLength=sec.summary?.length||geomLength,sectionDuration=sec.summary?.duration||0;
    const scale=sectionLength/geomLength;
    const spans=sec.spans?.length?sec.spans:[{offset:0}];
    const incidentList=sec.incidents||[],notices=sec.notices||[];
    for(const x of incidentList)issues.push({text:x.description||x.type||"Incidencia vial",severity:x.criticality||"info"});
    for(const x of notices)issues.push({text:x.title||x.code||"Restricción de ruta",severity:x.severity||"info"});
    const timeStart=duration;
    if(!samples.length)samples.push({s:distance,t:duration,c:c[0],z:0,limit:null});
    for(let i=0;i<spans.length;i++){
      const span=spans[i],start=Math.max(0,span.offset||0),end=spans[i+1]?.offset??c.length-1;
      if(start>=end||end>=c.length)continue;
      const len=(cumulative[end]-cumulative[start])*scale;if(len<=0)continue;
      const rawLimit=span.maxSpeed??span.speedLimit;
      const limit=typeof rawLimit==="number"&&rawLimit>0?rawLimit*3.6:null;
      const traffic=span.dynamicSpeedInfo?.trafficSpeed,base=span.dynamicSpeedInfo?.baseSpeed;
      const spanTime=Number.isFinite(span.duration)&&span.duration>0?span.duration:Number.isFinite(traffic)&&traffic>0?len/traffic:sectionDuration*len/sectionLength;
      const t=Math.max(.1,spanTime);
      if(limit!==null)knownDistance+=len;
      const startS=distance;
      for(let j=start+1;j<=end;j++){
        const d=(cumulative[j]-cumulative[j-1])*scale;if(d<=0)continue;
        distance+=d;duration+=t*d/len;
        samples.push({s:distance,t:duration,c:c[j],z:0,limit,traffic:typeof traffic==="number"?traffic*3.6:null});
      }
      const events=(span.incidents||[]).map(k=>incidentList[k]).filter(Boolean);
      segments.push({start:startS,end:distance,limit,traffic:typeof traffic==="number"?traffic*3.6:null,base:typeof base==="number"?base*3.6:null,incident:events.length>0,coords:c.slice(start,end+1)});
    }
    if(sectionDuration>0&&duration>timeStart){const ratio=sectionDuration/(duration-timeStart);for(const pt of samples)if(pt.t>timeStart)pt.t=timeStart+(pt.t-timeStart)*ratio;duration=timeStart+sectionDuration}
    baseDuration+=sec.summary?.baseDuration??sectionDuration;
    for(const action of sec.actions||[]){steps.push({distance:action.length||0,duration:action.duration||0,instruction:action.instruction||action.action||"Continúa",maneuver:{type:action.action},name:""})}
    coordinates.push(...c);
  }
  if(samples.length<2||distance<10)throw Error("HERE no devolvió geometría válida");
  return {distance,duration,baseDuration,geometry:{type:"LineString",coordinates},legs:[{steps}],samples,segments,knownDistance,issues:[...new Map(issues.map(x=>[x.text,x])).values()],provider:"HERE",queriedAt:new Date().toISOString()}
}
async function getHereRoutes(origin,dest){
  const params={origin:origin.join(","),destination:dest.join(","),transportMode:"car",routingMode:"fast",departureTime:new Date().toISOString(),alternatives:"2",return:"polyline,summary,actions,instructions,incidents",spans:"length,duration,maxSpeed,dynamicSpeedInfo,incidents,notices",lang:"es"};
  const avoid=[];if(document.getElementById("avoidTolls").checked)avoid.push("tollRoad");if(document.getElementById("avoidHighways").checked)avoid.push("controlledAccessHighway");if(avoid.length)params["avoid[features]"]=avoid.join(",");
  const data=await hereRequest("https://router.hereapi.com/v8/routes",params);
  if(!data.routes?.length)throw Error("No hay rutas disponibles con las condiciones solicitadas");
  const valid=data.routes.map(hereRouteShape).filter(r=>!r.issues.some(i=>i.severity==="critical"&&/violated|restriction|blocked|closure/i.test(i.text)));
  if(!valid.length)throw Error("Las rutas disponibles tienen restricciones críticas; revisa las condiciones.");
  return valid
}
async function sampledElevation(samples){
  if(samples.length<=401)return elevations(samples);
  const indexes=[...new Set(Array.from({length:401},(_,i)=>Math.round(i*(samples.length-1)/400)))],subset=indexes.map(i=>({...samples[i]}));await elevations(subset);
  for(let k=1;k<indexes.length;k++){const a=indexes[k-1],b=indexes[k],x=subset[k-1],y=subset[k];for(let i=a;i<=b;i++){const f=(samples[i].s-x.s)/(y.s-x.s||1);samples[i].z=x.z+f*(y.z-x.z)}}
}
