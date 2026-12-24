// A person is a ruler. Everyone is about the same size, so a drawn figure says how far away it is,
// even with its feet off the page.
import {V} from './lift.js';
export const TALL=1.7,SHOULDERS=.48,SEAT=.45,SIT=1.3;

// The walkable level at every spot: the highest flat surface that isn't a roof. Posts and glass don't count, so feet can be drawn behind them.
export function floors(P,tri,box,step=.2,roof=3){
  const nx=Math.ceil((box.max[0]-box.min[0])/step)+1,ny=Math.ceil((box.max[1]-box.min[1])/step)+1,Z=new Float32Array(nx*ny).fill(-99);
  for(let i=0;i<tri.length;i+=3){const a=P(tri[i]),b=P(tri[i+1]),c=P(tri[i+2]),n=V.cross(V.sub(b,a),V.sub(c,a));if(Math.abs(n[2])<V.len(n)*.9||a[2]>roof)continue;
    const D=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);if(Math.abs(D)<1e-9)continue;const g=(v,k)=>(v-box.min[k])/step;
    for(let x=Math.max(0,Math.ceil(g(Math.min(a[0],b[0],c[0]),0)));x<=Math.min(nx-1,g(Math.max(a[0],b[0],c[0]),0));x++)for(let y=Math.max(0,Math.ceil(g(Math.min(a[1],b[1],c[1]),1)));y<=Math.min(ny-1,g(Math.max(a[1],b[1],c[1]),1));y++){
      const X=box.min[0]+x*step,Y=box.min[1]+y*step,u=((X-a[0])*(c[1]-a[1])-(c[0]-a[0])*(Y-a[1]))/D,v=((b[0]-a[0])*(Y-a[1])-(X-a[0])*(b[1]-a[1]))/D;if(u<-1e-6||v<-1e-6||u+v>1+1e-6)continue;
      const z=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]);if(z>Z[y*nx+x])Z[y*nx+x]=z}}
  const at=(x,y)=>{const i=Math.round((x-box.min[0])/step),j=Math.round((y-box.min[1])/step);return i<0||j<0||i>=nx||j>=ny?-99:Z[j*nx+i]};
  // Anywhere about knee high beside lower floor can be sat on. Keep the spot, and the way the legs would hang.
  const R=4,seats=[];for(let j=R;j<ny-R;j++)for(let i=R;i<nx-R;i++){const z=Z[j*nx+i];if(z<-50)continue;let fx=0,fy=0,n=0,low=0;for(let a=-R;a<=R;a++)for(let b=-R;b<=R;b++){if(a*a+b*b>R*R||!a&&!b)continue;const h=z-Z[(j+b)*nx+i+a];if(h>.34&&h<.6){const d=Math.hypot(a,b);fx+=a/d/d;fy+=b/d/d;n++;low+=Z[(j+b)*nx+i+a]}}
    if(n>3&&Math.hypot(fx,fy)>.3){const l=Math.hypot(fx,fy);seats.push([box.min[0]+i*step,box.min[1]+j*step,z,low/n,fx/l,fy/l])}}
  at.seats=seats;return at;
}
const flat=v=>V.unit([v[0],v[1],0]);
export const focal=cam=>cam.size[1]/2/Math.tan(cam.pose.fov_deg*Math.PI/360);
// Follow a sight line down to the floor.
export function reach(cam,p,floor){const q=cam.ray(...p);for(let t=.6;t<70;t*=1.012){const P=V.add(q.o,V.mul(q.d,t)),z=floor(P[0],P[1]);if(z>-50&&P[2]<=z)return {d:t,P:[P[0],P[1],z]}}return null}
// Heights of the top and middle of the head and of the hips, above the floor the feet are on.
export const BODY={stand:{top:1.7,head:1.58,hips:.9},sit:{top:1.3,head:1.18,hips:.42}};
// One figure in one view: only what was drawn. head and box in canvas pixels.
export function read(cam,strokes,head,depth){
  const x=strokes.flatMap(s=>s.pts.map(p=>p[0])).sort((a,b)=>a-b),y=strokes.flatMap(s=>s.pts.map(p=>p[1])),t=Math.min(...y),b=Math.max(...y),[W,H]=cam.size,all=strokes.flatMap(s=>s.pts);
  const h=head||{x:x[x.length>>1],y:t+(b-t)*.08,size:(b-t)*.15,t},body=all.filter(p=>p[1]>h.y+h.size*.6),mid=body.map(p=>p[0]).sort((a,c)=>a-c)[body.length>>1]??h.x;
  const band=body.filter(p=>p[1]<h.y+h.size*2.4).map(p=>p[0]),wide=band.length>2?Math.max(...band)-Math.min(...band):0;
  return {cam,head:h,mid,top:t,low:b,l:x[0],r:x.at(-1),wide,cropped:b>H-14,depth};
}
const cap=(e,m)=>{const q=e*e;return q>m?m+Math.log(q/m):q};
// How badly a person of a given posture, at a spot, explains one drawing.
function misfit(o,x,y,z,pose,pins=true){
  const B=BODY[pose],c=o.cam,f=focal(c),h=c.at([x,y,z+B.head]);if(!h||h[2]<.7)return 400;const d=h[2],px=1/(12+o.head.size*.22);
  // The head is what people place best. Left-right matters most.
  let e=cap((h[0]-o.head.x)*px*1.15,40)+cap((h[1]-o.head.y)*px*.8,14);
  if(pins&&o.pin)e+=(Math.log(d/o.pin)/.015)**2;
  const foot=c.at([x,y,z]);if(!foot)return 400;
  // The lowest line should be where the body stops showing: at the feet, the edge of the page, or whatever stands in front.
  let low=Math.min(foot[1],c.size[1]);
  if(o.depth&&foot[1]<c.size[1])for(let k=0;k<=10;k++){const p=c.at([x,y,z+B.hips*1.25*k/10]);if(!p)break;let hid=0;for(const s of [-1,0,1])if(o.depth(p[0]+s*f*.2/d,p[1])<p[2]*.965)hid++;low=p[1];if(hid<3)break}
  const tall=f*B.top/d;e+=cap((o.low-low)/(16+tall*.1),o.cropped?30:7);
  // Size: head and shoulders give a rough distance, and rougher still for quick scribbles.
  e+=cap(Math.log(o.head.size*d/f/.27)/.42,3);if(o.wide>8&&pose==='stand')e+=cap(Math.log(o.wide*d/f/.5)/.4,3);
  if(o.cropped&&foot[1]<c.size[1])e+=((c.size[1]-foot[1])/30)**2;
  return e;
}
// The best place and posture for a person seen in one or more views.
// `keep` holds a posture; without `pins`, distances set by hand are ignored.
export function settle(seen,floor,{keep,pins=true}={}){
  const want=keep||seen.map(o=>o.as).find(Boolean),poses=want?[want]:['stand','sit'];let best=null;
  const cost=(p,pose,seat)=>{const z=seat?seat[3]:floor(p[0],p[1]);if(z<-50)return 1e6;let e=pose==='sit'&&!want?1.5:0;for(const o of seen){e+=misfit(o,p[0],p[1],z,pose,pins);if(best&&e>best.e+60)return e}return e};
  const o=pins&&seen.find(o=>o.pin)||seen[0],q=o.cam.ray(o.head.x,o.head.y),n=V.len(q.d);
  for(const pose of poses){let own=null;
    if(pose==='sit'){const near=[];for(const s of floor.seats){const w=[s[0]-q.o[0],s[1]-q.o[1],s[2]+.75-q.o[2]],a=V.dot(w,q.d)/n;if(a<.7)continue;const off=Math.hypot(...V.sub(w,V.mul(q.d,a/n)));if(off<.5+a*.07)near.push(s)}
      for(const s of near){const e=cost(s,'sit',s);if(!own||e<own.e)own={e,p:[s[0],s[1]],seat:s,pose}}}
    const held=pins&&seen.some(o=>o.pin);
    if(!own&&(pose==='stand'||want)||held&&pose==='sit'&&own.e>60){const dir=[q.d[0],q.d[1]],start=[];for(let t=.8;t<45;t*=1.03)start.push([q.o[0]+dir[0]*t,q.o[1]+dir[1]*t]);
      for(const p of start){const e=cost(p,pose);if(!own||e<own.e)own={e,p,pose}}
      for(let s=.35;own&&s>.02;s*=.5)for(let go=true;go;){go=false;for(const [i,j] of [[s,0],[-s,0],[0,s],[0,-s]]){const p=[own.p[0]+i,own.p[1]+j],e=cost(p,pose);if(e<own.e-1e-6){own={...own,p,e};go=true}}}}
    if(own&&(!best||own.e<best.e))best=own}
  if(!best)return {at:[0,0,0],cost:1e6,sit:false};
  const z=best.seat?best.seat[3]:floor(...best.p),r={at:[...best.p,z],cost:best.e,sit:best.pose==='sit'};
  if(best.seat){const f=r.face=[best.seat[4],best.seat[5],0],[x,y]=best.p;let d=0;while(d<1&&floor(x+f[0]*d,y+f[1]*d)-z>.3)d+=.05;r.at=[x+f[0]*(d-.27),y+f[1]*(d-.27),z]} // Hips just in from the edge
  return r;
}
// Who is who. Figures from different views are one person when a single body explains them about as well as separate ones do.
export function match(byView,floor,lone=22){
  let people=[];const bare={pins:false},alone=o=>o.alone??=settle([o],floor,bare).cost;
  for(const figs of [...byView].sort((a,b)=>b.length-a.length)){
    if(!people.length){people=figs.map(o=>({seen:[o],cost:alone(o)}));continue}
    const C=figs.map(o=>people.map(p=>p.seen.some(s=>s.apart&&s.apart===o.apart)?99:settle([...p.seen,o],floor,bare).cost-p.cost-alone(o)));let best=null;
    // Gains are negative, so bound from below with the best each remaining figure could add.
    {const min=C.map(r=>Math.min(0,...r.map(v=>v-lone)));const rest=min.map((_,i)=>min.slice(i).reduce((a,b)=>a+b,0)).concat(0);const go2=(i,used,sum,pick)=>{if(best&&sum+rest[i]>=best.sum-1e-9)return;if(i===figs.length){best={sum,pick};return}
      people.map((_,j)=>j).filter(j=>!used.has(j)&&C[i][j]<lone).sort((a,b)=>C[i][a]-C[i][b]).forEach(j=>go2(i+1,new Set([...used,j]),sum+C[i][j]-lone,[...pick,j]));go2(i+1,used,sum,[...pick,-1])};go2(0,new Set(),0,[])}
    const add=[];best.pick.forEach((j,i)=>{if(j<0)add.push({seen:[figs[i]],cost:alone(figs[i])});else{people[j].seen.push(figs[i]);people[j].cost=settle(people[j].seen,floor,bare).cost}});people.push(...add)}
  // Moving someone by hand changes where they are, never who they are or whether they sit.
  return people.map(p=>{const r=settle(p.seen,floor,bare);return {...p,...(p.seen.some(o=>o.pin)?settle(p.seen,floor,{keep:r.sit?'sit':'stand'}):r)}});
}
