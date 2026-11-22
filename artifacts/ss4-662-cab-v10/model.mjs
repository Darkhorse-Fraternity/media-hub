import {
  recipe as v9, views as v9Views, textureBindings, textureDirectory,
} from "../ss4-662-cab-v9/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(v9);
export const views = structuredClone(v9Views);
const nodes = new Map(recipe.nodes.map(node => [node.id, node]));
const geometries = new Map(recipe.geometries.map(geometry => [geometry.id, geometry]));
const part = id => nodes.get(id);
const form = id => geometries.get(part(id).geometry);

function box(id, label, translation, scale, material, rotation) {
  recipe.nodes.push({ id, label, geometry: "box", translation, scale, material, ...(rotation && { rotation }) });
}

function cable(id, label, path, radius, material) {
  const geometry = id + "-form";
  recipe.geometries.push({ id: geometry, type: "tube", path, radius, radialSegments: 8, segments: 16 });
  recipe.nodes.push({ id, label, geometry, translation: [0, 0, 0], scale: [1, 1, 1], material });
}

recipe.materials.push(
  { id: "cab-window-trim", color: [.105, .119, .11], roughness: .67 },
  { id: "cab-ceiling-hatch", color: [.235, .274, .246], roughness: .67 },
  { id: "cab-meter-face", color: [.49, .51, .47], roughness: .59 },
  { id: "cab-seat-insert", color: [.088, .092, .094], roughness: .36 },
);

// Use the B-section 06:40 and 08:38:41 frames. Reshape the wall cut, sash,
// glass, and rail together so the tracks remain level and jambs stay plumb.
for (const [side, name, front, rear, sill, head] of [
  [-1, "left", -.61, .085, 1.37, 2.005],
  [1, "right", -.605, .267, 1.177, 2.090],
]) {
  const wall = form(`side-wall-${name}`);
  const oldOutline = wall.holes[0];
  const zValues = oldOutline.map(([u]) => side * u);
  const yValues = oldOutline.map(([, y]) => y);
  const oldFront = Math.min(...zValues), oldRear = Math.max(...zValues);
  const oldSill = Math.min(...yValues), oldHead = Math.max(...yValues);
  const runScale = (rear - front) / (oldRear - oldFront);
  const heightScale = (head - sill) / (oldHead - oldSill);
  const z = value => front + (value - oldFront) * runScale;
  const y = value => sill + (value - oldSill) * heightScale;
  const reshape = outline => outline.map(([u, v]) => [side * z(side * u), y(v)]);
  wall.holes[0] = reshape(oldOutline);
  const frameId = `side-window-frame-${name}`;
  for (const id of [frameId, `${name}-glazing`, `side-window-aft-pane-${name}`]) {
    const geometry = form(id);
    geometry.contour = reshape(geometry.contour);
    geometry.holes = geometry.holes.map(reshape);
  }
  const divider = part(`side-window-divider-${side}`);
  const latch = part(`side-window-latch-${side}`);
  const track = part(`side-window-sill-${side}`);
  for (const node of [divider, latch, track]) {
    node.translation[1] = y(node.translation[1]);
    node.translation[2] = z(node.translation[2]);
  }
  divider.scale[1] *= heightScale;
  track.scale[2] *= runScale;
  track.scale[0] = side === 1 ? .074 : .064;

  const frame = part(frameId);
  const opening = form(frameId).holes[0];
  const centerU = side * (front + rear) / 2;
  const centerV = (sill + head) / 2;
  const sealId = `side-window-inner-seal-${name}`;
  recipe.geometries.push({
    id: sealId, type: "extrude", depth: .014, bevel: 0,
    contour: opening.map(([u, v]) => [centerU + (u - centerU) * 1.055, centerV + (v - centerV) * 1.05]),
    holes: [structuredClone(opening)],
  });
  recipe.nodes.push({
    ...frame, id: sealId, label: "侧窗内侧橡胶压边", geometry: sealId,
    material: "cab-window-trim", translation: [frame.translation[0] - side * .089, 0, 0],
  });
  for (const view of views) {
    if (view.renderNodeIds?.includes(frameId)) view.renderNodeIds.push(sealId);
  }
}

// Retain a separate door jamb behind the longer right-hand opening.
const rightDoorOffset = .062;
const rightWall = form("side-wall-right");
rightWall.holes[1] = rightWall.holes[1].map(([z, y]) => [z + rightDoorOffset, y]);
for (const node of recipe.nodes.filter(node => /^side-door-.+-right(?:-\d+)?$/.test(node.id))) {
  const geometry = geometries.get(node.geometry);
  if (geometry.type === "tube") {
    geometry.path = geometry.path.map(([x, y, z]) => [x, y, z + rightDoorOffset]);
  } else {
    node.translation[2] += rightDoorOffset;
  }
}

// The overhead channel crosses the hatch and joins the cab corner wiring.
box("roof-service-hatch-v10", "顶棚检修盖和凸起边框", [.31, 2.344, .28], [.43, .045, .35], "cab-ceiling-hatch");
box("roof-service-hatch-inset-v10", "检修盖内板", [.31, 2.317, .28], [.39, .015, .31], "ceiling");
box("roof-hatch-pull-v10", "顶棚检修盖压扣", [.34, 2.303, .24], [.097, .016, .043], "metal");
for (const z of [.134, .426]) {
  for (const x of [.126, .494]) {
    box(`roof-hatch-fastener-${x}-${z}`, "顶棚盖角部固定件", [x, 2.304, z], [.022, .014, .022], "panel-edge");
  }
}
for (const [index, z] of [.456, .503].entries()) {
  cable(`roof-overhead-tray-${index}`, "顶棚平行走线槽",
    [[-1.45, 2.365, z], [-.62, 2.363, z], [.20, 2.356, z], [.89, 2.356, z]], .021, "metal");
}
cable("roof-hatch-branch-v10", "检修盖前侧并行线束",
  [[.15, 2.335, .48], [.126, 2.335, .18], [.08, 2.328, -.15], [-.06, 2.315, -.55], [-.10, 2.265, -.82]], .011, "rubber");

// The front mullion carries an inclined mounting strip with visible fasteners.
const windshield = part("front-window-frame");
const [sx, , , cw] = windshield.rotation;
const pitch = Math.tan(2 * Math.atan2(sx, cw));
const pillarPoint = (height, offset = 0) => [
  -.155, height, windshield.translation[2] + (height - windshield.translation[1]) * pitch + .090 + offset,
];
box("front-mullion-rack", "前窗中柱旁的倾斜固定排", pillarPoint(1.87), [.082, .525, .030], "metal", windshield.rotation);
for (const [index, height] of [1.662, 1.728, 1.794, 1.860, 1.926, 1.992, 2.058].entries()) {
  box(`front-mullion-fastener-${index}`, "固定排凸起卡座", pillarPoint(height, .022),
    [.045, .027, .018], "rubber", windshield.rotation);
}

// Fill the right end of the sloping deck up to the interior wall. Use the
// existing tilted deck coordinates so the working surface forms one plane.
const worktop = part("console-worktop");
const deckRim = form("console-worktop").contour;
deckRim[2][0] = 1.403;
deckRim[3][0] = 1.464;
deckRim[4][0] = 1.464;
const lipPaths = [form("console-front-lip").path, form("console-front-lip-1").path];
lipPaths[0][0][0] = 1.464;
lipPaths[0][1][0] = 1.403;
lipPaths[1][0][0] = 1.403;
const control = part("switch-bank-right");
control.material = "panel-edge";
for (const node of recipe.nodes) {
  if (/^(large|small)-right-meter-.*-(face|inner)$/.test(node.id)) node.material = "cab-meter-face";
}
const deckSlope = 2 * Math.atan2(worktop.rotation[0], worktop.rotation[3]) + Math.PI / 2;
const pitchOfDeck = [Math.sin(deckSlope / 2), 0, 0, Math.cos(deckSlope / 2)];
for (const [index, x] of [.61, .677, .744, .811, .878, .945, 1.012].entries()) {
  box(`console-right-switch-recess-${index}`, "右手控制槽", [x, 1.113, -.734],
    [.034, .010, .139], "rubber", pitchOfDeck);
}
part("screen-center").translation[0] -= .033;
part("screen-center-frame").translation[0] -= .033;

// Cushion side bolsters and central inserts read clearly even when the
// shapes have no fabric texture. Keep the independent seat positions.
recipe.geometries.push({ id: "cab-seat-pad-v10", type: "box", bevel: .17, subdivisions: 4 });
for (const id of ["driver", "assistant"]) {
  const cushion = part(`${id}-seat`);
  cushion.geometry = "cab-seat-pad-v10";
  const [x, y, z] = cushion.translation;
  box(`${id}-seat-insert-v10`, "分片座面中心坐垫", [x, y + cushion.scale[1] / 2 + .004, z],
    [cushion.scale[0] * .76, .015, cushion.scale[2] * .88], "cab-seat-insert", cushion.rotation);
  recipe.nodes.at(-1).geometry = "cab-seat-pad-v10";
  for (const side of [-1, 1]) {
    const bolster = part(`${id}-cushion-bolster-${side}`);
    bolster.translation[1] += .024;
    bolster.geometry = "cab-seat-pad-v10";
  }
}

const camera = views.find(view => view.id === "reference").camera;
camera.near = .006;
recipe.camera = structuredClone(camera);
export const scene = {
  title: "SS4-662 B 节司机室 · 截帧复核 v10",
  description: "以 06:40 和 08:38:41 两帧校对侧窗、顶棚设备、仪表台和座椅。车内尺寸来自影像估计。",
  recipe,
  views,
};
