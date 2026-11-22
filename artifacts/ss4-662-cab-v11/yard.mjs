// Cab floor Y=0, railhead Y=-1.92, forward=-Z. Heights and positions are
// layout estimates. Keep this layer separate so other exteriors can replace it.
const materials = [
  { id: "yard-ground", color: [.29, .28, .24], roughness: .97 },
  { id: "yard-ballast", color: [.46, .44, .41], roughness: .98 },
  { id: "yard-sleeper", color: [.29, .28, .26], roughness: .91 },
  { id: "yard-sleeper-light", color: [.37, .36, .34], roughness: .94 },
  { id: "yard-rail-web", color: [.27, .23, .20], roughness: .77 },
  { id: "yard-rail-head", color: [.51, .54, .55], roughness: .35, metallic: .55 },
  { id: "yard-hardware", color: [.13, .145, .145], roughness: .73 },
  { id: "yard-underbody", color: [.235, .294, .267], roughness: .69 },
  { id: "yard-walkway", color: [.49, .477, .438], roughness: .95 },
];
const nodes = [];
function box(id, label, translation, scale, material) {
  nodes.push({ id: `yard-${id}`, label, geometry: "box", translation, scale, material: `yard-${material}` });
}

const railhead = -1.92;
const railheadWidth = .070;
const railCenterOffset = (1.435 + railheadWidth) / 2;
const trackLength = 33;
const trackCenterZ = -11.3;
box("ground", "铁路站场地面", [0, -2.22, -12], [33, .24, 40], "ground");

for (const [index, x] of [-4.45, 0, 4.45].entries()) {
  const track = `track-${index}`;
  box(`${track}-ballast`, "站场道砟带", [x, -2.075, trackCenterZ], [3.24, .14, trackLength], "ballast");
  for (const [side, dx] of [-railCenterOffset, railCenterOffset].entries()) {
    box(`${track}-rail-web-${side}`, "钢轨轨腰", [x + dx, railhead - .058, trackCenterZ], [.045, .079, trackLength], "rail-web");
    box(`${track}-rail-head-${side}`, "钢轨轨头", [x + dx, railhead - .012, trackCenterZ], [railheadWidth, .024, trackLength], "rail-head");
  }
  for (let row = 0; row < 52; row++) {
    const z = -27.6 + row * .63;
    box(`${track}-sleeper-${row}`, "轨枕", [x, -2.014, z], [2.56, .085, .229], row % 4 === 0 ? "sleeper-light" : "sleeper");
  }
}
box("walkway", "左侧检修便道", [-2.255, -2.021, trackCenterZ], [.74, .12, trackLength], "walkway");

function wheelset(id, x, z, diameter) {
  const y = railhead + diameter / 2;
  box(`${id}-axle`, "轮对车轴", [x, y, z], [1.69, .12, .12], "hardware");
  for (const [index, dx] of [-railCenterOffset, railCenterOffset].entries()) {
    nodes.push({
      id: `yard-${id}-wheel-${index}`, label: "钢轨轮对", geometry: "cylinder",
      translation: [x + dx, y, z], scale: [diameter, .17, diameter],
      rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], material: "yard-hardware",
    });
  }
}

// An approximate chassis makes the height over the rails readable in plan.
box("cab-frame", "司机室下方车体示意", [0, -.382, 1.285], [2.96, .65, 5.46], "underbody");
box("cab-front-beam", "司机室下方前端梁", [0, -.754, -1.32], [2.92, .27, .24], "hardware");
box("cab-coupler", "机车前端车钩定位", [0, -.974, -1.57], [.21, .15, .40], "hardware");
for (const [index, z] of [-.62, 1.13, 2.65].entries()) wheelset(`cab-${index}`, 0, z, 1.08);

export const yard = { materials, nodes };
