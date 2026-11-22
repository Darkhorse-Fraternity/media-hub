import { recipe as v7, views as v7Views, textureBindings, textureDirectory } from "../ss4-662-cab-v7/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(v7);
export const views = structuredClone(v7Views);
const original = new Map(recipe.nodes.map(node => [node.id, node]));
const oldFrontGlass = original.get("front-left-glazing");
const frontAngle = 2 * Math.atan2(oldFrontGlass.rotation[0], oldFrontGlass.rotation[3]);
const pitch = Math.tan(frontAngle);
const floor = original.get("floor");
const halfWidth = floor.scale[0] / 2;
const wallDepth = .075;
const cabRear = .925;
const roofY = 2.395;
const headY = 1.992, sillY = 1.325;
const windowFront = -.59, windowRear = .21, dividerZ = -.19;
const identity = [0, 0, 0, 1];

const obsolete = /^(front-(header|apron|center-post)$|front-(left|right)-(post|glazing)$|front-seal-|front-corner-cheek-|wiper-|roof-panel-|(?:left|right)-(?:glazing|sill|header|rear-post)$|side-seal-|side-window-|right-door-(handle|pull|lower-seam)$)/;
recipe.nodes = recipe.nodes.filter(node => !obsolete.test(node.id));
recipe.materials.push(
  { id: "window-alloy-v8", color: [.45, .49, .47], metallic: .25, roughness: .5 },
  { id: "door-skin-v8", color: [.395, .448, .399], roughness: .73 },
);

const mix = (a, b, t) => a.map((value, i) => value + (b[i] - value) * t);
const subtract = (a, b) => a.map((value, i) => value - b[i]);
const dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const unit = vector => vector.map(value => value / Math.hypot(...vector));
const rectangle = (l, b, r, t) => [[l, b], [r, b], [r, t], [l, t]];

function rounded(contour, cornerCut) {
  return contour.flatMap((point, i) => {
    const previous = contour[(i + contour.length - 1) % contour.length];
    const next = contour[(i + 1) % contour.length];
    const toward = target => point.map((value, axis) =>
      value + cornerCut * (target[axis] - value) / Math.hypot(...subtract(point, target)),
    );
    const start = toward(previous), end = toward(next);
    return Array.from({ length: 6 }, (_, j) => {
      const t = j / 5;
      return mix(mix(start, point, t), mix(point, end, t), t);
    });
  });
}

function prism(id, label, contour, holes, depth, material, translation, rotation) {
  const geometry = id + "-v8-form";
  const node = { id, label, geometry, material, translation, rotation, scale: [1, 1, 1] };
  recipe.geometries.push({ id: geometry, type: "extrude", contour, holes, depth, bevel: 0 });
  recipe.nodes.push(node);
  return id;
}

function tube(id, label, path, radius, material = "metal") {
  const geometry = id + "-v8-form";
  recipe.geometries.push({ id: geometry, type: "tube", path, radius, radialSegments: 8, segments: 12 });
  recipe.nodes.push({ id, label, geometry, material, translation: [0, 0, 0], rotation: identity, scale: [1, 1, 1] });
  return id;
}

function box(id, label, translation, scale, material) {
  recipe.nodes.push({ id, label, geometry: "box", material, translation, rotation: identity, scale });
  return id;
}

const frontNormal = [0, -Math.sin(frontAngle), Math.cos(frontAngle)];
const frontPose = depth => oldFrontGlass.translation.map((value, i) => value + depth * frontNormal[i]);
const frontLocal = points => points.map(([x, y]) => [x, (y - oldFrontGlass.translation[1]) / Math.cos(frontAngle)]);
const frontAt = (id, label, contour, holes, depth, material, offset) =>
  prism(id, label, contour, holes, depth, material, frontPose(offset), oldFrontGlass.rotation);
const frontSkinOffset = -.039;
const faceHalf = halfWidth - .095;
const faceBottom = 1.465, faceTop = 2.366;
const offsetFront = frontPose(frontSkinOffset);
const faceZ = y => offsetFront[2] + (y - offsetFront[1]) * pitch;
const cornerRun = .097;
const roofRotation = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
const apronFront = -1.428, apronSide = -1.333, apronDepth = .077;
const apron = prism("front-apron", "延续前窗转角的下车体",
  [[-halfWidth, apronSide], [-faceHalf, apronFront], [faceHalf, apronFront], [halfWidth, apronSide],
    [halfWidth, apronSide + apronDepth], [faceHalf, apronFront + apronDepth],
    [-faceHalf, apronFront + apronDepth], [-halfWidth, apronSide + apronDepth]],
  [], 1.49, "clay", [0, 1.49, 0], roofRotation);
const frontParts = [apron];
const frontHoles = [];

// Real SS4-0677 / 0632 exterior photos establish the two rounded front
// openings and the relatively narrow body strip between them.
for (const side of [-1, 1]) {
  const name = side < 0 ? "left" : "right";
  const aperture = (near, far, base, top) => frontLocal(
    [[near, base], [far, base], [far - .037, top], [near, top]].map(([x, y]) => [side * x, y]),
  );
  const cut = rounded(aperture(.070, 1.383, 1.50, 2.080), .072);
  const glass = rounded(aperture(.085, 1.369, 1.513, 2.067), .063);
  const gasketOutside = rounded(aperture(.065, 1.388, 1.495, 2.085), .077);
  frontHoles.push(cut);
  frontParts.push(frontAt(`front-${name}-glazing`, "圆角前挡风玻璃", glass, [], .014, "glass", -.006));
  frontParts.push(frontAt(`front-window-seal-${name}`, "贯穿窗框厚度的前窗黑色密封圈",
    gasketOutside, [glass], .090, "rubber", -.046));

  const wiperPoint = (x, y) => [side * x, y, faceZ(y) - .030];
  frontParts.push(tube(`front-wiper-arm-${name}`, "前窗雨刷摆臂",
    [wiperPoint(.51, 2.11), wiperPoint(1.005, 1.62)], .009));
  frontParts.push(tube(`front-wiper-blade-${name}`, "雨刷胶条",
    [wiperPoint(.92, 1.76), wiperPoint(1.076, 1.588)], .012, "rubber"));
}
frontParts.push(frontAt("front-window-frame", "带双窗开口的整块车头窗框及中柱",
  frontLocal(rectangle(-faceHalf, faceBottom, faceHalf, faceTop)), frontHoles, .082, "clay", frontSkinOffset));

function cornerPanel(side, name) {
  const base = [side * faceHalf, faceBottom, faceZ(faceBottom)];
  const out = [side * halfWidth, faceBottom, faceZ(faceBottom) + cornerRun];
  const topOut = [side * halfWidth, faceTop, faceZ(faceTop) + cornerRun];
  const topIn = [side * faceHalf, faceTop, faceZ(faceTop)];
  const edge = unit(subtract(out, base)).map(value => value * side);
  const normal = unit(cross(edge, [0, 1, pitch]));
  const up = cross(normal, edge);
  const w = Math.sqrt(1 + edge[0] + up[1] + normal[2]) / 2;
  const rotation = [(up[2] - normal[1]) / (4 * w), (normal[0] - edge[2]) / (4 * w),
    (edge[1] - up[0]) / (4 * w), w];
  const contour = [base, out, topOut, topIn].map(point => {
    const relative = subtract(point, base);
    return [dot(relative, edge), dot(relative, up)];
  });
  return prism(`front-corner-pillar-${name}`, "前窗面过渡到侧墙的实体转角柱",
    contour, [], .066, "clay", base, rotation);
}

// Split the glass on the sliding-track overlap; both panes share the same
// horizontal sill and head datum and meet under the vertical meeting rail.
function clipPane(contour, split, keepForward) {
  const inside = ([z]) => keepForward ? z <= split : z >= split;
  const result = [];
  for (const [i, current] of contour.entries()) {
    const next = contour[(i + 1) % contour.length];
    if (inside(current)) result.push(current);
    if (inside(current) !== inside(next)) result.push(mix(current, next, (split - current[0]) / (next[0] - current[0])));
  }
  return result;
}

const sideParts = {};
const doorFront = .261, doorRear = .813, doorBottom = .20, doorHead = 2.025;
for (const [side, name] of [[-1, "left"], [1, "right"]]) {
  const ids = [cornerPanel(side, name)];
  sideParts[name] = ids;
  const sideRotation = [0, -side * Math.SQRT1_2, 0, Math.SQRT1_2];
  const local = points => points.map(([z, y]) => [side * z, y]);
  const sideAt = (id, label, outline, holes, depth, material, offset = 0) => prism(
    id, label, local(outline), holes.map(local), depth, material, [side * (halfWidth + offset), 0, 0], sideRotation,
  );
  const sideX = offset => side * (halfWidth + offset);
  const inward = sideX(-wallDepth);
  const windowHole = rounded(rectangle(windowFront, sillY, windowRear, headY), .030);
  const windowGlass = rounded(rectangle(windowFront + .021, sillY + .021, windowRear - .021, headY - .021), .018);
  const windowTrim = rounded(rectangle(windowFront - .011, sillY - .011, windowRear + .011, headY + .011), .033);
  const doorHole = rounded(rectangle(doorFront, doorBottom, doorRear, doorHead), .040);
  const doorLeaf = rounded(rectangle(doorFront + .012, doorBottom + .012, doorRear - .012, doorHead - .012), .032);
  const headZ = faceZ(faceTop) + cornerRun;
  const noseZ = faceZ(faceBottom) + cornerRun;
  ids.push(sideAt(`side-wall-${name}`, "有独立侧窗与门洞的司机室侧墙",
    [[-1.335, 0], [cabRear, 0], [cabRear, roofY], [headZ, roofY], [noseZ, faceBottom], [-1.335, 1.405]],
    [windowHole, doorHole], wallDepth, "clay"));
  ids.push(sideAt(`side-window-frame-${name}`, "水平双扇侧窗的圆角铝合金外框",
    windowTrim, [windowGlass], .095, "window-alloy-v8", .009));
  ids.push(sideAt(`${name}-glazing`, "活动侧窗前扇",
    clipPane(windowGlass, dividerZ + .006, true), [], .011, "glass", -.035));
  ids.push(sideAt(`side-window-aft-pane-${name}`, "侧窗后扇",
    clipPane(windowGlass, dividerZ - .006, false), [], .011, "glass", -.053));
  ids.push(box(`side-window-divider-${side}`, "两扇侧窗重合处的竖直窗框",
    [sideX(-.051), (headY + sillY) / 2, dividerZ], [.072, headY - sillY - .034, .027], "window-alloy-v8"));
  ids.push(box(`side-window-latch-${side}`, "侧窗内侧搭扣", [inward - side * .028, sillY + .147, dividerZ],
    [.026, .064, .048], "panel-edge"));
  ids.push(box(`side-window-sill-${side}`, "水平下轨及内窗台", [inward - side * .006, sillY - .012, (windowRear + windowFront) / 2],
    [.055, .026, windowRear - windowFront], "window-alloy-v8"));

  // 0680 shows a separate cab door directly aft of the main side window.
  // Model a real opening and recessed door leaf, with exterior handholds.
  const doorTrim = rounded(rectangle(doorFront - .012, doorBottom - .012, doorRear + .012, doorHead + .012), .046);
  ids.push(sideAt(`side-door-seam-${name}`, "司机室门框及四周密封缝",
    doorTrim, [doorLeaf], .062, "rubber", .003));
  ids.push(sideAt(`side-door-leaf-${name}`, "侧窗后方的独立司机室门",
    doorLeaf, [], .054, "door-skin-v8", -.013));
  const outside = sideX(.024);
  for (const [index, z] of [doorFront - .022, doorRear + .030].entries()) {
    ids.push(tube(`side-door-grab-${name}-${index}`, "司机室门外侧竖扶手",
      [[sideX(.002), .192, z], [outside, .232, z], [outside, 1.84, z], [sideX(.002), 1.87, z]], .012));
  }
  const doorHandleZ = doorFront + .083;
  ids.push(tube(`side-door-latch-${name}`, "车门外侧短把手",
    [[sideX(-.008), .97, doorHandleZ], [sideX(.021), .97, doorHandleZ], [sideX(.021), .97, doorHandleZ + .075]], .013));
  ids.push(tube(`side-door-interior-pull-${name}`, "车门内侧竖拉手",
    [[inward, .92, doorHandleZ], [inward - side * .043, .95, doorHandleZ],
      [inward - side * .043, 1.12, doorHandleZ], [inward, 1.15, doorHandleZ]], .016));
  ids.push(box(`side-door-step-${name}`, "司机室门下方的独立踏步",
    [sideX(.007), .112, (doorFront + doorRear) / 2], [.096, .036, .36], "metal"));

  const view = views.find(view => view.id === `${name}-elevation`);
  view.renderNodeIds = ["floor", ...ids];
}

// Keep the grille on the wall forward of the new door jamb.
const grille = original.get("right-long-grille-frame");
const grilleFront = grille.translation[2] - grille.scale[2] / 2;
const grilleDepth = doorFront - .018 - grilleFront;
const grilleRatio = grilleDepth / grille.scale[2];
const grilleShiftX = halfWidth - wallDepth - grille.scale[0] / 2 - grille.translation[0];
grille.scale[2] = grilleDepth;
grille.translation[0] += grilleShiftX;
grille.translation[2] = grilleFront + grilleDepth / 2;
for (const node of recipe.nodes.filter(node => node.id.startsWith("right-grille-hole-"))) {
  node.translation[0] += grilleShiftX;
  node.translation[2] = grilleFront + (node.translation[2] - grilleFront) * grilleRatio;
}

// Give the floor and roof enough depth to support both doors. The roof
// follows the front pillars in plan and meets the side walls at the eaves.
const frontFloorZ = floor.translation[2] - floor.scale[2] / 2;
floor.translation[2] = (frontFloorZ + cabRear) / 2;
floor.scale[2] = cabRear - frontFloorZ;
const roofFront = faceZ(faceTop);
const roofSide = roofFront + cornerRun;
const roof = prism("roof-panel-v8", "与转角柱和侧墙相接的顶棚",
  [[-halfWidth, roofSide], [-faceHalf, roofFront], [faceHalf, roofFront], [halfWidth, roofSide],
    [halfWidth, cabRear], [-halfWidth, cabRear]],
  [], .065, "ceiling", [0, roofY + .0275, 0], roofRotation);

views.push(
  {
    id: "front-elevation", label: "前窗正投影",
    renderNodeIds: ["floor", ...frontParts, "front-corner-pillar-left", "front-corner-pillar-right", roof],
    camera: { eye: [0, 1.21, -6], target: [0, 1.21, -.56], projection: "orthographic", orthoScale: 2.9 },
  },
  {
    id: "exterior", label: "左前方外框总览",
    renderNodeIds: ["floor", ...frontParts, ...sideParts.left, ...sideParts.right, roof],
    camera: { eye: [-4.7, 2.7, -6.3], target: [0, 1.22, -.24], fov: 30 },
  },
);
const usedGeometry = new Set(recipe.nodes.map(node => node.geometry));
recipe.geometries = recipe.geometries.filter(geometry => usedGeometry.has(geometry.id));
export const scene = {
  title: "SS4-662 B 节司机室 · 实车窗框与司机室门 v8",
  description: "参照 SS4-0677、0680 号实车照片重建圆角前窗、实体转角、水平侧窗和独立侧门。窗框尺寸仍为同型车照片估计。",
  recipe,
  views,
};
