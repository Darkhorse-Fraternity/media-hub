import { recipe as v4, views as v4Views, textureBindings, textureDirectory } from "../ss4-662-cab-v4/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(v4);
export const views = structuredClone(v4Views);
const node = id => {
  const part = recipe.nodes.find(part => part.id === id);
  if (!part) throw new Error(`Missing part ${id}`);
  return part;
};
const geometry = id => recipe.geometries.find(part => part.id === id);
const put = (id, translation, scale) => Object.assign(node(id), { translation, scale });
const band = (center, length) => [center - length / 2, center + length / 2];

// Fit the left and right window openings independently at the v4 camera.
// The dimensions below are constrained rectangles estimated from B 01:00 and
// 08:00: keep each sill level and the greater body width and depth fixed.
const sideWindows = [
  { side: -1, name: "left", rearPost: "left-window-post", bottom: 1.296, top: 1.913, front: -.535, rear: .115, divider: -.190 },
  { side: 1, name: "right", rearPost: "right-door-post", bottom: 1.330, top: 2.023, front: -.575, rear: .298, divider: -.050 },
];
const halfWidth = node("floor").scale[0] / 2;
const wallThickness = .075;
const wallX = halfWidth - wallThickness / 2;
const glassX = 1.47;
for (const { side, name, rearPost, bottom, top, front, rear, divider } of sideWindows) {
  const height = top - bottom, span = rear - front;
  const midY = (bottom + top) / 2, midZ = (front + rear) / 2;
  const x = side * glassX;
  const wall = node(`${name}-sill`);
  wall.translation = [side * wallX, bottom / 2, wall.translation[2]];
  wall.scale = [wallThickness, bottom, wall.scale[2]];
  const header = node(`${name}-header`);
  const roofY = 2.395;
  header.translation = [side * wallX, (top + roofY) / 2, header.translation[2]];
  header.scale = [wallThickness, roofY - top, header.scale[2]];
  put(`${name}-glazing`, [side * (wallX + .006), midY, midZ], [.018, height, span]);
  put(`side-window-divider-${side}`, [x, midY, divider], [.024, height, .032]);
  put(`side-window-latch-${side}`, [x - side * .018, bottom + .12, divider + .025], [.027, .075, .045]);
  put(`side-window-sill-${side}`, [x, bottom - .012, midZ], [.054, .026, span]);
  put(rearPost, [side * wallX, midY, rear + .024], [wallThickness, height, .048]);

  const outline = [[x, bottom, front], [x, bottom, rear], [x, top, rear], [x, top, front]];
  for (const [i, suffix] of ["edge-1", "edge-2", "edge-3", "edge-close"].entries()) {
    const seal = geometry(node(`side-seal-${side}-${suffix}`).geometry);
    seal.path = [outline[i], outline[(i + 1) % outline.length]];
    seal.radius = .009;
  }

  const cheek = node(`front-corner-cheek-${side}`);
  const cheekForm = geometry(cheek.geometry);
  const frontWindowTopZ = node("front-header").translation[2];
  const cheekContour = [[-1.336, bottom], [front, bottom], [front, top], [frontWindowTopZ, top]];
  cheekForm.contour = side > 0 ? cheekContour : cheekContour.map(([z, y]) => [-z, y]).reverse();
  cheekForm.depth = wallThickness;
  cheek.translation = [side * halfWidth, 0, 0];

  const [, wallEnd] = band(wall.translation[2], wall.scale[2]);
  const rearPanelStart = rear + .048;
  recipe.nodes.push({
    id: `side-window-rear-panel-${side}`, label: "侧窗后方围板", geometry: "box", material: wall.material,
    translation: [side * wallX, midY, (rearPanelStart + wallEnd) / 2],
    scale: [wallThickness, height, wallEnd - rearPanelStart],
  });
}

// Use the cushions in the unobstructed B 08:00 (left) and B 04:00
// (right) frames. Fit their visible top outlines at the existing camera.
// Values are local geometry estimates, not physical measurements.
const chairs = [
  { id: "driver", x: -.774, z: -.301, top: .890, width: .402, depth: .420, yaw: .027, backTilt: .36 },
  { id: "assistant", x: .707, z: -.091, top: .900, width: .423, depth: .497, yaw: -.043, backTilt: .45 },
];
recipe.geometries.push({ id: "seat-pad-v5", type: "box", bevel: .09, subdivisions: 3 });
for (const { id, x, z, top, width, depth, yaw, backTilt } of chairs) {
  const world = ([u, y, v]) => [x + u * Math.cos(yaw) + v * Math.sin(yaw), y, z - u * Math.sin(yaw) + v * Math.cos(yaw)];
  const turn = tilt => {
    const a = Math.sin(yaw / 2), b = Math.cos(yaw / 2);
    const s = Math.sin(tilt / 2), c = Math.cos(tilt / 2);
    return [b * s, a * c, -a * s, b * c];
  };
  const set = (suffix, position, size, tilt = 0, form) => {
    const part = node(`${id}-${suffix}`);
    Object.assign(part, { translation: world(position), scale: size, rotation: turn(tilt) });
    if (form) part.geometry = form;
  };
  const height = .086, backZ = depth / 2;
  set("seat", [0, top - height / 2, 0], [width, height, depth], 0, "seat-pad-v5");
  set("foot", [0, .035, .035], [.21, .07, .21]);
  set("post", [0, (top - height + .07) / 2, .035], [.068, top - height - .07, .068]);
  set("height-collar", [0, .54, .035], [.09, .06, .09]);
  for (let i = 0; i < 4; i++) set(`bellows-${i}`, [0, .35 + i * .059, .035], [.1, .018, .1]);

  const leftChair = id === "driver";
  const backHeight = leftChair ? .38 : .264;
  const backX = leftChair ? -.035 : 0;
  const backMidY = top + backHeight / 2;
  const backMidZ = backZ + .045 + Math.sin(backTilt) * backHeight / 2;
  set("back", [backX, backMidY, backMidZ], [width * .97, backHeight, .070], backTilt, "seat-pad-v5");
  const headX = leftChair ? -.08 : -.025;
  set("headrest", [headX, top + backHeight - .016, backZ + .074 + (backHeight - .034) * Math.sin(backTilt)],
    [width * .95, .125, .10], backTilt, "seat-pad-v5");
  for (const side of [-1, 1]) {
    const armX = side * (width / 2 + .025);
    const armZ = backZ - .060;
    set(`arm-${side < 0 ? "l" : "r"}`, [armX, top + .048, armZ], [.052, .048, .156], 0, "seat-pad-v5");
    set(`arm-support-${side}`, [armX, top - .012, armZ + .062], [.033, .092, .038]);
    set(`cushion-bolster-${side}`, [side * (width / 2 - .031), top - .016, 0], [.050, .047, depth * .86], 0, "seat-pad-v5");
    set(`back-bolster-${side}`, [backX + side * width * .41, backMidY, backMidZ - .023], [.058, backHeight * .77, .057], backTilt, "seat-pad-v5");
  }
  for (const [i, points] of [
    [[-width * .34, top + .003, -depth * .43], [width * .34, top + .003, -depth * .43]],
    [[-width * .34, top + .003, -depth * .43], [-width * .34, top + .003, depth * .43]],
    [[width * .34, top + .003, -depth * .43], [width * .34, top + .003, depth * .43]],
  ].entries()) geometry(node(`${id}-cushion-stitch-edge-${i + 1}`).geometry).path = points.map(world);
  const adjustmentSide = id === "assistant" ? 1 : -1;
  const grip = [adjustmentSide * (width / 2 + .040), top - .17, .075];
  geometry(node(`${id}-adjustment-lever`).geometry).path = [[0, top - .18, .035], grip].map(world);
  set("adjustment-grip", grip, [.036, .020, .025]);
}

views[0].label = "B 节视频参考机位";
views[2].camera.eye = [chairs[0].x, 1.52, chairs[0].z + .10];
export const scene = {
  title: "SS4-662 B 节司机室 · 座椅与侧窗 v5",
  description: "以 B 节空座截帧修正座椅外形及侧窗轮廓，保留参考相机与舱体地板宽深。尺寸为照片估计。",
  recipe,
  views,
};
