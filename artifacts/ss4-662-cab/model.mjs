// Authored from SS4-662 B-cab video. Dimensions are estimates, in metres.
const nodes = [];
const qx = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const part = (id, label, geometry, translation, scale, material = "clay", rotation) => {
  nodes.push({ id, label, geometry, material, translation, scale, ...(rotation ? { rotation } : {}) });
};
const box = (id, label, p, s, m, r) => part(id, label, "box", p, s, m, r);
const cyl = (id, label, p, s, m, r) => part(id, label, "cylinder", p, s, m, r);

box("floor", "司机室地板", [0, -0.07, 0], [3.16, 0.14, 2.8], "floor");
box("front-apron", "前窗下方车体", [0, 0.58, -1.38], [3.16, 1.16, 0.12]);
box("front-header", "前窗上沿", [0, 2.28, -1.31], [3.16, 0.23, 0.16]);
box("front-center-post", "双前窗中央立柱", [0, 1.73, -1.34], [0.11, 1.0, 0.15]);
box("front-left-post", "左前立柱", [-1.49, 1.73, -1.33], [0.16, 1.0, 0.16]);
box("front-right-post", "右前立柱", [1.49, 1.73, -1.33], [0.16, 1.0, 0.16]);
box("left-sill", "左侧窗下壁板", [-1.53, 0.52, 0.02], [0.12, 1.04, 2.68]);
box("right-sill", "右侧门窗下壁板", [1.53, 0.52, 0.02], [0.12, 1.04, 2.68]);
box("left-header", "左侧顶边梁", [-1.53, 2.28, 0.02], [0.12, 0.23, 2.68]);
box("right-header", "右侧顶边梁", [1.53, 2.28, 0.02], [0.12, 0.23, 2.68]);
box("left-rear-post", "左侧后立柱", [-1.53, 1.69, 1.29], [0.12, 1.3, 0.14]);
box("right-rear-post", "右侧后立柱", [1.53, 1.69, 1.29], [0.12, 1.3, 0.14]);
box("left-window-post", "左侧窗后框", [-1.53, 1.65, 0.28], [0.12, 1.22, 0.11]);
box("right-door-post", "右侧门框", [1.53, 1.65, 0.4], [0.12, 1.22, 0.12]);
box("left-glazing", "左侧窗玻璃", [-1.53, 1.62, -0.52], [0.025, 1.07, 1.48], "glass");
box("right-glazing", "右侧门窗玻璃", [1.53, 1.62, -0.47], [0.025, 1.07, 1.59], "glass");
box("front-left-glazing", "左前窗玻璃", [-0.76, 1.73, -1.37], [1.34, 0.9, 0.024], "glass");
box("front-right-glazing", "右前窗玻璃", [0.76, 1.73, -1.37], [1.34, 0.9, 0.024], "glass");

box("console-left-base", "主控台左侧支撑柜", [-0.97, 0.46, -0.91], [0.7, 0.92, 0.65], "console");
box("console-right-base", "主控台右侧支撑柜", [0.98, 0.46, -0.91], [0.7, 0.92, 0.65], "console");
box("console-lower-face", "主控台前下围板", [0, 0.68, -0.64], [2.9, 0.46, 0.13], "console");
box("console-worktop", "横向操作台面", [0, 0.98, -0.87], [2.93, 0.11, 0.87], "console");
box("instrument-panel", "倾斜仪表主面板", [0, 1.22, -1.14], [2.82, 0.43, 0.11], "console", qx(-0.16));
box("left-equipment-stack", "左侧车载设备架", [-1.28, 1.38, -0.92], [0.23, 0.62, 0.25], "console");

for (const [side, x] of [["driver", -0.78], ["assistant", 0.77]]) {
  const label = side === "driver" ? "司机座椅" : "副司机座椅";
  cyl(`${side}-foot`, `${label}底盘`, [x, 0.08, 0.47], [0.28, 0.08, 0.28], "metal");
  cyl(`${side}-post`, `${label}支柱`, [x, 0.31, 0.47], [0.065, 0.46, 0.065], "metal");
  box(`${side}-seat`, `${label}坐垫`, [x, 0.56, 0.44], [0.57, 0.15, 0.58], "seat");
  box(`${side}-back`, `${label}靠背`, [x, 0.88, 0.74], [0.56, 0.57, 0.13], "seat", qx(0.08));
  box(`${side}-arm-l`, `${label}左扶手`, [x - 0.34, 0.75, 0.48], [0.085, 0.095, 0.45], "seat");
  box(`${side}-arm-r`, `${label}右扶手`, [x + 0.34, 0.75, 0.48], [0.085, 0.095, 0.45], "seat");
  box(`${side}-headrest`, `${label}头枕`, [x, 1.23, 0.76], [0.45, 0.17, 0.13], "seat");
}

for (const [i, x, y] of [[0, -1.08, 1.31], [1, -0.91, 1.31], [2, -1.08, 1.13], [3, -0.91, 1.13]])
  cyl(`dial-${i}`, `左侧圆形仪表 ${i + 1}`, [x, y, -1.055], [0.064, 0.012, 0.064], "dial", qx(Math.PI / 2));
box("screen-left-frame", "左显示屏外框", [-0.62, 1.24, -1.055], [0.38, 0.33, 0.055], "metal");
box("screen-left", "左显示屏", [-0.62, 1.24, -1.02], [0.31, 0.25, 0.012], "screen");
box("screen-center-frame", "中部显示屏外框", [0.29, 1.24, -1.055], [0.39, 0.33, 0.055], "metal");
box("screen-center", "中部显示屏", [0.29, 1.24, -1.02], [0.32, 0.25, 0.012], "screen");
box("switch-bank-left", "左操作开关组", [-0.93, 1.055, -0.61], [0.32, 0.055, 0.21], "metal");
box("switch-bank-right", "右操作开关组", [0.89, 1.055, -0.61], [0.43, 0.055, 0.25], "metal");
box("right-meter-bank", "右侧方形仪表组占位", [1.0, 1.24, -1.052], [0.54, 0.3, 0.035], "dial");

// A shallow ring assembled from cylinders keeps the recipe compatible with the
// Media Hub workbench's box/sphere/cylinder primitive contract.
cyl("controller-rim", "司机控制手轮外圈", [-0.52, 1.075, -0.6], [0.17, 0.024, 0.17], "metal");
cyl("controller-inset", "司机控制手轮内圈占位", [-0.52, 1.09, -0.6], [0.139, 0.014, 0.139], "console");
// Axis-aligned half spokes avoid the pinned engine's GLB export distortion
// for very thin, non-uniformly scaled boxes rotated around Y.
box("controller-spoke-0", "手轮左辐条", [-0.59, 1.103, -0.6], [0.14, 0.013, 0.018], "metal");
box("controller-spoke-1", "手轮右辐条", [-0.45, 1.103, -0.6], [0.14, 0.013, 0.018], "metal");
box("controller-spoke-2", "手轮前辐条", [-0.52, 1.103, -0.67], [0.018, 0.013, 0.14], "metal");
part("controller-hub", "控制手轮中心", "sphere", [-0.52, 1.12, -0.6], [0.047, 0.035, 0.047], "metal");
cyl("brake-stem", "制动手柄支杆", [-0.16, 1.13, -0.57], [0.016, 0.17, 0.016], "metal");
part("brake-handle", "制动手柄", "sphere", [-0.16, 1.23, -0.57], [0.046, 0.043, 0.046], "knob");
cyl("assistant-stem", "右侧控制杆", [0.87, 1.16, -0.6], [0.018, 0.21, 0.018], "metal");
part("assistant-handle", "右侧控制杆握把", "sphere", [0.87, 1.28, -0.6], [0.06, 0.037, 0.045], "knob");
cyl("fan-left", "左上风扇体积占位", [-1.26, 2.12, -1.07], [0.13, 0.05, 0.13], "metal", qx(Math.PI / 2));
cyl("fan-right", "右上风扇体积占位", [1.26, 2.12, -1.07], [0.13, 0.05, 0.13], "metal", qx(Math.PI / 2));
box("fan-left-bracket", "左风扇支架", [-1.26, 2.27, -1.12], [0.04, 0.18, 0.06], "metal");
box("fan-right-bracket", "右风扇支架", [1.26, 2.27, -1.12], [0.04, 0.18, 0.06], "metal");
box("right-door-handle", "右侧门把手", [1.44, 1.05, 0.55], [0.045, 0.22, 0.045], "metal");

if (nodes.length !== 64) throw new Error(`Expected 64 workbench nodes, got ${nodes.length}`);

export const views = [
  { id: "reference", label: "B节后上方参考机位", camera: { eye: [0.5, 2.6, 1.95], target: [0, 0.95, -0.65], fov: 76 } },
  { id: "overview", label: "后侧剖视总览", camera: { eye: [3.8, 4.8, 5.2], target: [0, 1.0, -0.25], fov: 44 } },
  { id: "driver", label: "司机座位视角", camera: { eye: [-0.78, 1.47, 0.38], target: [-0.15, 1.3, -1.35], fov: 88 } },
  { id: "plan", label: "俯视布局", camera: { eye: [0, 8, 0.02], target: [0, 0, 0], projection: "orthographic", orthoScale: 3.9 } },
];

export const recipe = {
  format: "crucible.scene", schemaVersion: 1,
  geometries: [
    { id: "box", type: "box", bevel: 0.018, subdivisions: 2 },
    { id: "cylinder", type: "cylinder", segments: 24, bevel: 0.015, bevelSegments: 2 },
    { id: "sphere", type: "sphere", segments: 20, rings: 12 },
  ],
  materials: [
    { id: "clay", color: [0.7, 0.73, 0.71], roughness: 0.86 },
    { id: "floor", color: [0.3, 0.32, 0.33], roughness: 0.95 },
    { id: "console", color: [0.4, 0.43, 0.45], roughness: 0.76 },
    { id: "seat", color: [0.22, 0.25, 0.27], roughness: 0.88 },
    { id: "metal", color: [0.13, 0.16, 0.18], roughness: 0.5, metallic: 0.15 },
    { id: "dial", color: [0.8, 0.83, 0.81], roughness: 0.8 },
    { id: "screen", color: [0.3, 0.47, 0.55], roughness: 0.5, emission: 0.15 },
    { id: "knob", color: [0.66, 0.64, 0.5], roughness: 0.7 },
    { id: "glass", color: [0.57, 0.72, 0.76], roughness: 0.3, opacity: 0.1, alphaMode: "blend", doubleSided: true },
  ],
  nodes,
  camera: views[0].camera,
  environment: { setup: "overcast", ground: false, keyColor: [1.15, 1.15, 1.15], keyIntensity: 0.75, ambientIntensity: 0.85, environmentIntensity: 0.4, fogDensity: 0 },
  effects: { exposure: 1.05, contrast: 1.04, ambientOcclusion: 0.4, ambientOcclusionRadius: 0.25, bloom: { strength: 0 } },
  shadow: { target: [0, 0.8, -0.3], extent: 3, distance: 8, far: 20 },
};

export const scene = {
  title: "SS4-662 B节司机室 · 视频参考白模 v1",
  description: "根据NAS司机室录像建立的64节点构图白模。B节为主要参考，双前窗、横向驾驶台、双座椅和侧门窗；无人物、无临时行李。尺寸由画面估计，未测绘；后壁和顶盖省略以便观察。",
  recipe, views,
};
