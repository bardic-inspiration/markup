// Which object does a new stroke belong to? Decided once, when the pen lifts, and never revisited,
// so drawing something later can't pull an earlier object apart or swallow it.
const box=p=>{const x=p.map(q=>q[0]),y=p.map(q=>q[1]);return {l:Math.min(...x),r:Math.max(...x),t:Math.min(...y),b:Math.max(...y)}};
const seg=(p,a,b)=>{const d=[b[0]-a[0],b[1]-a[1]],t=Math.max(0,Math.min(1,((p[0]-a[0])*d[0]+(p[1]-a[1])*d[1])/(d[0]**2+d[1]**2||1)));return Math.hypot(p[0]-a[0]-t*d[0],p[1]-a[1]-t*d[1])};
export const gap=(s,o)=>{let g=Infinity;for(const m of o)for(const [a,b] of [[s.pts,m.pts],[m.pts,s.pts]])for(const p of a)for(let i=1;i<b.length;i++)g=Math.min(g,seg(p,b[i-1],b[i]));return g};
// A small closed loop, the way people draw a head.
export function loop(s){const b=box(s.pts),w=b.r-b.l,h=b.b-b.t,a=s.pts[0],z=s.pts.at(-1),long=Math.max(w,h);if(long<6||w/h<.45||w/h>2.2)return null;
  let area=0,len=0;for(let i=0;i<s.pts.length;i++){const p=s.pts[i],q=s.pts[(i+1)%s.pts.length];area+=p[0]*q[1]-q[0]*p[1];if(i)len+=Math.hypot(p[0]-s.pts[i-1][0],p[1]-s.pts[i-1][1])}
  return Math.hypot(a[0]-z[0],a[1]-z[1])<long*.6&&Math.abs(area/2)>w*h*.35&&len<long*5.5?{...b,w,h,size:long,x:(b.l+b.r)/2,y:(b.t+b.b)/2}:null}
// Many people draw a whole figure in one line, starting (or ending) with the head. Find that first lap.
export function lap(s){
  const all=box(s.pts),H=all.b-all.t,W=all.r-all.l;if(s.pts.length<8)return null;
  for(const p of [s.pts,[...s.pts].reverse()]){let l=1e9,r=-1e9,t=1e9,b=-1e9,len=0;
    for(let i=0;i<p.length;i++){const q=p[i];l=Math.min(l,q[0]);r=Math.max(r,q[0]);t=Math.min(t,q[1]);b=Math.max(b,q[1]);if(i)len+=Math.hypot(q[0]-p[i-1][0],q[1]-p[i-1][1]);const w=r-l,h=b-t,z=Math.max(w,h);
      if(z>H*.5||z>Math.max(H,W)*.5)break;
      if(i>5&&z>8&&len>z*2.1&&Math.hypot(q[0]-p[0][0],q[1]-p[0][1])<z*.4&&w/h>.4&&w/h<2.4){if(t>all.t+H*.16)break;return {l,r,t,b,w,h,size:z,x:(l+r)/2,y:(t+b)/2,id:s.id,tidy:true,within:true}}}}
  return null}
// The head: that lap, or a small mark at the very top with the body starting below it. It needn't be a tidy loop.
export function headOf(o){const all=box(o.flatMap(s=>s.pts)),H=all.b-all.t;let best=null;
  for(const s of o){const l=loop(s),b=box(s.pts),w=b.r-b.l,h=b.b-b.t,size=Math.max(w,h),y=(b.t+b.b)/2;
    const inner=size>H*.42||!l?lap(s):null;if(inner&&inner.size<H*.5&&inner.y<all.t+H*.3){if(!best||!best.tidy||inner.size>best.size*1.3)best=inner;continue}
    if(size<6||size>H*.42||y>all.t+H*.3)continue;
    const rest=o.filter(q=>q!==s).flatMap(q=>q.pts);if(rest.length&&!l&&rest.filter(p=>p[1]<b.t+h*.4).length>rest.length*.08)continue;
    const c={...(l||{...b,w,h,size,x:(b.l+b.r)/2,y}),id:s.id,tidy:!!l};if(!best||c.tidy>best.tidy||c.tidy===best.tidy&&c.size>best.size)best=c}return best}
export function person(o){const h=headOf(o);if(!h||o.length<2&&!h.within)return false;
  const all=box(o.flatMap(s=>s.pts)),rest=o.flatMap(s=>s.id===h.id&&!h.within?[]:s.pts).filter(p=>!h.within||p[1]>h.b);if(!rest.length)return false;
  const body=box(rest),k=(all.b-all.t)/h.size;
  return k>1.9&&k<16&&h.x>body.l-h.size*.6&&h.x<body.r+h.size*.6&&body.r-body.l<(all.b-all.t)*1.35&&body.b-body.t>(all.b-all.t)*.4}
// Take apart an object that holds several whole figures, each drawn in one line.
export function people(o){const out=[];let cur=null;for(const s of o){const h=lap(s),c=cur&&headOf(cur);if(cur&&c&&h&&person([s])&&Math.hypot(h.x-c.x,h.y-c.y)>(h.size+c.size)*.42)out.push(cur=[s]);else if(cur)cur.push(s);else out.push(cur=[s])}return out}
// s: the new stroke, with start and end times. object: the one last drawn or tapped.
export function belongs(s,object,{held=false,reach=26,rest=4000}={}){
  if(!object?.length)return false;if(held)return true;                       // Tapped: everything goes in until another is chosen.
  const last=object.at(-1),wait=(s.t0??0)-(last.t1??0);if(wait>rest)return false;
  const own=lap(s),had=headOf(object);if(own&&had&&person([s])&&Math.hypot(own.x-had.x,own.y-had.y)>(own.size+had.size)*.42)return false; // A whole new figure.
  const all=box(object.flatMap(q=>q.pts)),n=box(s.pts),H=all.b-all.t,W=all.r-all.l,sh=n.b-n.t,sw=n.r-n.l,big=Math.max(H,W,sh,sw);
  // How near counts as near depends on how big the drawing is.
  // A head often floats free of its body, so a small first mark reaches farther down.
  const alone=Math.max(H,W)<Math.max(sh,sw)*.5&&(n.l+n.r)/2>all.l-Math.max(H,W)*1.5&&(n.l+n.r)/2<all.r+Math.max(H,W)*1.5&&n.b>all.b?Math.max(H,W)*2.6+reach:0;
  if(gap(s,object)>Math.max(reach,big*.13,alone))return false;
  if(!person(object))return true;
  const h=headOf(object),size=Math.max(sw,sh),x=(n.l+n.r)/2,y=(n.t+n.b)/2,r=size/h.size,aside=Math.abs(x-h.x);
  // A second head at about the same level starts a second person, and so does a second body beside the first.
  if(r>.35&&r<2.8&&Math.hypot(x-h.x,y-h.y)>(size+h.size)*.55&&(loop(s)?y<h.y+H*.4:y<h.y+h.size*.8)&&(aside>h.size*.7||y<h.y-h.size))return false;
  if(sh>H*.5&&aside>Math.max(h.size*1.5,W*.55))return false;
  return true;
}
