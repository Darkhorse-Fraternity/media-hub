import { recipe as v5, views as v5Views, textureBindings, textureDirectory } from "../ss4-662-cab-v5/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(v5);
export const views = structuredClone(v5Views);
const nodes = new Map(recipe.nodes.map(node => [node.id, node]));
const geometries = new Map(recipe.geometries.map(geometry => [geometry.id, geometry]));
const part = id => {
  const node = nodes.get(id);
  if (!node) throw new Error(`Missing cab part ${id}`);
  return node;
};
const qx = angle => [Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];
const qy = angle => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const edges = ["edge-1", "edge-2", "edge-3", "edge-close"];
const halfWidth = part("floor").scale[0] / 2;

function slab(id, contour, depth, translation, rotation) {
  const signedArea = contour.reduce((area, [x, y], i) => {
    const [nx, ny] = contour[(i + 1) % contour.length];
    return area + x * ny - y * nx;
  }, 0);
  const geometry = {
    id: `${id}-v6-form`, type: "extrude",
    contour: signedArea < 0 ? [...contour].reverse() : contour,
    depth, bevel: 0,
  };
  recipe.geometries.push(geometry);
  Object.assign(part(id), { geometry: geometry.id, translation, rotation, scale: [1, 1, 1] });
}

function line(id, path, radius) {
  const form = geometries.get(part(id).geometry);
  Object.assign(form, { path, radius });
}

// Outline estimates from B 00:24 and 08:38, in the existing fixed camera.
// Narrow the front corner by extending the windscreen glass at its lower
// outer ends, and rake the side openings toward the dashboard.
const glassBottom = 1.50;
const glassTop = 2.075;
const glassBaseZ = -1.34;
const glassLean = .493;
const frontZ = y => glassBaseZ + (y - glassBottom) * glassLean;
const windshieldAngle = Math.atan(glassLean);
const frontContour = outline => outline.map(([x, y]) => [x, (y - glassBottom) / Math.cos(windshieldAngle)]);
const sideThickness = .075;
const roofY = 2.395;
const frontHeader = part("front-header");
slab("front-header", frontContour([
  [-halfWidth, glassTop], [halfWidth, glassTop], [halfWidth, 2.365], [-halfWidth, 2.365],
]), .095, [0, glassBottom, glassBaseZ - .045], qx(windshieldAngle));
frontHeader.label = "连接顶棚的前窗上围板";
const frontApron = part("front-apron");
frontApron.translation[1] = glassBottom / 2;
frontApron.scale[1] = glassBottom;

for (const [side, name, forwardBottom, rearBottom, rearTop, forwardTop, lowerDivider, upperDivider] of [
  [-1, "left", [-.605, 1.398], [.110, 1.212], [.145, 1.822], [-.485, 2.025], .49, .49],
  [1, "right", [-.468, 1.480], [.257, 1.230], [.430, 1.865], [-.431, 2.080], .55, .54],
]) {
  const outerTop = side < 0 ? 1.385 : 1.33;
  const inner = .117;
  const outerBottom = 1.44;
  const frontOpening = [
    [side * inner, glassBottom], [side * outerBottom, glassBottom],
    [side * outerTop, glassTop], [side * inner, glassTop],
  ];
  slab(`front-${name}-glazing`, frontContour(frontOpening), .012,
    [0, glassBottom, glassBaseZ], qx(windshieldAngle));
  const frontOuterFrame = [frontOpening[1], [side * halfWidth, glassBottom],
    [side * halfWidth, glassTop], frontOpening[2]];
  slab(`front-${name}-post`, frontContour(frontOuterFrame), .075,
    [0, glassBottom, glassBaseZ - .047], qx(windshieldAngle));
  for (const [i, edge] of edges.entries()) {
    const points = [frontOpening[i], frontOpening[(i + 1) % 4]];
    line(`front-seal-${side}-${edge}`, points.map(([x, y]) => [x, y, frontZ(y) + .017]), .010);
  }

  const opening = [forwardBottom, rearBottom, rearTop, forwardTop];
  const sideSlab = (id, outline, depth = sideThickness, x = halfWidth) => slab(
    id, outline.map(([z, y]) => [side * z, y]), depth, [side * x, 0, 0], qy(-side * Math.PI / 2),
  );
  sideSlab(`${name}-glazing`, opening, .015, halfWidth - .049);
  const sidePoint = ([z, y], inset = .002) => [side * (halfWidth - sideThickness - inset), y, z];
  for (const [i, edge] of edges.entries()) {
    line(`side-seal-${side}-${edge}`, [opening[i], opening[(i + 1) % 4]].map(point => sidePoint(point)), .010);
  }
  const dividerBottom = mix(forwardBottom, rearBottom, lowerDivider);
  const dividerTop = mix(forwardTop, rearTop, upperDivider);
  const divider = part(`side-window-divider-${side}`);
  const [dz, dy] = dividerTop.map((value, i) => value - dividerBottom[i]);
  Object.assign(divider, {
    translation: sidePoint(mix(dividerBottom, dividerTop, .5), .012),
    rotation: qx(Math.atan2(dz, dy)), scale: [.025, Math.hypot(dz, dy), .032],
  });
  part(`side-window-latch-${side}`).translation = sidePoint(mix(dividerBottom, dividerTop, .19), .035);

  const sill = part(`side-window-sill-${side}`);
  const [startZ, startY] = forwardBottom;
  const [endZ, endY] = rearBottom;
  Object.assign(sill, {
    translation: sidePoint([(startZ + endZ) / 2, (startY + endY) / 2 - .015], .014),
    rotation: qx(Math.atan2(startY - endY, endZ - startZ)),
    scale: [.058, .025, Math.hypot(endZ - startZ, endY - startY)],
  });

  // The sheet metal meets the shaped opening along all four edges.
  const rearWallZ = .82;
  sideSlab(`${name}-sill`, [[-1.335, 0], [rearWallZ, 0], [rearWallZ, endY],
    rearBottom, forwardBottom, [-1.335, startY]]);
  sideSlab(`${name}-header`, [[frontZ(forwardTop[1]), forwardTop[1]], forwardTop, rearTop,
    [rearWallZ, rearTop[1]], [rearWallZ, roofY], [frontZ(roofY), roofY]]);
  sideSlab(`front-corner-cheek-${side}`, [[frontZ(startY), startY], forwardBottom, forwardTop,
    [frontZ(forwardTop[1]), forwardTop[1]]]);
  sideSlab(`side-window-rear-panel-${side}`, [rearBottom, [rearWallZ, endY], [rearWallZ, rearTop[1]], rearTop]);
}

// The lower work surface rises toward the instrument bank. Keep the rear
// bank and the tabletop as distinct parts, and turn the knobs with the deck.
// The 6.5-degree ramp is a modeling estimate, with a shallow chamfer at both
// ends in plan. The camera and seat positions are inherited from v5.
const deskSlope = 6.5 * Math.PI / 180;
const oldDeck = [0, 1.0225, -.58];
const newDeck = [0, 1.061, -.58];
function pitchPoint(point, from, to, angle) {
  const y = point[1] - from[1], z = point[2] - from[2];
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  return [point[0] - from[0] + to[0], to[1] + y * cosine - z * sine, to[2] + y * sine + z * cosine];
}
const deckPoint = point => pitchPoint(point, oldDeck, newDeck, deskSlope);
function pitchPart(node, transform, rotationDelta) {
  const shape = geometries.get(node.geometry);
  if (shape.type === "tube") {
    shape.path = shape.path.map(transform);
    return;
  }
  node.translation = transform(node.translation);
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [s, , , c] = qx(rotationDelta);
  node.rotation = [c * x + s * w, c * y - s * z, c * z + s * y, c * w - s * x];
}
const plan = [[-1.40, -1.29], [1.455, -1.29], [1.455, -.665], [1.35, -.555], [-1.34, -.61], [-1.46, -.68]];
const worktopThickness = .047;
slab("console-worktop", plan.map(([x, z]) => [x, oldDeck[2] - z]), worktopThickness,
  [0, newDeck[1] - worktopThickness * Math.cos(deskSlope), newDeck[2] - worktopThickness * Math.sin(deskSlope)],
  qx(-Math.PI / 2 + deskSlope));

const rim = part("console-front-lip");
const rimPoints = plan.slice(2).map(([x, z]) => deckPoint([x, oldDeck[1] - .012, z]));
for (let i = 0; i < rimPoints.length - 1; i++) {
  const geometry = {
    id: `console-rim-v6-${i}`, type: "tube", path: rimPoints.slice(i, i + 2),
    radius: .010, radialSegments: 8, segments: 4,
  };
  recipe.geometries.push(geometry);
  const node = i === 0 ? rim : { ...rim, id: `console-front-lip-${i}` };
  Object.assign(node, { geometry: geometry.id, translation: [0, 0, 0], scale: [1, 1, 1], rotation: [0, 0, 0, 1] });
  if (i > 0) recipe.nodes.push(node);
}
const lowerFace = part("console-lower-face");
lowerFace.translation = [0, .774, -.658];
lowerFace.scale = [2.68, .548, .071];
for (const node of recipe.nodes.filter(node => /^lower-fitting-/.test(node.id))) node.translation[2] -= .08;

for (const node of recipe.nodes.filter(node =>
  /^(switch-bank-|left-toggle-|right-toggle-|button-|yellow-control-|controller-|wheel-|center-low-lever)/.test(node.id),
)) pitchPart(node, deckPoint, deskSlope);

// The right brake sits on the common deck. Bring the support back under the
// control so the old projecting shelf can be removed.
const brake = part("brake-black-body");
const brakeX = 1.10, brakeZ = -.81;
const brakeFoot = deckPoint([brakeX, oldDeck[1], brakeZ]);
brake.translation = [brakeFoot[0], brakeFoot[1] + .11, brakeFoot[2]];
brake.scale = [.049, .22, .049];
part("brake-cap").translation = [brakeFoot[0], brakeFoot[1] + .23, brakeFoot[2]];
part("brake-cap").scale = [.059, .024, .059];
part("brake-cap-face").translation = [brakeFoot[0], brakeFoot[1] + .241, brakeFoot[2] + .006];
part("brake-cap-face").scale = [.048, .006, .048];
part("brake-white-band").translation = [brakeFoot[0], brakeFoot[1] + .16, brakeFoot[2] + .085];
line("brake-side-handle", [[brakeFoot[0], brakeFoot[1] + .16, brakeFoot[2]],
  [brakeFoot[0], brakeFoot[1] + .16, brakeFoot[2] + .092]], .014);

// Move the gauge faces, surrounds and painted marks as one assembly.
const bankAngle = -5 * Math.PI / 180;
const oldBank = [0, 1.004, -1.10], newBank = [-.045, 1.039, -1.085];
const bankPoint = ([x, y, z]) => pitchPoint([x * .948, y, z], oldBank, newBank, bankAngle);
for (const node of recipe.nodes.filter(node =>
  /^(instrument-panel$|console-instrument-lip|console-section-|dial-|screen-|left-screen-|center-screen-|strip-module-|small-right-meter-|large-right-meter-|small-meter-)/.test(node.id),
)) {
  pitchPart(node, bankPoint, bankAngle);
  if (["instrument-panel", "console-instrument-lip"].includes(node.id)) node.scale[0] *= .948;
}

recipe.nodes = recipe.nodes.filter(node => ![
  "right-console-extension", "left-window-post", "right-door-post",
].includes(node.id));

export const scene = {
  title: "SS4-662 B 节司机室 · 窗框与斜面操作台 v6",
  description: "根据 B 节截帧修正前窗外缘、转角窗框和侧窗开口，重建连续斜台面并调整仪表板姿态。模型角度为视觉估计。",
  recipe,
  views,
};
