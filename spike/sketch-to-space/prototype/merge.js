// Several loose sketches of one thing: find the single upright solid that explains them all best.
import {V} from './lift.js';

// What a sketch says for sure: how wide it is, where it starts and where it ends.
export function outline(strokes){
  const all=strokes.flatMap(s=>s.pts),y=all.map(p=>p[1]),t=Math.min(...y),b=Math.max(...y),L=[],R=[];
  for(let k=0;k<13;k++){const Y=t+(b-t)*(.2+.05*k),x=[];
    for(const s of strokes)for(let i=1;i<s.pts.length;i++){const p=s.pts[i-1],q=s.pts[i];if((p[1]-Y)*(q[1]-Y)<=0&&p[1]!==q[1])x.push(p[0]+(q[0]-p[0])*(Y-p[1])/(q[1]-p[1]))}
    if(x.length>1){L.push(Math.min(...x));R.push(Math.max(...x))}}
  const m=a=>a.sort((p,q)=>p-q)[a.length>>1];return L.length<4?null:{l:m(L),r:m(R),t,b};
}
// The outline a solid would have. q: x, y, turn, log width, log depth, log height
function seen(cam,q,z){
  const [x,y,a,w,d,h]=[q[0],q[1],q[2],Math.exp(q[3])/2,Math.exp(q[4])/2,Math.exp(q[5])],c=Math.cos(a),s=Math.sin(a),lo=[],hi=[];
  for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]){const P=[x+i*w*c-j*d*s,y+i*w*s+j*d*c],p=cam.at([...P,z]),r=cam.at([...P,z+h]);if(!p||!r)return null;lo.push(p);hi.push(r)}
  const mid=lo.map((p,i)=>(p[0]+hi[i][0])/2);return {l:Math.min(...mid),r:Math.max(...mid),b:Math.max(...lo.map(p=>p[1]),...hi.map(p=>p[1])),t:Math.min(...hi.map(p=>p[1]),...lo.map(p=>p[1]))};
}
function descend(f,x0,step,n=420){ // Nelder and Mead's simplex
  let S=[x0,...x0.map((_,i)=>x0.map((v,j)=>i===j?v+step[j]:v))].map(x=>({x,f:f(x)}));const N=x0.length;
  for(let k=0;k<n;k++){S.sort((a,b)=>a.f-b.f);if(S[N].f-S[0].f<1e-5)break;const c=x0.map((_,j)=>S.slice(0,N).reduce((a,s)=>a+s.x[j],0)/N),go=t=>{const x=c.map((v,j)=>v+(S[N].x[j]-v)*t);return {x,f:f(x)}};
    const r=go(-1);if(r.f<S[0].f){const e=go(-2);S[N]=e.f<r.f?e:r}else if(r.f<S[N-1].f)S[N]=r;else{const q=go(.5);if(q.f<S[N].f)S[N]=q;else S=S.map((s,i)=>{if(!i)return s;const x=s.x.map((v,j)=>(v+S[0].x[j])/2);return {x,f:f(x)}})}}
  S.sort((a,b)=>a.f-b.f);return S[0];
}
// views: [{cam, seen: outline, at: where it stands on its own}]
// z: height of the ground, or null when there is none to go by. Then the sketches have to fix the height between them.
export function merge(views,z){
  const free=z==null,at=q=>free?q[6]:z;
  const soft=e=>{const a=Math.abs(e);return a<14?a*a/2:14*(a-7)}; // One bad line shouldn't outvote the good ones.
  const cost=q=>{let c=0;for(const v of views){const p=seen(v.cam,q,at(q));if(!p)return 1e9;for(const k of ['l','r','t','b'])c+=soft((p[k]-v.seen[k])*(k==='b'&&!free?.6:1))}
    const [w,d,h]=q.slice(3,6);return c+(w-d)**2*6+(Math.max(0,-1.6-Math.min(w,d))**2+Math.max(0,Math.max(w,d,h)-3.4)**2)*400}; // Equal sides unless the sketches say otherwise.
  // Start where the middles of the sketches cross in plan.
  let A=[0,0,0],B=[0,0];for(const v of views){const r=v.cam.ray((v.seen.l+v.seen.r)/2,v.seen.b),n=V.unit([-r.d[1],r.d[0],0]),k=n[0]*r.o[0]+n[1]*r.o[1];A[0]+=n[0]*n[0];A[1]+=n[0]*n[1];A[2]+=n[1]*n[1];B[0]+=n[0]*k;B[1]+=n[1]*k}
  if(free)return hang();
  return finish(ground());
  // No ground: the middles of the sketches cross at one point in space.
  function hang(){const M=[0,1,2].map(()=>[0,0,0]),b=[0,0,0];for(const v of views){const r=v.cam.ray((v.seen.l+v.seen.r)/2,(v.seen.t+v.seen.b)/2),d=V.unit(r.d);for(let i=0;i<3;i++)for(let j=0;j<3;j++){const k=(i===j)-d[i]*d[j];M[i][j]+=k;b[i]+=k*r.o[j]}}
    const col=j=>M.map(r=>r[j]),det=(a,b,c)=>V.dot(a,V.cross(b,c)),D=det(col(0),col(1),col(2));if(Math.abs(D)<1e-3)return null;const P=[det(b,col(1),col(2))/D,det(col(0),b,col(2))/D,det(col(0),col(1),b)/D];
    const v=views[0],c=v.cam.at(P);if(!c)return null;const f=v.cam.size[1]/2/Math.tan(v.cam.pose.fov_deg*Math.PI/360),w=Math.log(Math.max(.2,(v.seen.r-v.seen.l)*c[2]/f)),h=Math.log(Math.max(.2,(v.seen.b-v.seen.t)*c[2]/f));let best=null;
    for(const a of [.2,.98])for(const e of [-.7,0,.7]){const r=descend(cost,[P[0],P[1],a,w+e,w-e,h,P[2]-Math.exp(h)/2],[1,1,.4,.4,.4,.2,.5],600);if(!best||r.f<best.f)best=r}return finish(best)}
  function ground(){
  const D=A[0]*A[2]-A[1]*A[1],mean=[0,1].map(i=>views.reduce((a,v)=>a+v.at[i],0)/views.length),starts=[mean];if(D>.02)starts.push([(A[2]*B[0]-A[1]*B[1])/D,(A[0]*B[1]-A[1]*B[0])/D]);
  const v0=views[0],size=p=>{const c=v0.cam.at([...p,z]);if(!c)return null;const f=v0.cam.size[1]/2/Math.tan(v0.cam.pose.fov_deg*Math.PI/360);return [(v0.seen.r-v0.seen.l)*c[2]/f,(v0.seen.b-v0.seen.t)*c[2]/f].map(n=>Math.log(Math.min(25,Math.max(.3,n))))};
  let best=null;for(const p of starts){const s=size(p);if(!s)continue;for(const a of [.2,.98])for(const e of [-.7,0,.7]){const r=descend(cost,[...p,a,s[0]+e,s[0]-e,s[1]],[1,1,.4,.4,.4,.2]);if(!best||r.f<best.f)best=r}}
  return best}
  function finish(best){
  if(!best)return null;best=descend(cost,best.x,[.3,.3,.1,.1,.1,.05,.1].slice(0,best.x.length));
  const q=best.x,z=at(q),[w,d,h]=q.slice(3,6).map(Math.exp),gaps=views.flatMap(v=>{const p=seen(v.cam,q,z);return ['l','r','t','b'].map(k=>Math.abs(p[k]-v.seen[k]))}).sort((a,b)=>a-b);
  const c=Math.cos(q[2]),s=Math.sin(q[2]),box=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>[q[0]+i*w/2*c-j*d/2*s,q[1]+i*w/2*s+j*d/2*c,z]);
  return {box,height:h,sides:[w,d],at:[q[0],q[1],z],gap:gaps[gaps.length>>1],worst:gaps.at(-1),kind:shape(w,d,h),q,z,seen:views.map(v=>seen(v.cam,q,z))};}
}
// The words geometry can earn by itself.
export function shape(w,d,h){const a=Math.max(w,d),b=Math.min(w,d);return a>3*b&&h>b*2?'wall':h>a*1.5?'column':h<a*.4?'slab':'block'}
