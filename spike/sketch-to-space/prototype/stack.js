// Things built up from the ground: a flat oval at the bottom is a level circle seen at a slant, and what rises from it
// stands on its middle. Each part of a drawing gets the plane that suits it, not one plane for the whole.
import {V} from './lift.js';
const box=p=>{let l=1e9,r=-1e9,t=1e9,b=-1e9;for(const q of p){l=Math.min(l,q[0]);r=Math.max(r,q[0]);t=Math.min(t,q[1]);b=Math.max(b,q[1])}return {l,r,t,b,w:r-l,h:b-t,x:(l+r)/2,y:(t+b)/2}};
const mid=a=>[...a].sort((x,y)=>x-y)[a.length>>1];
// Cut a line that goes round and round into single rounds. Each round is measured by itself.
function rounds(run,c){
  const out=[];let turn=0,from=0,far=0,top=0;const sx=1/Math.max(c.w,1),sy=1/Math.max(c.h,1),an=p=>Math.atan2((p[1]-c.y)*sy,(p[0]-c.x)*sx),end=(i,go)=>{if(Math.abs(go)>4.1)out.push(run.slice(from,i+1));from=i;turn=far=0;top=i};
  for(let i=1;i<run.length;i++){let d=an(run[i])-an(run[i-1]);while(d>Math.PI)d-=2*Math.PI;while(d<-Math.PI)d+=2*Math.PI;turn+=d;if(Math.abs(turn)>Math.abs(far)){far=turn;top=i}
    if(Math.abs(turn)>=6.1)end(i,turn);
    else if(Math.abs(far-turn)>.8){const at=top;end(at,far);for(let k=at+1;k<=i;k++){let e=an(run[k])-an(run[k-1]);while(e>Math.PI)e-=2*Math.PI;while(e<-Math.PI)e+=2*Math.PI;turn+=e}far=turn;top=i}} // The pen turned back
  end(run.length-1,far);return out}
// The level circle whose picture has the same outline box as the drawn oval. Sideways is trusted most, flatness least.
function circle(cam,b,level,start,f){
  const e=cam.pose.position,flat=Math.abs(cam.f[2])>.8,ringAt=(c,r)=>{const p=[];for(let i=0;i<40;i++){const q=cam.at([c[0]+r*Math.cos(i*Math.PI/20),c[1]+r*Math.sin(i*Math.PI/20),level]);if(!q||q[2]<.3)return null;p.push(q)}return box(p)},
    miss=q=>((q.l-b.l)**2+(q.r-b.r)**2)+((q.t-b.t)**2+(q.b-b.b)**2)*(flat?1:.35);
  let c=[start[0],start[1]],r=start[2],q=ringAt(c,r);for(let k=0;!q&&k<8;k++)q=ringAt(c,r*=.8);if(!q)return null;let best=miss(q);
  // Try a step along the sight line, across it, and in size; keep what fits better, and take smaller steps when nothing does.
  for(let step=start[2]*.4+.2,n=0;step>.004&&n<400;n++){const u=[c[0]-e[0],c[1]-e[1]],l=Math.hypot(...u)||1,a=[u[0]/l,u[1]/l];let won=null;
    for(const [x,y,z] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[1,0,1],[-1,0,-1],[1,0,-1],[-1,0,1]]){const d=[c[0]+(a[0]*x+a[1]*y)*step,c[1]+(a[1]*x-a[0]*y)*step],s=r+z*step*.6;if(s<.05)continue;const g=ringAt(d,s);if(!g)continue;const m=miss(g);if(m<best-1e-6&&(!won||m<won.m))won={m,d,s}}
    if(won){c=won.d;r=won.s;best=won.m}else step/=2}
  const p=[];for(let i=0;i<40;i++){const q=cam.at([c[0]+r*Math.cos(i*Math.PI/20),c[1]+r*Math.sin(i*Math.PI/20),level]);if(!q)return null;p.push(q)}
  return {at:[...c,level],r,h:box(p).h,d:cam.at([...c,level])[2]}}
// How wide a shape is on its way up, as shares of its widest.
export function profile(strokes,t,b,n=12){const w=Array.from({length:n},()=>[1e9,-1e9]);for(const s of strokes)for(let i=1;i<s.pts.length;i++){const p=s.pts[i-1],q=s.pts[i],m=Math.max(1,Math.ceil(Math.abs(q[1]-p[1])/Math.max(1,b-t)*n*2));for(let k=0;k<=m;k++){const y=p[1]+(q[1]-p[1])*k/m,x=p[0]+(q[0]-p[0])*k/m;if(y<t-1||y>b+1)continue;const j=Math.min(n-1,Math.max(0,Math.floor((b-y)/Math.max(1,b-t)*n)));w[j][0]=Math.min(w[j][0],x);w[j][1]=Math.max(w[j][1],x)}}
  const v=w.map(([a,c])=>Math.max(0,c-a));for(let i=0;i<n;i++)if(!v[i])v[i]=v[i-1]||v.find(q=>q)||1;return v}
const runs=(strokes,keep)=>{const out=[];for(const s of strokes){let cur=null;for(const p of s.pts){if(keep(p)){if(!cur)out.push(cur=[]);cur.push(p)}else cur=null}}return out};

// look: what the model shows behind a pixel. floor: the walkable level at a place.
export function stack(cam,strokes,look,floor){
  if(!cam.persp)return null;const all=strokes.flatMap(s=>s.pts);if(all.length<9)return null;
  const A=box(all),f=cam.size[1]/2/Math.tan(cam.pose.fov_deg*Math.PI/360),slope=p=>{const q=cam.ray(...p);return -q.d[2]/V.len(q.d)};
  // How wide is the ink at each height? A base is a wide band at the bottom with something slimmer above it.
  const N=28,wide=Array.from({length:N},()=>[1e9,-1e9]);
  for(const s of strokes)for(let i=1;i<s.pts.length;i++){const a=s.pts[i-1],b=s.pts[i],n=Math.max(1,Math.ceil(Math.abs(b[1]-a[1])/Math.max(1,A.h/N)*2));for(let k=0;k<=n;k++){const y=a[1]+(b[1]-a[1])*k/n,x=a[0]+(b[0]-a[0])*k/n,j=Math.min(N-1,Math.max(0,Math.floor((y-A.t)/Math.max(1,A.h)*N)));wide[j][0]=Math.min(wide[j][0],x);wide[j][1]=Math.max(wide[j][1],x)}}
  const W=wide.map(([a,b])=>Math.max(0,b-a)),steep=slope([A.x,A.y])>.8;let cut=A.t-1;
  if(!steep&&A.h>A.w*.62){const base=Math.max(...W.slice(Math.floor(N*.55)));let j=N-1;while(j>=0&&W[j]<base*.62)j--;while(j>=0&&W[j]>=base*.62)j--;if(j<2)return null;
    const above=mid(W.slice(0,j+1).filter(w=>w>0));if(!(above<base*.68))return null;cut=A.t+(j+1)/N*A.h}
  const low=runs(strokes,p=>p[1]>cut),L=box(low.flat());if(L.w<24)return null;
  // Only something drawn all the way round is a base. Legs and skirts are not.
  let laps=low.flatMap(r=>rounds(r,L));if(!laps.length){const joined=low.flat();let bins=new Set;for(const p of joined)bins.add(Math.floor((Math.atan2((p[1]-L.y)/L.h,(p[0]-L.x)/L.w)/Math.PI+1)*6));if(bins.size<9||box(joined).w<L.w*.8)return null;laps=[joined]}
  // The level it lies on: whatever level surface shows behind most of it.
  const z=[];for(const lap of laps)for(let i=0;i<lap.length;i+=Math.max(1,lap.length>>4)){const g=look?.ground(...lap[i],0);if(g)z.push(g[2])}
  let level=z.length>3?mid(z):null;const e=cam.pose.position;
  const at=(p,h)=>{const q=cam.ray(...p);if(q.d[2]>-.004)return null;const t=(h-q.o[2])/q.d[2];return V.add(q.o,V.mul(q.d,t))};
  if(level==null){const q=cam.ray(L.x,L.y);for(let t=1;t<150;t*=1.01){const P=V.add(q.o,V.mul(q.d,t)),h=floor(P[0],P[1]);if(h>-50&&P[2]<=h){level=h;break}}}
  if(level==null)return null;
  const discs=[];for(const lap of laps){const b=box(lap),c=at([b.x,b.y],level);if(!c)continue;const d=V.dot(V.sub(c,e),cam.f),sin=Math.max(.02,slope([b.x,b.y])),r=b.w/2*d/f,flat=b.h/b.w;
    if(b.w<L.w*.35||d>140)continue;if(!steep&&(flat/sin>3.4||flat/sin<.33||flat>.86))continue;
    // Width is drawn well. Extra height in the oval is the side of a solid base.
    const k=circle(cam,b,level,[c[0],c[1],r],f)||{at:c,r,h:b.w*sin,d};
    discs.push({r:k.r,at:k.at,d:k.d,sin,thick:steep?0:Math.max(0,(b.h-k.h)*d/f/Math.max(.35,Math.sqrt(1-sin*sin)))})}
  if(!discs.length)return null;
  const cx=discs.reduce((a,q)=>V.add(a,q.at),[0,0,0]).map(v=>v/discs.length),d=discs.reduce((a,q)=>a+q.d,0)/discs.length,sin=discs.reduce((a,q)=>a+q.sin,0)/discs.length;
  let shaft=null;const up=all.filter(p=>p[1]<=cut);if(up.length>3&&cut>A.t){const b=box(up),w=W.slice(0,Math.floor((cut-A.t)/A.h*N)).filter(v=>v>4);shaft={x:mid(up.map(p=>p[0])),t:b.t,b:b.b,w:mid(w)||b.w,p:profile(strokes,b.t,b.b)}}
  return {cam,discs,at:cx,level,d,sin,shaft,cut,side:d*.018+.05,deep:(d*.018+.05)/Math.max(.12,sin)*1.6,band:L};
}
// Does something drawn on its own stand on this base?
export function rests(st,b){return !st.shaft&&b.b>st.band.t-st.band.h*.35&&b.b<st.band.b+4&&(b.l+b.r)/2>st.band.l+st.band.w*.12&&(b.l+b.r)/2<st.band.r-st.band.w*.12&&b.r-b.l<st.band.w*.8&&b.t<st.band.t-st.band.h*.4}
export const carry=(st,b,strokes)=>({...st,shaft:{x:(b.l+b.r)/2,t:b.t,b:b.b,w:mid(profile(strokes,b.t,b.b)),p:profile(strokes,b.t,b.b)}});

// Put together what several drawings say about one thing.
export function build(seen){
  // Middle: each view is sure sideways and vague in depth.
  let a=0,b=0,c=0,p=0,q=0;for(const s of seen){const e=s.cam.pose.position,w=[s.at[0]-e[0],s.at[1]-e[1]],l=Math.hypot(...w)||1,u=[w[0]/l,w[1]/l],v=[-u[1],u[0]],A=1/s.deep**2,B=1/s.side**2,m=[A*u[0]*u[0]+B*v[0]*v[0],A*u[0]*u[1]+B*v[0]*v[1],A*u[1]*u[1]+B*v[1]*v[1]];a+=m[0];b+=m[1];c+=m[2];p+=m[0]*s.at[0]+m[1]*s.at[1];q+=m[1]*s.at[0]+m[2]*s.at[1]}
  const D=a*c-b*b,at=[(c*p-b*q)/D,(a*q-b*p)/D,mid(seen.map(s=>s.level))];
  const held=seen.filter(s=>s.shaft),free=seen.filter(s=>!s.shaft);
  const ped=held.length?{r:mid(held.map(s=>Math.max(...s.discs.map(d=>d.r)))),h:mid(held.map(s=>mid(s.discs.map(d=>d.thick))))}:null;
  let rings=[];for(const r of free.flatMap(s=>s.discs.map(d=>d.r)).sort((x,y)=>x-y)){const g=rings.at(-1);if(g&&r/g[0]<1.28)g.push(r);else rings.push([r])}
  rings=rings.map(g=>g.reduce((x,y)=>x+y,0)/g.length).filter(r=>!ped||r>ped.r*1.2);
  let body=null;if(held.length){const H=held.map(s=>{const e=s.cam.pose.position,D=Math.hypot(at[0]-e[0],at[1]-e[1]),z=y=>{const k=s.cam.ray(s.shaft.x,y);return e[2]+k.d[2]*D/Math.hypot(k.d[0],k.d[1])},g=s.cam.at(at),f=s.cam.size[1]/2/Math.tan(s.cam.pose.fov_deg*Math.PI/360);return {top:z(s.shaft.t)-at[2],low:z(s.shaft.b)-at[2],sure:s.deep,p:s.shaft.p.map(v=>v/s.shaft.w),w:s.shaft.w*(g?g[2]:s.d)/f}});body={top:mid(H.map(h=>h.top)),r:mid(H.map(h=>h.w))/2,spread:Math.max(...H.map(h=>h.top))-Math.min(...H.map(h=>h.top))};
    // Shape on the way up: what most drawings agree on. The body starts on top of the base; the nearest drawing knows best where.
    body.p=H[0].p.map((_,i)=>Math.min(1.9,Math.max(.25,mid(H.map(h=>h.p[i])))));const near=H.reduce((a,b)=>a.sure<b.sure?a:b);ped.h=Math.max(.08,Math.min(Math.max(near.low,ped.h),body.top*.35,ped.r*1.2))}
  const miss=seen.map(s=>Math.hypot(s.at[0]-at[0],s.at[1]-at[1]));
  return {at,ped,rings,body,seen,miss:Math.max(...miss)};
}
// Drawings whose middles agree are one thing. Rings around it belong to it as well.
export function gather(list){
  const groups=[];for(const s of [...list].sort((a,b)=>a.deep-b.deep)){let best=null;for(const g of groups){const B=build(g),w=[s.at[0]-B.at[0],s.at[1]-B.at[1]],e=s.cam.pose.position,u=[s.at[0]-e[0],s.at[1]-e[1]],l=Math.hypot(...u)||1,al=(w[0]*u[0]+w[1]*u[1])/l,ac=(-w[0]*u[1]+w[1]*u[0])/l,R=Math.max(...s.discs.map(d=>d.r),...g.flatMap(q=>q.discs.map(d=>d.r))),
      m=Math.hypot(al/(s.deep+.25*R+.3),ac/(s.side+.2*R+.3));if(Math.abs(s.level-B.at[2])<.6&&m<1.15&&(!best||m<best.m))best={g,m}}
    if(best)best.g.push(s);else groups.push([s])}
  return groups.map(build);
}
