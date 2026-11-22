// Manual photo landmarks, in the original 1280x720 B-cab frame.
// Outer edges constrain silhouette; object centres only constrain placement.
// Physical bounds are plausibility limits, not measured interior dimensions.
export const sourceSize=[1280,720];
const frontZ=-1.38,deskRear=-1.28;
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>a.map(v=>v/Math.hypot(...a));
export function project(point,camera){
  const forward=norm(sub(camera.target,camera.eye)),right=norm(cross(forward,camera.up)),vertical=cross(right,forward);
  const d=sub(point,camera.eye),z=dot(d,forward),f=360/Math.tan(camera.fov*Math.PI/360);
  return [640+f*dot(d,right)/z,360-f*dot(d,vertical)/z,z];
}
function camera(p){return {eye:p.slice(0,3),target:[p[3],p[4],-.7],up:[Math.sin(p[6]),Math.cos(p[6]),0],fov:p[5]};}
export function mappedPoint(point,kind,p){
  const q=[...point];
  if(kind==="shell"){
    q[0]*=p[7];
    if(q[2]<-1.1&&q[1]>1.5)q[2]+=p[15]*Math.min(1,(q[1]-1.5)/.65);
    q[2]=frontZ+(q[2]-frontZ)*p[8];
  }
  if(kind==="windshield"){
    q[0]=Math.sign(q[0])*(.12+(Math.abs(q[0])-.12)*p[14])*p[7];
    q[2]+=p[15]*(q[1]-1.5)/.65;q[2]=frontZ+(q[2]-frontZ)*p[8];
  }
  if(kind==="side-window"){
    q[0]*=p[7];const t=(q[2]+1.26)/1.53;
    q[2]=frontZ+(p[19]+t*(p[20]-p[19])-frontZ)*p[8];
  }
  if(kind==="panel")q[0]*=p[10];
  if(kind==="desk"){q[0]*=p[9];q[2]=deskRear+(q[2]-deskRear)*p[11];}
  if(kind==="driver"||kind==="assistant"){
    const center=kind==="driver"?-.826:.855;
    const seatZ=kind==="driver"?.390449:.620338;
    q[0]+=center*(p[13]-1);q[2]=seatZ+(q[2]-seatZ)*p[16]+p[12];
    q[1]=q[1]>=.56?p[18]+(q[1]-.56)*p[17]:q[1]*p[18]/.56;
  }
  return q;
}
function corner(node,x,y,z){
  const [qx,qy,qz,qw]=node.rotation||[0,0,0,1],v=[x*node.scale[0],y*node.scale[1],z*node.scale[2]],u=[qx,qy,qz];
  const uv=cross(u,v),uuv=cross(u,uv);
  return v.map((a,i)=>a+2*qw*uv[i]+2*uuv[i]+node.translation[i]);
}
export function landmarks(recipe){
  const byId=new Map(recipe.nodes.map(n=>[n.id,n]));
  const edges=[
    ["左前窗左上",[-1.43,2.15,-1.325],[324,222],"windshield",2],
    ["左前窗右上",[-.12,2.15,-1.325],[507,160],"windshield",2],
    ["左前窗左下",[-1.43,1.5,-1.325],[404,293],"windshield",2],
    ["左前窗右下",[-.12,1.5,-1.325],[587,263],"windshield",2],
    ["右前窗左上",[.12,2.15,-1.325],[579,132],"windshield",2],
    ["右前窗右上",[1.43,2.15,-1.325],[912,88],"windshield",2],
    ["右前窗左下",[.12,1.5,-1.325],[628,248],"windshield",2],
    ["右前窗右下",[1.43,1.5,-1.325],[910,232],"windshield",2],
    ["左侧窗上后角",[-1.455,2.15,.27],[136,354],"side-window",.9],
    ["左侧窗上前角",[-1.455,2.15,-1.26],[305,238],"side-window",.9],
    ["左侧窗下前角",[-1.455,1.08,-1.26],[377,342],"side-window",.6],
    ["右侧窗上前角",[1.455,2.15,-1.26],[1018,99],"side-window",.9],
    ["右侧窗下前角",[1.455,1.08,-1.26],[1004,393],"side-window",.9],
    ["台面前沿左端",[-1.48,1.025,-.38],[379,435],"desk",.7],
    ["台面前沿右端",[1.48,1.025,-.38],[1009,415],"desk",1.4],
  ];
  for(const [name,x,y,pixel] of [["仪表台左上",-.5,.5,[382,299]],["仪表台右上",.5,.5,[896,251]],["仪表台左下",-.5,-.5,[394,376]],["仪表台右下",.5,-.5,[940,344]]])
    edges.push([name,corner(byId.get("instrument-panel"),x,y,.5),pixel,"panel",1.2]);
  for(const [id,pixel,kind,weight] of [
    ["screen-left",[485,327],"panel",.5],["screen-center",[646,313],"panel",.5],
    ["dial-0",[422,321],"panel",.3],["controller-hub",[518,378],"desk",.5],
    ["assistant-seat",[750,552],"assistant",.7],["assistant-headrest",[765,633],"assistant",.7],
    ["driver-seat",[435,511],"driver",.5],
  ])edges.push([id,byId.get(id).translation,pixel,kind,weight]);
  return edges.map(([id,world,pixel,kind,weight])=>({id,world,pixel,kind,weight}));
}
export function optimizeProportions(recipe){
  const marks=landmarks(recipe),steps=[.1,.06,.1,.06,.06,3,.025,.025,.06,.025,.025,.08,.06,.025,.04,.04,.06,.04,.04,.08,.08];
  const bounds=[[-1.5,1.5],[1.9,2.34],[.7,2],[-.8,.8],[.45,1.4],[45,115],[-.6,.6],[.82,.975],[.7,1.25],[.78,1.08],[.78,1.08],[.65,1.8],[-.6,.35],[.8,1.25],[.72,.98],[0,.4],[.85,1.6],[.55,1],[.55,.85],[-1.05,-.15],[.3,1.3]];
  const bounded=p=>{
    const q=p.map((v,i)=>Math.min(bounds[i][1],Math.max(bounds[i][0],v)));
    q[9]=Math.min(q[9],3.04*q[7]/2.96);q[10]=Math.min(q[10],2.96*q[9]/2.84);
    q[2]=Math.min(q[2],frontZ+2.8*q[8]+.15);q[0]=Math.max(-1.45*q[7],Math.min(1.45*q[7],q[0]));return q;
  };
  function evaluate(p,details=false){
    const cam=camera(p),out=[];let cost=0;
    for(const mark of marks){const world=mappedPoint(mark.world,mark.kind,p),screen=project(world,cam);if(screen[2]<=.12)return details?null:1e12;
      const error=Math.hypot(screen[0]-mark.pixel[0],screen[1]-mark.pixel[1]);
      cost+=mark.weight*(error<25?error*error:50*error-625);out.push({...mark,world,projected:screen.slice(0,2),error});
    }
    // Keep geometry inside a plausible cab rather than winning the fit by
    // stretching the enclosure wider than the locomotive's published exterior.
    for(let i=0;i<p.length;i++){const [lo,hi]=bounds[i],v=Math.max(lo-p[i],0,p[i]-hi);cost+=v*v*(i===5?1e3:2e6);}
    const clearance=Math.max(2.96*p[9]-3.04*p[7],0),bank=Math.max(2.84*p[10]-2.96*p[9],0);
    cost+=2e5*(clearance*clearance+bank*bank);
    const rear=frontZ+2.8*p[8];cost+=2e5*Math.max(p[2]-rear-.15,0)**2;
    for(const [i,target,strength] of [[7,.93,1600],[8,1,700],[9,.94,700],[10,.94,700],[11,1,500],[12,0,1000],[13,1,1200],[14,.85,1600],[15,.15,1600],[16,1,1000],[17,.8,1500],[18,.65,1500],[19,-.65,500],[20,.7,500]])cost+=strength*(p[i]-target)**2;
    if(!details)return cost;
    const structural=out.filter(m=>["shell","windshield","side-window","desk","panel"].includes(m.kind)&&!m.id.startsWith("screen")&&m.id!=="dial-0"&&m.id!=="controller-hub");
    return {camera:cam,parameters:{shellWidthScale:p[7],shellDepthScale:p[8],desktopWidthScale:p[9],instrumentWidthScale:p[10],desktopDepthScale:p[11],seatOffsetZ:p[12],seatSpreadScale:p[13],windshieldSpanScale:p[14],windshieldTopRecess:p[15],seatDepthScale:p[16],backHeightScale:p[17],seatHeight:p[18],sideWindowFront:p[19],sideWindowRear:p[20]},vector:p,landmarks:out,cost,manualStructuralMeanError:structural.reduce((s,m)=>s+m.error,0)/structural.length,assumptions:["Manual source-frame marks, including uncertain/partly occluded corners","Pinhole projection, lens distortion uncalibrated","3.1m published exterior is only a plausibility upper bound","All physical dimensions remain estimates"]};
  }
  function solve(seed){
    const dim=seed.length,simplex=[seed,...seed.map((_,i)=>seed.map((v,k)=>v+(i===k?steps[i]:0)))].map(bounded).map(p=>({p,f:evaluate(p)}));
    const interp=(a,b,t)=>bounded(a.map((v,i)=>v+(b[i]-v)*t));
    for(let iteration=0;iteration<11000;iteration++){
      simplex.sort((a,b)=>a.f-b.f);const worst=simplex[dim],centroid=Array(dim).fill(0);
      for(let i=0;i<dim;i++)for(let k=0;k<dim;k++)centroid[k]+=simplex[i].p[k]/dim;
      const r=interp(worst.p,centroid,2),fr=evaluate(r);let candidate;
      if(fr<simplex[0].f){const e=interp(centroid,r,2),fe=evaluate(e);candidate=fe<fr?{p:e,f:fe}:{p:r,f:fr};}
      else if(fr<simplex[dim-1].f)candidate={p:r,f:fr};
      else{const outside=fr<worst.f,c=interp(centroid,outside?r:worst.p,.5),fc=evaluate(c);if(fc<(outside?fr:worst.f))candidate={p:c,f:fc};}
      if(candidate)simplex[dim]=candidate;
      else for(let i=1;i<=dim;i++){simplex[i].p=interp(simplex[0].p,simplex[i].p,.5);simplex[i].f=evaluate(simplex[i].p);}
    }
    simplex.sort((a,b)=>a.f-b.f);return simplex[0];
  }
  const starts=[
    [1.15,2.2,1.1,.1,1,85,.2,.93,1,.94,.94,1,0,1,.85,.15,1.2,.75,.7,-.6,.8],
    [.65,2.25,1.2,.35,.85,95,.17,.93,1,.94,.94,1,0,1,.85,.15,1,.8,.65,-.65,.7],
    [1.3,2.15,1,.1,1,80,.15,.9,.9,.92,.92,1.2,0,1,.8,.25,1.4,.7,.7,-.5,.9],
    [.8,2.3,1.1,0,.9,80,.2,.9,.85,.92,.92,1.4,0,1,.9,.1,1.3,.7,.75,-.5,.6],
  ];
  const candidates=starts.map(solve).sort((a,b)=>a.f-b.f),best=evaluate(candidates[0].p,true);
  const baseline=[.646915,2.341446,1.221063,.417341,.863432,95.378847,.174315,1,1,1,1,1,0,1,1,0,1,1,.56,-1.26,.27];
  best.baseline=evaluate(baseline,true);return best;
}
