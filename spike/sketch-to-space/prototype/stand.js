// Stands a drawn object up in the model. No setup: where it touches says how far away it is, and upright does the rest.
import {V,lift,cut,onLine} from './lift.js';
const UP=[0,0,1],flat=v=>[v[0],v[1],0],len2=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// What the model looks like behind a pixel.
export function probe(cam,depthAt){
  const [W,H]=cam.size,p3=(x,y)=>{const d=depthAt(x,y);if(!isFinite(d))return null;const r=cam.ray(Math.floor(x)+.5,Math.floor(y)+.5);return V.add(r.o,V.mul(r.d,d))};
  const at=(x,y)=>{if(x<2||y<2||x>W-3||y>H-3)return null;const P=p3(x,y);if(!P)return null;
    // Compare with whichever neighbors lie closest in depth, so edges don't tilt the answer.
    const near=(a,b)=>{const A=p3(...a),B=p3(...b);if(!A)return B&&V.sub(B,P);if(!B)return V.sub(P,A);const u=V.sub(P,A),v=V.sub(B,P);return V.len(u)<V.len(v)?u:v};
    const u=near([x-1.5,y],[x+1.5,y]),v=near([x,y-1.5],[x,y+1.5]);if(!u||!v)return null;let n=V.unit(V.cross(u,v));if(V.dot(n,cam.ray(x,y).d)>0)n=V.mul(n,-1);return {P,n}};
  // The nearest level ground to a pixel, allowing for a shaky end.
  const ground=(x,y,r=9)=>{for(let k=0;k<=r;k+=3)for(let i=0;i<(k?8:1);i++){const q=at(x+k*Math.cos(i*.785),y+k*Math.sin(i*.785));if(q&&q.n[2]>.8)return q.P}
    // On the face of a low step: the ground is at its foot.
    const w=at(x,y);if(w&&r)for(const up of [1,-1])for(let k=2;k<44;k+=2){const q=at(x,y+up*k);if(q&&q.n[2]>.8&&Math.abs(V.dot(V.sub(q.P,w.P),cam.f))<V.dot(V.sub(w.P,cam.pose.position),cam.f)*.15)return q.P}
    return null};
  // The top edge of something just below a pixel: a roof line, a wall head.
  const ledge=(x,y,r=22)=>{if(at(x,y))return null;for(let k=1;k<=r;k++){const P=p3(x,y+k);if(P)return P}return null};
  return {at,ground,ledge,p3};
}

// Strokes of one layer that come close together are one thing.
export function group(strokes,reach=26){
  const box=s=>{const x=s.pts.map(p=>p[0]),y=s.pts.map(p=>p[1]);return [Math.min(...x)-reach,Math.min(...y)-reach,Math.max(...x)+reach,Math.max(...y)+reach]};
  const B=strokes.map(box),up=strokes.map((_,i)=>i),root=i=>{while(up[i]!==i)i=up[i]=up[up[i]];return i};
  const seg=(p,a,b)=>{const d=[b[0]-a[0],b[1]-a[1]],t=Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/(d[0]**2+d[1]**2||1)));return Math.hypot(p[0]-a[0]-t*d[0],p[1]-a[1]-t*d[1])};
  const near=(s,t)=>{for(const [m,n] of [[s,t],[t,s]])for(const p of m.pts)for(let i=1;i<n.pts.length;i++)if(seg(p,n.pts[i-1],n.pts[i])<reach)return true;return false};
  for(let i=0;i<strokes.length;i++)for(let j=0;j<i;j++){if(strokes[i].layer!==strokes[j].layer||!!strokes[i].mine!==!!strokes[j].mine||root(i)===root(j))continue;
    if(strokes[i].g||strokes[j].g){if(strokes[i].g===strokes[j].g)up[root(i)]=root(j);continue}
    if(B[i][0]>B[j][2]||B[j][0]>B[i][2]||B[i][1]>B[j][3]||B[j][1]>B[i][3])continue;if(near(strokes[i],strokes[j]))up[root(i)]=root(j)}
  const out=new Map();strokes.forEach((s,i)=>{const r=root(i);out.set(r,[...(out.get(r)||[]),s])});return [...out.values()];
}

const planeHit=(ray,P,n)=>{const k=V.dot(ray.d,n);if(Math.abs(k)<1e-6)return null;const t=V.dot(V.sub(P,ray.o),n)/k;return t>.05?V.add(ray.o,V.mul(ray.d,t)):null};
const through=(a,b)=>V.unit([-(b[1]-a[1]),b[0]-a[0],0]);

// When the legs contradict each other in depth, trust only the nearest foot and the widths on the page:
// the square base that shows both faces that wide.
function even(cam,M,L,R){
  const eye=cam.pose.position,col=x=>{const a=cam.ray(x,M.px[1]),b=cam.ray(x,M.px[1]-100);return {o:a.o,w:V.cross(a.d,b.d)}},cl=col(L.px[0]),cr=col(R.px[0]);
  const away=V.unit(flat(V.sub(M.P,eye))),to=(d,c)=>V.dot(V.sub(c.o,M.P),c.w)/V.dot(d,c.w);let last=null;
  for(let a=2;a<=88;a+=.5){const t=a*Math.PI/180,turn=q=>[away[0]*Math.cos(q)-away[1]*Math.sin(q),away[0]*Math.sin(q)+away[1]*Math.cos(q),0];
    const dl=turn(t),dr=turn(t-Math.PI/2),l=to(dl,cl),r=to(dr,cr);if(!(l>0&&r>0)){last=null;continue}
    const g=l-r;if(last&&last.g*g<=0)return [V.add(M.P,V.mul(dl,(l+r)/2)),V.add(M.P,V.mul(dr,(l+r)/2))];last={g}}
  return null;
}

// One object: {kind, feet, strokes:[{id,pts:[xyz]}], size}
export function stand(cam,strokes,look,o={}){
  const all=strokes.flatMap(s=>s.pts),low=all.reduce((a,b)=>b[1]>a[1]?b:a),hi=all.reduce((a,b)=>b[1]<a[1]?b:a),tall=low[1]-hi[1];
  const steep=Math.abs(cam.f[2])>.8;
  const send=(f)=>strokes.map(s=>({id:s.id,pts:s.pts.map(p=>f(cam.ray(p[0],p[1]),s)).filter(Boolean)}));
  if(steep||o.as==='surface'){ // Looking down, the ground distorts a drawing least.
    const mid=[all.reduce((a,p)=>a+p[0],0)/all.length,all.reduce((a,p)=>a+p[1],0)/all.length];
    const g=look.ground(...low)||look.ground(...mid)||look.ground(...hi);
    return {kind:'surface',feet:[],strokes:send((r,s)=>g&&planeHit(r,g,UP)),at:g}}
  // Feet: ends of strokes, and corners in them, where the drawing stops going down.
  const feet=[],bottom=p=>!all.some(q=>q!==p&&Math.abs(q[0]-p[0])<12&&q[1]-p[1]>14);
  const legs=[];
  for(const s of strokes){const P=s.pts,n=P.length;
    for(const [i,dir] of [[0,1],[n-1,-1]]){const e=P[i];let j=i;while(j+dir>=0&&j+dir<n&&len2(P[j],e)<Math.max(30,tall*.18))j+=dir;
      const dx=P[j][0]-e[0],dy=e[1]-P[j][1];if(dy<20||dy<Math.abs(dx)*1.8||!bottom(e))continue;
      const g=look.ground(...e)||look.ledge(...e);if(g)legs.push({s:s.id,px:e,P:g})}}
  for(const l of legs){const f=feet.find(f=>len2(f.px,l.px)<Math.max(16,tall*.03));if(f)f.s.push(l.s);else feet.push({px:l.px,P:l.P,s:[l.s]})}
  const Z=f=>V.dot(V.sub(f.P,cam.pose.position),cam.f);
  feet.sort((a,b)=>a.px[0]-b.px[0]);
  // Hands place a far leg well from side to side but badly in depth. With three legs, keep the nearest corner
  // and its closer neighbor, and find the third by a right angle: only its left-right position counts.
  let square=false,loose=false;
  if(feet.length>2){const M=feet.reduce((a,b)=>Z(a)<Z(b)?a:b),L=feet[0],R=feet.at(-1);
    if(M!==L&&M!==R){const [N,F]=Z(L)<Z(R)?[L,R]:[R,L],side=len2(N.P,M.P);let n=through(M.P,N.P);if(V.dot(n,V.sub(M.P,cam.pose.position))<0)n=V.mul(n,-1);
      const r0=cam.ray(F.px[0],F.px[1]),r1=cam.ray(F.px[0],F.px[1]-100),w=V.cross(r0.d,r1.d),k=V.dot(n,w),t=k?V.dot(V.sub(r0.o,M.P),w)/k:-1;
      if(t>0&&t<side*5){const P=V.add(M.P,V.mul(n,t)),raw=Z(F),est=V.dot(V.sub(P,cam.pose.position),cam.f);
        if(t>side*.1&&Math.max(raw/est,est/raw)<1.35){F.P=P;square=true}
        else{const q=even(cam,M,L,R);if(q){[L.P,R.P]=q;square=true;loose=true}}
        if(square)feet.splice(0,feet.length,L,M,R)}}}
  // Otherwise a leg landing far from the rest was not a foot.
  if(!square&&feet.length>1){const d=feet.map(Z).sort((a,b)=>a-b),m=d[0];for(let i=feet.length-1;i>=0;i--)if(Z(feet[i])>m*1.7)feet.splice(i,1)}
  let kind='standing',base=null;
  if(!feet.length){const g=look.ground(...low)||look.ledge(...low);
    if(g)base=g;else{ // Drawn against something: hang it just in front of that.
      const [x0,x1]=[Math.min(...all.map(p=>p[0])),Math.max(...all.map(p=>p[0]))],d=[];
      for(let i=1;i<12;i++)for(let j=1;j<12;j++){const P=look.p3(x0+(x1-x0)*i/12,hi[1]+tall*j/12);if(P)d.push(P)}
      if(d.length>8){d.sort((a,b)=>V.dot(V.sub(a,b),cam.f));base=d[d.length>>3];kind='against'}else{base=o.last||null;kind='floating'}}}
  if(!feet.length&&!base)return {kind:'floating',feet:[],strokes:[]};
  const face=P=>V.unit(flat(V.sub(cam.pose.position,P)));
  const pairs=[];for(let i=0;i<feet.length;i++)for(let j=i+1;j<feet.length;j++)if(V.len(flat(V.sub(feet[i].P,feet[j].P)))>.15)pairs.push([feet[i],feet[j]]);
  // A side seen edge-on can't carry a drawing: tiny shakes would become meters.
  const open=([a,b])=>Math.abs(V.dot(through(a.P,b.P),face(V.mul(V.add(a.P,b.P),.5))));
  const plane=s=>{const mine=feet.filter(f=>f.s.includes(s.id)),xs=s.pts.map(p=>p[0]),l=Math.min(...xs),r=Math.max(...xs);
    const own=pairs.find(([a,b])=>mine.includes(a)&&mine.includes(b));if(own&&open(own)>.12)return [own[0].P,through(own[0].P,own[1].P)];
    if(mine.length)return [mine[0].P,face(mine[0].P)];
    const span=pairs.filter(p=>open(p)>.12).map(p=>({p,e:Math.abs(p[0].px[0]-l)+Math.abs(p[1].px[0]-r)})).sort((a,b)=>a.e-b.e)[0];
    if(span&&span.e<Math.max(60,(r-l)*.6))return [span.p[0].P,through(span.p[0].P,span.p[1].P)];
    const f=feet.length?feet.reduce((a,b)=>Math.abs(a.px[0]-(l+r)/2)<Math.abs(b.px[0]-(l+r)/2)?a:b).P:base;return [f,face(f)]};
  // A flat closed loop at the head or foot of something upright is a rim, so it lies level.
  const rim=s=>{const xs=s.pts.map(p=>p[0]),ys=s.pts.map(p=>p[1]),w=Math.max(...xs)-Math.min(...xs),h=Math.max(...ys)-Math.min(...ys);
    if(!feet.length||len2(s.pts[0],s.pts.at(-1))>w*.3||w<h*1.6||tall<h*3)return null;
    const [f,n]=plane(s),e=s.pts.find(p=>p[0]===Math.min(...xs)),P=planeHit(cam.ray(e[0],e[1]),f,n);if(!P)return null;
    const d=s.pts.map(p=>planeHit(cam.ray(p[0],p[1]),P,UP)).map(q=>q?V.len(V.sub(q,cam.pose.position)):Infinity);return Math.max(...d)<Math.min(...d)*1.8?[P,UP]:null};
  const out=send((()=>{const m=new Map();return (r,s)=>{if(!m.has(s.id))m.set(s.id,rim(s)||plane(s));return planeHit(r,...m.get(s.id))}})());
  // A stroke that runs up one leg and down another: each leg stays at its own distance, so a shaky line sways
  // sideways and never leans toward or away from the eye. The top runs from one distance to the other.
  for(const s of strokes){const a=feet.find(f=>len2(f.px,s.pts[0])<20),b=feet.find(f=>len2(f.px,s.pts.at(-1))<20);if(!a||!b||a===b)continue;
    const top=Math.min(...s.pts.map(p=>p[1])),near=f=>top+(f.px[1]-top)*.12,n=s.pts.length;let i=0,j=n-1;while(i<n-1&&s.pts[i][1]>near(a))i++;while(j>i&&s.pts[j][1]>near(b))j--;
    const hit=(k,f)=>planeHit(cam.ray(s.pts[k][0],s.pts[k][1]),f.P,face(f.P)),far=P=>V.dot(V.sub(P,cam.pose.position),cam.f),A=hit(i,a),B=hit(j,b);if(!A||!B)continue;
    const run=[0];for(let k=i+1;k<=j;k++)run.push(run.at(-1)+len2(s.pts[k],s.pts[k-1]));
    out.find(q=>q.id===s.id).pts=s.pts.map((p,k)=>{if(k<=i)return hit(k,a);if(k>=j)return hit(k,b);const t=run[k-i]/(run.at(-1)||1),z=1/((1-t)/far(A)+t/far(B)),q=cam.ray(p[0],p[1]);return V.add(q.o,V.mul(q.d,cam.persp?z:(1-t)*far(A)+t*far(B)))}).filter(Boolean)}
  const zs=out.flatMap(s=>s.pts.map(p=>p[2])),floor=feet.length?Math.min(...feet.map(f=>f.P[2])):Math.min(...zs),height=Math.max(...zs)-floor;
  // Three feet give the plan of a box: the fourth corner completes the parallelogram.
  let foot=feet.map(f=>f.P),box=null;
  if(square){const F=foot,[a,b,c]=F;const D=V.sub(V.add(a,c),b);box=[a,b,c,D].map(p=>[p[0],p[1],floor])}
  const sides=box?[len2(box[0],box[1]),len2(box[1],box[2])]:foot.length>1?[len2(foot[0],foot.at(-1))]:null;
  return {kind,feet:foot,strokes:out,at:foot[0]||base,height,sides,box,floor,loose};
}
// Same picture, other distance: the whole object grows as it moves away from the eye.
export const push=(cam,P,k)=>{if(cam.persp)return V.add(cam.pose.position,V.mul(V.sub(P,cam.pose.position),k));return V.add(P,V.mul(cam.f,(k-1)*20))};

// Lettering, and the arrows that start from it. It talks about the drawing and has no place in the model.
export function notes(strokes){
  const size=s=>Math.max(Math.max(...s.pts.map(p=>p[0]))-Math.min(...s.pts.map(p=>p[0])),Math.max(...s.pts.map(p=>p[1]))-Math.min(...s.pts.map(p=>p[1])));
  const small=strokes.filter(s=>size(s)<34),out=new Set();
  for(const g of group(small,30))if(g.length>8){const y=g.map(s=>s.pts[0][1]),x=g.map(s=>s.pts[0][0]);if(Math.max(...x)-Math.min(...x)>(Math.max(...y)-Math.min(...y))*1.3)g.forEach(s=>out.add(s.id))}
  const ends=strokes.filter(s=>out.has(s.id)).flatMap(s=>s.pts);
  const touch=(p,q,r)=>q.some(k=>len2(k,p)<r);
  const arrows=strokes.filter(s=>!out.has(s.id)&&size(s)<260&&touch(s.pts[0],ends,34));arrows.forEach(s=>out.add(s.id));
  for(const s of strokes)if(!out.has(s.id)&&size(s)<34&&arrows.some(a=>touch(a.pts.at(-1),s.pts,8)))out.add(s.id);
  return out;
}
