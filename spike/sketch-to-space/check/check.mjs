// Runs the placement code on the captured sketches and compares it with fixtures/expected.json.
//   node spike/sketch-to-space/check/check.mjs
// No browser and no packages. Exits with 1 if something moved further than its tolerance.
import {readFileSync} from "node:fs";
import {camera} from "../prototype/lift.js";
import {wire,straight,settle,lined} from "../prototype/wire.js";
import {stack} from "../prototype/stack.js";
import {probe,group,notes} from "../prototype/stand.js";
import {floors} from "../prototype/person.js";

const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),"utf8"));
const M=read("../prototype/model.json"),INK=read("../prototype/ink.json"),F=read("../fixtures/sketches.json"),want=read("../fixtures/expected.json");

/* The model, from its packed form */
const u16=s=>{const b=Buffer.from(s,"base64");return new Uint16Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length))};
const q=u16(M.v),tri=u16(M.i),eds=u16(M.e),lo=M.box.min,hi=M.box.max;
const P=Array.from({length:q.length/3},(_,i)=>[0,1,2].map(k=>lo[k]+q[i*3+k]/65535*(hi[k]-lo[k])));
const ends=Float32Array.from([...eds].flatMap(i=>P[i])),edges=straight(ends),floor=floors(i=>P[i],tri,M.box);

/* Distance to the model at every pixel. The prototype asks the graphics card; this does it by hand. */
function depthOf(cam){
  const [W,H]=cam.size,D=new Float32Array(W*H).fill(Infinity),near=.3,dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],z=p=>dot(p.map((v,k)=>v-cam.pose.position[k]),cam.f);
  const draw=T=>{const [A,B,C]=T.map(p=>cam.at(p)),area=(B[0]-A[0])*(C[1]-A[1])-(C[0]-A[0])*(B[1]-A[1]);if(Math.abs(area)<1e-9)return;
    const x0=Math.max(0,Math.floor(Math.min(A[0],B[0],C[0]))),x1=Math.min(W-1,Math.ceil(Math.max(A[0],B[0],C[0]))),y0=Math.max(0,Math.floor(Math.min(A[1],B[1],C[1]))),y1=Math.min(H-1,Math.ceil(Math.max(A[1],B[1],C[1])));
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const X=x+.5,Y=y+.5,u=((B[0]-X)*(C[1]-Y)-(C[0]-X)*(B[1]-Y))/area,v=((C[0]-X)*(A[1]-Y)-(A[0]-X)*(C[1]-Y))/area,w=1-u-v;if(u<0||v<0||w<0)continue;
      const d=1/(u/A[2]+v/B[2]+w/C[2]);if(d<D[y*W+x])D[y*W+x]=d}};
  for(let i=0;i<tri.length;i+=3){const p=[P[tri[i]],P[tri[i+1]],P[tri[i+2]]],s=p.map(z);if(s.every(v=>v<near))continue;if(s.every(v=>v>=near)){draw(p);continue}
    const o=[];for(let k=0;k<3;k++){const a=p[k],b=p[(k+1)%3],za=s[k],zb=s[(k+1)%3];if(za>=near)o.push(a);if((za>=near)!==(zb>=near))o.push(a.map((v,j)=>v+(b[j]-v)*(near-za)/(zb-za)))}for(let k=1;k+1<o.length;k++)draw([o[0],o[k],o[k+1]])}
  return (x,y)=>{x=Math.floor(x);y=Math.floor(y);return x<0||y<0||x>=W||y>=H?Infinity:D[y*W+x]}}

let bad=0;const ok=(name,got,aim,by)=>{const off=Math.abs(got-aim),pass=off<=by;if(!pass)bad++;console.log(`${pass?"ok  ":"FAIL"} ${name.padEnd(46)} ${got.toFixed(2).padStart(7)}  want ${aim} ± ${by}`)};
const is=(name,pass)=>{if(!pass)bad++;console.log(`${pass?"ok  ":"FAIL"} ${name}`)};
const pts=(a,n=3)=>Array.from({length:a.length/n},(_,i)=>a.slice(i*n,i*n+2));
const pct=(l,p)=>[...l].sort((a,b)=>a-b)[Math.min(l.length-1,Math.floor(l.length*p))];

/* The extension: straight lines, three views, no hint of what they are */
const part=want.scenes.find(s=>s.name==="Building extension"),parts=[],V={};
for(const name of part.views){const v=F.views.find(v=>v.name===name),cam=camera(v.pose,F.size),depth=depthOf(cam);V[name]={cam,depth};const by=new Map();
  for(const s of F.strokes.filter(s=>s.view===v.id))by.set(s.group,[...(by.get(s.group)||[]),{id:s.id,pts:pts(s.points)}]);
  for(const l of by.values()){is(`${name}, ${l.length} strokes read as straight lines`,lined(cam,l));for(const w of wire(cam,l,edges,depth))parts.push(Object.assign(w,{name}))}}
settle(parts);
is(`all ${parts.length} pieces placed`,parts.every(p=>p.sure));
const volume=new Set(part.parts.volume.strokes);
for(const p of parts){const ends=p.lines.filter(l=>l.g.l>40).flatMap(l=>[l.a,l.b]),z=ends.map(e=>e[2]),y=ends.map(e=>e[1]);
  if(p.strokes.some(s=>volume.has(s.id))){const m=part.parts.volume.measured;ok(`${p.name} volume, base height`,pct(z,.02),m.z[0],.8);ok(`${p.name} volume, top height`,pct(z,.9),m.z[1],1.3);ok(`${p.name} volume, hill end`,pct(y,.95),m.y[1],1.5)}
  else console.log(`     ${p.name} ${p.strokes.map(s=>s.id.slice(-6)).join(" ")}: x ${pct(ends.map(e=>e[0]),0).toFixed(1)}..${pct(ends.map(e=>e[0]),1).toFixed(1)}  y ${pct(y,0).toFixed(1)}..${pct(y,1).toFixed(1)}  z ${pct(z,0).toFixed(1)}..${pct(z,1).toFixed(1)}`)}
const roof=parts.find(p=>p.name==="View 11"&&p.strokes.some(s=>s.id==="m17980894636463")),x=roof.lines.flatMap(l=>[l.a[0],l.b[0]]);
ok("View 11 roof, far end",Math.min(...x),want.known.roof.x[0],.6);ok("View 11 roof, near end",Math.max(...x),want.known.roof.x[1],.6);

/* A clean frame drawn up from a roof corner: the corner is known exactly */
{const {cam,depth}=V["View 13"],K=[[490,625],[490,520],[640,508],[648,628]],line=[K[0]];for(let i=1;i<K.length;i++)for(let k=1;k<=14;k++)line.push([0,1].map(a=>K[i-1][a]+(K[i][a]-K[i-1][a])*k/14));
  const w=settle(wire(cam,[{id:"frame",pts:line}],edges,depth))[0],c=w.corners.reduce((a,b)=>Math.hypot(b[0]+20,b[1]+9,b[2]-6.37)<Math.hypot(a[0]+20,a[1]+9,a[2]-6.37)?b:a);
  is("a new frame is placed",w.sure);["x","y","z"].forEach((n,i)=>ok(`new frame, corner ${n}`,c[i],[-20,-9,6.37][i],.2))}

/* People and rings are not straight lines */
for(const name of ["View 7","View 9","View 10"]){const v=F.views.find(v=>v.name===name);is(`${name} is not read as straight lines`,!lined(camera(v.pose,F.size),F.strokes.filter(s=>s.view===v.id).map(s=>({pts:pts(s.points)}))))}

/* A level circle in the example, whose place is known */
{const k=want.known.court_water_ring,c=INK.find(v=>v.name===k.view),cam=camera(c.pose,c.size),depth=depthOf(cam),S=c.strokes.map((s,i)=>({...s,id:"c"+i,pts:pts(s.p)})),skip=notes(S),st=group(S.filter(s=>!skip.has(s.id))).map(g=>stack(cam,g,probe(cam,depth),floor)).filter(Boolean).sort((a,b)=>Math.max(...b.discs.map(d=>d.r))-Math.max(...a.discs.map(d=>d.r)))[0];
  if(!st)is("the court's water ring is found",false);else{ok("water ring, center x",st.at[0],k.center[0],.1);ok("water ring, center y",st.at[1],k.center[1],.1);ok("water ring, radius",Math.max(...st.discs.map(d=>d.r)),k.radius,.1)}}

console.log(bad?`\n${bad} failed`:"\nAll passed");process.exitCode=bad?1:0;
