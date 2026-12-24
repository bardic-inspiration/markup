// Places near-straight strokes in space: an axis from the vanishing points, a depth from the model, the rest from what they touch.
export const V={add:(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub:(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul:(a,k)=>[a[0]*k,a[1]*k,a[2]*k],
 dot:(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],cross:(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],len:a=>Math.hypot(...a)};
V.unit=a=>V.mul(a,1/(V.len(a)||1));
export function camera(p,size){
  const f=V.unit(V.sub(p.target,p.position)),r=V.unit(V.cross(f,p.up)),u=V.cross(r,f),persp=p.projection==='perspective';
  const h=persp?Math.tan(p.fov_deg*Math.PI/360):p.height/2,[W,H]=size,a=p.aspect;
  return {pose:p,size,f,r,u,persp,
    ray(x,y){const c=V.add(V.mul(r,(2*x/W-1)*h*a),V.mul(u,(1-2*y/H)*h));return persp?{o:p.position,d:V.add(f,c)}:{o:V.add(p.position,c),d:f}},
    at(q){const v=V.sub(q,p.position),z=V.dot(v,f),k=persp?z:1;if(persp&&z<1e-6)return null;return [(V.dot(v,r)/(h*a*k)+1)*W/2,(1-V.dot(v,u)/(h*k))*H/2,z]},
    // Screen direction, at a pixel, of a line running along d.
    way(x,y,d){const q=this.ray(x,y),P=V.add(q.o,V.mul(q.d,30)),s=this.at(P),e=this.at(V.add(P,V.mul(d,.01)));const w=[e[0]-s[0],e[1]-s[1]],l=Math.hypot(...w);return l<1e-7?null:[w[0]/l,w[1]/l]}};
}
// The point of the line P + s·D nearest to a ray.
export function onLine(P,D,{o,d}){const w=V.sub(P,o),a=V.dot(D,D),b=V.dot(D,d),c=V.dot(d,d),q=a*c-b*b;if(Math.abs(q)<1e-12)return null;return V.add(P,V.mul(D,(b*V.dot(d,w)-c*V.dot(D,w))/q))}
const AXES=[[1,0,0],[0,1,0],[0,0,1]];
// strokes: [{id, pts:[[x,y],...]}]; edges: flat xyz pairs; depthAt(x,y): distance to the model along the ray, or Infinity.
export function lift(cam,strokes,edges,depthAt,o={}){
  const T={turn:5,near:9,gap:40,join:20,...o},out=new Map();
  const S=strokes.map(s=>{const a=s.pts[0],b=s.pts[s.pts.length-1],v=[b[0]-a[0],b[1]-a[1]],l=Math.hypot(...v),w=[v[0]/l,v[1]/l];
    const bow=Math.max(...s.pts.map(p=>Math.abs((p[0]-a[0])*w[1]-(p[1]-a[1])*w[0])));
    const straight=l>45&&bow<Math.max(5,l*.04);const m=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    let axes=[];if(straight)axes=AXES.map((d,i)=>{const g=cam.way(m[0],m[1],d);return {i,off:g?Math.acos(Math.min(1,Math.abs(g[0]*w[0]+g[1]*w[1])))*180/Math.PI:90}}).filter(x=>x.off<T.turn).sort((x,y)=>x.off-y.off);
    return {...s,w0:s.w,a,b,l,w,m,straight,axes}});
  const E=[];
  for(let i=0;i<edges.length;i+=6){const p=[edges[i],edges[i+1],edges[i+2]],q=[edges[i+3],edges[i+4],edges[i+5]],d=V.sub(q,p),L=V.len(d);if(L<1.5)continue;
    const ax=AXES.findIndex(v=>Math.abs(V.dot(v,d))/L>.9995);if(ax<0)continue;const A=cam.at(p),B=cam.at(q);if(!A||!B)continue;E.push({p,q,ax,A,B,L})}
  const place=(s,P,ax,how)=>{const D=AXES[ax],a=onLine(P,D,cam.ray(...s.a)),b=onLine(P,D,cam.ray(...s.b));if(a&&b)out.set(s.id,{a,b,axis:ax,how})};
  // 1. Strokes that carry on an edge of the model take its depth.
  // Only heavy lines may lead; hatching follows them.
  for(const s of S)if((s.w0??4)>=3)for(const {i:ax} of s.axes){let best=null;
    for(const e of E){if(e.ax!==ax)continue;
      const n=[-s.w[1],s.w[0]],off=p=>Math.abs((p[0]-s.m[0])*n[0]+(p[1]-s.m[1])*n[1]),al=p=>(p[0]-s.m[0])*s.w[0]+(p[1]-s.m[1])*s.w[1];
      const [u,v]=[al(e.A),al(e.B)].sort((x,y)=>x-y),lo=Math.max(u,-s.l/2),hi=Math.min(v,s.l/2),gap=Math.max(0,lo-hi);if(gap>T.gap)continue;
      // How far the stroke is from the edge where they meet.
      const ta=(Math.max(-s.l/2,Math.min(s.l/2,(lo+hi)/2)))+s.l/2,X=[s.a[0]+s.w[0]*ta,s.a[1]+s.w[1]*ta];
      const dx=[e.B[0]-e.A[0],e.B[1]-e.A[1]],dl=Math.hypot(...dx);if(dl<8)continue;const d=Math.abs((X[0]-e.A[0])*dx[1]-(X[1]-e.A[1])*dx[0])/dl;if(d>T.near)continue;
      const t=Math.max(.02,Math.min(.98,((X[0]-e.A[0])*dx[0]+(X[1]-e.A[1])*dx[1])/dl/dl)),Q=[e.A[0]+dx[0]*t,e.A[1]+dx[1]*t],P=onLine(e.p,V.sub(e.q,e.p),cam.ray(...Q)),z=cam.at(P)[2];
      // Skip edges the model hides from here.
      const seen=Math.max(...[[0,0],[3,0],[-3,0],[0,3],[0,-3]].map(k=>depthAt(Q[0]+k[0],Q[1]+k[1])));if(z>seen*1.01+.1)continue;
      const score=d+gap*.2+z*.05-Math.min(e.L,10)*.3;if(!best||score<best.score)best={score,P:e.p}}
    if(best){place(s,best.P,ax,'edge');break}}
  // 2. Strokes that touch a placed one share its point there.
  const heavy=new Set(S.filter(s=>(s.w0??4)>=3).map(s=>s.id));
  const touch=(p,q)=>{let best=null;for(const [id,r] of out){if(id===q||!heavy.has(id))continue;const A=cam.at(r.a),B=cam.at(r.b),d=[B[0]-A[0],B[1]-A[1]],l2=d[0]**2+d[1]**2,t=Math.max(0,Math.min(1,((p[0]-A[0])*d[0]+(p[1]-A[1])*d[1])/l2)),g=Math.hypot(p[0]-A[0]-t*d[0],p[1]-A[1]-t*d[1]);
      if(g<T.join&&(!best||g<best.g)){const Q=[A[0]+d[0]*t,A[1]+d[1]*t];best={g,P:onLine(r.a,V.sub(r.b,r.a),cam.ray(...Q))}}}return best};
  for(let go=true;go;){go=false;let pick=null;
    for(const s of S){if(out.has(s.id)||!s.straight)continue;const a=touch(s.a,s.id),b=touch(s.b,s.id);
      // Touching two placed strokes settles a line that has no axis of its own.
      if((!heavy.has(s.id)||!s.axes.length)&&a&&b&&V.len(V.sub(a.P,b.P))>.3){pick={s,a,b};break}
      const t=a||b;if(t&&s.axes.length&&heavy.has(s.id)&&(!pick||s.l>pick.s.l))pick={s,t}}
    if(pick?.a){out.set(pick.s.id,{a:pick.a.P,b:pick.b.P,axis:null,how:'between'});go=true}
    else if(pick){place(pick.s,pick.t.P,pick.s.axes[0].i,'joined');go=out.has(pick.s.id)}}
  return out;
}

// One pen movement can go round several corners. Cut it there, so each side can be placed by itself.
export function cut(s){
  const p=s.pts,n=p.length;if(n<3)return [s];
  const all=Math.hypot(Math.max(...p.map(q=>q[0]))-Math.min(...p.map(q=>q[0])),Math.max(...p.map(q=>q[1]))-Math.min(...p.map(q=>q[1])));
  const tol=Math.max(6,all*.045),keep=[0,n-1],todo=[[0,n-1]];
  while(todo.length){const [a,b]=todo.pop(),A=p[a],B=p[b],d=[B[0]-A[0],B[1]-A[1]],l=Math.hypot(...d);let w=tol,at=-1;
    for(let i=a+1;i<b;i++){const o=l<1?Math.hypot(p[i][0]-A[0],p[i][1]-A[1]):Math.abs((p[i][0]-A[0])*d[1]-(p[i][1]-A[1])*d[0])/l;if(o>w){w=o;at=i}}
    if(at>0){keep.push(at);todo.push([a,at],[at,b])}}
  keep.sort((a,b)=>a-b);
  // Drop cuts that are not really corners.
  for(let i=1;i<keep.length-1;){const [A,B,C]=[p[keep[i-1]],p[keep[i]],p[keep[i+1]]],l=Math.hypot(C[0]-A[0],C[1]-A[1])||1;
    Math.abs((B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0]))/l<tol?keep.splice(i,1):i++}
  const parts=keep.slice(1).map((k,i)=>({...s,id:s.id+'/'+i,pts:p.slice(keep[i],k+1)}));
  const long=q=>Math.hypot(q.pts.at(-1)[0]-q.pts[0][0],q.pts.at(-1)[1]-q.pts[0][1])>45;
  return parts.length>1&&parts.length<7&&parts.every(long)?parts:[s];
}
