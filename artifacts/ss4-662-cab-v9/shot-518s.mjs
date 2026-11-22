import { recipe as cab, views as cabViews, textureBindings, textureDirectory } from "./model.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(cab);
const refined = process.argv.includes("--shot-518s-refined");
const reference = cabViews.find(view => view.id === "reference");
export const views = [{
  ...reference,
  id: refined ? "shot-518s-refined" : "shot-518s-pose",
  label: "B 节 08:38:41 姿态参考",
  // The rear camera is just under the headliner. Keep the same pose and
  // focal length while bringing the near plane inside that narrow gap.
  camera: refined ? { ...reference.camera, near: .006 } : reference.camera,
}];
recipe.materials.push(
  { id: "pose-vest", color: [.81, .27, .065], roughness: .9 },
  { id: "pose-uniform", color: [.058, .083, .15], roughness: .9 },
  { id: "pose-skin", color: [.59, .41, .31], roughness: .9 },
  { id: "pose-hair", color: [.07, .065, .06], roughness: .9 },
);

function proxy(id, translation, dimensions, material, rotation = [0, 0, 0, 1]) {
  const scale = dimensions.map(diameter => diameter / 2);
  recipe.nodes.push({ id: "ref-person-" + id, geometry: "sphere", translation, scale, material, rotation });
}

function segment(id, start, end, depth, width, material) {
  const delta = end.map((value, axis) => value - start[axis]);
  const length = Math.hypot(...delta);
  const [x, y, z] = delta.map(value => value / length);
  // The same axis in either direction gives the same symmetric proxy.
  const direction = y < 0 ? -1 : 1;
  const q = [z * direction, 0, -x * direction, 1 + Math.abs(y)];
  proxy(id, start.map((value, axis) => (value + end[axis]) / 2), [depth, length + .09, width], material,
    q.map(value => value / Math.hypot(...q)));
}

// One standing occupant, leaning into the right window at 08:38:41.
// Anchor the silhouette in the real cab camera using the same scene geometry.
const hips = [1.22, 1.025, .22];
const shoulders = [1.405, 1.62, .182];
segment("torso", hips, shoulders, .29, .38, "pose-vest");
proxy("hips", hips, [.245, .275, .348], "pose-uniform");
segment("near-leg", [1.22, 1.04, .31], [1.26, .51, .35], .168, .172, "pose-uniform");
segment("far-leg", [1.21, 1.03, .133], [1.17, .52, .172], .16, .164, "pose-uniform");
segment("near-sleeve", [1.405, 1.58, .324], [1.441, 1.339, .345], .154, .166, "pose-uniform");
segment("near-forearm", [1.441, 1.355, .345], [1.496, 1.453, .258], .105, .113, "pose-uniform");
segment("far-sleeve", [1.389, 1.57, .026], [1.46, 1.425, .001], .132, .145, "pose-uniform");
segment("neck", [1.436, 1.58, .171], [1.527, 1.704, .154], .119, .136, "pose-skin");
const tilt = -.51;
const headTilt = [0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2)];
proxy("head", [1.543, 1.733, .156], [.196, .248, .181], "pose-skin", headTilt);
proxy("hair", [1.516, 1.78, .159], [.191, .161, .184], "pose-hair", headTilt);
