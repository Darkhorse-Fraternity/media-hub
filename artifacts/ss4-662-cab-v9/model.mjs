import { recipe as v8, views as v8Views, textureBindings, textureDirectory } from "../ss4-662-cab-v8/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(v8);
export const views = structuredClone(v8Views);
const nodes = new Map(recipe.nodes.map(node => [node.id, node]));
const geometries = new Map(recipe.geometries.map(geometry => [geometry.id, geometry]));
const part = id => nodes.get(id);
const form = id => geometries.get(part(id).geometry);

function box(id, label, translation, scale, material, rotation) {
  recipe.nodes.push({ id, label, geometry: "box", translation, scale, material, ...(rotation && { rotation }) });
}

function cable(id, label, path, radius, material) {
  const geometry = id + "-form";
  recipe.geometries.push({ id: geometry, type: "tube", path, radius, radialSegments: 8, segments: 18 });
  recipe.nodes.push({ id, label, geometry, material, translation: [0, 0, 0], scale: [1, 1, 1] });
}

// The right aperture fills more of the B section frames at 06:40 and 08:38.
// Change the clear opening around its rear jamb so the door and grab rail
// still fit. A shared affine map preserves the level tracks and upright jambs.
const oldSill = 1.325, oldHead = 1.992, newSill = 1.238, newHead = 2.090;
const oldRear = .21, depthRatio = .885 / .80;
const heightRatio = (newHead - newSill) / (oldHead - oldSill);
const rightZ = z => oldRear + (z - oldRear) * depthRatio;
const rightY = y => newSill + (y - oldSill) * heightRatio;
const rightOutline = contour => contour.map(([z, y]) => [rightZ(z), rightY(y)]);
const rightWall = form("side-wall-right");
rightWall.holes[0] = rightOutline(rightWall.holes[0]);
for (const id of ["side-window-frame-right", "right-glazing", "side-window-aft-pane-right"]) {
  const geometry = form(id);
  geometry.contour = rightOutline(geometry.contour);
  geometry.holes = geometry.holes.map(rightOutline);
}
for (const id of ["side-window-divider-1", "side-window-latch-1", "side-window-sill-1"]) {
  const node = part(id);
  node.translation[1] = rightY(node.translation[1]);
  node.translation[2] = rightZ(node.translation[2]);
}
part("side-window-divider-1").scale[1] *= heightRatio;
part("side-window-sill-1").scale[2] *= depthRatio;

// Raise the heads of the two front openings and reshape every layer to the
// same outline. Keep the bottom edges against the instrument bank.
const windshieldRotation = part("front-right-glazing").rotation;
const xAngle = 2 * Math.atan2(windshieldRotation[0], windshieldRotation[3]);
const c = Math.cos(xAngle), s = Math.sin(xAngle);
const raiseHead = contour => contour.map(([x, y]) => [x, y * 1.10]);
form("front-window-frame").holes = form("front-window-frame").holes.map(raiseHead);
for (const side of ["left", "right"]) {
  for (const id of [`front-${side}-glazing`, `front-window-seal-${side}`]) {
    const geometry = form(id);
    geometry.contour = raiseHead(geometry.contour);
    geometry.holes = geometry.holes.map(raiseHead);
  }
  const armPivot = form(`front-wiper-arm-${side}`).path[0];
  armPivot[1] += .060;
  armPivot[2] += .060 * s / c;
}

// Match the worn green paneling, brown floor and mildly reflective control
// surfaces in the original cab frames.
const finishes = {
  clay: { color: [.31, .36, .29] },
  ceiling: { color: [.30, .34, .27], roughness: .73 },
  floor: { color: [.21, .144, .111] },
  console: { color: [.078, .087, .092], roughness: .48 },
  seat: { color: [.10, .105, .109], roughness: .42 },
  "door-skin-v8": { color: [.32, .37, .30] },
};
for (const material of recipe.materials) Object.assign(material, finishes[material.id]);
recipe.materials.push(
  { id: "overhead-enamel", color: [.44, .46, .32], roughness: .68 },
  { id: "windshield-red-grip", color: [.57, .064, .042], roughness: .56 },
  { id: "sill-paper-blue", color: [.11, .46, .60], roughness: .91 },
);

// Tuck the forward roof seam against the roof skin. Mount the exposed
// equipment face and cable run on the slanted windshield header.
part("roof-seam-0").translation[2] = -.893;
part("roof-seam-0").scale[0] = 2.78;
for (const id of ["roof-seam-0", "roof-seam-1", "roof-seam-2"]) part(id).translation[1] = 2.3535;
const roof = form("roof-panel-v8");
const roofRear = Math.max(...roof.contour.map(point => point[1]));
for (const point of roof.contour) if (point[1] === roofRear) point[1] += .145;
const caseRight = part("front-window-box-1");
Object.assign(caseRight, { material: "overhead-enamel", scale: [.34, .141, .072], rotation: windshieldRotation });
const headerPoint = (u, v, w) => [
  caseRight.translation[0] + u,
  caseRight.translation[1] + v * c - w * s,
  caseRight.translation[2] + v * s + w * c,
];
for (const [i, y] of [-.01, .028].entries()) {
  Object.assign(part(`overhead-right-control-${i}`), {
    translation: headerPoint(.093, y, .04), rotation: windshieldRotation, scale: [.027, .019, .009],
  });
}
part("overhead-left-control").translation[2] = part("front-window-box--1").translation[2] + .04;
for (const [i, x] of [-.137, .137].entries()) {
  box(`overhead-case-fastener-${i}`, "前窗上方设备盖板螺钉",
    headerPoint(x, -.045, .04), [.010, .010, .004], "metal", windshieldRotation);
}
cable("overhead-right-harness", "前窗设备盒线束",
  [headerPoint(-.12, .065, .008), [.545, 2.29, -.828], [.37, 2.31, -.825], [.245, 2.29, -.83],
    [.16, 2.22, -.895], [.144, 2.132, -.955]], .009, "rubber");

// Move each fan assembly clear of the glass and attach it to the soffit.
for (const [side, offset] of [["left", [-.08, .135, .302]], ["right", [-.12, .165, .292]]]) {
  const id = `fan-${side}`;
  const move = point => point.map((value, axis) => value + offset[axis]);
  for (const node of recipe.nodes.filter(node => node.id === id || node.id.startsWith(id + "-"))) {
    const geometry = geometries.get(node.geometry);
    if (geometry.type === "tube") geometry.path = geometry.path.map(move);
    else node.translation = move(node.translation);
    if (node.id.includes("-cage-") || node.id.includes("-grille-")) node.material = "metal";
  }
  const [x, , z] = part(id).translation;
  box(`overhead-fan-bracket-${side}`, "顶棚风扇固定座", [x, 2.328, z - .045], [.10, .07, .078], "metal");
}

// Photo-visible loose items and instrument-loom details at the windshield base.
cable("front-sill-red-grip", "前窗底部的红色长柄",
  [[.415, 1.538, -1.224], [.676, 1.549, -1.225], [.993, 1.562, -1.227]], .015, "windshield-red-grip");
cable("front-sill-instrument-harness", "右方仪表组上方线束",
  [[.972, 1.54, -1.225], [1.106, 1.585, -1.213], [1.257, 1.549, -1.179],
    [1.335, 1.446, -1.125], [1.342, 1.372, -1.031]], .008, "rubber");
box("front-sill-blue-sheets", "仪表台上沿蓝色纸片", [-.295, 1.537, -1.19], [.258, .006, .097], "sill-paper-blue");

export const scene = {
  title: "SS4-662 B 节司机室 · 监控截帧细节 v9",
  description: "对照 B 节 06:40 和 08:38 画面扩大右侧窗和前窗净开口，细化顶棚设备、风扇、线束和仪表台材质。实际尺寸为图像估计。",
  recipe,
  views,
};
