import {
  recipe as cabShot, views as cabViews, textureBindings, textureDirectory,
} from "../ss4-662-cab-v10/shot-518s.mjs";
import { yard } from "./yard.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(cabShot);

// The exterior geometry supplies real depth through the transparent glass
// and the open right sash. Shift the fixed reference camera with the cab.
recipe.nodes = recipe.nodes.filter(node => node.id !== "shot-window-daylight");
recipe.materials = recipe.materials.filter(material => material.id !== "shot-window-daylight");
recipe.nodes.push(...yard.nodes);
recipe.materials.push(...yard.materials);

const referenceCamera = cabViews[0].camera;
export const views = [
  { id: "reference", label: "原司机室机位 · 前方轨道", camera: referenceCamera },
  {
    id: "overview", label: "司机室、机车底架和站场组合", hideRoof: true,
    camera: { eye: [11.8, 9.2, 5.9], target: [0, -.6, -6.6], fov: 47, near: .05 },
  },
];

export const scene = {
  title: "SS4-662 司机室与窗外站场 · 组合白模",
  description: "原司机室、探窗人物及前方敞开的平行股道共用同一套三维坐标。站场为镜头布局示意，距离和高度来自影像估计。",
  recipe,
  views,
};
