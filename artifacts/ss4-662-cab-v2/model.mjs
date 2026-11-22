// Detailed local model. The original 64-node API model remains unchanged.
import { recipe as original } from "../ss4-662-cab/model.mjs";
export const recipe = structuredClone(original);
const nodes = recipe.nodes;
const qx = a => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qz = a => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
const remove = id => { const i = nodes.findIndex(n => n.id === id); if (i >= 0) nodes.splice(i, 1); };
const update = (id, value) => Object.assign(nodes.find(n => n.id === id), value);
function part(id, label, geometry, p, s, material = "metal", rotation) {
  nodes.push({ id, label, geometry, material, translation: p, scale: s, ...(rotation ? { rotation } : {}) });
}
const box = (id, label, p, s, m = "metal", r, soft = false) => part(id, label, soft ? "soft-box" : "box", p, s, m, r);
const cyl = (id, label, p, s, m = "metal", r) => part(id, label, "cylinder", p, s, m, r);
const ball = (id, label, p, s, m = "metal") => part(id, label, "sphere", p, s, m);
function tube(id, label, path, radius, material = "metal", closed = false) {
  // Rectangular window seals and conduit elbows are polylines, rather than
  // the engine's single spline through four control points.
  if (path.length >= 3 && path.length <= 5) {
    for (let i = 1; i < path.length; i++) tube(`${id}-edge-${i}`, label, [path[i-1],path[i]], radius, material);
    if (closed) tube(`${id}-edge-close`, label, [path.at(-1),path[0]], radius, material);
    return;
  }
  const geometry = `${id}-geometry`;
  recipe.geometries.push({ id: geometry, type: "tube", path, radius, radialSegments: 8, segments: Math.max(8, path.length * 2), closed });
  part(id, label, geometry, [0, 0, 0], [1, 1, 1], material);
}
function ring(id, label, center, radius, thickness, plane = "xy", material = "metal") {
  const pts = Array.from({ length: 32 }, (_, i) => {
    const a = i * Math.PI / 16;
    return plane === "xz" ? [center[0] + Math.cos(a) * radius, center[1], center[2] + Math.sin(a) * radius]
      : [center[0] + Math.cos(a) * radius, center[1] + Math.sin(a) * radius, center[2]];
  });
  tube(id, label, pts, thickness, material, true);
}
const rod = (id, label, a, b, r = 0.005, m = "metal") => tube(id, label, [a, b], r, m);
recipe.geometries.push({ id: "soft-box", type: "box", bevel: 0.16, subdivisions: 4 });
recipe.materials.push(
  { id: "rubber", color: [0.045, 0.052, 0.055], roughness: 0.9 },
  { id: "panel-edge", color: [0.22, 0.26, 0.26], roughness: 0.65 },
  { id: "indicator", color: [0.78, 0.71, 0.48], roughness: 0.7 },
  { id: "red", color: [0.42, 0.12, 0.09], roughness: 0.65 },
  { id: "green", color: [0.16, 0.36, 0.24], roughness: 0.7 },
  { id: "ceiling", color: [0.44, 0.49, 0.43], roughness: 0.9 },
  { id: "seat-highlight", color: [0.14, 0.16, 0.17], roughness: 0.65 },
);
for (const m of recipe.materials) {
  if (m.id === "clay") m.color = [0.37, 0.43, 0.38];
  if (m.id === "console") m.color = [0.09, 0.12, 0.13];
  if (m.id === "floor") m.color = [0.16, 0.15, 0.14];
  if (m.id === "seat") m.color = [0.075, 0.085, 0.095];
  if (m.id === "metal") m.color = [0.12, 0.15, 0.15];
}

// Correct the blank desktop into a continuous black console with a separate
// upright instrument bank, edge trim, access covers and knee-space details.
update("instrument-panel", { translation: [0, 1.23, -1.14], scale: [2.84, 0.46, 0.14], rotation: qx(-0.12) });
update("console-worktop", { scale: [2.96, 0.085, 0.9], translation: [0, 0.98, -0.83] });
box("console-front-lip", "操作台前沿包边", [0, 1.005, -0.37], [2.96, 0.055, 0.035], "panel-edge");
box("console-instrument-lip", "仪表台上沿", [0, 1.48, -1.16], [2.88, 0.035, 0.13], "panel-edge");
for (const [i, x] of [-1.21, -0.69, -0.04, 0.53, 1.18].entries()) {
  box(`console-section-${i}`, "仪表区分隔", [x, 1.235, -1.045], [0.013, 0.43, 0.025], "panel-edge");
}
for (const [i, x] of [-0.95, 0, 0.96].entries()) {
  box(`access-frame-${i}`, "下围检修盖边框", [x, 0.65, -0.555], [0.45, 0.3, 0.03], "metal");
  box(`access-cover-${i}`, "下围检修盖", [x, 0.65, -0.531], [0.41, 0.26, 0.015], "console");
  box(`access-latch-${i}`, "检修盖锁扣", [x + 0.14, 0.66, -0.515], [0.025, 0.06, 0.012], "dial");
}
box("driver-footplate", "司机踏板", [-0.77, 0.12, -0.32], [0.6, 0.065, 0.32], "rubber", qx(0.1));
for (let i = 0; i < 6; i++) box(`footplate-rib-${i}`, "踏板防滑纹", [-0.77, 0.158, -0.44 + i * 0.046], [0.54, 0.012, 0.009], "metal");

// Independent round dials: black bezel, white face, ticks and a neutral needle.
for (let i = 0; i < 4; i++) {
  const n = nodes.find(n => n.id === `dial-${i}`), [x, y, z] = n.translation;
  n.scale = [0.062, 0.012, 0.062];
  ring(`dial-bezel-${i}`, "圆表表圈", [x, y, z + 0.009], 0.064, 0.008, "xy", "rubber");
  for (let k = 0; k < 9; k++) {
    const a = (k / 8) * Math.PI * 1.5 - Math.PI * 0.25;
    rod(`dial-${i}-tick-${k}`, "圆表刻度示意", [x + .043 * Math.cos(a), y + .043 * Math.sin(a), z + .018], [x + .052 * Math.cos(a), y + .052 * Math.sin(a), z + .018], .0015);
  }
  rod(`dial-needle-${i}`, "圆表表针示意（非真实读数）", [x, y, z + .023], [x - .027, y + .029, z + .023], .002);
}

// Repeated vertical modules are conspicuously missing in the v1 centre bank.
for (let col = 0; col < 4; col++) {
  const x = -0.32 + col * 0.105;
  box(`vertical-module-${col}`, "中部竖向指示模块", [x, 1.23, -1.045], [0.086, 0.365, 0.04], "rubber");
  for (let row = 0; row < 8; row++) {
    box(`indicator-${col}-${row}`, "成排状态指示块", [x, 1.08 + row * 0.041, -1.018], [0.051, 0.024, 0.012], row % 3 === 0 ? "indicator" : "panel-edge");
  }
}
update("screen-left-frame", { translation: [-0.63, 1.24, -1.038], geometry: "soft-box" });
update("screen-left", { translation: [-0.63, 1.24, -1.001] });
update("screen-center-frame", { translation: [0.42, 1.24, -1.038], geometry: "soft-box" });
update("screen-center", { translation: [0.42, 1.24, -1.001] });
for (const [id, x] of [["left", -0.63], ["center", 0.42]]) {
  for (const s of [-1, 1]) for (const t of [-1, 1])
    cyl(`${id}-screen-screw-${s}-${t}`, "屏幕边框固定螺钉", [x + s * .168, 1.24 + t * .14, -.997], [.006, .004, .006], "dial", qx(Math.PI / 2));
  box(`${id}-screen-header`, "屏幕顶部状态区示意", [x, 1.33, -.99], [.28, .027, .006], "panel-edge");
  for (let k = 0; k < 6; k++) {
    box(`${id}-screen-key-${k}`, "显示屏功能键", [x - .13 + k * .052, 1.065, -.998], [.03, .015, .014], "dial");
    box(`${id}-screen-column-${k}`, "屏幕图表列示意（非真实界面）", [x - .12 + k * .047, 1.22, -.988], [.019, .13 - (k % 3) * .026, .004], k % 2 ? "dial" : "panel-edge");
  }
}

remove("right-meter-bank");
for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
  const x = .79 + col * .195, y = 1.12 + row * .19, id = `square-meter-${row}-${col}`;
  box(`${id}-case`, "右侧独立方表外框", [x, y, -1.023], [.17, .16, .033], "rubber", undefined, true);
  box(`${id}-face`, "右侧方表表面", [x, y, -.998], [.14, .135, .012], "dial");
  ring(`${id}-dial`, "方表内圆刻度", [x, y, -.989], .048, .0035, "xy", "metal");
  rod(`${id}-needle`, "方表表针示意", [x, y, -.982], [x + .025, y + .024, -.982], .002);
}

for (const [id, x, count, pitch] of [["left", -.96, 6, .046], ["right", .89, 7, .053]]) {
  for (let k = 0; k < count; k++) {
    const px = x + (k - (count - 1) / 2) * pitch;
    box(`${id}-toggle-base-${k}`, "台面开关底座", [px, 1.094, -.61], [.025, .012, .07], "panel-edge");
    cyl(`${id}-toggle-${k}`, "台面开关拨杆", [px, 1.13, -.595], [.006, .06, .006], "dial", qx(.2));
  }
}
for (const [k, x, z, color] of [[0, -1.21, -.48, "green"], [1, -.25, -.46, "indicator"], [2, 1.21, -.43, "red"], [3, 1.32, -.43, "green"]]) {
  cyl(`button-bezel-${k}`, "按钮底圈", [x, 1.05, z], [.025, .015, .025], "rubber");
  cyl(`button-${k}`, "台面按钮", [x, 1.064, z], [.018, .018, .018], color);
}
for (const id of ["controller-rim", "controller-inset", "controller-spoke-0", "controller-spoke-1", "controller-spoke-2"]) remove(id);
ring("wheel-ring", "空心控制手轮", [-.52, 1.095, -.6], .15, .013, "xz", "rubber");
for (let k = 0; k < 3; k++) {
  const a = k * Math.PI * 2 / 3;
  rod(`wheel-spoke-${k}`, "手轮辐条", [-.52, 1.095, -.6], [-.52 + .145 * Math.cos(a), 1.095, -.6 + .145 * Math.sin(a)], .009, "metal");
}
ball("wheel-grip", "手轮转动握把", [-.4, 1.145, -.69], [.025, .043, .025], "rubber");
box("radio-case", "左侧无线电设备面板", [-1.28, 1.53, -.779], [.2, .26, .035], "rubber");
box("radio-display", "无线电显示窗", [-1.28, 1.6, -.751], [.15, .06, .012], "screen");
for (let k = 0; k < 4; k++) box(`radio-key-${k}`, "无线电按键", [-1.34 + k * .04, 1.48, -.75], [.025, .02, .012], "dial");
tube("radio-cable", "设备线缆", [[-1.19,1.4,-.76],[-1.13,1.3,-.8],[-1.08,1.07,-.77],[-.96,1.045,-.8]], .008, "rubber");

// Window seals, sliding divisions, wipers and simple fittings visible in the video.
for (const side of [-1, 1]) {
  const c = side * .76;
  tube(`front-seal-${side}`, "前窗橡胶密封条", [[c-.66,1.3,-1.325],[c+.66,1.3,-1.325],[c+.66,2.16,-1.325],[c-.66,2.16,-1.325]], .017, "rubber", true);
  rod(`wiper-arm-${side}`, "前窗雨刷摆臂", [c-.31,1.33,-1.3], [c+.02,1.89,-1.3], .009);
  rod(`wiper-blade-${side}`, "前窗雨刷胶条", [c-.08,1.74,-1.285], [c+.15,2.02,-1.285], .012, "rubber");
  box(`front-sunvisor-${side}`, "前窗遮阳组件", [c, 2.16, -1.18], [1.05,.09,.09], "panel-edge");
  box(`front-window-box-${side}`, "前窗上方设备盒", [c, 2.21, -1.09], [.3,.15,.095], "ceiling", undefined, true);
  for (let k = 0; k < 3; k++) box(`window-box-key-${side}-${k}`, "窗上设备控制键", [c-.08+k*.08,2.21,-1.035], [.035,.022,.008], "metal");
  const x = side * 1.455;
  tube(`side-seal-${side}`, "侧窗密封框", [[x,1.08,-1.26],[x,1.08,.27],[x,2.17,.27],[x,2.17,-1.26]], .016, "rubber", true);
  box(`side-window-divider-${side}`, "侧滑窗分隔框", [x,1.64,-.43], [.035,1.05,.038], "panel-edge");
  box(`side-window-latch-${side}`, "滑窗锁扣", [x-side*.025,1.3,-.39], [.035,.085,.05], "metal");
  box(`side-window-sill-${side}`, "侧窗台边沿", [x,1.065,-.45], [.12,.04,1.6], "panel-edge");
  box(`heater-frame-${side}`, "侧壁暖风格栅框", [x,.46,-.02], [.06,.32,.68], "panel-edge");
  for (let k = 0; k < 12; k++) box(`heater-slot-${side}-${k}`, "侧壁暖风格栅开口示意", [x-side*.04,.47,-.31+k*.052], [.012,.22,.025], "rubber");
}
rod("right-door-pull", "侧门竖向扶手", [1.41,.88,.7], [1.41,1.24,.7], .017, "metal");
box("right-door-lower-seam", "右侧门下板分缝", [1.459,.52,.4], [.012,.91,.015], "rubber");
for (let k = 0; k < 4; k++) box(`floor-seam-${k}`, "地板接缝", [0,.004,-.1+k*.38], [2.9,.007,.009], "rubber");

// Upholstered shapes, separate bolsters, stitches and real seat hardware.
for (const [id, x] of [["driver", -.78], ["assistant", .77]]) {
  update(`${id}-seat`, { geometry: "soft-box", scale: [.57,.12,.55], translation: [x,.56,.43] });
  update(`${id}-back`, { geometry: "soft-box", scale: [.54,.54,.11], translation: [x,.86,.72], rotation: qx(.16) });
  update(`${id}-headrest`, { geometry: "soft-box", scale: [.43,.17,.14], translation: [x,1.19,.79] });
  for (const side of [-1,1]) {
    box(`${id}-cushion-bolster-${side}`, "座垫侧包边", [x+side*.235,.61,.44], [.09,.075,.46], "seat-highlight", undefined, true);
    box(`${id}-back-bolster-${side}`, "靠背侧包边", [x+side*.22,.88,.68], [.09,.42,.08], "seat-highlight", qx(.16), true);
    box(`${id}-arm-support-${side}`, "扶手支撑", [x+side*.31,.66,.59], [.045,.2,.045], "metal");
    rod(`${id}-headrest-post-${side}`, "头枕支杆", [x+side*.13,1.06,.78], [x+side*.13,1.17,.78], .009);
    update(`${id}-arm-${side<0?'l':'r'}`, { geometry:"soft-box", scale:[.085,.065,.43] });
  }
  tube(`${id}-cushion-stitch`, "坐垫分缝", [[x-.18,.624,.24],[x-.18,.624,.61],[x+.18,.624,.61],[x+.18,.624,.24]], .0025, "panel-edge");
  cyl(`${id}-height-collar`, "座椅升降调节环", [x,.35,.47], [.09,.06,.09], "rubber");
  rod(`${id}-adjustment-lever`, "座椅调节杆", [x,.4,.47], [x+.32,.4,.5], .012);
  ball(`${id}-adjustment-grip`, "座椅调节握把", [x+.32,.4,.5], [.043,.022,.025], "rubber");
}

// Ceiling can be hidden in overview/plan renders, but remains in the GLB.
for (const [i, z] of [-.95,-.12,.73].entries()) {
  box(`roof-panel-${i}`, "可隐藏顶棚分块", [0,2.39,z], [2.98,.065,.8], "ceiling");
  box(`roof-seam-${i}`, "顶棚拼接缝", [0,2.348,z-.39], [2.95,.01,.018], "panel-edge");
}
box("roof-access-panel", "顶棚设备检修盖", [-.45,2.335,-.13], [.72,.025,.58], "clay", undefined, true);
for (const x of [-.76,-.14]) for (const z of [-.37,.11]) cyl(`roof-screw-${x}-${z}`, "顶棚检修盖螺钉", [x,2.31,z], [.007,.008,.007], "metal");
box("roof-light-case", "顶部照明设备外壳", [.48,2.31,-.12], [.55,.07,.16], "panel-edge", undefined, true);
box("roof-light-diffuser", "顶部灯罩", [.48,2.265,-.12], [.48,.018,.11], "dial", undefined, true);
tube("roof-conduit-left", "左上走线管", [[-1.38,2.27,1.22],[-1.38,2.27,-1.03],[-.81,2.27,-1.03]], .012, "panel-edge");
tube("roof-conduit-front", "前窗上沿走线管", [[-1.25,2.28,-1.12],[0,2.28,-1.12],[1.25,2.28,-1.12]], .01, "rubber");

for (const [id, x] of [["left",-1.26],["right",1.26]]) {
  update(`fan-${id}`, { translation:[x,2.11,-1.055], scale:[.12,.035,.12], material:"rubber" });
  for (const radius of [.045,.082,.123]) ring(`fan-${id}-cage-${radius}`, "风扇防护网同心圈", [x,2.11,-1.018], radius,.0035,"xy","dial");
  for (let k=0;k<8;k++) {
    const a=k*Math.PI/4;
    rod(`fan-${id}-grille-${k}`, "风扇防护网辐条", [x,2.11,-1.014], [x+.123*Math.cos(a),2.11+.123*Math.sin(a),-1.014], .0027,"dial");
  }
  for (let k=0;k<3;k++) {
    const a=k*Math.PI*2/3;
    rod(`fan-${id}-blade-${k}`, "风扇扇叶轮廓", [x+.018*Math.cos(a),2.11+.018*Math.sin(a),-1.033], [x+.09*Math.cos(a+.3),2.11+.09*Math.sin(a+.3),-1.033], .019,"panel-edge");
  }
  cyl(`fan-${id}-hub`, "风扇中心轴盖", [x,2.11,-.994], [.023,.014,.023], "dial", qx(Math.PI/2));
}

export const views = [
  { id:"reference", label:"照片近似机位", camera:{eye:[.42,2.2,1.34],target:[0,.94,-.7],up:[.12,1,0],fov:91} },
  { id:"overview", label:"移除顶棚的总览", camera:{eye:[3.8,4.5,4.8],target:[0,1,-.25],fov:44},hideRoof:true },
  { id:"driver", label:"司机位仪表细节", camera:{eye:[-.7,1.52,.43],target:[-.05,1.23,-1.12],fov:89} },
  { id:"plan", label:"俯视布局", camera:{eye:[0,8,.02],target:[0,0,0],projection:"orthographic",orthoScale:3.9},hideRoof:true },
];
recipe.camera=views[0].camera;
recipe.environment={...recipe.environment,ambientIntensity:1.05,keyIntensity:.65,environmentIntensity:.5};
recipe.effects={...recipe.effects,exposure:1.25,contrast:1.06,ambientOcclusion:.35};
export const scene={title:"SS4-662 B节司机室 · 详细模型 v2",description:"根据司机室照片补建仪表、指示器、开关、风扇、雨刷、密封框、顶棚、座椅与侧壁附件。尺寸推估，仪表读数与屏幕图表为示意。详细版超出64节点API限制，仅供本地Crucible及GLB使用。",recipe,views};
