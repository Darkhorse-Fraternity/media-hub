import { recipe as v6, views as v6Views, textureBindings, textureDirectory } from "../ss4-662-cab-v6/model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(v6);
export const views = structuredClone(v6Views);
const parts = new Map(recipe.nodes.map(part => [part.id, part]));
const forms = new Map(recipe.geometries.map(form => [form.id, form]));
const part = id => parts.get(id);
const form = id => forms.get(part(id).geometry);

// Y is elevation in the cab. Use shared upper and lower elevations for
// horizontal window rails, and identical Z at each vertical jamb.
// The aperture dimensions are photo estimates with these constraints fixed.
const sillY = 1.325;
const headY = 1.992;
const rearWallZ = .82;
const roofY = 2.395;
const windshield = part("front-left-glazing");
const windshieldLean = Math.tan(2 * Math.atan2(windshield.rotation[0], windshield.rotation[3]));
const noseZ = y => windshield.translation[2] + (y - windshield.translation[1]) * windshieldLean;

for (const { side, name, frontZ, rearZ, dividerZ } of [
  { side: -1, name: "left", frontZ: -.54, rearZ: .099, dividerZ: -.195 },
  { side: 1, name: "right", frontZ: -.565, rearZ: .305, dividerZ: -.044 },
]) {
  const opening = [[frontZ, sillY], [rearZ, sillY], [rearZ, headY], [frontZ, headY]];
  const outline = (id, corners) => {
    const contour = corners.map(([z, y]) => [side * z, y]);
    form(id).contour = side < 0 ? contour.reverse() : contour;
  };
  outline(`${name}-glazing`, opening);
  outline(`${name}-sill`, [[-1.335, 0], [rearWallZ, 0], [rearWallZ, sillY], [-1.335, sillY]]);
  outline(`${name}-header`, [[noseZ(headY), headY], [rearWallZ, headY], [rearWallZ, roofY], [noseZ(roofY), roofY]]);
  outline(`front-corner-cheek-${side}`, [[noseZ(sillY), sillY], [frontZ, sillY], [frontZ, headY], [noseZ(headY), headY]]);
  outline(`side-window-rear-panel-${side}`, [[rearZ, sillY], [rearWallZ, sillY], [rearWallZ, headY], [rearZ, headY]]);

  for (const [i, edge] of ["edge-1", "edge-2", "edge-3", "edge-close"].entries()) {
    const seal = form(`side-seal-${side}-${edge}`);
    const x = seal.path[0][0];
    seal.path = [opening[i], opening[(i + 1) % opening.length]].map(([z, y]) => [x, y, z]);
  }
  const sill = part(`side-window-sill-${side}`);
  sill.translation = [sill.translation[0], sillY - .015, (frontZ + rearZ) / 2];
  sill.scale[2] = rearZ - frontZ;
  sill.rotation = [0, 0, 0, 1];

  const divider = part(`side-window-divider-${side}`);
  divider.translation = [divider.translation[0], (sillY + headY) / 2, dividerZ];
  divider.scale[1] = headY - sillY;
  divider.rotation = [0, 0, 0, 1];
  const latch = part(`side-window-latch-${side}`);
  latch.translation = [latch.translation[0], sillY + .19 * (headY - sillY), dividerZ];

  views.push({
    id: `${name}-elevation`,
    label: side < 0 ? "左侧正投影" : "右侧正投影",
    renderNodeIds: [
      "floor", `${name}-glazing`, `${name}-sill`, `${name}-header`, `front-corner-cheek-${side}`,
      `side-window-rear-panel-${side}`, `side-window-divider-${side}`, `side-window-sill-${side}`,
      `side-window-latch-${side}`,
      ...["edge-1", "edge-2", "edge-3", "edge-close"].map(edge => `side-seal-${side}-${edge}`),
    ],
    camera: {
      eye: [side * 5, 1.20, -.26], target: [0, 1.20, -.26], up: [0, 1, 0],
      projection: "orthographic", orthoScale: 2.9,
    },
  });
}

export const scene = {
  title: "SS4-662 B 节司机室 · 水平侧窗 v7",
  description: "侧窗上下沿与地板平行，前后窗框和中间分隔竖直。以固定参考机位估计开口位置，另存左右侧正投影视图用于检验。",
  recipe,
  views,
};
