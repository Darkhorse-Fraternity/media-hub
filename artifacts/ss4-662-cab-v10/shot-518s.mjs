import { recipe as cab, views as cabViews, textureBindings, textureDirectory } from "./model.mjs";
import { recipe as previousPose } from "../ss4-662-cab-v9/shot-518s.mjs";

export { textureBindings, textureDirectory };
export const recipe = structuredClone(cab);
const reference = cabViews.find(view => view.id === "reference");
export const views = [{ ...reference, id: "shot-518s-v10", label: "B 节 08:38:41 右侧开窗探身" }];

const aftPane = recipe.nodes.find(node => node.id === "side-window-aft-pane-right");
const pane = recipe.geometries.find(geometry => geometry.id === aftPane.geometry);
const meetingRail = recipe.nodes.find(node => node.id === "side-window-divider-1");
// The rear sash slides behind the fixed front sash, leaving a real opening.
aftPane.translation[2] = meetingRail.translation[2] + .014 - Math.max(...pane.contour.map(([z]) => z));

// A neutral daylight surface behind the window gives the open sash a visible
// silhouette in the reference without specifying scenery beyond the cab.
recipe.materials.push({
  id: "shot-window-daylight", color: [.66, .72, .74], roughness: 1,
  emissiveColor: [.72, .80, .84], emission: .42,
});
recipe.nodes.push({
  id: "shot-window-daylight", label: "开窗外的日光参考面", geometry: "box",
  material: "shot-window-daylight", translation: [2.14, 1.48, -.18], scale: [.02, 1.89, 2.48],
});

const occupant = previousPose.nodes.filter(node => node.id.startsWith("ref-person-"));
recipe.nodes.push(...structuredClone(occupant));
recipe.materials.push(...structuredClone(previousPose.materials.filter(material => material.id.startsWith("pose-"))));
recipe.materials.find(material => material.id === "pose-vest").color = [.90, .26, .032];
recipe.materials.push({ id: "pose-reflective-band", color: [.48, .50, .46], roughness: .62 });

const person = id => recipe.nodes.find(node => node.id === `ref-person-${id}`);
const mix = (a, b, amount) => a.map((value, axis) => value + (b[axis] - value) * amount);
const delta = (a, b) => a.map((value, axis) => value - b[axis]);
const unit = vector => vector.map(value => value / Math.hypot(...vector));

function setSegment(id, start, end, crossSection) {
  const vector = delta(end, start);
  const [x, y, z] = unit(vector);
  const sign = y < 0 ? -1 : 1;
  Object.assign(person(id), {
    translation: mix(start, end, .5),
    scale: [crossSection[0] / 2, (Math.hypot(...vector) + .06) / 2, crossSection[1] / 2],
    rotation: unit([z * sign, 0, -x * sign, 1 + Math.abs(y)]),
  });
}

const hips = [1.171, .995, .24];
const shoulders = [1.445, 1.554, .139];
const head = [1.608, 1.604, -.023];
setSegment("torso", hips, shoulders, [.286, .364]);
person("hips").translation = hips;
setSegment("near-leg", [1.185, 1.003, .318], [1.223, .48, .36], [.161, .155]);
setSegment("far-leg", [1.151, .994, .151], [1.146, .46, .17], [.158, .152]);
setSegment("near-sleeve", [1.430, 1.536, .313], [1.438, 1.247, .340], [.144, .142]);
setSegment("near-forearm", [1.438, 1.247, .341], [1.571, 1.252, .197], [.097, .098]);
setSegment("far-sleeve", [1.434, 1.540, .038], [1.494, 1.394, .006], [.121, .125]);
setSegment("neck", [1.466, 1.535, .118], head, [.112, .127]);
person("head").translation = head;
person("head").scale = [.091, .114, .087];
person("hair").translation = [1.591, 1.655, -.012];
person("hair").scale = [.093, .070, .089];
recipe.nodes.push({
  id: "ref-person-hand", geometry: "sphere", material: "pose-skin",
  translation: [1.598, 1.259, .165], scale: [.039, .028, .044],
});

// Place two stripes on the vest rather than embedding them as an image.
const axis = unit(delta(shoulders, hips));
const side = unit([axis[1], -axis[0], 0]);
const front = [
  side[1] * axis[2], -side[0] * axis[2], side[0] * axis[1] - side[1] * axis[0],
];
const torso = person("torso");
for (const [index, vertical] of [-.115, .035].entries()) {
  const ratio = Math.sqrt(1 - (vertical / torso.scale[1]) ** 2);
  const path = Array.from({ length: 25 }, (_, i) => {
    const theta = i / 24 * 2 * Math.PI;
    return torso.translation.map((value, dimension) => value + axis[dimension] * vertical
      + side[dimension] * (torso.scale[0] * ratio + .004) * Math.cos(theta)
      + front[dimension] * (torso.scale[2] * ratio + .004) * Math.sin(theta));
  });
  const id = `ref-person-vest-band-${index}`;
  recipe.geometries.push({ id, type: "tube", path, radius: .010, radialSegments: 8, segments: 28 });
  recipe.nodes.push({ id, geometry: id, material: "pose-reflective-band", translation: [0, 0, 0], scale: [1, 1, 1] });
}
