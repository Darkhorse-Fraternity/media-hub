import {
  recipe as previous, views as previousViews, textureBindings, textureDirectory,
} from "../ss4-662-cab-v11/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(previous);
export const views = structuredClone(previousViews);

// Fit the fixed cab camera to the floor plate's center (X=0), the windshield
// mullion, and the console lip in B 04:00, 06:40 and 08:38.
const camera = views.find(view => view.id === "reference").camera;
Object.assign(camera, {
  eye: [.904, 2.270, 1.003],
  target: [.292, 1.258, -.7],
  up: [Math.sin(.2047), Math.cos(.2047), 0],
  fov: 74.21,
});
recipe.camera = structuredClone(camera);

const nodes = new Map(recipe.nodes.map(node => [node.id, node]));
const geometries = new Map(recipe.geometries.map(geometry => [geometry.id, geometry]));
const identity = [0, 0, 0, 1];
const axisRotation = (axis, angle) => [...axis.map(value => value * Math.sin(angle / 2)), Math.cos(angle / 2)];
function multiply([x, y, z, w], [a, b, c, d]) {
  return [
    w * a + x * d + y * c - z * b,
    w * b - x * c + y * d + z * a,
    w * c + x * b - y * a + z * d,
    w * d - x * a - y * b - z * c,
  ];
}

// The two seats are fitted independently to their visible pad contours.
// Each fitted assembly includes its floor pivot, trim, and hinge hardware.
const seats = [
  { id: "driver", x: -.712, z: -.321, top: .840, width: .402, depth: .366, yaw: -.098 },
  { id: "assistant", x: .774, z: -.028, top: .883, width: .399, depth: .457, yaw: -.049 },
];
for (const { id, x, z, top, width, depth, yaw } of seats) {
  const pad = nodes.get(`${id}-seat`);
  const [oldX, oldY, oldZ] = pad.translation;
  const [oldWidth, oldHeight, oldDepth] = pad.scale;
  const oldYaw = 2 * Math.atan2(pad.rotation[1], pad.rotation[3]);
  const oldCos = Math.cos(oldYaw), oldSin = Math.sin(oldYaw);
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const widthRatio = width / oldWidth, depthRatio = depth / oldDepth;
  const topRatio = top / (oldY + oldHeight / 2);
  const turn = axisRotation([0, 1, 0], yaw - oldYaw);
  const map = ([px, py, pz]) => {
    const dx = px - oldX, dz = pz - oldZ;
    const u = (dx * oldCos - dz * oldSin) * widthRatio;
    const v = (dx * oldSin + dz * oldCos) * depthRatio;
    return [x + u * cos + v * sin, py * topRatio, z - u * sin + v * cos];
  };
  for (const node of recipe.nodes.filter(node => node.id.startsWith(`${id}-`))) {
    const geometry = geometries.get(node.geometry);
    if (geometry.type === "tube") {
      geometry.path = geometry.path.map(map);
      continue;
    }
    node.translation = map(node.translation);
    node.rotation = multiply(turn, node.rotation ?? identity);
    node.scale[1] *= topRatio;
    if (geometry.type === "box") {
      node.scale[0] *= widthRatio;
      node.scale[2] *= depthRatio;
    }
  }
}

// The near chair's back is visibly reclined and canted toward the aisle.
// Move its linked pads and headrest about the same hinge, separately from
// the floor-mounted pivot and the cushion.
const assistant = seats.find(seat => seat.id === "assistant");
const hinge = [assistant.x, assistant.top, assistant.z + assistant.depth / 2 + .040];
const pitch = .25, cant = .20;
const backTurn = multiply(axisRotation([0, 0, 1], cant), axisRotation([1, 0, 0], pitch));
for (const node of recipe.nodes.filter(node => /^assistant-(?:back(?:-bolster-.*)?|headrest)$/.test(node.id))) {
  const [x, y, z] = node.translation.map((value, i) => value - hinge[i]);
  const tiltY = y * Math.cos(pitch) - z * Math.sin(pitch);
  const tiltZ = y * Math.sin(pitch) + z * Math.cos(pitch);
  node.translation = [
    hinge[0] + x * Math.cos(cant) - tiltY * Math.sin(cant),
    hinge[1] + x * Math.sin(cant) + tiltY * Math.cos(cant),
    hinge[2] + tiltZ,
  ];
  node.rotation = multiply(backTurn, node.rotation ?? identity);
}
const headrest = nodes.get("assistant-headrest");
headrest.geometry = "cab-seat-pad-v10";
headrest.scale[0] *= .94;

views.push({
  id: "plan", label: "司机室正俯视 · 左右座椅", hideRoof: true,
  camera: { eye: [0, 8, .02], target: [0, 0, -.04], projection: "orthographic", orthoScale: 3.45 },
  renderNodeIds: recipe.nodes.filter(node => !node.id.startsWith("yard-")).map(node => node.id),
});
views.push({
  id: "track-plan", label: "站场正俯视 · 股道中心距", hideRoof: true,
  camera: {
    eye: [0, 18, -2.4], target: [0, -1.92, -2.4], up: [0, 0, -1],
    projection: "orthographic", orthoScale: 12,
  },
});

export const scene = {
  title: "SS4-662 司机室与站场 · 中轴校准 v12",
  description: "以实拍地板底板作为驾驶室中轴参考，校正机位并分别拟合左右坐垫与椅背。几何尺寸为影像估计。",
  recipe,
  views,
};
