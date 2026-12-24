// Keeps drawings in this browser. The first visit starts from the captured sketches in ../fixtures.
const KEY='sketch-to-space';
export async function store(status){
  const read=()=>{try{return JSON.parse(localStorage[KEY])}catch{return null}},write=d=>{try{localStorage[KEY]=JSON.stringify(d);status('Saved in this browser')}catch{status('Not saved. Use Copy sketches before you leave.',true)}};
  let data=read();
  if(!data){const f=await (await fetch('../fixtures/sketches.json')).json();data={views:{},strokes:{},objects:{}};
    for(const v of f.views)data.views[v.id]={name:v.name,order:v.order,pose:v.pose};
    for(const s of f.strokes)data.strokes[s.id]={view:s.view,g:s.group,t0:s.t0,t1:s.t1,c:s.color,w:s.width,pts:s.points};write(data)}
  else status('Saved in this browser');
  const list=c=>Object.entries(data[c]).map(([id,d])=>({id,...d}));
  return {ready:true,saved:{views:list('views'),strokes:list('strokes'),objects:list('objects')},put(c,id,d){data[c][id]=JSON.parse(JSON.stringify(d));write(data)},drop(c,id){delete data[c][id];write(data)}};
}
