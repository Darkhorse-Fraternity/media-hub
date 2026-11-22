import {
  recipe as previous, views as previousViews, textureBindings, textureDirectory,
} from "../ss4-662-cab-v12/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(previous);
export const views = structuredClone(previousViews);
const nodes = new Map(recipe.nodes.map(node => [node.id, node]));
const additions = [];

// B 06:40 and 08:38 show a continuous apron and two floor-level recesses.
// The face of the center equipment housing recedes toward the floor.
const apronBottom = .905;
const apronTop = 1.036;
const partitionLeft = -.400;
const partitionRight = .435;
const back = -1.283;
const faceBottom = -.942;
const faceTop = -.714;
const faceSlope = (faceTop - faceBottom) / apronBottom;
const faceZ = height => faceBottom + faceSlope * height;

Object.assign(nodes.get("console-lower-face"), {
  label: "操作台连续下沿",
  translation: [0, (apronBottom + apronTop) / 2, -.777],
  scale: [2.68, apronTop - apronBottom, .365],
});
for (const [side, sign] of [["left", -1], ["right", 1]]) {
  Object.assign(nodes.get(`console-${side}-base`), {
    label: sign < 0 ? "左脚部空间外侧支撑" : "右脚部空间外侧支撑",
    translation: [sign * 1.324, apronBottom / 2, -.994],
    scale: [.208, apronBottom, .578],
  });
}

const housing = "console-center-housing";
recipe.geometries.push({
  id: housing, type: "extrude", depth: partitionRight - partitionLeft, bevel: 0,
  contour: [[back, 0], [faceBottom, 0], [faceTop, apronBottom], [back, apronBottom]],
  holes: [],
});
additions.push({
  id: housing, label: "左右脚部空间之间的下部设备柜", geometry: housing, material: "console",
  translation: [partitionRight, 0, 0], rotation: [0, -Math.SQRT1_2, 0, Math.SQRT1_2], scale: [1, 1, 1],
}, {
  id: "console-footwell-back", label: "两处脚部空间内的后壁", geometry: "box", material: "console",
  translation: [0, apronBottom / 2, back - .011], scale: [2.85, apronBottom, .024],
});

// Put the fittings on the cabinet face so both entrances remain clear.
const tilt = Math.atan(faceSlope);
const rotation = [Math.sin(tilt / 2), 0, 0, Math.cos(tilt / 2)];
const fittings = [
  { x: .126, y: .692, w: .176, h: .215, label: "下部设备柜主控安装板" },
  { x: .316, y: .697, w: .067, h: .205, label: "下部设备柜双接口安装板" },
  { x: .110, y: .231, w: .195, h: .051, label: "下部设备柜横向铭牌" },
];
for (const [index, { x, y, w, h, label }] of fittings.entries()) {
  const plate = nodes.get(`lower-fitting-${index}`);
  Object.assign(plate, { label, translation: [x, y, faceZ(y) + .010], scale: [w, h, .020], rotation });
  const inset = nodes.get(`lower-fitting-inset-${index}`);
  const insetY = index === 1 ? y + .050 : y;
  const insetHeight = index === 1 ? .048 : h * .48;
  Object.assign(inset, {
    translation: [x, insetY, faceZ(insetY) + .026], scale: [w * .72, insetHeight, .020], rotation,
  });
  if (index === 1) {
    const yLower = y - .050;
    additions.push({
      ...inset, id: "lower-fitting-inset-1-bottom", label: "下部设备柜下接口",
      translation: [x, yLower, faceZ(yLower) + .026],
    });
  }
}

// The left recess has a slanted tread with a raised leading edge. The right
// recess is dark in the footage, so its floor is modeled as open space.
const tread = nodes.get("small-footplate");
const treadShape = recipe.geometries.find(geometry => geometry.id === tread.geometry);
treadShape.contour = [[0, 0], [.377, .019], [.291, -.222], [.067, -.299]];
const treadAngle = Math.PI / 2 + .24;
Object.assign(tread, {
  label: "左脚部空间防滑踏板",
  translation: [-.958, .088, -.928],
  rotation: [Math.sin(treadAngle / 2), 0, 0, Math.cos(treadAngle / 2)],
});
const edge = "console-left-tread-edge";
recipe.geometries.push({
  id: edge, type: "tube", path: [[-.954, .088, -.929], [-.585, .084, -.910]],
  radius: .008, radialSegments: 8, segments: 4,
});
additions.push({
  id: edge, label: "左侧踏板金属前沿", geometry: edge, material: "metal",
  translation: [0, 0, 0], scale: [1, 1, 1],
});
for (const [index, z, height, width] of [[0, -.984, .094, .264], [1, -1.146, .130, .126]]) {
  additions.push({
    id: `console-left-tread-mount-${index}`, label: "踏板落地支座", geometry: "box", material: "console",
    translation: [-.809, height / 2, z], scale: [width, height, .036],
  });
}

recipe.nodes.push(...additions);
views.find(view => view.id === "plan").renderNodeIds.push(...additions.map(node => node.id));
views.push({
  id: "console", label: "操作台下方 · 左右脚部空间",
  camera: { eye: [.154, 1.10, 1.028], target: [0, .64, -.765], fov: 56, near: .006 },
  renderNodeIds: recipe.nodes.filter(node =>
    !/^(driver-|assistant-|ref-person-|yard-)/.test(node.id),
  ).map(node => node.id),
});

export const scene = {
  title: "SS4-662 司机室与站场 · 操作台脚部空间 v13",
  description: "按 B 节 06:40 和 08:38 实拍重建操作台下方的左右凹位、中央设备柜和左侧踏板。开口深度与内部结构为影像估计。",
  recipe,
  views,
};
