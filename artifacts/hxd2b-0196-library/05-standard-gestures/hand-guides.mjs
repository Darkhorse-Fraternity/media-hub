const subtract = (a, b) => a.map((value, axis) => value - b[axis]);
const dot = (a, b) => a.reduce((sum, value, axis) => sum + value * b[axis], 0);
const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
const unit = (vector) => vector.map((value) => value / Math.hypot(...vector));

export function projectGestureHands(hands, camera, { width, height }) {
  const forward = unit(subtract(camera.target, camera.eye));
  const right = unit(cross(forward, camera.up ?? [0, 1, 0]));
  const up = cross(right, forward);
  const focal = height / (2 * Math.tan(camera.fov * Math.PI / 360));
  const point = (world) => {
    const relative = subtract(world, camera.eye);
    const depth = dot(relative, forward);
    if (depth <= 0) throw new Error("Gesture landmark is behind the camera");
    const x = width / 2 + focal * dot(relative, right) / depth;
    const y = height / 2 - focal * dot(relative, up) / depth;
    return { world, pixel: [x, y] };
  };
  return Object.fromEntries(Object.entries(hands).map(([seat, hand]) => {
    const { elbow, wrist, palm, index, middle } = hand.landmarks;
    const digit = ({ base, joint, tip }) => ({ base: point(base), joint: point(joint), tip: point(tip) });
    return [seat, {
      hand: "right",
      forward: hand.forward,
      elevationDeg: Math.atan2(hand.forward[1], Math.hypot(hand.forward[0], hand.forward[2])) * 180 / Math.PI,
      elbow: point(elbow),
      wrist: point(wrist),
      palm: point(palm),
      index: digit(index),
      middle: digit(middle),
    }];
  }));
}

export function gestureMaskRecipe(recipe, camera, hands) {
  const maskMaterial = (id, color) => ({ id, tag: "unlit", color });
  return {
    ...recipe,
    camera,
    environment: { world: true, ground: false, skyTop: [0, 0, 0], skyBottom: [0, 0, 0], fogDensity: 0 },
    effects: { exposure: 1, ambientOcclusion: 0, bloom: { strength: 0 } },
    materials: [
      ...recipe.materials.map(({ id, opacity, alphaMode, doubleSided }) => ({
        ...maskMaterial(id, [0, 0, 0]), opacity, alphaMode, doubleSided,
      })),
      maskMaterial("gesture-mask-left", [1, 0, 0]),
      maskMaterial("gesture-mask-right", [0, 1, 0]),
    ],
    nodes: recipe.nodes.map((node) => {
      if (node.material !== "hand-and-face") return node;
      if (node.id.startsWith(hands.left.nodePrefix)) return { ...node, material: "gesture-mask-left" };
      if (node.id.startsWith(hands.right.nodePrefix)) return { ...node, material: "gesture-mask-right" };
      return node;
    }),
  };
}
