// Photo-driven corrections. Preserve v1/v2 for comparison.
import {recipe as previous,views as oldViews} from "../ss4-662-cab-v2/model.mjs";
import {alignCamera} from "./calibration.mjs";
export const recipe=structuredClone(previous);
const nodes=recipe.nodes;
const qx=a=>[Math.sin(a/2),0,0,Math.cos(a/2)];
const erase=pattern=>{recipe.nodes=recipe.nodes.filter(n=>!pattern.test(n.id));};
const update=(id,v)=>Object.assign(recipe.nodes.find(n=>n.id===id),v);
const add=(id,label,p,s,m="metal",geometry="box",rotation)=>recipe.nodes.push({id,label,geometry,translation:p,scale:s,material:m,...(rotation?{rotation}:{})});
const box=(id,label,p,s,m="metal",soft=false)=>add(id,label,p,s,m,soft?"soft-box":"box");
const cyl=(id,label,p,s,m="metal",r)=>add(id,label,p,s,m,"cylinder",r);
function line(id,label,a,b,r=.004,m="metal"){
  const geometry=id+"-geometry";recipe.geometries.push({id:geometry,type:"tube",path:[a,b],radius:r,radialSegments:8,segments:8});
  add(id,label,[0,0,0],[1,1,1],m,geometry);
}
recipe.materials.push(
  {id:"left-lcd",color:[.12,.085,.07],roughness:.6},
  {id:"right-lcd",color:[.57,.61,.59],roughness:.55},
  {id:"blue-lcd",color:[.025,.13,.55],roughness:.6},
  {id:"switch-plate",color:[.28,.3,.3],roughness:.65},
  {id:"seat-seam",color:[.36,.37,.35],roughness:.7},
);

// Remove invented repeated panels, stairs, coarse floor joints and symmetry.
erase(/^(access-|floor-seam-|driver-footplate|footplate-rib-|heater-|left-equipment-stack|radio-case|radio-display|radio-key-|radio-cable|brake-stem|brake-handle|assistant-stem|assistant-handle|square-meter-|vertical-module-|indicator-|left-screen-column-|center-screen-column-|left-screen-header|center-screen-header|roof-light-|roof-access-panel|roof-screw-)/);
// A photo-visible lower console is mostly continuous sheet metal. Its fittings
// are small, irregularly spaced, rather than three identical cabinet doors.
for(const [i,x,y] of [[0,-.92,.67],[1,-.21,.64],[2,.14,.61]]){
  box(`lower-fitting-${i}`,"照片可见下围小型附件",[x,y,-.55],[.09,.12,.024],"panel-edge");
  box(`lower-fitting-inset-${i}`,"下围附件凹槽",[x,y,-.53],[.045,.065,.009],"rubber");
}
recipe.geometries.push({id:"triangle-footplate",type:"extrude",contour:[[0,0],[.4,0],[.32,.3]],depth:.015,bevel:0});
add("small-footplate","左侧小型斜踏板",[-.94,.11,-.46],[1,1,1],"switch-plate","triangle-footplate",qx(Math.PI/2));

// Different visible screen layouts: warm/dark left display and pale right
// display with narrow vertical columns and a blue region, no invented values.
update("screen-left",{material:"left-lcd"});update("screen-center",{material:"right-lcd"});
for(let i=0;i<6;i++){
  box(`left-lcd-row-${i}`,"左屏可见横向界面分区",[-.63,1.155+i*.031,-.987],[.27,.003,.004],"panel-edge");
}
box("left-lcd-highlight","左屏下方高亮状态带",[-.63,1.16,-.984],[.26,.018,.004],"dial");
for(let i=0;i<3;i++)box(`right-lcd-strip-${i}`,"右屏可见深色竖列",[.31+i*.06,1.24,-.986],[.022,.19,.004],"metal");
box("right-lcd-blue-region","右屏蓝色区域",[.535,1.24,-.986],[.082,.22,.004],"blue-lcd");

// The photo has two tiers of tall, narrow analogue-looking indicator modules.
// Replace the former uniform yellow tile matrix with curved strips and ticks.
for(let row=0;row<2;row++)for(let col=0;col<4;col++){
  const x=-.32+col*.105,y=1.12+row*.205,id=`strip-module-${row}-${col}`;
  box(id,"上下分区的竖向指示模块",[x,y,-1.026],[.083,.184,.03],"rubber");
  const pts=[[x-.012,y-.075,-1.004],[x-.026,y-.02,-1.004],[x-.025,y+.035,-1.004],[x-.01,y+.075,-1.004]];
  for(let k=1;k<pts.length;k++)line(`${id}-curve-${k}`,"条形指示器可见弧线",pts[k-1],pts[k],.003,"dial");
  for(let k=0;k<5;k++)line(`${id}-tick-${k}`,"条形指示器刻度轮廓",[x-.01,y-.06+k*.028,-.998],[x+.011,y-.06+k*.028,-.998],.0018,"dial");
}

// Smaller three-meter cluster and a separate four-meter cluster at the right.
function meter(id,x,y,size){
  box(id+"-case","按照片分区的独立方表",[x,y,-1.023],[size,size,.03],"rubber",true);
  box(id+"-face","方表浅色表面",[x,y,-1.002],[size*.8,size*.8,.012],"dial");
  cyl(id+"-center","方表内圆轮廓",[x,y,-.989],[size*.29,.005,size*.29],"panel-edge",qx(Math.PI/2));
  cyl(id+"-inner","方表内表面",[x,y,-.984],[size*.25,.005,size*.25],"dial",qx(Math.PI/2));
  line(id+"-needle","表针轮廓（读数未还原）",[x,y,-.977],[x-size*.1,y+size*.16,-.977],.0018);
}
for(let i=0;i<3;i++)meter(`small-right-meter-${i}`,.68+i*.14,1.13,.12);
box("small-meter-upper-display","小表组上方矩形设备区",[.82,1.32,-1.025],[.39,.15,.026],"rubber");
for(let i=0;i<3;i++){
  box(`small-meter-status-${i}`,"小表组上方可见窄指示窗",[.68+i*.14,1.31,-1.003],[.07,.016,.009],"panel-edge");
  cyl(`small-meter-lamp-${i}`,"小表组上方指示灯",[.68+i*.14,1.39,-1.005],[.012,.005,.012],"green",qx(Math.PI/2));
}
for(let row=0;row<2;row++)for(let col=0;col<2;col++)meter(`large-right-meter-${row}-${col}`,1.12+col*.19,1.13+row*.2,.15);

// The low yellow controls sit above the switch bank. The tall black brake
// unit is a different object; it is not an ivory ball on a thin rod.
update("switch-bank-right",{material:"switch-plate",scale:[.5,.025,.29],translation:[.83,1.045,-.63]});
update("switch-bank-left",{material:"switch-plate",scale:[.35,.025,.23]});
for(const n of recipe.nodes.filter(n=>/^right-toggle/.test(n.id)))n.translation[1]-=.025;
box("yellow-control-base","黄色控制件黑色底座",[.81,1.075,-.805],[.38,.045,.11],"rubber",true);
for(let i=0;i<2;i++){
  box(`yellow-control-${i}`,"照片可见黄色横向控制件",[.71+i*.18,1.12,-.79],[.115,.025,.065],"indicator",true);
  cyl(`yellow-control-pivot-${i}`,"黄色控制件支点",[.71+i*.18,1.085,-.8],[.018,.04,.018]);
}
cyl("brake-black-body","右侧黑色直立制动装置",[1.24,1.21,-.66],[.056,.33,.056],"rubber");
cyl("brake-cap","制动装置顶部表盖",[1.24,1.39,-.66],[.077,.035,.077],"metal",qx(.38));
cyl("brake-cap-face","顶部浅色表面",[1.24,1.409,-.649],[.059,.006,.059],"dial",qx(.38));
line("brake-side-handle","黑色装置侧向握把",[1.24,1.31,-.66],[1.43,1.31,-.65],.018,"rubber");
box("brake-white-band","侧握把浅色标记",[1.41,1.31,-.65],[.035,.04,.04],"dial",true);
// The photo's brake unit is on a projecting right-hand shelf, well forward
// of the instrument bank. A single straight desktop hid this asymmetry.
box("right-console-extension","照片可见右侧台面伸出区",[1.28,.98,-.35],[.42,.085,.67],"console");
for(const n of recipe.nodes.filter(n=>/^brake-(black-body|cap|cap-face|side-handle|white-band)$/.test(n.id))){
  const g=recipe.geometries.find(g=>g.id===n.geometry);
  if(g.type==="tube")g.path=g.path.map(p=>[p[0]+.2,p[1],p[2]+.46]);
  else{n.translation[0]+=.2;n.translation[2]+=.46;}
}
line("center-low-lever","手轮右侧低矮控制柄",[-.18,1.052,-.53],[.025,1.11,-.66],.018,"rubber");
box("center-low-lever-grip","低控制柄握把",[.02,1.11,-.65],[.08,.035,.045],"rubber",true);

// Left-side devices are separately housed and stacked with gaps, not a tower.
for(const [i,y,w,h] of [[0,1.13,.21,.12],[1,1.33,.22,.19],[2,1.58,.25,.17]]){
  box(`left-device-${i}`,"左侧分体车载设备",[-1.28,y,-.91],[w,h,.17],"rubber",true);
  box(`left-device-front-${i}`,"左侧设备面板",[-1.28,y,-.815],[w*.78,h*.64,.014],i===2?"screen":"panel-edge");
  for(let k=0;k<3;k++)box(`left-device-key-${i}-${k}`,"左侧设备小按键",[-1.34+k*.055,y-h*.34,-.802],[.024,.013,.009],"dial");
}
box("left-device-bracket","左侧设备安装支架",[-1.39,1.36,-1.02],[.05,.66,.05],"metal");

// Window seals were too thick and looked like black structural beams.
for(const g of recipe.geometries)if(/^(front-seal-|side-seal-)/.test(g.id)&&g.radius)g.radius=.006;
update("side-window-divider--1",{translation:[-1.455,1.64,-.08],scale:[.025,1.05,.027]});
update("side-window-divider-1",{translation:[1.455,1.64,-.08],scale:[.025,1.05,.027]});
// Right visible long grille; do not mirror it into an occluded left wall.
box("right-long-grille-frame","照片可见右侧长条格栅",[1.443,.8,.4],[.045,.14,.94],"panel-edge");
for(let row=0;row<2;row++)for(let col=0;col<15;col++)cyl(`right-grille-hole-${row}-${col}`,"右侧格栅圆孔轮廓",[1.414,.765+row*.06,-.03+col*.06],[.012,.004,.012],"rubber",[0,0,Math.SQRT1_2,Math.SQRT1_2]);

// The visible right seat is farther aft; use a padded roll rather than a cube.
erase(/^(driver|assistant)-headrest-post-/);
recipe.geometries.push({id:"pillow",type:"box",bevel:.4,subdivisions:6});
for(const id of ["driver","assistant"]){
  update(`${id}-headrest`,{geometry:"pillow",scale:[.5,.18,.15]});
  update(`${id}-back`,{scale:[.51,.49,.085]});
  update(`${id}-foot`,{scale:[.18,.045,.18],material:"rubber"});
  update(`${id}-seat`,{scale:[.55,.1,.56]});
  for(const side of [-1,1])update(`${id}-back-bolster-${side}`,{scale:[.075,.4,.065]});
  for(let i=0;i<4;i++)cyl(`${id}-bellows-${i}`,"座椅下方调节机构轮廓",[id==="driver"?-.78:.77,.22+i*.04,.47],[.1,.018,.1],"rubber");
}
function turnSeat(prefix,center,offset,yaw){
  const c=Math.cos(yaw),s=Math.sin(yaw),turn=p=>{const x=p[0]-center[0],z=p[2]-center[2];return [center[0]+x*c+z*s+offset[0],p[1]+offset[1],center[2]-x*s+z*c+offset[2]];};
  for(const n of recipe.nodes.filter(n=>n.id.startsWith(prefix))){
    const g=recipe.geometries.find(g=>g.id===n.geometry);
    if(g.type==="tube"){g.path=g.path.map(turn);continue;}
    n.translation=turn(n.translation);
    const [x,y,z,w]=n.rotation||[0,0,0,1],a=Math.sin(yaw/2),b=Math.cos(yaw/2);
    n.rotation=[b*x+a*z,b*y+a*w,b*z-a*x,b*w-a*y];
  }
}
turnSeat("assistant-",[.77,0,.47],[.08,0,.19],-.13);
turnSeat("driver-",[-.78,0,.47],[-.04,0,-.04],.15);

// Two distinct visible overhead boxes, not duplicated three-button panels.
erase(/^window-box-key-/);
update("front-window-box--1",{scale:[.24,.12,.075],material:"clay",translation:[-.76,2.21,-1.12]});
update("front-window-box-1",{scale:[.37,.18,.075],material:"dial",translation:[.76,2.2,-1.12]});
for(let i=0;i<2;i++)box(`overhead-right-control-${i}`,"右上设备盒可见控制孔",[.77+i*.09,2.2,-1.072],[.028,.025,.008],"rubber");
box("overhead-left-control","左上设备盒窄开口",[-.76,2.21,-1.072],[.1,.018,.008],"panel-edge");

// Reduce console-to-seat depth after comparing the photo silhouette. This is
// a relative correction from the image, not a measured cabin dimension.
erase(/^(left-lcd-row-|left-lcd-highlight|right-lcd-strip-|right-lcd-blue-region)/);
export const textureBindings={"left-lcd":"lcd-left.png","right-lcd":"lcd-right.png"};
recipe.geometries.push({id:"photo-screen-plane",type:"mesh",base:{type:"box",bevel:0,subdivisions:1},edits:[
  {op:"delete",select:{not:{tag:"front"}}},
  {op:"translate",select:{all:true},offset:[0,0,-.5]},
  {op:"uv_project",mode:"cube",pack:true,margin:0,rotate:false},
]});
update("screen-left",{geometry:"photo-screen-plane",scale:[.31,.25,1]});
update("screen-center",{geometry:"photo-screen-plane",scale:[.32,.25,1]});
for(const m of recipe.materials)if(textureBindings[m.id])m.doubleSided=true;
export const views=structuredClone(oldViews);
export const alignment=alignCamera(recipe.nodes);
views[0].camera=alignment.camera;
recipe.camera=views[0].camera;
export const scene={title:"SS4-662 B节司机室 · 照片形状修正版 v3",description:"根据放大照片纠正v2的通用化猜测：大小表组分区、黑色制动装置与黄色低控制件、条形指示器、分体设备、座椅相对位置以及细窗框。尺寸和相机仍是近似值，未声称逐件精确复刻。",recipe,views};
