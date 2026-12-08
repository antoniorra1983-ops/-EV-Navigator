function simulate(points,p){
  let soc=p.capacity*p.soc/100,draw=0,regen=0,aux=0,traction=0,unserved=0,up=0,down=0,elapsed=0,prev=0;
  const trace=[{km:0,alt:points[0].z,soc:p.soc,kwh:0,speed:0,elapsed:0}];
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],d=b.s-a.s;if(d<=0)continue;
    const t=Math.max(0.1,(b.t-a.t)/(Number.isFinite(b.traffic)?Math.min(1,p.factor):p.factor));
    const limit=Number.isFinite(b.limit)&&b.limit>0?b.limit/3.6:Infinity;
    const v=Math.min(p.maxSpeed/3.6,d/t,limit);
    const dt=Math.max(t,d/Math.max(v,0.1));
    const dz=b.z-a.z;up+=Math.max(0,dz);down+=Math.max(0,-dz);
    const slope=Math.atan2(dz,d),air=0.5*1.225*p.cda*(v+p.wind/3.6)*Math.abs(v+p.wind/3.6);
    const work=(p.mass*9.81*(p.crr*Math.cos(slope)*d+dz)+air*d+0.5*p.mass*(v*v-prev*prev))/3600000;
    const drive=Math.max(0,work)/p.eff,rec=Math.min(Math.max(0,-work)*p.regen,p.regenKW*dt/3600),extra=p.aux*dt/3600;
    const requested=drive+extra-rec;const actual=unserved>0?0:Math.max(-Math.max(0,p.capacity-soc),Math.min(soc,requested));
    unserved+=Math.max(0,requested-soc);soc-=actual;draw+=actual;traction+=drive;aux+=extra;regen+=unserved>0?0:Math.min(rec,Math.max(0,drive+extra-actual));elapsed+=dt;prev=v;
    trace.push({km:b.s/1000,alt:b.z,soc:soc/p.capacity*100,kwh:draw,speed:v*3.6,elapsed});
  }
  const stop=unserved>0?0:Math.min(0.5*p.mass*prev*prev/3600000*p.regen,p.regenKW*10/3600,p.capacity-soc);
  soc+=stop;draw-=stop;regen+=stop;
  Object.assign(trace[trace.length-1],{soc:soc/p.capacity*100,kwh:draw});
  return {draw,regen,aux,traction,unserved,up,down,elapsed,soc:soc/p.capacity*100,trace};
}
