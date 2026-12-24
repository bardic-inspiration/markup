import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {V,camera,onLine,lift,cut} from './lift.js';
import {probe,group,stand,push,notes} from './stand.js';
import {merge,outline} from './merge.js';
import {belongs,person as human,people as figuresIn,headOf} from './objects.js';
import {store} from './store.js';
import {wire,straight,settle as agreeOn,lay,lined,ground} from './wire.js';
import {stack,gather,build as raise,rests,carry} from './stack.js';
import {floors,read,match,settle,focal,BODY as SHAPE,TALL} from './person.js';
import {CROWD,SEATED,NEW1} from './crowd.js';

const $=id=>document.getElementById(id),FAR=400,BLUE='#2156ff',KEY=V.unit([-.42,-.62,.78]);
const note=$('load');

async function get(url,say){
  const r=await fetch(url);if(!r.ok)throw new Error(url);
  const rd=r.body.getReader(),parts=[];let n=0;
  for(;;){const {done,value}=await rd.read();if(done)break;parts.push(value);n+=value.length;if(say)note.textContent=`Loading the model, ${(n/1e6).toFixed(1)} MB`}
  return JSON.parse(await new Blob(parts).text());
}
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0)).buffer;

/* Matrices for a pose, the same ones the app uses */
function lens(cam,aspect,near=.3,far=FAR){
  const p=cam.pose,o=new THREE.Camera(),e=p.position,{r,u,f}=cam,h=cam.persp?Math.tan(p.fov_deg*Math.PI/360):p.height/2;
  o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false;
  o.matrixWorldInverse.set(...r,-V.dot(r,e),...u,-V.dot(u,e),-f[0],-f[1],-f[2],V.dot(f,e),0,0,0,1);
  o.matrixWorld.copy(o.matrixWorldInverse).invert();
  if(cam.persp)o.projectionMatrix.set(1/(h*aspect),0,0,0,0,1/h,0,0,0,0,(near+far)/(near-far),2*near*far/(near-far),0,0,-1,0);
  else o.projectionMatrix.set(1/(h*aspect),0,0,0,0,1/h,0,0,0,0,-2/(far-near),-(far+near)/(far-near),0,0,0,1);
  o.projectionMatrixInverse.copy(o.projectionMatrix).invert();return o;
}

const PACK=`vec4 pack(float v){vec4 e=fract(vec4(1.,255.,65025.,16581375.)*v);e-=e.yzww*vec4(1./255.,1./255.,1./255.,0.);return e;}`;
const OPEN=`float open(vec4 c){return dot(c,vec4(1.,1./255.,1./65025.,1./16581375.));}`;
const VERT=`uniform vec3 lo,span;varying vec3 w;void main(){w=lo+position*span;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`;

async function start(){
  const [M,INK,BODY,NEW]=await Promise.all([get('model.json',true),get('ink.json'),get('bodies.json'),get('added.json')]);
  const vs=new Uint16Array(bytes(M.v)),tri=new Uint16Array(bytes(M.i)),eds=new Uint16Array(bytes(M.e));
  const lo=M.box.min,span=V.sub(M.box.max,lo);
  const ends=new Float32Array(eds.length*3);
  for(let i=0;i<eds.length;i++)for(let k=0;k<3;k++)ends[i*3+k]=lo[k]+vs[eds[i]*3+k]/65535*span[k];

  const edges=straight(ends);let guess=false,modelled=false;
  const floor=floors(i=>[0,1,2].map(k=>lo[k]+vs[i*3+k]/65535*span[k]),tri,M.box);
  const gl=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
  gl.outputColorSpace=THREE.LinearSRGBColorSpace;gl.autoClear=false;gl.setPixelRatio(1);
  const U={lo:{value:new THREE.Vector3(...lo)},span:{value:new THREE.Vector3(...span)}};
  const at=new THREE.BufferAttribute(vs,3,true);
  const solid=new THREE.BufferGeometry().setAttribute('position',at).setIndex(new THREE.BufferAttribute(tri,1));
  const wires=new THREE.BufferGeometry().setAttribute('position',at).setIndex(new THREE.BufferAttribute(eds,1));

  /* Depth of the model from a camera, on the graphics card and as numbers */
  const deep=new THREE.ShaderMaterial({side:THREE.DoubleSide,uniforms:{...U,eye:{value:new THREE.Vector3()},fwd:{value:new THREE.Vector3()}},vertexShader:VERT,
    fragmentShader:`uniform vec3 eye,fwd;varying vec3 w;${PACK}void main(){gl_FragColor=pack(clamp(dot(w-eye,fwd)/${FAR}.,0.,.99999));}`});
  function survey(cam,W,H,read){
    const t=new THREE.WebGLRenderTarget(W,H,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,generateMipmaps:false});
    const s=new THREE.Scene(),m=new THREE.Mesh(solid,deep);m.frustumCulled=false;s.add(m);
    deep.uniforms.eye.value.set(...cam.pose.position);deep.uniforms.fwd.value.set(...cam.f);
    gl.setRenderTarget(t);gl.setClearColor(0xffffff,1);gl.clear();gl.render(s,lens(cam,W/H));
    let px=null;if(read){px=new Uint8Array(W*H*4);gl.readRenderTargetPixels(t,0,0,W,H,px)}
    gl.setRenderTarget(null);
    const depth=(x,y)=>{const i=Math.floor(x/cam.size[0]*W),j=H-1-Math.floor(y/cam.size[1]*H);if(i<0||j<0||i>=W||j>=H)return Infinity;
      const o=(j*W+i)*4,v=px[o]/255+px[o+1]/65025+px[o+2]/16581375;return v>.999?Infinity:v*FAR};
    return {tex:t.texture,depth};
  }
  const mat=cam=>{const o=lens(cam,cam.pose.aspect);return new THREE.Matrix4().multiplyMatrices(o.projectionMatrix,o.matrixWorldInverse)};
  const sunPose={projection:'parallel',position:V.add([0,0,0],V.mul(KEY,120)),target:[0,0,0],up:[0,1,0],height:116,aspect:1};
  const sunCam=camera(sunPose,[2048,2048]),sun=survey(sunCam,2048,2048);

  /* Views: a camera, its depth, its ink */
  const open=v=>{
    const cam=camera(v.pose,v.size),s=survey(cam,1600,1000,true),paper=document.createElement('canvas');[paper.width,paper.height]=v.size;
    const tex=new THREE.CanvasTexture(paper);tex.colorSpace=THREE.NoColorSpace;tex.anisotropy=8;tex.premultiplyAlpha=true;
    const strokes=v.strokes.map((q,i)=>({...q,id:'s'+i,pts:Array.from({length:q.p.length/3},(_,k)=>[q.p[k*3],q.p[k*3+1],q.p[k*3+2]])}));
    return {...v,cam,depth:s.depth,dtex:s.tex,mat:mat(cam),paper,tex,strokes,mine:[],look:probe(cam,s.depth),objects:[],notes:new Set()};
  };
  const views=INK.map(open);

  const skin=new THREE.ShaderMaterial({side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1,
    uniforms:{...U,cut:{value:99},key:{value:new THREE.Vector3(...KEY)},sunMat:{value:mat(sunCam)},sunTex:{value:sun.tex},sunEye:{value:new THREE.Vector3(...sunPose.position)},sunFwd:{value:new THREE.Vector3(...sunCam.f)},
      ink:{value:null},inkDepth:{value:null},inkMat:{value:new THREE.Matrix4()},inkEye:{value:new THREE.Vector3()},inkFwd:{value:new THREE.Vector3()},on:{value:0},eye:{value:new THREE.Vector3()}},
    vertexShader:VERT,
    fragmentShader:`uniform vec3 key,sunEye,sunFwd,inkEye,inkFwd,eye;uniform mat4 sunMat,inkMat;uniform sampler2D sunTex,ink,inkDepth;uniform float on,cut;varying vec3 w;${OPEN}
    void main(){if(w.z>cut)discard;vec3 n=normalize(cross(dFdx(w),dFdy(w)));if(dot(n,eye-w)<0.)n=-n;
      float sunny=max(dot(n,key),0.),lit=0.;vec4 q=sunMat*vec4(w+n*.09,1.);vec2 c=q.xy*.5+.5;float z=dot(w+n*.09-sunEye,sunFwd)/${FAR}.;
      for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)lit+=step(z,open(texture2D(sunTex,c+vec2(i,j)*.9/2048.))+.00018);lit/=9.;
      float g=.60+.17*(n.z*.5+.5)+.25*sunny*lit;vec3 col=vec3(min(g,.975));
      vec4 p=inkMat*vec4(w,1.);if(on>0.&&p.w>0.){vec2 t=p.xy/p.w*.5+.5;vec4 k=texture2D(ink,t);
        if(all(greaterThan(t,vec2(0.)))&&all(lessThan(t,vec2(1.)))){float d=dot(w-inkEye,inkFwd)/${FAR}.;
          float best=0.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)best=max(best,open(texture2D(inkDepth,t+vec2(float(i)/1600.,float(j)/1000.))));
          if(d<best*1.004+.0004)col=col*(1.-k.a*on)+k.rgb*on;}}
      gl_FragColor=vec4(col,1.);}`});
  const world=new THREE.Scene(),body=new THREE.Mesh(solid,skin);
  const hair=new THREE.LineSegments(wires,new THREE.ShaderMaterial({transparent:true,uniforms:{...U,cut:skin.uniforms.cut},vertexShader:VERT,fragmentShader:'uniform float cut;varying vec3 w;void main(){if(w.z>cut)discard;gl_FragColor=vec4(0.,0.,0.,.34);}'}));
  body.frustumCulled=hair.frustumCulled=false;const extra=new THREE.Group();world.add(body,hair,extra,new THREE.HemisphereLight(0xffffff,0xaaaaaa,3.4));{const l=new THREE.DirectionalLight(0xffffff,1.6);l.position.set(...KEY);world.add(l)}

  /* Thick lines in space. Parts behind the model stay, but faint. */
  function rope(group,segs,color,width){
    if(!segs.length)return;const g=new LineSegmentsGeometry().setPositions(segs.flat(2));
    for(const back of [false,true]){const m=new LineMaterial({color:new THREE.Color().setStyle(color,THREE.LinearSRGBColorSpace),linewidth:back?width*.7:width,transparent:true,opacity:back?.22:1,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
      if(back)m.depthFunc=THREE.GreaterDepth;const l=new LineSegments2(g,m);l.frustumCulled=false;l.renderOrder=back?1:3;group.add(l)}
  }
  const bodies=Object.fromEntries(Object.entries(BODY).map(([k,b])=>{const g=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(Float32Array.from(new Int16Array(bytes(b.v)),v=>v/1e4),3)).setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(b.i)),1));g.computeVertexNormals();g.userData.keep=true;return [k,g]}));
  const empty=g=>{for(const c of [...g.children]){if(!c.geometry?.userData.keep)c.geometry?.dispose();if(!c.geometry?.userData.keep||c.material?.transparent)c.material?.dispose();g.remove(c)}};

  /* A pane is a plain picture: the model through a camera, with marks drawn over it */
  class Pane{
    constructor(id){this.el=$(id);this.g=this.el.getContext('2d')}
    fit(ratio){const k=Math.min(devicePixelRatio||1,2),w=this.el.clientWidth,h=Math.round(w/ratio);this.el.style.height=h+'px';this.w=w;this.h=h;this.k=k;
      const W=Math.round(w*k),H=Math.round(h*k);if(this.el.width!==W||this.el.height!==H){this.el.width=W;this.el.height=H}}
    shoot(cam,group,ink,on,cut=99){
      skin.uniforms.cut.value=cut;
      const {width:W,height:H}=this.el;if(!W||!H)return;gl.setSize(W,H,false);
      empty2(extra);if(group)extra.add(group);
      const u=skin.uniforms;u.on.value=ink?on:0;u.eye.value.set(...cam.pose.position);
      if(ink){u.ink.value=ink.tex;u.inkDepth.value=ink.dtex;u.inkMat.value=ink.mat;u.inkEye.value.set(...ink.cam.pose.position);u.inkFwd.value.set(...ink.cam.f)}
      gl.setClearColor(new THREE.Color().setRGB(.886,.886,.886,THREE.LinearSRGBColorSpace),1);gl.clear();gl.render(world,lens(cam,W/H));
      this.g.setTransform(1,0,0,1,0,0);this.g.drawImage(gl.domElement,0,0);this.g.setTransform(this.k*this.w/cam.size[0],0,0,this.k*this.h/cam.size[1],0,0);this.px=cam.size[0]/this.w;
    }
  }
  const empty2=g=>{while(g.children.length)g.remove(g.children[0])};
  const pen=(g,s,px=0)=>{g.strokeStyle=s.c;g.lineCap=g.lineJoin='round';
    if(s.d){g.setLineDash([10,8]);g.lineWidth=s.w;g.beginPath();s.pts.forEach((p,i)=>i?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]));g.stroke();g.setLineDash([]);return}
    for(let i=1;i<s.pts.length;i++){const a=s.pts[i-1],b=s.pts[i];g.lineWidth=Math.max(px,s.w*(.55+(a[2]+b[2])*.45));g.beginPath();g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1]);g.stroke()}};

  const newGeo=new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(Float32Array.from(NEW.v),3)).setIndex(NEW.t).toNonIndexed();newGeo.computeVertexNormals();newGeo.userData.keep=true;
  const newer=new THREE.Mesh(newGeo,new THREE.MeshLambertMaterial({color:new THREE.Color().setStyle('#8fb0ee',THREE.LinearSRGBColorSpace),polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1})),newEdge=new THREE.EdgesGeometry(newGeo,20);newEdge.userData.keep=true;const newerEdge=new THREE.LineSegments(newEdge,new THREE.LineBasicMaterial({color:0x1c3f9c}));newer.frustumCulled=newerEdge.frustumCulled=false;
  /* First figure */
  const L=new Pane('left'),R=new Pane('right');
  let db={put(){},drop(){}},view=views[1],home=views[1],roof=false,ruler=false,people=[],mode='place',drawing=null,hover=null,picked=null;const inside=new THREE.Group(),others=new THREE.Group();
  const look={yaw:.85,pitch:.3,far:38,to:[-13,-24,4]};
  const eyeOf=(w=R.w,h=R.h)=>{const c=Math.cos(look.pitch),b=[Math.sin(look.yaw)*c,-Math.cos(look.yaw)*c,Math.sin(look.pitch)];
    return camera({projection:'perspective',position:V.add(look.to,V.mul(b,look.far)),target:look.to,up:[0,0,1],fov_deg:38,aspect:w/h},[w,h])};
  const all=v=>[...v.strokes,...v.mine,...(drawing&&v===view?[drawing]:[])],heavy=s=>s.w>=3;

  const lin=c=>new THREE.Color().setStyle(c,THREE.LinearSRGBColorSpace);
  /* Work out every object of a view. `fix` holds corrections people made, by stroke. */
  const fix=new Map(),PERSON=new Set(['person','seated','upright']);
  // The same drawing farther away is a bigger thing: place and size change together, and the sketch still fits.
  function sized(base,k){const E=base.view.cam,m=p=>push(E,p,k),x=E.persp?k:1;if(k===1)return {...base,k,base};
    return {...base,k,base,st:base.st&&{...base.st,at:m(base.st.at),level:m(base.st.at)[2],d:base.st.d*k,discs:base.st.discs.map(q=>({...q,at:m(q.at),r:q.r*k,d:q.d*k,thick:q.thick*k}))},strokes:base.strokes.map(s=>({...s,pts:s.pts.map(m)})),feet:base.feet.map(m),at:base.at&&m(base.at),box:base.box?.map(m),sides:base.sides?.map(n=>n*x),height:base.height&&base.height*x}}
  function solveObject(v,strokes,last){
    // Ink stays ink. It is read as a person or a thing only when someone says so.
    if(!guess&&strokes[0].mine&&v.cam.persp&&!strokes.some(s=>fix.get(s.id)?.as)){const k=strokes.map(s=>fix.get(s.id)?.k).find(Boolean)||1,was=v.laid?.get(strokes.map(s=>s.id).join());
      return {...(was&&was.k===k?was:{kind:'ink',strokes:[],feet:[],at:null,k}),view:v,members:strokes,key:strokes[0].id,as:null,mine:true}}
    const f=strokes.map(s=>fix.get(s.id)).find(Boolean)||{k:1,as:strokes[0].mine&&v.cam.persp&&human(strokes)?'person':null},E=v.cam;
    const said=strokes.map(s=>fix.get(s.id)).find(Boolean)?.as,st=E.persp&&(!said||said==='stand')?stack(E,strokes,v.look,floor):null;
    if(st)return sized({kind:'stack',st,feet:[],strokes:[],at:st.at,view:v,members:strokes,key:strokes[0].id,as:said??null,mine:!!strokes[0].mine},f.k);
    let r=f.as==='stand'?stand(E,strokes,v.look,{last}):null;
    if(PERSON.has(f.as)&&E.persp){const h=headOf(strokes),p=Object.assign(read(E,strokes,h,v.depth),{as:{seated:'sit',upright:'stand'}[f.as],pin:f.pin,apart:strokes.map(s=>apart.get(s.id)).find(Boolean)});
      return {kind:'person',feet:[],strokes:[],figure:p,at:null,view:v,members:strokes,key:strokes[0].id,k:1,as:f.as,pin:f.pin,mine:!!strokes[0].mine}}
    if(!r&&f.as!=='surface'){const free=f.as?null:stand(E,strokes,v.look,{last});
      // Feet on the ground outweigh a chance alignment with some edge in the distance.
      if(free?.feet.length)r=free;else{const on=lift(E,[...strokes.filter(heavy),...strokes.filter(s=>!heavy(s))].flatMap(cut),ends,v.depth);
        if([...on.values()].some(q=>q.how==='edge'&&(q.axis!==2||f.as)))r={kind:'attached',feet:[],strokes:[...on].map(([id,q])=>({id:id.split('/')[0],pts:[q.a,q.b]})),at:[...on.values()][0].a};
        else if(free)r=free}}
    r||=stand(E,strokes,v.look,{last,as:f.as});
    return sized({...r,view:v,members:strokes,key:strokes[0].id,as:f.as,mine:!!strokes[0].mine},f.k);
  }
  function solve(v,only){
    const fresh=v.objects.length===0||!only;if(fresh)v.notes=notes(v.strokes);
    const mine=[...v.mine,...(drawing&&v===view?[drawing]:[])],talk=notes(mine);
    const kept=fresh?group(v.strokes.filter(s=>!v.notes.has(s.id))).map(g=>solveObject(v,g,v.pose.target)):v.objects.filter(o=>!o.mine);
    let last=v.pose.target;const own=group(mine.filter(s=>!talk.has(s.id))).map(g=>{const o=solveObject(v,g,last);if(o.at)last=o.at;return o});
    v.objects=[...kept,...own];
  }
  /* Sketches of one thing from several views become one solid */
  let joined=[];const apart=new Map();
  function join(){
    people=match(views.map(v=>v.objects.filter(o=>o.kind==='person').map(o=>Object.assign(o.figure,{o}))).filter(l=>l.length),floor);people.forEach((p,i)=>{p.n=i+1;for(const f of p.seen)f.o.at=p.at});
    placeInk();assemble();
    joined=[];const free=views.flatMap(v=>v.view3===false?[]:v.objects.filter(o=>o.mine&&o.view.cam.persp&&o.at&&o.kind==='standing'&&(o.box||o.sides)).map(o=>({o,cam:v.cam,seen:outline(o.members),at:o.at}))).filter(q=>q.seen&&q.o.height>.5&&!q.o.members.some(s=>apart.has(s.id)));
    while(free.length){const first=free.shift(),set=[first];let best=null;
      for(let i=0;i<free.length;){const q=free[i],near=Math.hypot(q.at[0]-first.at[0],q.at[1]-first.at[1])<7;
        if(!near||set.some(s=>s.o.view===q.o.view)){i++;continue}
        const m=merge([...set,q],set.concat(q).reduce((a,s)=>a+s.at[2],0)/(set.length+1));
        if(m&&m.gap<(set.length>1?18:10)&&m.worst<90){set.push(q);best=m;free.splice(i,1)}else i++}
      if(best)joined.push({...best,objects:set.map(s=>s.o),c:first.o.members[0].c})}
  }
  /* Things built up from the ground, seen in one drawing or several */
  let things=[];const outer=o=>{const p=o.members.flatMap(s=>s.pts),x=p.map(q=>q[0]),y=p.map(q=>q[1]);return {l:Math.min(...x),r:Math.max(...x),t:Math.min(...y),b:Math.max(...y)}};
  function assemble(){
    things=[];const mine=[],lone=[];
    for(const v of views){const S=v.objects.filter(o=>o.kind==='stack');for(const o of v.objects)o.rides=null;
      for(const o of S){let st={...o.st,o};
        // Something drawn separately, but starting on this base, stands on it.
        for(const q of v.objects)if(o.mine&&q!==o&&q.mine&&q.kind!=='stack'&&!q.rides&&(q.kind!=='person'||(outer(q).b-outer(q).t)*st.d/focal(v.cam)>2.4)&&!q.members.some(s=>fix.get(s.id)?.as)&&rests(st,outer(q))){st={...carry(st,outer(q),q.members),o,rider:q};q.rides=o}
        (o.mine&&!o.members.some(s=>apart.has(s.id))?mine:lone).push(st)}}
    things=[...gather(mine),...lone.map(s=>raise([s]))];things.forEach((t,i)=>{t.n=i+1;t.mine=t.seen[0].o.mine;t.views=new Set(t.seen.map(s=>s.o.view)).size;
      // A head in any of the drawings makes it a figure
      t.figure=!!t.body&&t.seen.some(s=>{const up=(s.rider?.members||s.o.members.map(m=>({...m,pts:m.pts.filter(p=>p[1]<=s.cut)}))).filter(m=>m.pts.length>7);return s.shaft&&up.length&&!!headOf(up)?.tidy})})}
  /* Lines are placed by the building: they run along its directions and start on its edges. All views settle together. */
  const cache=new Map();
  function placeInk(){
    const parts=[];for(const v of views){const O=v.objects.filter(o=>o.kind==='ink'),L=O.filter(o=>lined(v.cam,o.members));if(!L.length)continue;const old=cache.get(v)||new Map(),now=new Map();cache.set(v,now);for(const o of L){const id=o.members.map(s=>s.id).join();now.set(id,old.get(id)||wire(v.cam,o.members,edges,v.depth))}parts.push(...[...now.values()].flat().map(p=>{p.last=null;p.shared=0;p.tries=p.tries.filter(t=>!t.other);if(p.tries.length)p.set(p.tries[0]);return p}))}
    agreeOn(parts);
    for(const v of views){v.laid=new Map();v.objects=v.objects.map(o=>{if(o.kind!=='ink')return o;const mine=parts.filter(p=>p.sure&&p.cam===v.cam),at=[];let got=o.members.map(s=>{const p=lay(v.cam,s,mine);if(!p)return null;at.push(...mine.flatMap(q=>q.lines).filter(l=>l.g.s===s).flatMap(l=>[l.a,l.b]));return {id:s.id,pts:p.filter(Boolean)}}).filter(Boolean),how='lines';
      // Free drawing that starts on the ground stands there, still as ink
      if(!got.length){const q=stack(v.cam,o.members,v.look,floor),e=v.cam.pose.position;if(q){const d=V.unit([q.at[0]-e[0],q.at[1]-e[1],0]),far=(q.at[0]-e[0])*d[0]+(q.at[1]-e[1])*d[1];
          got=o.members.map(s=>({id:s.id,pts:s.pts.map(p=>{const y=v.cam.ray(p[0],p[1]),t=!q.shaft||p[1]>q.cut?(y.d[2]<-.004?(q.at[2]-y.o[2])/y.d[2]:0):far/(y.d[0]*d[0]+y.d[1]*d[1]);return t>0?V.add(y.o,V.mul(y.d,t)):null}).filter(Boolean)}));at.push(...got.flatMap(s=>s.pts));how='ground'}}
      if(!got.length){const q=ground(v.cam,o.members,floor);if(q){got=q;at.push(...q.flatMap(s=>s.pts));how='ground'}}
      const lo=[0,1,2].map(k=>Math.min(...at.map(p=>p[k]))),hi=[0,1,2].map(k=>Math.max(...at.map(p=>p[k]))),base={...o,how:got.length?how:'none',strokes:got,at:got.length?V.mul(V.add(lo,hi),.5):null,lo,hi,touch:Math.max(0,...mine.filter(p=>p.strokes.some(s=>o.members.includes(s))).map(p=>p.touch)),shared:Math.max(0,...mine.filter(p=>p.strokes.some(s=>o.members.includes(s))).map(p=>p.shared||0))};
      const n=got.length?{...sized(base,o.k),lo,hi}:{...base,base};v.laid.set(o.members.map(s=>s.id).join(),n);return n})}}
  const thingOf=o=>o&&things.find(t=>t.seen.some(s=>s.o===o||s.rider===o));
  const whoOf=o=>people.find(p=>p.seen.some(f=>f.o===o));
  const jointOf=o=>joined.find(j=>j.objects.includes(o));
  const shown=()=>{const o=home.objects.slice();for(const v of views)for(const q of v.objects)if(q.mine&&!o.includes(q))o.push(q);if(view!==home)for(const q of view.objects)if(!o.includes(q))o.push(q);return o.filter(q=>!jointOf(q)&&!thingOf(q))};
  const showing=()=>things.filter(t=>t.mine||t.seen[0].o.view===home);
  function paper(v){const g=v.paper.getContext('2d');g.clearRect(0,0,...v.size);for(const s of all(v))pen(g,s,2.6);v.tex.needsUpdate=true}
  function put(to,objects,k){
    empty(to);const by=new Map(),col=c=>new THREE.Color().setStyle(c,THREE.LinearSRGBColorSpace);
    for(const o of objects){const ink=new Map(o.members.map(s=>[s.id,s]));
      for(const q of o.strokes){const s=ink.get(q.id);if(!s)continue;const n=s.c+'|'+(s.w>=3?3:1.6);const list=by.get(n)||[];by.set(n,list);for(let i=1;i<q.pts.length;i++)list.push([q.pts[i-1],q.pts[i]])}
      if(o.box){const u=[0,0,o.height],t=o.box.map(p=>V.add(p,u)),pos=[];const quad=(a,b,c,d)=>pos.push(...a,...b,...c,...a,...c,...d);
        for(let i=0;i<4;i++)quad(o.box[i],o.box[(i+1)%4],t[(i+1)%4],t[i]);quad(...t);quad(...o.box);
        const m=new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(pos),3)),new THREE.MeshBasicMaterial({color:col(o.members[0].c),transparent:true,opacity:.13,side:THREE.DoubleSide,depthWrite:false}));m.frustumCulled=false;m.renderOrder=2;to.add(m)}}
    for(const p of people){ // The bodies modeled in Blender
      const turn=p.face?Math.atan2(p.face[1],p.face[0]):Math.atan2(p.seen[0].cam.pose.position[1]-p.at[1],p.seen[0].cam.pose.position[0]-p.at[0])+Math.PI;
      for(const back of [false,true]){const m=new THREE.Mesh(p.sit?bodies.sit:bodies.stand,new THREE.MeshLambertMaterial({color:lin('#c8102e'),transparent:true,opacity:back?.2:1,depthWrite:!back}));if(back)m.material.depthFunc=THREE.GreaterDepth;m.position.set(...p.at);m.rotation.z=turn;m.frustumCulled=false;m.renderOrder=back?1:2;to.add(m)}}
    for(const t of showing()){const c=t.seen[0].o.members[0].c,P=(x,y,z)=>[t.at[0]+x,t.at[1]+y,t.at[2]+z],hoop=(r,z)=>Array.from({length:56},(_,i)=>[i,i+1].map(q=>P(r*Math.cos(q*Math.PI/28),r*Math.sin(q*Math.PI/28),z)));
      const solid=pts=>{const g=new THREE.LatheGeometry(pts.map(([x,y])=>new THREE.Vector2(x,y)),40).rotateX(Math.PI/2);for(const back of [false,true]){const m=new THREE.Mesh(g,new THREE.MeshLambertMaterial({color:col(c),transparent:true,opacity:back?.16:.62,depthWrite:!back,side:THREE.DoubleSide}));if(back)m.material.depthFunc=THREE.GreaterDepth;m.position.set(...t.at);m.frustumCulled=false;m.renderOrder=back?1:2;to.add(m)}};
      if(t.ped)solid([[0,.01],[t.ped.r,.01],[t.ped.r,t.ped.h],[0,t.ped.h]]);
      if(t.figure){const h=(t.body.top-t.ped.h)/1.7,e=t.seen.find(s=>s.shaft).cam.pose.position;for(const back of [false,true]){const m=new THREE.Mesh(bodies.stand,new THREE.MeshLambertMaterial({color:col(c),transparent:true,opacity:back?.16:.72,depthWrite:!back}));if(back)m.material.depthFunc=THREE.GreaterDepth;m.position.set(t.at[0],t.at[1],t.at[2]+t.ped.h);m.scale.setScalar(h);m.rotation.z=Math.atan2(e[1]-t.at[1],e[0]-t.at[0]);m.frustumCulled=false;m.renderOrder=back?1:2;to.add(m)}}
      else if(t.body)solid([[0,t.ped.h],[t.body.r,t.ped.h],[t.body.r,t.body.top],[0,t.body.top]]);
      if(t.views>1||t.ped)rope(to,t.rings.flatMap(r=>hoop(r,.03)),c,3*k);
      else for(const q of t.seen){const E=q.cam,z=t.at[2]+.03;for(const m of q.o.members)rope(to,m.pts.slice(1).map((p,i)=>[m.pts[i],p].map(a=>{const y=E.ray(a[0],a[1]);return y.d[2]<-.004?V.add(y.o,V.mul(y.d,(z-y.o[2])/y.d[2])):null})).filter(e=>e[0]&&e[1]),m.c,(m.w>=3?3:1.6)*k)}}
    for(const j of joined){const up=j.box.map(p=>[p[0],p[1],p[2]+j.height]),pos=[],line=[];const quad=(a,b,c,d)=>pos.push(...a,...b,...c,...a,...c,...d);
      for(let i=0;i<4;i++){const n=(i+1)%4;quad(j.box[i],j.box[n],up[n],up[i]);line.push([j.box[i],j.box[n]],[up[i],up[n]],[j.box[i],up[i]])}quad(...up);
      const m=new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(pos),3)),new THREE.MeshBasicMaterial({color:col(j.c),transparent:true,opacity:.3,side:THREE.DoubleSide,depthWrite:false}));m.frustumCulled=false;m.renderOrder=2;to.add(m);rope(to,line,j.c,3*k)}
    for(const [n,segs] of by){const [c,w]=n.split('|');rope(to,segs,c,w*k)}
    if(modelled)to.add(newer.clone(),newerEdge.clone())
  }
  function sweep(){
    const v=view,E=v.cam;
    for(const s of all(v).filter(heavy)){
      const pos=[];let last=null;
      for(const p of s.pts){const {o,d}=E.ray(p[0],p[1]);let z=v.depth(p[0],p[1]);if(!isFinite(z))z=E.persp?70:V.dot(V.sub([0,0,-1],o),E.f);const A=V.add(o,V.mul(d,E.persp?1.2:z-22)),B=V.add(o,V.mul(d,z));
        if(last)pos.push(...last[0],...last[1],...B,...last[0],...B,...A);last=[A,B]}
      const m=new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position',new THREE.BufferAttribute(new Float32Array(pos),3)),new THREE.MeshBasicMaterial({color:new THREE.Color().setStyle(s.c,THREE.LinearSRGBColorSpace),transparent:true,opacity:.17,side:THREE.DoubleSide,depthWrite:false}));m.frustumCulled=false;m.renderOrder=2;inside.add(m)}
  }
  function build(){
    if(mode==='place')put(inside,shown(),R.k||1);else{empty(inside);if(mode==='sight')sweep()}
    put(others,shown().filter(o=>o.view!==view),L.k||1);
  }
  function film(cam,g){ // The canvas as the app hangs it in space
    const E=view.cam,[W,H]=view.size,z=E.persp?Math.min(12,V.len(V.sub(E.pose.target,E.pose.position))*.3):104;
    const to=(x,y)=>{const {o,d}=E.ray(x,y);return cam.at(V.add(o,V.mul(d,z)))},c=[to(0,0),to(W,0),to(W,H),to(0,H)];if(c.some(p=>!p))return;
    // Standing in the view itself, its film would only fog the picture.
    if(V.len(V.sub(cam.pose.position,E.pose.position))<6)return;
    g.beginPath();c.forEach(p=>g.lineTo(p[0],p[1]));g.closePath();g.fillStyle='rgba(255,255,255,.42)';g.fill();g.strokeStyle=BLUE;g.lineWidth=1.25;g.stroke();
    for(const s of all(view)){g.strokeStyle=s.c;g.lineWidth=.9;g.beginPath();s.pts.forEach(p=>{const q=to(p[0],p[1]);if(q)g.lineTo(q[0],q[1])});g.stroke()}
  }
  function label(g,px,x,y,t,al){g.font=`500 ${13*px}px "Host Grotesk Variable",sans-serif`;g.textAlign=al;g.lineWidth=4*px;g.strokeStyle='#ffffffd0';g.lineJoin='round';g.strokeText(t,x,y);g.fillStyle=BLUE;g.fillText(t,x,y)}
  function tag(g,px,x,y,n){const r=10*px;y=Math.max(r+2*px,y);g.beginPath();g.arc(x,y,r,0,7);g.fillStyle='#000';g.fill();g.fillStyle='#fff';g.font=`700 ${13*px}px "Host Grotesk Variable",sans-serif`;g.textAlign='center';g.fillText(n,x,y+4.6*px)}
  function ghost(g,a,b,px){const h=a[1]-b[1],X=u=>a[0]+u*h,Y=v=>a[1]-v*h;g.strokeStyle='#2156ffa0';g.fillStyle='#2156ff22';g.lineWidth=1.25*px;g.beginPath();g.ellipse(X(0),Y(.93),.055*h,.07*h,0,0,7);g.fill();g.stroke();g.beginPath();[[-.03,0],[-.08,.45],[-.14,.5],[-.14,.8],[0,.85],[.14,.8],[.14,.5],[.08,.45],[.03,0]].forEach(([u,v])=>g.lineTo(X(u),Y(v)));g.closePath();g.fill();g.stroke()}
  function paintLeft(){
    L.shoot(view.cam,others,null,0);const g=L.g;for(const s of all(view))pen(g,s,1.4*L.px);
    if(view.cam.persp&&ruler){const E=view.cam,p=E.pose.position,y=E.at(V.add(p,V.mul(V.unit([E.f[0],E.f[1],0]),1e4)))?.[1],z=floor(...E.pose.target),up=p[2]-(z>-50?z:0);
      if(y>0&&y<1000){g.strokeStyle=BLUE;g.lineWidth=1.25*L.px;g.beginPath();g.moveTo(0,y);g.lineTo(1600,y);g.stroke();label(g,L.px,8*L.px,y-6*L.px,`Eye level, ${up.toFixed(1)} m above the floor`,'left')}
      for(const [far,x] of [[3,.88],[5,.74],[8,.61],[14,.5]]){const q=E.ray(x*1600,500),P=V.add(p,V.mul(q.d,far)),f=floor(P[0],P[1]);if(f<-50)continue;const a=E.at([P[0],P[1],f]),b=E.at([P[0],P[1],f+TALL]);if(!a||!b||b[1]>1000)continue;ghost(g,a,b,L.px);label(g,L.px,b[0],b[1]-5*L.px,far+' m','center')}}
    for(const q of people)for(const f of q.seen)if(f.o.view===view)tag(g,L.px,f.head.x,f.top-16*L.px,q.n);
    const o=chosen();if(o&&o.mine){const p=o.members.flatMap(s=>s.pts),x=p.map(q=>q[0]),y=p.map(q=>q[1]),m=14;g.strokeStyle=BLUE;g.lineWidth=1.25*L.px;g.setLineDash([6*L.px,5*L.px]);g.strokeRect(Math.min(...x)-m,Math.min(...y)-m,Math.max(...x)-Math.min(...x)+2*m,Math.max(...y)-Math.min(...y)+2*m);g.setLineDash([])}
    if(hover){g.strokeStyle=BLUE;g.lineWidth=1.5*L.px;g.beginPath();g.arc(hover[0],hover[1],6*L.px,0,7);g.stroke()}
  }
  function paintRight(){
    const cam=eyeOf(),g=R.g;R.shoot(cam,inside,view,mode==='cast'?1:0,roof?99:4.4);if(!slide)film(cam,g);plane=paintPlane(cam,g);R.el.dataset.handle=plane?plane.h.slice(0,2).map(Math.round).join():'';
    if(mode==='place')for(const q of people){const p=cam.at(V.add(q.at,[0,0,(q.sit?1.3:1.7)+.35]));if(p)tag(g,1,p[0],p[1],q.n)}
    if(mode==='place')for(const o of shown().filter(o=>o.mine&&o.kind!=='floating'))for(const f of o.feet){const p=cam.at(f);if(!p)continue;g.beginPath();g.arc(p[0],p[1],o.mine?5:3,0,7);g.fillStyle=BLUE;g.fill();if(o.mine){g.lineWidth=1.5;g.strokeStyle='#fff';g.stroke()}}
    if(hover&&mode!=='place'){const {o,d}=view.cam.ray(...hover),z=view.depth(...hover),hit=isFinite(z);
      const pts=[];for(let i=0;i<=60;i++){const p=cam.at(V.add(o,V.mul(d,(view.cam.persp?.5:z-30)+((hit?z:80)-(view.cam.persp?.5:z-30))*i/60)));if(p)pts.push(p)}
      g.strokeStyle=BLUE;g.lineWidth=1.75;g.beginPath();pts.forEach(p=>g.lineTo(p[0],p[1]));g.stroke();
      if(hit){const p=cam.at(V.add(o,V.mul(d,z)));if(p){g.fillStyle=BLUE;g.beginPath();g.arc(p[0],p[1],5,0,7);g.fill()}}}
  }
  /* The plane: the box around a drawing, standing in space at the drawing's distance. Slide it along the sight lines. */
  const MARGIN=14,boxOf=o=>{const p=o.members.flatMap(s=>s.pts),x=p.map(q=>q[0]),y=p.map(q=>q[1]);return [Math.min(...x)-MARGIN,Math.min(...y)-MARGIN,Math.max(...x)+MARGIN,Math.max(...y)+MARGIN]};
  const on=(E,x,y,d)=>{const q=E.ray(x,y);return V.add(q.o,V.mul(q.d,d))},away=(E,P)=>V.dot(V.sub(P,E.pose.position),E.f);
  const ease=o=>{const f=o.figure;return f.free??=(()=>{const p=settle([{...f,pin:undefined,alone:undefined}],floor);return away(f.cam,headAt(p))})()};
  function distanceOf(o){const E=o.view.cam;if(!E.persp)return null;if(o.kind==='person'){const p=whoOf(o);return o.pin||p&&away(E,headAt(p))}return o.at?away(E,o.at):null}
  // Places worth stopping at
  function stops(o){
    const E=o.view.cam,b=boxOf(o),out=[],f=focal(E);if(o.kind!=='person'){out.push({d:distanceOf(o)/o.k,t:o.kind==='standing'||o.kind==='stack'||o.how==='ground'?'on the ground':'where the app put it'});return out}
    const h=o.figure.head,p=whoOf(o);if(!o.figure.cropped){const q=E.ray((b[0]+b[2])/2,b[3]-MARGIN);for(let t=.6;t<40;t*=1.01){const P=V.add(q.o,V.mul(q.d,t)),z=floor(P[0],P[1]);if(z>-50&&P[2]<=z){out.push({d:t,t:'feet on the floor'});break}}
      out.push({d:f*SHAPE[p?.sit?'sit':'stand'].top/(b[3]-b[1]-2*MARGIN),t:p?.sit?'as tall as someone sitting':'as tall as a person'})}
    const r=E.ray(h.x,h.y);for(const v of views)if(v!==o.view)for(const q of v.objects)if(q.mine&&q.kind==='person'){const g=q.figure,s=g.cam.ray(g.head.x,g.head.y),w=V.sub(s.o,r.o),A=V.dot(r.d,r.d),B=V.dot(r.d,s.d),C=V.dot(s.d,s.d),D=V.dot(r.d,w),F=V.dot(s.d,w),k=A*C-B*B;if(Math.abs(k)<1e-4)continue;const t=(D*C-B*F)/k,u=(D*B-A*F)/k;if(t<.8||u<.8||t>40)continue;if(V.len(V.sub(V.add(r.o,V.mul(r.d,t)),V.add(s.o,V.mul(s.d,u))))<.3)out.push({d:t,t:'meets '+(v.label||v.name)})}
    return out}
  let slide=null,fly=0;const metres=n=>n<1?Math.round(n*100)+' cm':n.toFixed(1)+' m';
  // Swing round to see a drawing's plane from the side, by whichever way is the shorter turn.
  function frame(){
    const o=chosen(),d=o?.mine&&mode==='place'&&distanceOf(o);if(!d)return;if(o.kind==='ink'&&o.how==='lines'){roof=roof||o.hi[2]>4.4;$('roof').setAttribute('aria-pressed',roof);Object.assign(look,{to:[...o.at],far:Math.min(110,Math.max(16,Math.hypot(...V.sub(o.hi,o.lo))*2.1))});ask(2);return}const E=o.view.cam,b=boxOf(o),th=thingOf(o),P=th?V.add(th.at,[0,0,(th.body?.top||0)*.4]):on(E,(b[0]+b[2])/2,(b[1]+b[3])/2,d),s=V.unit([P[0]-E.pose.position[0],P[1]-E.pose.position[1],0]);
    const turn=[1,-1].map(k=>{const v=[-s[1]*k-s[0]*.45,s[0]*k-s[1]*.45];let y=Math.atan2(v[0],-v[1]);y+=Math.round((look.yaw-y)/(2*Math.PI))*2*Math.PI;return y}).sort((a,b)=>Math.abs(a-look.yaw)-Math.abs(b-look.yaw))[0];
    const a={...look,to:[...look.to]},z={yaw:turn,pitch:.5,far:th?Math.min(40,Math.max(11,Math.max(th.body?.top||0,...th.rings.map(r=>r*2),(th.ped?.r||0)*3)*2.6)):Math.min(34,Math.max(9,d*.95+4)),to:th?P:V.add(V.mul(P,.8),V.mul([E.pose.position[0],E.pose.position[1],P[2]],.2))},t0=performance.now(),long=matchMedia('(prefers-reduced-motion:reduce)').matches?1:420;
    cancelAnimationFrame(fly);const step=t=>{const u=Math.min(1,Math.max(0,(t-t0)/long)),k=u*u*(3-2*u);for(const n of ['yaw','pitch','far'])look[n]=a[n]+(z[n]-a[n])*k;look.to=a.to.map((v,i)=>v+(z.to[i]-v)*k);ask(2);if(u<1)fly=requestAnimationFrame(step)};fly=requestAnimationFrame(step)}
  function paintPlane(cam,g){
    const o=chosen();if(!o?.mine||mode!=='place'||jointOf(o))return null;if(o.kind==='ink'&&o.how!=='ground')return null;if(thingOf(o))return paintParts(cam,g,o,thingOf(o)); /* Several sketches already fix both place and size */const d=distanceOf(o);if(!d||!isFinite(d))return null;const E=o.view.cam,[l,t,r,b]=boxOf(o),mid=[(l+r)/2,(t+b)/2],at=(x,y,k=d)=>cam.at(on(E,x,y,k)),C=[[l,t],[r,t],[r,b],[l,b]].map(p=>at(...p));if(C.some(p=>!p))return null;
    const path=(ps,close)=>{g.beginPath();let on=false;for(const p of ps){if(!p||p[2]<.4){on=false;continue}on?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]);on=true}if(close)g.closePath()},line=(x,y,a,z)=>Array.from({length:40},(_,i)=>at(x,y,a+(z-a)*i/39));
    // Every other sketch of this person points here too
    const p=whoOf(o);if(p)for(const f of p.seen)if(f.o!==o){g.strokeStyle='#2156ff70';g.lineWidth=1.25;const D=away(f.cam,headAt(p));path(Array.from({length:40},(_,i)=>cam.at(on(f.cam,f.head.x,f.head.y,.5+(D-.5)*i/39))));g.stroke()}
    g.strokeStyle='#2156ff55';g.lineWidth=1;for(const [x,y] of [[l,t],[r,t],[r,b],[l,b]]){path(line(x,y,.5,d));g.stroke()}
    g.strokeStyle='#2156ffb0';g.lineWidth=1.5;g.setLineDash([3,5]);path(line(...mid,Math.max(.6,d*.35),d*2.4));g.stroke();g.setLineDash([]);
    path(C,true);g.fillStyle=slide?'#2156ff3a':'#2156ff24';g.fill();g.strokeStyle=BLUE;g.lineWidth=2;g.stroke();
    for(const s of o.members){g.strokeStyle=s.c;g.lineWidth=1.5;path(s.pts.map(q=>at(q[0],q[1])));g.stroke()}
    const S=slide?.stops||stops(o);for(const q of S){const P=at(...mid,q.d);if(!P)continue;g.beginPath();g.arc(P[0],P[1],3.5,0,7);g.fillStyle='#fff';g.fill();g.strokeStyle=BLUE;g.lineWidth=1.5;g.stroke()}
    const h=at(mid[0],b),tall=(b-t-2*MARGIN)*d/focal(E);g.beginPath();g.arc(h[0],h[1],11,0,7);g.fillStyle=BLUE;g.fill();const a=at(mid[0],b,d*.97),z=at(mid[0],b,d*1.03);if(a&&z){const an=Math.atan2(z[1]-a[1],z[0]-a[0]);g.save();g.translate(h[0],h[1]);g.rotate(an);g.strokeStyle='#fff';g.lineWidth=1.75;g.beginPath();g.moveTo(-6,0);g.lineTo(6,0);g.moveTo(-3,-3);g.lineTo(-6,0);g.lineTo(-3,3);g.moveTo(3,-3);g.lineTo(6,0);g.lineTo(3,3);g.stroke();g.restore()}
    const low=C.reduce((m,p)=>p[1]>m[1]?p:m);label(g,1,(Math.min(...C.map(p=>p[0]))+Math.max(...C.map(p=>p[0])))/2,Math.min(R.h-8,low[1]+30),slide?.stop?slide.stop.t+(o.kind==='person'?'':`, ${metres(o.height>.3&&o.kind!=='surface'?o.height:tall)} tall`):`${d.toFixed(1)} m away`+(o.kind==='person'?o.figure.cropped?'':`, drawn ${tall.toFixed(1)} m tall`:`, ${metres(o.height>.3&&o.kind!=='surface'?o.height:tall)} tall`),'center');
    return {o,C,h,mid,d}}
  const inQuad=(C,x,y)=>{let s=0;for(let i=0;i<4;i++){const a=C[i],b=C[(i+1)%4],k=Math.sign((b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]));if(k&&s&&k!==s)return false;s=k||s}return true};
  let plane=null;
  // A base gets a level plane and what stands on it an upright one, meeting at the middle.
  function paintParts(cam,g,o,t){
    const s=t.seen.find(s=>s.o===o||s.rider===o),E=o.view.cam,e=E.pose.position,u=V.unit([t.at[0]-e[0],t.at[1]-e[1],0]),v=[-u[1],u[0],0],P=(a,b,z)=>cam.at([t.at[0]+u[0]*a+v[0]*b,t.at[1]+u[1]*a+v[1]*b,t.at[2]+z]),R=t.ped&&s.shaft?t.ped.r*1.12:Math.max(...t.rings,...s.discs.map(d=>d.r))*1.06;
    const quad=(C,on)=>{if(C.some(p=>!p))return false;g.beginPath();C.forEach(p=>g.lineTo(p[0],p[1]));g.closePath();g.fillStyle=on?'#2156ff3a':'#2156ff22';g.fill();g.strokeStyle=BLUE;g.lineWidth=2;g.stroke();return true},base=[P(-R,-R,0),P(-R,R,0),P(R,R,0),P(R,-R,0)];
    g.strokeStyle='#2156ff60';g.lineWidth=1.25;for(const q of t.seen){const a=q.cam.pose.position,D=V.sub(t.at,a);g.beginPath();let up=false;for(let i=1;i<=30;i++){const p=cam.at(V.add(a,V.mul(D,i/30)));if(!p||p[2]<.4){up=false;continue}up?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]);up=true}g.stroke()}
    if(!quad(base,slide))return null;if(t.body&&s.shaft){const w=t.body.r*1.5;quad([P(0,-w,t.ped.h),P(0,w,t.ped.h),P(0,w,t.body.top),P(0,-w,t.body.top)],slide)}
    // The ink, each part on its own plane
    for(const m of [...s.o.members,...(s.rider?.members||[])]){const flat=p=>{const y=E.ray(p[0],p[1]);if(!s.rider?.members.includes(m)&&p[1]>s.cut){if(y.d[2]>-.004)return null;return V.add(y.o,V.mul(y.d,(t.at[2]-y.o[2])/y.d[2]))}const k=((t.at[0]-e[0])*u[0]+(t.at[1]-e[1])*u[1])/(y.d[0]*u[0]+y.d[1]*u[1]);return k>0?V.add(y.o,V.mul(y.d,k)):null};
      g.strokeStyle=m.c;g.lineWidth=1.5;g.beginPath();let up=false;for(const q of m.pts){const a=flat(q),p=a&&cam.at(a);if(!p||p[2]<.4){up=false;continue}up?g.lineTo(p[0],p[1]):g.moveTo(p[0],p[1]);up=true}g.stroke()}
    const low=base.reduce((m,p)=>p[1]>m[1]?p:m),x=base.reduce((a,p)=>a+p[0],0)/4;label(g,1,x,Math.min(R0(),low[1]+(t.views>1?18:32)),(t.ped?`base ${(t.ped.r*2).toFixed(1)} m, ${t.body.top.toFixed(1)} m tall`:`${(R/1.06*2).toFixed(1)} m across`)+(slide?.stop?', on the ground':''),'center');
    if(t.views>1||o.rides)return null; // Several drawings fix it; nothing left to slide
    const d=away(E,o.at),h=P(-R,0,0),b=boxOf(o);knob(g,h,P(-R-.4,0,0),P(-R+.4,0,0));return {o,C:base,h,mid:[(s.band.l+s.band.r)/2,s.band.y],d}}
  const R0=()=>R.h-8;
  function knob(g,h,a,z){g.beginPath();g.arc(h[0],h[1],11,0,7);g.fillStyle=BLUE;g.fill();if(!a||!z)return;const an=Math.atan2(z[1]-a[1],z[0]-a[0]);g.save();g.translate(h[0],h[1]);g.rotate(an);g.strokeStyle='#fff';g.lineWidth=1.75;g.beginPath();g.moveTo(-6,0);g.lineTo(6,0);g.moveTo(-3,-3);g.lineTo(-6,0);g.lineTo(-3,3);g.moveTo(3,-3);g.lineTo(6,0);g.lineTo(3,3);g.stroke();g.restore()}
  function moveTo(o,d){ // Light work while sliding; the matching waits for the release
    if(o.kind==='person'){o.pin=o.figure.pin=d;const p=whoOf(o);if(p)Object.assign(p,{face:p.face},settle(p.seen,floor,{keep:p.sit?'sit':'stand'}))}
    else{const k=o.k*d/distanceOf(o);for(const s of o.members)fix.set(s.id,{...(fix.get(s.id)||{as:o.as}),k});const n=sized(o.base,k);o.view.objects=o.view.objects.map(q=>q===o?n:q);if(slide)slide.o=n;if(n.kind==='stack')assemble()}
    ask(o.kind==='person'?7:6);tell()}
  const chosen=()=>view.objects.find(o=>o.members.some(s=>s.id===picked))||null;
  const GROUND={standing:'stands on its feet',against:'hangs in front of what it was drawn over',surface:'lies flat on the ground',floating:'touches nothing, so it floats at a guessed distance',attached:'carries on edges of the model'};
  const headAt=p=>V.add(p.at,[0,0,SHAPE[p.sit?'sit':'stand'].head]);
  const nameOf=o=>o.kind==='ink'?'Drawing '+(view.objects.filter(q=>q.mine).indexOf(o)+1)+(o.how==='none'?', not placed':''):thingOf(o)?(thingOf(o).figure?'Statue ':thingOf(o).body?'Object on a base ':'Ring ')+thingOf(o).n+(o.rides?', top':thingOf(o).body&&!thingOf(o).seen.find(s=>s.o===o)?.shaft?', rings':''):o.kind==='person'?'Person '+(whoOf(o)?.n??''):{standing:'Object',against:'Mark',surface:'Ground mark',floating:'Loose mark',attached:'Addition'}[o.kind]||'Object';
  function list(){
    const box=$('layers'),o=chosen();box.replaceChildren(...view.objects.filter(q=>q.mine&&q.members.length).map(q=>{const b=document.createElement('button');b.textContent=nameOf(q);b.setAttribute('aria-pressed',q===o);b.onclick=()=>choose(q.members[0]);return b}));
    $('split').disabled=!o?.mine||o.members.length<2;$('merge').disabled=!o?.mine;$('remove').disabled=!o?.mine;$('merge').setAttribute('aria-pressed',!!joining);$('fresh').setAttribute('aria-pressed',!active);
    $('hint').textContent=joining?'Tap the drawing that belongs with this one.':holding&&active?'New lines go into the chosen object. Press New object to start another.':'New lines join the last drawing if they continue it. A pause starts a new one.';
  }
  function tell(){
    list();const o=chosen();let t='Draw on the model. Start lines on edges that are already there, and they land where they belong.';
    if(mode==='cast')t='The old way, for comparison: ink falls on the first surface behind it. A new object has none, so it smears along the ground.';
    else if(mode==='sight')t='Every place each heavy line could be. All later guesses must stay on these sheets.';
    else if(!o)t=t;
    else if(o.kind==='ink'){const m=k=>(o.hi[k]-o.lo[k]).toFixed(1);t=o.how==='lines'?`Placed by the building${o.shared>.45?' and by your other views':''}. It reaches ${m(0)} by ${m(1)} m on plan, from ${Math.max(0,o.lo[2]).toFixed(1)} to ${o.hi[2].toFixed(1)} m high.`:o.how==='ground'?'Stands where it starts on the ground. Say what it is below, or leave it as ink.':'Not placed yet. Start a line on an edge of the model, or draw it from a second view.'}
    else if(o.kind==='person'){const p=whoOf(o),f=o.figure;if(p){const far=distanceOf(o),H=headAt(p);
      const miss=p.seen.map(q=>{const r=q.cam.ray(q.head.x,q.head.y),w=V.sub(H,r.o);return V.len(V.cross(w,V.unit(r.d)))}),off=miss.reduce((a,b)=>a+b,0)/miss.length;
      t=`Person ${p.n}: ${p.sit?'sitting':'standing'}, ${far.toFixed(1)} m from the eye. `+(p.seen.length>1?`Seen in ${p.seen.length} views; their sight lines pass within ${off<.1?'10 cm':off.toFixed(1)+' m'} of the head. `:'')+(f.pin?'You set the distance.':'Slide the blue plane to change the distance.')}}
    else if(thingOf(o)){const q=thingOf(o),m=n=>n.toFixed(1)+' m',n=['','','two','three','four','five','six','seven'][q.views]||q.views;
      t=(q.body?`${q.figure?'A figure on':'Stands on'} a round base ${m(q.ped.r*2)} across and about ${m(q.ped.h)} high; ${m(q.body.top)} tall in all${q.body.spread>1?`, though your drawings differ by ${m(q.body.spread)}`:''}.`:'Lies level on the ground.')+(q.rings.length?` ${q.rings.length>1?'Rings':'A ring'} ${q.rings.map(r=>m(r*2)).join(' and ')} across around the same middle.`:'')
        +(q.views>1?` Drawn from ${n} views, whose middles agree within ${m(q.miss)}.`:(Math.abs(q.at[2]-floor(q.at[0],q.at[1]))>.1&&floor(q.at[0],q.at[1])>-50?` It is ${m(Math.abs(q.at[2]-floor(q.at[0],q.at[1])))} ${q.at[2]>floor(q.at[0],q.at[1])?'above':'below'} the ground.`:'')+' Slide the plane to change distance and size together.')}
    else if(jointOf(o)){const j=jointOf(o),n=['','','Two','Three','Four','Five','Six'][j.objects.length]||j.objects.length;
      t=`${n} sketches agree on one ${j.kind}: ${j.sides.map(v=>v.toFixed(1)).join(' by ')} m, ${j.height.toFixed(1)} m tall. They miss it by about ${Math.round(j.gap)} px, about what loose drawing would. Together they fix its place and size; turn off One object to move this sketch alone.`}
    else{const E=view.cam,m=n=>n<10?n.toFixed(1):Math.round(n),far=distanceOf(o)||(o.at?V.len(V.sub(o.at,E.pose.position)):0),lift=o.feet.length&&Math.abs(o.k-1)>.01?o.feet[0][2]-(o.floor??0):0;
      t=`${o.mine?'Your object':'This object'} ${GROUND[o.kind]}, ${m(far)} m from the eye.`;
      if(o.height>.3&&o.kind!=='surface')t+=` It is about ${m(o.height)} m tall${o.sides?.length>1?` on a ${m(o.sides[0])} by ${m(o.sides[1])} m base`:o.sides?` and ${m(o.sides[0])} m wide`:''}.`;
      if(Math.abs(lift)>.1)t+=` Its feet are ${m(Math.abs(lift))} m ${lift>0?'above':'below'} the ground.`}
    $('say').textContent=t;$('undo').disabled=$('clear').disabled=!view.mine.length;
    const J=o&&jointOf(o),off=mode!=='place'||!o||!!J;const many=o?.kind==='person'&&whoOf(o)?.seen.length>1||thingOf(o)?.views>1;$('same').hidden=!J&&!many&&!(o&&o.members.some(s=>apart.has(s.id)));$('same').setAttribute('aria-pressed',!!J||many);$('same').textContent=o?.kind==='person'?'Same person in every view':thingOf(o)?'Same thing in every view':'One object';$('auto').hidden=!o||o.kind==='person'?!o?.pin:o.k===1;for(const e of [$('stand'),$('lay'),$('join'),$('person'),$('seated'),$('upright')])e.disabled=off;$('far').disabled=off||thingOf(o)?.views>1||!!o?.rides;
    $('far').value=o?Math.round(Math.log2(o.kind==='person'?(o.pin?o.pin/ease(o):1):o.k)*100):0;const sits=off?'':o.kind==='person'?o.as:o.kind==='stack'?'stand':o.kind==='surface'?'lay':o.kind==='attached'?'join':o.kind==='ink'?'':'stand';for(const n of ['stand','lay','join','person','seated','upright'])$(n).setAttribute('aria-pressed',n===sits);
  }
  let due=0,what=0;const ask=k=>{what|=k;due||=requestAnimationFrame(()=>{due=0;const k=what;what=0;if(k&8){solve(view,true);if(!drawing)join();if(slide)slide.o=chosen()||slide.o}if(k&4){if(mode==='cast')paper(view);build()}if(k&1)paintLeft();if(k&2)paintRight();if(k&12)tell()})};
  const redo=()=>ask(15);
  const press=(sel,el)=>document.querySelectorAll(sel).forEach(b=>b.setAttribute('aria-pressed',b===el));
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;press('[data-mode]',b);ask(7)});
  const SIGHTS=[{yaw:.85,pitch:.3,far:38,to:[-13,-24,4]},{yaw:-.35,pitch:.8,far:31,to:[6,1,1]},{yaw:.4,pitch:.62,far:104,to:[-2,-6,4]}];
  const go=(v,b)=>{view=v;hover=picked=active=null;holding=false;joining=null;press('[data-view]',b);if(views.indexOf(v)<3){home=v;Object.assign(look,SIGHTS[views.indexOf(v)])}redo();const D=v.objects.filter(o=>o.how==='lines');if(D.length){const lo=[0,1,2].map(k=>Math.min(...D.map(o=>o.lo[k]))),hi=[0,1,2].map(k=>Math.max(...D.map(o=>o.hi[k])));roof=roof||hi[2]>4.4;$('roof').setAttribute('aria-pressed',roof);Object.assign(look,{to:V.mul(V.add(lo,hi),.5),far:Math.min(110,Math.max(30,Math.hypot(...V.sub(hi,lo))*2)),pitch:.42,yaw:2.5});ask(2)}};
  document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>go(views[+b.dataset.view],b));
  const addView=(pose,name)=>{const n=views.length,v=open({name:'New view',size:[1600,1000],pose,strokes:[]});v.label=name;views.push(v);const b=document.createElement('button');b.dataset.view=n;b.textContent=name;b.setAttribute('aria-pressed','false');b.onclick=()=>go(v,b);$('views').append(b);return [v,b]};
  const begin=pose=>{const [v,b]=addView(pose,'View '+(views.filter(v=>v.label?.startsWith('View')).length+1));go(v,b);look.yaw+=1;L.el.scrollIntoView({block:'nearest'})};
  $('here').onclick=()=>begin(eyeOf(1600,1000).pose);
  // Step down to where someone would stand: same direction, eyes at head height
  $('level').onclick=()=>{const p=eyeOf(1600,1000).pose,d=V.unit([p.target[0]-p.position[0],p.target[1]-p.position[1],0]),far=Math.min(14,Math.hypot(p.target[0]-p.position[0],p.target[1]-p.position[1])),q=V.sub(p.target,V.mul(d,far)),z=Math.max(0,floor(q[0],q[1]))+1.65;
    ruler=true;$('ruler').setAttribute('aria-pressed',true);begin({...p,position:[q[0],q[1],z],target:[p.target[0],p.target[1],z],fov_deg:50})};
  $('same').onclick=()=>{const o=chosen(),J=jointOf(o);if(J)for(const q of J.objects)for(const s of q.members)apart.set(s.id,1);
    else if(o?.kind==='person'){const p=whoOf(o);if(p.seen.length>1){const tag='t'+Date.now();for(const f of p.seen)for(const s of f.o.members)apart.set(s.id,tag)}else{const t=o.members.map(s=>apart.get(s.id)).find(Boolean);for(const [k,v] of [...apart])if(v===t)apart.delete(k)}
      for(const v of views)solve(v)}
    else if(thingOf(o)?.views>1){for(const s of thingOf(o).seen)for(const m of s.o.members)apart.set(m.id,1)}
    else if(o?.kind==='stack'){for(const v of views)for(const q of v.objects)if(q.kind==='stack')for(const m of q.members)apart.delete(m.id)}
    else apart.clear();redo()};
  const show=i=>go(views[i],document.querySelector(`[data-view="${i}"]`));
  const vid=v=>v.key??(v.key=['approach','court','plan'][views.indexOf(v)]??'v'+Date.now().toString(36)+views.indexOf(v));
  const isExample=s=>s.id.startsWith('crowd');
  function keepView(v){if(views.indexOf(v)>2&&!v.kept){v.kept=true;db.put('views',vid(v),{name:v.label||'View',pose:v.pose,order:views.indexOf(v)})}}
  function keepStroke(v,s){if(isExample(s))return;keepView(v);db.put('strokes',s.id,{view:vid(v),g:s.g,t0:s.t0,t1:s.t1,c:s.c,w:s.w,pts:s.pts.flat()});tell()}
  function keepObject(g,v,f){if(!g||g.length<2)return;keepView(v);db.put('objects',g,{view:vid(v),as:f.as??null,k:f.k??1,pin:f.pin??null})}
  function restore({views:V1,strokes,objects}){
    for(const q of V1.sort((a,b)=>a.order-b.order)){const [v]=addView(q.pose,q.name);v.key=q.id;v.kept=true;v.label=q.name}
    const O=new Map(objects.map(o=>[o.id,o])),by=new Map(views.map(v=>[vid(v),v]));
    for(const q of strokes.sort((a,b)=>a.t0-b.t0)){const v=by.get(q.view);if(!v)continue;const s={id:q.id,g:q.g,layer:2,mine:true,c:'#c8102e',w:4,d:0,t0:q.t0,t1:q.t1,pts:Array.from({length:q.pts.length/3},(_,i)=>q.pts.slice(i*3,i*3+3))};v.mine=[...v.mine,s];const f=O.get(q.g);if(f)fix.set(s.id,{as:f.as,k:f.k,pin:f.pin??undefined})}
    // Older drawings could hold several whole people in one object. Give each their own.
    for(const v of views){const G=new Map();for(const s of v.mine)G.set(s.g,[...(G.get(s.g)||[]),s]);for(const [g,l] of G)if(!O.has(g))figuresIn(l).slice(1).forEach(q=>{for(const s of q){s.g='o'+q[0].id;keepStroke(v,s)}})}
    for(const v of views)solve(v);join()}
  function example(){for(const s of [...CROWD.court,...CROWD.new1])fix.set(s.id,{k:1,as:SEATED.has(s.g)?'seated':'upright'});views[1].mine=CROWD.court;const [v]=addView(NEW1,'Example 2');v.kept=true;v.mine=CROWD.new1;solve(v);show(1)}
  $('own').onclick=()=>{const mine=views.map(v=>v.mine.filter(s=>!isExample(s)));views.forEach((v,i)=>{v.mine=mine[i]});const k=views.findIndex(v=>v.pose===NEW1);if(k>2){views.splice(k,1);rebuildViews()}$('own').hidden=true;active=picked=null;show(1)};
  function rebuildViews(){[...$('views').children].slice(3).forEach(b=>b.remove());views.slice(3).forEach(v=>{const b=document.createElement('button');b.textContent=v.label||'View';b.setAttribute('aria-pressed',v===view);b.onclick=()=>go(v,b);$('views').append(b)})}
  $('copy').onclick=async()=>{const out={views:views.map(v=>({id:vid(v),pose:v.pose})),strokes:views.flatMap(v=>v.mine.map(s=>({view:vid(v),object:s.g,as:fix.get(s.id)?.as??null,t0:s.t0,t1:s.t1,pts:s.pts.flat()})))},t=JSON.stringify(out);
    try{await navigator.clipboard.writeText(t);$('copy').textContent='Copied'}catch{const a=$('raw');a.hidden=false;a.value=t;a.select()}setTimeout(()=>{$('copy').textContent='Copy sketches'},1800)};
  $('undo').onclick=()=>{const s=view.mine.at(-1);if(!s)return;view.mine=view.mine.slice(0,-1);db.drop('strokes',s.id);active=strokesOf(s.g).length?s.g:null;picked=strokesOf(s.g).at(-1)?.id??null;redo()};
  let sure=0;$('clear').onclick=()=>{ // Two presses, since it also clears what is saved
    if(Date.now()-sure>4000){sure=Date.now();$('clear').textContent='Press again to clear';setTimeout(()=>{$('clear').textContent='Clear this view'},4000);return}
    sure=0;$('clear').textContent='Clear this view';for(const s of view.mine){db.drop('strokes',s.id);if(s.g)db.drop('objects',s.g)}view.mine=[];active=picked=null;holding=false;redo()};
  const amend=f=>{const o=chosen();if(!o)return;const n={k:o.k,as:o.as,pin:o.pin,...f};if(!PERSON.has(n.as))n.pin=undefined;for(const s of o.members)fix.set(s.id,n);if(o.mine)keepObject(o.members[0].g,view,n);if(!o.mine)view.objects=view.objects.map(q=>q===o?solveObject(view,o.members,view.pose.target):q);redo()};
  $('far').oninput=e=>{let x=+e.target.value;if(Math.abs(x)<5)x=0;const o=chosen();if(!o)return;amend(o.kind==='person'?{pin:x?ease(o)*2**(x/100):undefined}:{k:2**(x/100)})};
  $('guess').onclick=()=>{guess=!guess;$('guess').setAttribute('aria-pressed',guess);for(const v of views)solve(v);join();redo()};
  $('modelled').onclick=()=>{modelled=!modelled;$('modelled').setAttribute('aria-pressed',modelled);if(modelled){roof=true;$('roof').setAttribute('aria-pressed',true)}ask(7)};
  $('auto').onclick=()=>amend({pin:undefined,k:1});
  $('stand').onclick=()=>amend({as:'stand',k:1});$('person').onclick=()=>amend({as:'person',k:1});$('upright').onclick=()=>amend({as:'upright',k:1});$('seated').onclick=()=>amend({as:'seated',k:1});$('roof').onclick=()=>{roof=!roof;$('roof').setAttribute('aria-pressed',roof);ask(2)};$('ruler').onclick=()=>{ruler=!ruler;$('ruler').setAttribute('aria-pressed',ruler);ask(1)};
  $('join').onclick=()=>amend({as:'join',k:1});$('lay').onclick=()=>amend({as:'surface',k:1});

  const spot=(P,e,size)=>{const b=P.el.getBoundingClientRect();return [(e.clientX-b.left)/b.width*size[0],(e.clientY-b.top)/b.height*size[1]]};
  let serial=0;
  /* Every object is a layer of its own. A stroke joins the active one if it plainly continues it, or always if it was tapped. */
  let active=null,holding=false,joining=null;
  const strokesOf=g=>view.mine.filter(s=>s.g===g);
  const homeOf=s=>active&&belongs(s,strokesOf(active),{held:holding})?active:s.g&&!strokesOf(s.g).length&&s.g!==active?s.g:'o'+s.id;
  function choose(m,look=true){
    if(look&&m)setTimeout(frame,60);
    if(joining&&m&&m.g!==joining){const to=joining,f=fix.get(strokesOf(to)[0]?.id);for(const s of strokesOf(m.g)){s.g=to;if(f)fix.set(s.id,f);else fix.delete(s.id);keepStroke(view,s)}db.drop('objects',m.g);joining=null;active=to;holding=true;picked=strokesOf(to)[0].id;redo();return}
    joining=null;picked=m?.id??null;active=m?.g??null;holding=!!m;redo()}
  $('fresh').onclick=()=>{active=null;holding=false;joining=null;picked=null;tell()};
  $('split').onclick=()=>{const o=chosen();if(!o?.mine||o.members.length<2)return;const s=o.members.reduce((a,b)=>(b.t0||0)>=(a.t0||0)?b:a);s.g='o'+s.id;fix.delete(s.id);keepStroke(view,s);active=s.g;holding=true;picked=s.id;redo()};
  $('merge').onclick=()=>{const o=chosen();joining=joining?null:o?.mine?o.members[0].g:null;tell()};
  $('remove').onclick=()=>{const o=chosen();if(!o?.mine)return;for(const s of o.members)db.drop('strokes',s.id);db.drop('objects',o.members[0].g);view.mine=view.mine.filter(s=>!o.members.includes(s));active=picked=null;holding=false;redo()};
  L.el.onpointerdown=e=>{L.el.setPointerCapture(e.pointerId);const p=spot(L,e,view.size);drawing={id:'m'+Date.now()+serial++,layer:2,mine:true,g:null,t0:Date.now(),c:'#c8102e',w:4,d:0,pts:[[...p,.5]]};hover=p};
  L.el.onpointermove=e=>{hover=spot(L,e,view.size);if(drawing){const q=drawing.pts.at(-1);if(Math.hypot(q[0]-hover[0],q[1]-hover[1])>6)drawing.pts.push([...hover,e.pointerType==='pen'?e.pressure:.5]);if(drawing.pts.length>2){drawing.g=homeOf(drawing);picked=drawing.id;redo()}}else ask(3)};
  L.el.onpointerup=()=>{if(!drawing)return;const s=drawing;drawing=null;
    if(s.pts.length>2){s.t1=Date.now();s.g=homeOf(s);s.pts=s.pts.map(p=>p.map((n,i)=>i<2?Math.round(n*10)/10:n));view.mine=[...view.mine,s];picked=s.id;active=s.g;keepStroke(view,s)}
    else{const p=s.pts[0];let best=40,hit=null;for(const o of view.objects)if(o.mine)for(const m of o.members)for(const q of m.pts){const d=Math.hypot(q[0]-p[0],q[1]-p[1]);if(d<best){best=d;hit=m}}choose(hit)}
    redo()};
  L.el.onpointercancel=()=>{drawing=null;redo()};L.el.onpointerleave=()=>{if(!drawing){hover=null;ask(3)}};
  const held=new Map();const still=()=>cancelAnimationFrame(fly);
  const here=e=>{const b=R.el.getBoundingClientRect();return [e.clientX-b.left,e.clientY-b.top]};let tap=null;
  const grabs=q=>plane&&(inQuad(plane.C,...q)||Math.hypot(plane.h[0]-q[0],plane.h[1]-q[1])<26);
  // The distance along the sight line nearest to the pointer. Looking straight down the line, up and down does it instead.
  const along=(q,s)=>{const cam=eyeOf(),E=s.o.view.cam,a=cam.at(on(E,...s.mid,s.d0*.9)),b=cam.at(on(E,...s.mid,s.d0*1.1));if(!a||!b||Math.hypot(a[0]-b[0],a[1]-b[1])<7)return s.d0*Math.exp((s.from[1]-q[1])*.006);
    const ln=E.ray(...s.mid),P=onLine(ln.o,ln.d,cam.ray(...q));return P?V.dot(V.sub(P,ln.o),ln.d)/V.dot(ln.d,ln.d):null};
  R.el.onpointerdown=e=>{R.el.setPointerCapture(e.pointerId);still();const q=here(e);tap={q,t:Date.now(),moved:false};
    if(!held.size&&grabs(q)){const s={o:plane.o,mid:plane.mid,d0:plane.d,from:q};s.off=1;const a=along(q,s);s.off=a>0?plane.d/a:1;s.stops=stops(plane.o);slide=s;ask(2);return}
    held.set(e.pointerId,[e.clientX,e.clientY])};
  R.el.onpointermove=e=>{if(tap&&Math.hypot(here(e)[0]-tap.q[0],here(e)[1]-tap.q[1])>5)tap.moved=true;
    if(slide){if(!tap?.moved)return;let d=along(here(e),slide);if(!d||d<=0)return;d=Math.min(60,Math.max(.8,d*slide.off));const s=slide.stops.map(q=>({...q,e:Math.abs(Math.log(d/q.d))})).filter(q=>q.e<.03).sort((a,b)=>a.e-b.e)[0];slide.stop=s||null;slide.moved=true;moveTo(slide.o,s?s.d:d);return}
    if(!held.size)R.el.style.cursor=grabs(here(e))?'move':'';
    const was=held.get(e.pointerId);if(!was)return;const now=[e.clientX,e.clientY];
    if(held.size===2){const o=[...held].find(([i])=>i!==e.pointerId)[1],a=Math.hypot(was[0]-o[0],was[1]-o[1]),b=Math.hypot(now[0]-o[0],now[1]-o[1]);look.far=Math.min(130,Math.max(8,look.far*a/(b||1)))}
    else{look.yaw-=(now[0]-was[0])*.008;look.pitch=Math.min(1.5,Math.max(.03,look.pitch+(now[1]-was[1])*.006))}held.set(e.pointerId,now);ask(2)};
  R.el.onpointerup=R.el.onpointercancel=e=>{held.delete(e.pointerId);
    if(slide){const o=slide.o,m=slide.moved;slide=null;if(m)amend(o.kind==='person'?{pin:o.pin}:{k:fix.get(o.members[0].id).k});else ask(2)}
    else if(tap&&!tap.moved&&e.type==='pointerup'){ // Tap a body to pick it, going to a view it was drawn in if need be
      const cam=eyeOf();let best=null;for(const p of people){const a=cam.at(headAt(p)),b=cam.at(p.at);if(!a||!b)continue;const D=[b[0]-a[0],b[1]-a[1]],k=Math.max(0,Math.min(1,((tap.q[0]-a[0])*D[0]+(tap.q[1]-a[1])*D[1])/(D[0]**2+D[1]**2||1))),z=Math.hypot(tap.q[0]-a[0]-k*D[0],tap.q[1]-a[1]-k*D[1]);if(z<24&&(!best||z<best.z))best={z,p}}
      if(best){const f=best.p.seen.find(f=>f.o.view===view)||best.p.seen[0];if(f.o.view!==view){const y={...look};go(f.o.view,$('views').children[views.indexOf(f.o.view)]);Object.assign(look,y)}choose(f.o.members[0],false)}}
    tap=null};
  R.el.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey&&document.activeElement!==R.el)return;e.preventDefault();look.far=Math.min(130,Math.max(8,look.far*Math.exp(e.deltaY*.0012)));ask(2)},{passive:false});
  for(const [id,k] of [['nearer',.8],['farther',1.25]])$(id).onclick=()=>{look.far=Math.min(130,Math.max(8,look.far*k));ask(2)};
  R.el.onkeydown=e=>{const m={ArrowLeft:[.1,0],ArrowRight:[-.1,0],ArrowUp:[0,.08],ArrowDown:[0,-.08]}[e.key];if(!m)return;e.preventDefault();look.yaw+=m[0];look.pitch=Math.min(1.5,Math.max(.03,look.pitch+m[1]));ask(2)};

  for(const v of views)solve(v);
  let wide=0;const size=()=>{const w=$('left').clientWidth+innerWidth/1e5;if(w===wide)return;wide=w;L.fit(1.6);R.fit(innerWidth<760?1.25:1.6);ask(15)};
  const ro=new ResizeObserver(size);ro.observe($('fig'));size();note.remove();
  const say=(t,bad)=>{$('status').textContent=t;$('status').dataset.bad=bad?'1':''};
  $('own').hidden=false;example();document.body.dataset.ready='1';
  // Storage can take a while to answer. Anything drawn before then is saved once it does.
  const kept=await store(say);db=kept;
  if(kept.ready){if(kept.saved.strokes.length){const early=views.map(v=>[v,v.mine.filter(s=>!isExample(s))]).filter(([,l])=>l.length);$('own').onclick();for(const v of views)v.mine=v.mine.filter(s=>!early.some(([,l])=>l.includes(s)));restore(kept.saved);for(const [v,l] of early)for(const s of l){v.mine=[...v.mine,s];keepStroke(v,s)}const f=views.filter(v=>v.mine.length).sort((a,b)=>Math.max(...b.mine.map(s=>s.t0))-Math.max(...a.mine.map(s=>s.t0)))[0]||views[1];go(f,$('views').children[views.indexOf(f)])}
    else for(const v of views)for(const s of v.mine)if(!isExample(s))keepStroke(v,s)}
}
start().catch(e=>{console.error(e);note.textContent='The 3D view needs WebGL, which this browser did not provide. The findings below stand without it.'});
