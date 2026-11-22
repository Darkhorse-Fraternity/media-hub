// Manually selected visible landmarks in the 1280x720 B-cab 04:00 frame.
// This is a camera alignment aid, not survey calibration or automated matches.
export function alignCamera(nodes){
  const byId=new Map(nodes.map(n=>[n.id,n.translation]));
  const points=[
    ["screen-left",[485,327],1], ["screen-center",[646,313],1],
    ["dial-0",[422,321],.7], ["dial-3",[443,344],.7],
    ["controller-hub",[518,378],1], ["brake-cap-face",[851,311],1],
    ["assistant-seat",[750,552],1.2], ["assistant-headrest",[765,633],1],
    ["driver-seat",[435,511],.6],
  ].map(([id,pixel,weight])=>({id,world:byId.get(id),pixel,weight}));
  const sub=(a,b)=>a.map((v,i)=>v-b[i]),dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0),cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],norm=a=>a.map(v=>v/Math.hypot(...a));
  function evaluate(p,details=false){
    const [ex,ey,ez,tx,ty,fov,roll]=p,eye=[ex,ey,ez],target=[tx,ty,-.7],up=[Math.sin(roll),Math.cos(roll),0];
    const f=norm(sub(target,eye)),right=norm(cross(f,up)),vertical=cross(right,f),focal=360/Math.tan(fov*Math.PI/360);
    let cost=0;const results=[];
    for(const point of points){const d=sub(point.world,eye),z=dot(d,f);if(z<.1)return details?null:1e10;
      const pixel=[640+focal*dot(d,right)/z,360-focal*dot(d,vertical)/z],error=Math.hypot(...sub(pixel,point.pixel));
      cost+=point.weight*(error<40?error*error:80*error-1600);results.push({...point,projected:pixel,error});
    }
    const bounds=[[-1.4,1.4],[1.9,2.34],[.8,2.1],[-.8,.8],[.45,1.4],[45,115],[-.5,.5]];
    for(let i=0;i<p.length;i++){const [lo,hi]=bounds[i],outside=Math.max(lo-p[i],0,p[i]-hi);cost+=outside*outside*(i===5?1000:1e6);}
    return details?{camera:{eye,target,up,fov},landmarks:results,meanPixelError:results.reduce((s,r)=>s+r.error,0)/results.length}:cost;
  }
  function solve(seed){
    const step=[.12,.08,.12,.08,.08,4,.04],simplex=[seed,...seed.map((_,i)=>seed.map((v,k)=>v+(i===k?step[i]:0)))];
    const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
    for(let iteration=0;iteration<1600;iteration++){
      simplex.sort((a,b)=>evaluate(a)-evaluate(b));
      const best=simplex[0],worst=simplex[7],centroid=Array(7).fill(0);
      for(let i=0;i<7;i++)for(let k=0;k<7;k++)centroid[k]+=simplex[i][k]/7;
      const reflected=lerp(worst,centroid,2),fr=evaluate(reflected);
      if(fr<evaluate(best)){const expanded=lerp(centroid,reflected,2);simplex[7]=evaluate(expanded)<fr?expanded:reflected;}
      else if(fr<evaluate(simplex[6]))simplex[7]=reflected;
      else{const outside=fr<evaluate(worst),contracted=outside?lerp(centroid,reflected,.5):lerp(centroid,worst,.5);
        if(evaluate(contracted)<(outside?fr:evaluate(worst)))simplex[7]=contracted;
        else for(let i=1;i<8;i++)simplex[i]=lerp(best,simplex[i],.5);
      }
    }
    simplex.sort((a,b)=>evaluate(a)-evaluate(b));return simplex[0];
  }
  const candidates=[[-.05,2.25,1.26,.03,.92,77,-.08],[-.8,2.2,1.4,0,1,85,.12],[.8,2.2,1.4,0,1,85,-.12]].map(solve);
  candidates.sort((a,b)=>evaluate(a)-evaluate(b));
  return evaluate(candidates[0],true);
}
