import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {createRequire} from "node:module";
import {dirname,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {homedir} from "node:os";
import {copyFile,readFile,readdir,writeFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
const version=process.env.SS4_CAB_BUILD_VERSION||"v2";
if(!["v2","v3","v4","v5","v6","v7","v8","v9","v10","v11","v12","v13"].includes(version))throw Error("Unsupported cab artifact version");
const ownDir=dirname(fileURLToPath(import.meta.url));
const dir=version!=="v2"?join(ownDir,`../ss4-662-cab-${version}`):ownDir, root=dirname(dirname(dir));
const shot=["v9","v10"].includes(version)&&["--shot-518s","--shot-518s-refined"].some(flag=>process.argv.includes(flag));
const {recipe,views,scene,alignment,textureBindings={},textureDirectory="textures"}=await import(pathToFileURL(join(dir,shot?"shot-518s.mjs":"model.mjs")).href);
const require=createRequire(join(root,"apps/media-hub/package.json"));
const cli=join(dirname(require.resolve("@codepawlhq/crucible/package.json")),"bin/crucible-mcp.mjs");
const browser=process.env.MEDIA_HUB_PREVIS_BROWSER||join(homedir(),"Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const args=[cli,"--backend","cpu","--memory","384","--jobs",join(dir,"engine-jobs"),"--browser",browser];
const textureRoot = join(dir, textureDirectory);
const textureEntries = Object.entries(textureBindings);
const textureFiles = textureEntries.length ? await readdir(textureRoot).catch(error => {
  if (error.code === "ENOENT") return [];
  throw error;
}) : [];
const availableTextures = textureEntries.filter(([, name]) => textureFiles.includes(name));
if (availableTextures.length) args.push("--assets", textureRoot);
const child=spawn(process.execPath,args,{env:{...process.env,CI:"1",NO_UPDATE_NOTIFIER:"1",SIXTYSEVENJS_NO_UPDATE_CHECK:"1"},stdio:["pipe","pipe","pipe"]});
let sequence=0,stderr="";const pending=new Map(),wire=createInterface({input:child.stdout});
child.stderr.on("data",b=>{stderr=(stderr+b).slice(-6000)});
const fail=e=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(e)}pending.clear()};
child.on("error",fail);child.on("exit",()=>fail(Error(stderr)));child.stdin.on("error",fail);
wire.on("line",line=>{let r;try{r=JSON.parse(line)}catch{return}const p=pending.get(r.id);if(!p)return;clearTimeout(p.timer);pending.delete(r.id);r.error?p.reject(Error(JSON.stringify(r.error))):p.resolve(r.result)});
const request=(method,params)=>new Promise((resolve,reject)=>{const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error(`Timeout ${method}: ${stderr}`))},90000);pending.set(id,{resolve,reject,timer});child.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method,params})+"\n")});
const call=async(name,args)=>{const r=await request("tools/call",{name,arguments:args});if(r.isError)throw Error(JSON.stringify(r));return r.structuredContent??JSON.parse(r.content.find(c=>c.type==="text").text)};
const json=(name,data)=>writeFile(join(dir,name),JSON.stringify(data,null,2)+"\n");

// Rebuild world transforms from authored TRS, avoiding a pinned-engine export
// defect for thin rotated boxes. Geometry and all material data stay intact.
function repairMatrices(bytes){
  const len=bytes.readUInt32LE(12),gltf=JSON.parse(bytes.subarray(20,20+len).toString());
  const byId=new Map(recipe.nodes.map(n=>[n.id,n]));
  for(const n of gltf.nodes){const source=byId.get(n.name);if(!source)throw Error(`Unknown GLB node ${n.name}`);if(source.parent)throw Error("Unexpected parent in flat detail model");
    const [x0,y0,z0,w0]=source.rotation||[0,0,0,1],norm=Math.hypot(x0,y0,z0,w0),x=x0/norm,y=y0/norm,z=z0/norm,w=w0/norm;
    const [sx,sy,sz]=source.scale||[1,1,1],[tx,ty,tz]=source.translation||[0,0,0];
    n.matrix=[(1-2*y*y-2*z*z)*sx,(2*x*y+2*w*z)*sx,(2*x*z-2*w*y)*sx,0,(2*x*y-2*w*z)*sy,(1-2*x*x-2*z*z)*sy,(2*y*z+2*w*x)*sy,0,(2*x*z+2*w*y)*sz,(2*y*z-2*w*x)*sz,(1-2*x*x-2*y*y)*sz,0,tx,ty,tz,1];
  }
  const raw=Buffer.from(JSON.stringify(gltf)),padded=Buffer.alloc(Math.ceil(raw.length/4)*4,32);raw.copy(padded);
  const binary=bytes.subarray(20+len),out=Buffer.alloc(20+padded.length+binary.length);
  out.write("glTF");out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);out.writeUInt32LE(padded.length,12);out.writeUInt32LE(0x4e4f534a,16);padded.copy(out,20);binary.copy(out,20+padded.length);
  const binStart=28+padded.length;
  for(const n of gltf.nodes)for(const p of gltf.meshes[n.mesh].primitives){const a=gltf.accessors[p.attributes.POSITION],v=gltf.bufferViews[a.bufferView],m=n.matrix;
    const bounds = ["v11","v12","v13"].includes(version) && n.name.startsWith("yard-") ? 34 : 4;
    for(let i=0;i<a.count;i++){const t=Array.from({length:3},(_,k)=>out.readFloatLE(binStart+(v.byteOffset||0)+(a.byteOffset||0)+i*12+k*4));for(let k=0;k<3;k++){const value=m[k]*t[0]+m[k+4]*t[1]+m[k+8]*t[2]+m[k+12];if(!Number.isFinite(value)||Math.abs(value)>bounds)throw Error(`${n.name}: unexpected world bounds ${value}`)}}
  }
  return out;
}
try{
  await request("initialize",{protocolVersion:"2024-11-05",capabilities:{},clientInfo:{name:"ss4-cab-detail",version:"2.0.0"}});
  child.stdin.write(JSON.stringify({jsonrpc:"2.0",method:"notifications/initialized"})+"\n");
  if(availableTextures.length){
    const catalog=await call("scene_asset_catalog",{});
    if(!shot)await json("texture-catalog.json",catalog);
    const entries=catalog.assets||catalog.entries||catalog.items||[];
    for(const [material,name] of availableTextures){
      const asset=entries.find(a=>a.name===name||a.filename===name||a.path?.endsWith('/'+name));
      if(!asset)throw Error(`Texture ${name} not found in catalog: ${JSON.stringify(catalog).slice(0,1800)}`);
      const id=asset.assetId||asset.id;if(!id)throw Error(`Missing image ID for ${name}`);
      const m=recipe.materials.find(m=>m.id===material);
      m.color=[1,1,1];
      m.map={sequence:{frames:[id,id],fps:1,loop:true}};
    }
  }
  const outputs=[];
  if(!shot){
  if(alignment)await json("camera-alignment.json",alignment);
  await json("scene-source.json",{engineVersion:"0.20.0",schemaVersion:1,...scene});
  // Export shared primitive geometry without node rotations, then restore the
  // exact authored TRS below. This also avoids spurious shear in the pinned
  // engine's export path for thin rotated, non-uniformly scaled parts.
  const exportRecipe={...recipe,nodes:recipe.nodes.map(n=>({...n,rotation:[0,0,0,1]}))};
  const full=await call("scene_create",{recipe:exportRecipe});
  const exported=await call("scene_export_glb",{sessionId:full.sessionId});
  const glb=repairMatrices(await readFile(exported.path));
  await writeFile(join(dir,`ss4-662-cab-${version}.glb`),glb);
  let template=await readFile(join(dir,"../ss4-662-cab/viewer-template.html"),"utf8");
  template=template.replace("__GLB_BASE64__",glb.toString("base64"))
    .replace("64 个可编辑部件",`${recipe.nodes.length} 个可编辑部件`)
    .replace("后壁和顶盖未建。仪表与风扇为体积占位。","顶棚可按视角隐藏；仪表刻度与读数为示意。")
    .replace(/<button data-view="([^"]+)">[^<]+<\/button>/g,
      (button, id) => views.some(view => view.id === id) ? button : "")
    .replace(/const presets=\{overview:.*?;\n/,`const presets=${JSON.stringify(Object.fromEntries(views.map(v=>[v.id,{...v.camera,fov:v.camera.fov||30}])))};\n`)
    .replace("let target,azimuth,elevation,distance,fov,shell=true;","let hideRoof=false;let target,azimuth,elevation,distance,fov,shell=true;")
    .replace("function preset(id){const v=", "function preset(id){hideRoof=id==='overview'||id==='plan';const v=")
    .replace("for(const d of draws){if(","for(const d of draws){if(hideRoof&&d.name.startsWith('roof-'))continue;if(")
    .replace("/^(front-|", "/^(roof-|front-|")
    .replace("preset('overview');","preset('reference');");
  if(views.some(view=>view.id==="exterior")){
    template=template
      .replace('<button id="shell">','<button data-view="exterior">外框</button><button id="shell">')
      .replace("/^(roof-|front-|","/^(roof-|front-|side-(?:wall|window|door)-|");
  }
  await writeFile(join(dir,"viewer.html"),template);
  outputs.push({type:"glb",parts:recipe.nodes.length,bytes:glb.length,sha256:createHash("sha256").update(glb).digest("hex"),transformValidation:"all vertices within scene bounds"});
  console.log(JSON.stringify(outputs[0]));
  }
  for(const view of views){
    const visibleNodes=view.renderNodeIds?new Set(view.renderNodeIds):null;
    const sceneRecipe={
      ...recipe,camera:view.camera,
      nodes:recipe.nodes.filter(node=>
        (!visibleNodes||visibleNodes.has(node.id))&&(!view.hideRoof||!node.id.startsWith("roof-")),
      ),
    };
    const session=await call("scene_create",{recipe:sceneRecipe});
    const size=shot?(version==="v10"?[1280,720]:[1344,768]):[1600,900];
    const job=await call("scene_render_submit",{sessionId:session.sessionId,expectedRevision:session.revision,settings:{kind:"image",width:size[0],height:size[1]}});
    const until=Date.now()+120000;
    for(;;){if(Date.now()>until)throw Error("Render timed out");const s=await call("scene_render_status",{jobId:job.jobId});if(s.state==="completed")break;if(["failed","canceled","interrupted"].includes(s.state))throw Error(JSON.stringify(s));await delay(500)}
    const result=await call("scene_render_result",{jobId:job.jobId,response_format:"detailed"});
    await copyFile(result.artifacts[0].path,join(dir,shot?`${view.id}.png`:`model-${view.id}.png`));outputs.push({view,...result});
    console.log(JSON.stringify({rendered:view.id,parts:sceneRecipe.nodes.length}));
  }
  if(!shot)await json("build-manifest.json",{builtAt:new Date().toISOString(),engineVersion:"0.20.0",backend:"cpu",nodes:recipe.nodes.length,outputs});
}finally{child.stdin.end();await delay(1500);child.kill("SIGKILL");wire.close()}
