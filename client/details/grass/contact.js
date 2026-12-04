// Short-lived world-space imprints. Reserve current feet before fading samples.
export const LIMIT=12;
export function contactFrame(state,ctx,now,positions=[]){
 const fresh=[];
 function add(p){if(!p||!Number.isFinite(p[0])||!Number.isFinite(p[1])||fresh.length>=LIMIT)return;
  const x=p[0]+.5,z=p[1]+.5,key=Math.round(x*3)+','+Math.round(z*3);
  if(fresh.includes(key))return;
  state.delete(key);state.set(key,{x,z,now});fresh.push(key);
 }
 add(ctx.player);
 for(const p of positions){add(p);if(fresh.length===LIMIT)break;}
 for(const a of Array.isArray(ctx.actors)?ctx.actors:[]){if(!a?.local)add(a?.position);if(fresh.length===LIMIT)break;}
 const points=[];
 for(const k of [...fresh,...Array.from(state.keys()).reverse().filter(k=>!fresh.includes(k))]){
  const s=state.get(k),age=now-s.now;
  if(age<0||age>=560||points.length>=LIMIT){state.delete(k);continue;}
  points.push([s.x,s.z,(1-age/560)**2]);
 }
 return points;
}
