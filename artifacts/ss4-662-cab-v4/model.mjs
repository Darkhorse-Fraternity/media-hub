import {recipe as oldRecipe,views as oldViews,textureBindings} from "../ss4-662-cab-v3/model.mjs";
import {optimizeProportions,mappedPoint} from "./proportions.mjs";
export {textureBindings};
export const textureDirectory="../ss4-662-cab-v3/textures";
export const recipe=structuredClone(oldRecipe);

// The previous lower gasket ran behind the instrument bank. Constrain and
// build the visible glazing opening instead of treating the hidden edge as it.
for(const side of [-1,1]){
  const id=side<0?"front-left-glazing":"front-right-glazing",n=recipe.nodes.find(n=>n.id===id);
  n.translation=[side*.775,1.825,-1.37];n.scale=[1.31,.65,.024];
}
const centerPost=recipe.nodes.find(n=>n.id==="front-center-post");
centerPost.translation=[0,1.825,-1.34];centerPost.scale=[.24,.76,.15];
for(const g of recipe.geometries)if(g.id.startsWith("front-seal-")&&g.path){
  g.path=g.path.map(([x,y,z])=>[Math.sign(x)*(.12+(Math.abs(x)-.1)/1.32*1.31),1.5+(y-1.3)/.86*.65,z]);
}

export const alignment=optimizeProportions(recipe);
const p=alignment.vector;
const shell=/^(floor$|front-|left-sill|right-sill|left-header|right-header|left-rear-post|right-rear-post|left-window-post|right-door-post|left-glazing|right-glazing|side-|roof-|right-door-|right-long-grille|right-grille-hole|fan-|overhead-)/;
const panel=/^(instrument-panel$|console-instrument-lip|console-section-|dial-|screen-|left-screen-|center-screen-|strip-module-|small-right-meter-|large-right-meter-|small-meter-|left-device-)/;
const desk=/^(console-|right-console-extension|wheel-|controller-|brake-|yellow-control-|left-toggle-|right-toggle-|switch-bank-|button-|center-low-lever)/;
const fixture=/^(fan-|front-window-box-|front-sunvisor-|overhead-|side-window-latch-|right-door-handle$|right-door-pull|right-grille-hole-)/;
const changed=new Set();
for(const n of recipe.nodes){
  const kind=n.id.startsWith("assistant-")?"assistant":n.id.startsWith("driver-")?"driver":n.id.startsWith("front-seal-")?"windshield":n.id.startsWith("side-seal-")?"side-window":shell.test(n.id)?"shell":panel.test(n.id)?"panel":desk.test(n.id)?"desk":null;
  if(!kind)continue;
  const g=recipe.geometries.find(g=>g.id===n.geometry);
  if(g.type==="tube"&&!changed.has(g.id)){
    changed.add(g.id);
    if(["shell","windshield","side-window","driver","assistant"].includes(kind)&&!fixture.test(n.id))g.path=g.path.map(v=>mappedPoint(v,kind,p));
    else{
      const center=[0,1,2].map(i=>(Math.min(...g.path.map(v=>v[i]))+Math.max(...g.path.map(v=>v[i])))/2);
      const moved=mappedPoint(center,kind,p);g.path=g.path.map(v=>v.map((x,i)=>x+moved[i]-center[i]));
    }
    continue;
  }
  n.translation=mappedPoint(n.translation,kind,p);
  if(kind==="shell"&&!fixture.test(n.id)){n.scale[0]*=p[7];n.scale[2]*=p[8];}
  if(["instrument-panel","console-instrument-lip"].includes(n.id))n.scale[0]*=p[10];
  if(kind==="desk"&&/^console-|right-console-extension/.test(n.id)){
    n.scale[0]*=p[9];if(!n.id.includes("lip"))n.scale[2]*=p[11];
  }
  if(kind==="driver"||kind==="assistant"){
    if(/-back$|-back-bolster-|-arm-support-/.test(n.id))n.scale[1]*=p[17];
    if(/-seat$|-back$|-arm-[lr]$|-headrest$|-cushion-bolster-|-back-bolster-/.test(n.id))n.scale[2]*=p[16];
    if(n.id.endsWith("-foot")){n.translation[1]=.035;n.scale[1]=.07;}
    if(n.id.endsWith("-post")){n.translation[1]=(.07+p[18]-.05)/2;n.scale[1]=p[18]-.05-.07;}
  }
}

// Build the fitted windshield as a leaning plane. Merely moving its centre
// would leave the rendered corners inconsistent with the fitted points.
const front=-1.38,tilt=p[15]*p[8],angle=Math.atan2(tilt,.65),qx=[Math.sin(angle/2),0,0,Math.cos(angle/2)];
const outer=(.12+1.31*p[14])*p[7],inner=.12*p[7];
const glassZ=front+(-1.37-front+p[15]/2)*p[8];
const bodyTopZ=front+(-1.325-front+p[15])*p[8];
const rearZ=front+2.8*p[8];
for(const side of [-1,1]){
  const glass=recipe.nodes.find(n=>n.id===(side<0?"front-left-glazing":"front-right-glazing"));
  glass.translation=[side*(outer+inner)/2,1.825,glassZ];glass.scale=[outer-inner,Math.hypot(.65,tilt),.024];glass.rotation=qx;
  const post=recipe.nodes.find(n=>n.id===(side<0?"front-left-post":"front-right-post"));
  post.translation=[side*(outer+.06*p[7]),1.825,front+(-1.33-front+p[15]/2)*p[8]];post.scale=[.12*p[7],Math.hypot(.76,tilt),.15];post.rotation=qx;
  const zFront=front+(p[19]-front)*p[8],zRear=front+(p[20]-front)*p[8];
  const sideGlass=recipe.nodes.find(n=>n.id===(side<0?"left-glazing":"right-glazing"));
  sideGlass.translation=[side*1.53*p[7],1.615,(zFront+zRear)/2];sideGlass.scale=[.024,1.07,zRear-zFront];
  const divider=recipe.nodes.find(n=>n.id===`side-window-divider-${side}`);
  divider.translation=[side*1.455*p[7],1.64,zFront+(zRear-zFront)*.77];
  const latch=recipe.nodes.find(n=>n.id===`side-window-latch-${side}`);
  latch.translation=[side*(1.455*p[7]-.025),1.3,divider.translation[2]+.03];
  const sill=recipe.nodes.find(n=>n.id===`side-window-sill-${side}`);
  sill.translation=[side*1.455*p[7],1.065,(zFront+zRear)/2];sill.scale=[.12,.04,zRear-zFront];
  const rearPost=recipe.nodes.find(n=>n.id===(side<0?"left-window-post":"right-door-post"));
  rearPost.translation=[side*1.53*p[7],1.65,zRear+.04];
  const header=recipe.nodes.find(n=>n.id===(side<0?"left-header":"right-header"));
  header.translation[2]=(bodyTopZ+rearZ)/2;header.scale[2]=rearZ-bodyTopZ;
  const lowFront=front+(-1.325-front)*p[8];
  let contour=[[lowFront,1.08],[zFront,1.08],[zFront,2.17],[bodyTopZ,2.17]];
  if(side<0)contour=contour.map(([z,y])=>[-z,y]).reverse();
  const geometry=`front-corner-cheek-${side}`;
  recipe.geometries.push({id:geometry,type:"extrude",contour,depth:.12*p[7],bevel:0});
  const a=-side*Math.PI/2;
  recipe.nodes.push({id:geometry,label:"前窗与侧窗之间的转角围板",geometry,material:"clay",translation:[side*1.59*p[7],0,0],scale:[1,1,1],rotation:[0,Math.sin(a/2),0,Math.cos(a/2)]});
}
centerPost.translation=[0,1.825,front+(-1.34-front+p[15]/2)*p[8]];centerPost.scale=[.24*p[7],Math.hypot(.76,tilt),.15];centerPost.rotation=qx;
const frontHeader=recipe.nodes.find(n=>n.id==="front-header");frontHeader.translation[2]=bodyTopZ;
for(let i=0;i<3;i++){
  const roof=recipe.nodes.find(n=>n.id===`roof-panel-${i}`),seam=recipe.nodes.find(n=>n.id===`roof-seam-${i}`),length=rearZ-bodyTopZ;
  roof.translation[2]=bodyTopZ+length*(i+.5)/3;roof.scale[2]=length/3-.014;
  seam.translation[2]=bodyTopZ+length*i/3;
}

// Keep the right brake inside the narrowing side wall. The handle runs aft,
// rather than protruding through the wall along the transverse X direction.
const maxRight=1.455*p[7]-.095,body=recipe.nodes.find(n=>n.id==="brake-black-body"),offset=maxRight-body.translation[0];
for(const n of recipe.nodes.filter(n=>/^brake-(black-body|cap|cap-face|white-band)$/.test(n.id)))n.translation[0]+=offset;
const grip=recipe.geometries.find(g=>g.id==="brake-side-handle-geometry");
grip.path=[[maxRight,1.31,body.translation[2]],[maxRight,1.31,body.translation[2]+.16]];
const band=recipe.nodes.find(n=>n.id==="brake-white-band");band.translation=[maxRight,1.31,body.translation[2]+.15];

// Reference camera is fitted together with the silhouette. Other cameras keep
// the same practical overview/driver directions while following the new space.
export const views=structuredClone(oldViews);
views[0].camera=alignment.camera;
views[0].label="窗框与台面外轮廓约束的参考机位";
views[1].camera.eye=[3.8,4.4,4.7];
views[2].camera.eye=[-.78*p[13],1.52,.43+p[12]];
views[3].camera.orthoScale=Math.max(3.5,2.8*p[8]+.45);
recipe.camera=views[0].camera;
export const scene={title:"SS4-662 B节司机室 · 整体比例优化 v4",description:"联合优化前窗、侧窗、台面外缘、座椅与相机；按厂家3.1m外形宽度作合理性上限校验，内部尺度仍为估计值。人工照片边界存在误差，未标定真实镜头畸变。",recipe,views};
