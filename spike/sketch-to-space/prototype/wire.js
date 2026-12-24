// Places drawn lines in space without deciding what they are. Two facts do the work: lines of a
// building run along its three directions, and a drawing starts on an edge that is already there.
import {V} from './lift.js';
const AX=[[1,0,0],[0,1,0],[0,0,1]],hyp=Math.hypot,mid=l=>[...l].sort((a,b)=>a-b)[l.length>>1];
// Straight runs of one pen line, as index ranges
function runs(p,eps=9){const keep=[0],cut=(a,b)=>{let m=0,k=-1;const [x,y]=p[a],dx=p[b][0]-x,dy=p[b][1]-y,l=dx*dx+dy*dy;for(let i=a+1;i<b;i++){const t=l?Math.max(0,Math.min(1,((p[i][0]-x)*dx+(p[i][1]-y)*dy)/l)):0,e=hyp(p[i][0]-x-t*dx,p[i][1]-y-t*dy);if(e>m){m=e;k=i}}if(m>eps){cut(a,k);keep.push(k);cut(k,b)}};cut(0,p.length-1);keep.push(p.length-1);return keep.slice(1).map((b,i)=>[keep[i],b])}
// Long straight edges of the model that run along the three directions, and can be seen from here
export function straight(ends){const out=[];for(let i=0;i<ends.length;i+=6){const a=[ends[i],ends[i+1],ends[i+2]],b=[ends[i+3],ends[i+4],ends[i+5]],d=V.sub(b,a),l=V.len?V.len(d):hyp(...d);if(l<1.5)continue;const k=d.findIndex(q=>Math.abs(q)>l*.9995);if(k>=0)out.push({a,b,l,k})}return out}
function near(cam,E,depth,q,max){const out=[];for(const e of E){const A=e.p[0],B=e.p[1],dx=B[0]-A[0],dy=B[1]-A[1],l=dx*dx+dy*dy;if(!l)continue;const t=Math.max(0,Math.min(1,((q[0]-A[0])*dx+(q[1]-A[1])*dy)/l)),x=A[0]+t*dx,y=A[1]+t*dy,g=hyp(q[0]-x,q[1]-y);if(g>max)continue;const z=cam.persp?1/((1-t)/A[2]+t/B[2]):A[2]+(B[2]-A[2])*t;let far=0;for(const [u,v] of [[0,0],[2,0],[-2,0],[0,2],[0,-2]]){const w=depth(x+u,y+v);far=Math.max(far,w===Infinity?1e9:w)}
  if(z>far*1.01+.05)continue;out.push({z,g,e})}return out}
// Is this mostly straight lines along the building's directions? Bodies and trees are not.
const thin=strokes=>{if(strokes.length!==1)return false; // One thin line, however shaky
  const p=strokes[0].pts,n=p.length,x=p.reduce((t,q)=>t+q[0],0)/n,y=p.reduce((t,q)=>t+q[1],0)/n;let A=0,B=0,C=0;for(const q of p){A+=(q[0]-x)**2;B+=(q[0]-x)*(q[1]-y);C+=(q[1]-y)**2}const w=Math.atan2(2*B,A-C)/2,u=p.map(q=>(q[0]-x)*Math.cos(w)+(q[1]-y)*Math.sin(w)),v=p.map(q=>(q[1]-y)*Math.cos(w)-(q[0]-x)*Math.sin(w)),W=l=>Math.max(...l)-Math.min(...l);return W(v)<W(u)*.2};
// Otherwise a drawing stands where its lowest point meets the ground, facing the eye.
export function ground(cam,strokes,floor){if(thin(strokes))return null;const P=strokes.flatMap(s=>s.pts),low=P.reduce((a,b)=>b[1]>a[1]?b:a),y=cam.ray(low[0],Math.min(low[1],1000)),e=cam.pose.position;let t=.8;for(;t<250;t*=1.004){const q=V.add(y.o,V.mul(y.d,t)),z=floor(q[0],q[1]);if(z>-50&&q[2]<=z)break}if(t>=250)return null;
  const at=V.add(y.o,V.mul(y.d,t)),d=V.unit([at[0]-e[0],at[1]-e[1],0]),far=(at[0]-e[0])*d[0]+(at[1]-e[1])*d[1];return strokes.map(s=>({id:s.id,pts:s.pts.map(p=>{const r=cam.ray(p[0],p[1]);return V.add(r.o,V.mul(r.d,far/(r.d[0]*d[0]+r.d[1]*d[1])))})}))}
export function lined(cam,strokes){let all=0,good=0,bent=0,turns=0;for(const s of strokes){let was=null;for(const [a,b] of runs(s.pts,6)){const p=s.pts[a],q=s.pts[b],l=hyp(q[0]-p[0],q[1]-p[1]);all+=l;const w=Math.atan2(q[1]-p[1],q[0]-p[0]);if(l>18){if(was!==null){const t=Math.abs(Math.atan2(Math.sin(w-was),Math.cos(w-was)));turns++;if(t>.2&&t<1.05)bent++}was=w}if(l<45)continue;const y=cam.ray((p[0]+q[0])/2,(p[1]+q[1])/2),M=V.add(y.o,V.mul(y.d,40));
  if(AX.some(ax=>{const u=cam.at(V.add(M,V.mul(ax,.5))),v=cam.at(V.sub(M,V.mul(ax,.5)));if(!u||!v)return false;const d=[u[0]-v[0],u[1]-v[1]],L=hyp(...d);return L>1e-3&&Math.acos(Math.min(1,Math.abs(d[0]*(q[0]-p[0])+d[1]*(q[1]-p[1]))/L/l))<.3}))good+=l}}if(thin(strokes))return true;
  return all>60&&good/all>.7&&!(turns>3&&bent/turns>.5)}
// Relative depths of the corners: the least disagreement with "each line runs along its direction"
function shape(n,links,rays,pins=null){const K=Array.from({length:n},()=>new Float64Array(n));for(const {i,j,k,w} of links){const a=rays[i],b=rays[j];let aa=0,bb=0,ab=0;for(let c=0;c<3;c++)if(c!==k){aa+=a[c]*a[c];bb+=b[c]*b[c];ab+=a[c]*b[c]}K[i][i]+=w*aa;K[j][j]+=w*bb;K[i][j]-=w*ab;K[j][i]-=w*ab}
  if(pins){const A=Array.from({length:n},(_,r)=>[...Array.from({length:n},(_,c)=>K[r][c]+(r===c?1e-9+(pins[r]?.w||0):0)),(pins[r]?.w||0)*(pins[r]?.z||0)]);return gauss(A)}
  // Hold the first corner at 1 and solve for the rest
  const m=n-1,D=gauss(Array.from({length:m},(_,r)=>[...Array.from({length:m},(_,c)=>K[r+1][c+1]+(r===c?1e-9:0)),-K[r+1][0]]));return D&&[1,...D]}
function gauss(A){const m=A.length;for(let c=0;c<m;c++){let p=c;for(let r=c+1;r<m;r++)if(Math.abs(A[r][c])>Math.abs(A[p][c]))p=r;[A[c],A[p]]=[A[p],A[c]];if(Math.abs(A[c][c])<1e-14)return null;for(let r=0;r<m;r++)if(r!==c){const f=A[r][c]/A[c][c];for(let q=c;q<=m;q++)A[r][q]-=f*A[c][q]}}
  return A.map((r,c)=>r[m]/r[c])}
// Where does a drawing touch what is there? Every corner votes for a distance, loose ends most.
function options({cam,N,G,links,rays,D},E,depth){
  const votes=[];N.forEach((n,i)=>{const mine=G.filter(g=>g.i===n||g.j===n),ks=new Set(mine.map(g=>g.k)),way=mine.map(g=>{const o=g.i===n?g.j:g.i,l=hyp(o.x-n.x,o.y-n.y)||1;return [(o.x-n.x)/l,(o.y-n.y)/l]}),free=ks.size===1&&way.every(w=>w[0]*way[0][0]+w[1]*way[0][1]>0);for(const h of near(cam,E,depth,[n.x,n.y],16))votes.push({s:Math.log(h.z/D[i]),i,w:(1-h.g/24)*Math.min(1,.15+h.e.l/14)*(ks.has(h.e.k)?1.4:1)*(free?1:.3),z:h.z,free})});
  const tries=[];for(const v of votes){const by={};let a=0,b=0;for(const q of votes){const e=(q.s-v.s)/.035;if(Math.abs(e)<2.5){const w=q.w*Math.exp(-e*e/2);by[q.i]=Math.max(by[q.i]||0,w);a+=w*q.s;b+=w}}tries.push({w:Object.values(by).reduce((a,b)=>a+b,0),s:a/b,n:Object.keys(by).length})}
  tries.sort((a,b)=>b.w-a.w);const pick=[];for(const t of tries)if(pick.length<8&&!pick.some(q=>Math.abs(q.s-t.s)<.04))pick.push(t);
  // Every loose end is pinned to the edge it touches, and the rest follows.
  for(const t of pick){const k=Math.exp(t.s),pins=N.map((n,i)=>{let b=null;for(const v of votes)if(v.i===i&&v.free&&Math.abs(v.s-t.s)<.2){const w=v.w*Math.exp(-(((v.s-t.s)/.12)**2)/2);if(!b||w>b.q)b={q:w,w:40*v.w,z:v.z}}return b});
    let q=pins.some(Boolean)?shape(N.length,links,rays,pins):null;if(!q||q.some(d=>!(d>.3)))q=D.map(d=>d*k);t.D=q;
    let e=0,n=0;for(const l of links){const a=V.mul(rays[l.i],q[l.i]),b=V.mul(rays[l.j],q[l.j]),d=V.sub(b,a),L=hyp(...d)||1;e+=l.l*Math.sqrt(Math.max(0,1-(d[l.k]/L)**2));n+=l.l}t.off=e/n;t.loose=pins.filter(Boolean).length;t.w=(pins.reduce((a,b)=>a+(b?b.q:0),0)||t.w*.3)*Math.exp(-t.off/.12)}
  return pick.sort((a,b)=>b.w-a.w)}
export function wire(cam,strokes,edges,depth){
  const E=edges.map(e=>({...e,p:[cam.at(e.a),cam.at(e.b)]})).filter(e=>e.p[0]&&e.p[1]&&e.p[0][2]>.3&&e.p[1][2]>.3),eye=cam.pose.position,segs=[];
  for(const s of strokes)for(const [a,b] of runs(s.pts)){const p=s.pts[a],q=s.pts[b],l=hyp(q[0]-p[0],q[1]-p[1]);if(l<26)continue;
    const m=[(p[0]+q[0])/2,(p[1]+q[1])/2],y=cam.ray(...m),M=V.add(y.o,V.mul(y.d,40)),an=AX.map((ax,k)=>{const u=cam.at(V.add(M,V.mul(ax,.5))),v=cam.at(V.sub(M,V.mul(ax,.5)));if(!u||!v)return 9;const d=[u[0]-v[0],u[1]-v[1]],L=hyp(...d);if(L<1)return 9;return Math.acos(Math.min(1,Math.abs(d[0]*(q[0]-p[0])+d[1]*(q[1]-p[1]))/L/l))});
    const k=an.indexOf(Math.min(...an)),o=[...an].sort((a,b)=>a-b);segs.push({s,a,b,p,q,l,k:an[k]<Math.min(.3,.1+7/l)?k:-1,sure:o[1]-o[0]})}
  const good=segs.filter(g=>g.k>=0);if(!good.length)return [];
  // Corners: ends of lines that come together
  const nodes=[];for(const g of [...good].sort((a,b)=>b.l-a.l))for(const e of ['p','q']){let n=nodes.map(n=>[n,hyp(n.x-g[e][0],n.y-g[e][1])]).sort((a,b)=>a[1]-b[1])[0];if(!n||n[1]>19){n=[{x:0,y:0,w:0}];nodes.push(n[0]);n[0].x=g[e][0];n[0].y=g[e][1]}n=n[0];const w=g.l;n.x=(n.x*n.w+g[e][0]*w)/(n.w+w);n.y=(n.y*n.w+g[e][1]*w)/(n.w+w);n.w+=w;g[e==='p'?'i':'j']=n}
  const up=n=>{while(n.up)n=n.up;return n};for(const g of good){const a=up(g.i),b=up(g.j);if(a!==b)a.up=b}
  const out=[];for(const root of new Set(nodes.map(up))){const N=nodes.filter(n=>up(n)===root),G=good.filter(g=>up(g.i)===root&&g.i!==g.j);if(!G.length)continue;
    const rays=N.map(n=>cam.ray(n.x,n.y).d),links=G.map(g=>({i:N.indexOf(g.i),j:N.indexOf(g.j),k:g.k,l:g.l,w:Math.min(1,g.l/100)*(g.sure>.12?1:.25)/Math.max(.05,(g.l/400)**2)})),D=shape(N.length,links,rays);if(!D||D.some(d=>!(d>0)))continue;
    const part={cam,N,G,links,rays,D,strokes:[...new Set(G.map(g=>g.s))],set(t){this.pick=t;N.forEach((n,i)=>n.P=V.add(eye,V.mul(rays[i],t.D[i])));this.corners=N.map(n=>n.P);this.lines=G.map(g=>({g,a:g.i.P,b:g.j.P,k:g.k}));this.touch=t.n;return this}};
    part.tries=options(part,E,depth);if(part.tries.length)part.set(part.tries[0]);out.push(part)}
  return out}
// The pen line itself, laid on the straight lines found for it
export function lay(cam,s,parts){const L=parts.flatMap(p=>p.lines).filter(l=>l.g.s===s);if(!L.length)return null;const o=cam.pose.position;
  return s.pts.map((q,i)=>{const l=L.reduce((a,b)=>{const f=l=>i<l.g.a?l.g.a-i:i>l.g.b?i-l.g.b:0;return f(b)<f(a)?b:a}),y=cam.ray(q[0],q[1]);
    // The plane through this line that faces the eye
    const u=AX[l.k],m=V.mul(V.add(l.a,l.b),.5),e=V.sub(m,o),n=V.sub(e,V.mul(u,V.dot(e,u))),t=V.dot(V.sub(m,y.o),n)/V.dot(y.d,n);return t>0?V.add(y.o,V.mul(y.d,t)):null})}

// How well the lines of one drawing lie along lines of others, 0 to 1
function agree(p,others){let a=0,n=0;for(const l of p.lines){n+=l.g.l;let best=9;for(const o of others)for(const m of o.lines){if(m.k!==l.k)continue;const [i,j]=[0,1,2].filter(k=>k!==l.k),c=V.mul(V.add(l.a,l.b),.5),d=V.mul(V.add(m.a,m.b),.5),lo=Math.max(Math.min(l.a[l.k],l.b[l.k]),Math.min(m.a[l.k],m.b[l.k])),hi=Math.min(Math.max(l.a[l.k],l.b[l.k]),Math.max(m.a[l.k],m.b[l.k]));best=Math.min(best,hyp(c[i]-d[i],c[j]-d[j])+Math.max(0,lo-hi))}a+=l.g.l*Math.exp(-best*best/4.5)}return n?a/n:0}
// Settle the distances of all drawings together. Lines drawn in other views count as edges too.
const SURE=.3;
export function settle(parts){
  const placed=p=>p.pick&&(p.pick.w>=SURE&&p.pick.loose>0||p.shared>.45);
  const choose=()=>{for(let turn=0;turn<3;turn++){let moved=false;for(const p of parts){if(!p.tries.length)continue;const o=parts.filter(q=>q.cam!==p.cam&&placed(q));let best=null;for(const t of p.tries){p.set(t);const g=agree(p,o),w=Math.min(1.5,t.w)+(g>.35?1.6*g:0);if(!best||w>best.w)best={w,t}}if(best.t!==p.last){moved=true;p.last=best.t}p.set(best.t);p.shared=o.length?agree(p,o):0}if(!moved)break}};
  choose();
  for(const p of parts){const lines=parts.filter(q=>q.cam!==p.cam&&placed(q)&&q.pick.w>=SURE).flatMap(q=>q.lines).filter(l=>l.g.l>40).map(l=>({a:l.a,b:l.b,k:l.k,l:12,p:[p.cam.at(l.a),p.cam.at(l.b)]})).filter(e=>e.p[0]&&e.p[1]&&e.p[0][2]>.3&&e.p[1][2]>.3);
    if(p.pick?.w<1||!p.pick)for(const t of options(p,lines,()=>1e9))p.tries.push({...t,w:t.w*.6,other:true})}
  choose();for(const p of parts)p.sure=!!placed(p);return parts}
