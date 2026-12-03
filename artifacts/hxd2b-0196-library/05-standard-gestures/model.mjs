import { recipe as cab, recipeV22, seatLayout, seatLayoutV18 } from "../../hxd2b-0196-cab/model.mjs";

export const groupId = "ad8e900c-95c9-4323-bdae-7ca381d75740";
export const gestureVersion = 3;
export const seatedCrewCabVersion = "v22";
export const seatedCrewGestureVersion = 3;

// Metres, Y up, -Z to the windshield. Console and seat landmarks come from v3.
const zeroLamp = [-1.27, 1.57, -1.16];
const tractionHandle = [-.657, 1.265, -.680];
export const poses = [
  { code: "xcbzdz01", label: "右手双指指向（站姿）", role: "操纵司机", checkpoint: "jcsg01", posture: "stand", hand: "right", shape: "point", target: zeroLamp, targetLabel: "左前柱指示灯" },
  { code: "xcbzdz02", label: "右手双指指向（坐姿）", role: "操纵司机", checkpoint: "czxhBd04", posture: "sit", hand: "right", shape: "point", targetLabel: "前方" },
  { code: "xcbzdz03", label: "左手示向手柄（站姿）", role: "操纵司机", checkpoint: "jcsg02", posture: "stand", hand: "left", shape: "show", target: tractionHandle, targetLabel: "牵引手柄" },
  { code: "xcbzdz06", label: "右手握拳斜上（站姿）", role: "学习司机", checkpoint: "cdzb01", posture: "stand", hand: "right", shape: "diagonal" },
  { code: "xcbzdz07", label: "右手握拳斜上（坐姿）", role: "操纵司机", checkpoint: "cdzb03", posture: "sit", hand: "right", shape: "diagonal" },
  { code: "xcbzdz08", label: "右手握拳向上（站姿）", role: "学习司机", checkpoint: "cdzb02", posture: "stand", hand: "right", shape: "vertical" },
  { code: "xcbzdz09", label: "右手握拳向上（坐姿）", role: "操纵司机", checkpoint: "cdzb04", posture: "sit", hand: "right", shape: "vertical" },
  { code: "xcbzdz21", label: "右手大拇指竖向前方（坐姿）", role: "操纵司机", checkpoint: "jzxhHd04", posture: "sit", hand: "right", shape: "thumb" },
  { code: "xcbzdz22", label: "右手大小拇指指前方（坐姿）", role: "操纵司机", checkpoint: "jzxhShd04", posture: "sit", hand: "right", shape: "six" },
];

const byId = new Map(cab.nodes.map((node) => [node.id, node]));
const box = (id, translation, scale, material, rotation) => ({ id, geometry: "box", material, translation, scale, ...(rotation && { rotation }) });
const roofRake = .285;
const rakeRotation = [Math.sin(roofRake / 2), 0, 0, Math.cos(roofRake / 2)];
const front = (x, v) => [x, 1.345 + v * Math.cos(roofRake), -1.31 + v * Math.sin(roofRake)];
const liteCab = [
  ...[
    "floor", "rear-partition", "front-lower-bulkhead", "roof-shell",
    "left-display-glass", "main-display-glass", "right-display-glass", "speed-cluster-dial-face-0",
    "left-aux-monitor-case", "marked-device-case", "traction-red-grip", "lamp-left-0",
    "driver-cushion", "driver-back-pad", "driver-headrest", "driver-pedestal",
    "assistant-cushion", "assistant-back-pad", "assistant-headrest", "assistant-pedestal",
    "yard-rail-0-left", "yard-rail-0-right",
  ].map((id) => {
    const node = byId.get(id);
    if (!node) throw new Error(`Missing HXD2B source node ${id}`);
    return node;
  }),
  box("windshield-header", front(0, .84), [2.75, .085, .10], "shell", rakeRotation),
  box("windshield-sill", front(0, .065), [2.73, .09, .10], "dark", rakeRotation),
  box("windshield-pillar-left", front(-1.29, .45), [.26, .83, .10], "panel", rakeRotation),
  box("windshield-pillar-right", front(1.29, .45), [.26, .83, .10], "panel", rakeRotation),
  box("windshield-roller-blind", front(0, .63), [2.24, .31, .012], "shade", rakeRotation),
  box("console-instrument-bank", [0, 1.16, -.889], [2.71, .35, .13], "console"),
  box("console-centre-desk", [0, .97, -.897], [1.30, .059, .71], "worktop"),
  box("console-left-return", [-1.006, .97, -.741], [.782, .059, 1.02], "worktop"),
  box("console-right-return", [1.028, .97, -.754], [.737, .059, .99], "worktop"),
  box("console-left-base", [-1.05, .478, -.76], [.65, .949, .97], "panel"),
  box("console-right-base", [1.09, .478, -.76], [.56, .949, .97], "panel"),
  ...[-1, 1].flatMap((side) => [
    box(`side-${side < 0 ? "left" : "right"}-lower`, [side * 1.414, .50, .06], [.056, 1, 2.86], "panel"),
    box(`side-${side < 0 ? "left" : "right"}-header`, [side * 1.414, 1.933, .06], [.056, .43, 2.86], "shell"),
    box(`side-${side < 0 ? "left" : "right"}-post`, [side * 1.401, 1.36, .02], [.092, .74, .095], "panel"),
  ]),
];

const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const unit = (a) => mul(a, 1 / Math.hypot(...a));
const mid = (a, b) => mul(add(a, b), .5);
const cross = ([a, b, c], [d, e, f]) => [b * f - c * e, c * d - a * f, a * e - b * d];
const vertical = [0, 1, 0];

function quaternionBetween(a, b) {
  const cosine = dot(a, b);
  if (cosine < -.999999) return [1, 0, 0, 0];
  return unit([...cross(a, b), 1 + cosine]);
}

function multiplyRotation([a, b, c, d], [x, y, z, w]) {
  return [d * x + a * w + b * z - c * y, d * y + b * w + c * x - a * z,
    d * z + c * w + a * y - b * x, d * w - a * x - b * y - c * z];
}

function rotate(v, q) {
  const axis = q.slice(0, 3);
  const t = mul(cross(axis, v), 2);
  return add(v, add(mul(t, q[3]), cross(axis, t)));
}

const personMaterials = [
  { id: "clothing", color: [.38, .426, .47], roughness: .90 },
  { id: "trousers", color: [.245, .29, .33], roughness: .91 },
  { id: "boots", color: [.18, .196, .206], roughness: .83 },
  { id: "hand-and-face", color: [.78, .72, .62], roughness: .81 },
  { id: "hair", color: [.26, .25, .23], roughness: .93 },
];

// B-end 2026-01-29 08:48:53, cross-checked with A-end 11:38:50.
// From behind, the left driver's hand is higher and the right driver's reach is flatter.
const crewPointArms = {
  driver: {
    upperArm: [.060, -.045, -.260],
    forearm: [.026, .237, -.103],
    fingers: [.012, .55, -1],
    roll: .30,
  },
  assistant: {
    upperArm: [.128, -.095, -.243],
    forearm: [.114, .131, -.214],
    fingers: [.030, .18, -1],
    roll: -.12,
  },
};

function pointArmVariation(arm, { upperArm, forearm, ...hand }) {
  return {
    ...arm,
    ...hand,
    upperArm: mul(unit(upperArm), Math.hypot(...arm.upperArm)),
    forearm: mul(unit(forearm), Math.hypot(...arm.forearm)),
  };
}

export const crewPointStages = {
  standard: crewPointArms,
  natural: {
    driver: pointArmVariation(crewPointArms.driver, {
      upperArm: [.071, -.070, -.247], forearm: [.031, .220, -.134],
      fingers: [.035, .36, -1], roll: .20, extraSpread: .003, fingerBend: -.005,
    }),
    assistant: pointArmVariation(crewPointArms.assistant, {
      upperArm: [.138, -.123, -.211], forearm: [.111, .155, -.200],
      fingers: [.040, .14, -1], roll: -.21, extraSpread: .004, fingerBend: -.006,
    }),
  },
  transition: {
    // B-end 08:48:55: the left driver retracts before the right driver.
    driver: pointArmVariation(crewPointArms.driver, {
      upperArm: [.062, -.073, -.220], forearm: [-.020, .242, .080],
      fingers: [.025, .90, -1], roll: .58, fingerReach: .73, fingerBend: -.030,
    }),
    assistant: crewPointArms.assistant,
  },
};

function buildDriver(pose, position, detailed, seat = seatLayout.driver, pointArm) {
  const seated = pose.posture === "sit";
  const assistant = pose.role === "学习司机";
  const alternate = position === "alternate";
  const origin = seated ? [seat.x + (alternate ? .055 : 0), 0, seat.z - (alternate ? .115 : .08)]
    : assistant ? [alternate ? .45 : .56, 0, alternate ? .64 : .42]
      : [alternate ? -.67 : -.59, 0, alternate ? -.12 : -.06];
  const yaw = (assistant ? .14 : 0) + (alternate ? -.10 : 0);
  const yawRotation = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
  const world = (v) => add(origin, rotate(v, yawRotation));
  const local = (v) => rotate(sub(v, origin), [0, -yawRotation[1], 0, yawRotation[3]]);
  const nodes = [];
  const ellipsoid = (id, p, radii, material, rotation) => {
    nodes.push({ id, geometry: "sphere", material, translation: world(p), scale: radii,
      rotation: rotation ? multiplyRotation(yawRotation, rotation) : yawRotation });
  };
  const skin = "hand-and-face";
  const segment = (id, a, b, radius, material, depth = radius) => {
    const delta = sub(b, a);
    ellipsoid(id, mid(a, b), [radius, Math.hypot(...delta) * .5 + Math.min(radius * .55, .033), depth],
      material, quaternionBetween(vertical, unit(delta)));
  };
  const lower = seated ? .31 : 0;
  const shoulderY = 1.402 - lower;
  const hipY = seated ? .65 : .922;
  const headY = 1.651 - lower;
  ellipsoid("person-hips", [0, hipY, .015], [.165, .116, .113], "trousers");
  ellipsoid("person-jacket", [0, (hipY + shoulderY) / 2 + .015, .005], [.205, (shoulderY - hipY) / 2 + .082, .112], "clothing");
  ellipsoid("person-neck", [0, headY - .124, -.019], [.058, .087, .057], skin);
  ellipsoid("person-head", [0, headY, -.048], [.091, .123, .099], skin);
  ellipsoid("person-hair", [0, headY + .049, -.013], [.089, .081, .083], "hair");
  ellipsoid("person-nose", [0, headY - .011, -.144], [.024, .025, .025], skin);

  const activeSide = pose.hand === "right" ? 1 : -1;
  let handCenter;
  let pointingHand;
  for (const [name, side] of [["left", -1], ["right", 1]]) {
    const hip = [side * .091, hipY - .034, .015];
    const knee = seated ? [side * .129, .527, -.321] : [side * .114, .491, -.021 - side * .035];
    const ankle = seated ? [side * .134, .104, -.369] : [side * .134, .103, -.011 - side * .058];
    segment(`person-${name}-thigh`, hip, knee, .081, "trousers");
    segment(`person-${name}-shin`, knee, ankle, .061, "trousers");
    ellipsoid(`person-${name}-boot`, add(ankle, [0, -.049, -.044]), [.065, .054, .121], "boots");

    const shoulder = [side * .182, shoulderY, -.012];
    let elbow;
    let wrist;
    let fingers;
    const active = side === activeSide;
    if (!active) {
      elbow = [side * .225, shoulderY - .245, .018];
      wrist = seated ? [side * .154, .752, -.237] : [side * .236, .930, -.067];
    } else if (pose.target) {
      const target = local(pose.target);
      fingers = unit(sub(target, shoulder));
      wrist = add(shoulder, mul(fingers, pose.shape === "show" ? .43 : .52));
      elbow = add(mid(shoulder, wrist), [side * .001, -.094, .031]);
      fingers = unit(sub(target, wrist));
    } else if (pose.shape === "vertical") {
      // P058 and U007 show the elbow below the shoulder and the fist in front of the face.
      elbow = [side * .248, shoulderY - .064, -.278];
      wrist = [side * .265, elbow[1] + .253, -.298];
      fingers = unit(sub(wrist, elbow));
    } else if (pose.shape === "diagonal") {
      elbow = [side * .256, shoulderY - .041, -.285];
      wrist = [side * .302, elbow[1] + .189, -.458];
      fingers = unit(sub(wrist, elbow));
    } else if (pose.shape === "point") {
      if (pointArm) {
        elbow = add(shoulder, pointArm.upperArm);
        wrist = add(elbow, pointArm.forearm);
        fingers = unit(pointArm.fingers);
      } else {
        // P031 shows the forearm rising and the paired fingertips above the worktop.
        elbow = [side * .236, shoulderY - .048, -.283];
        wrist = [side * .259, elbow[1] + .222, -.420];
        fingers = unit([.016, .42, -1]);
      }
    } else {
      elbow = [side * .244, shoulderY - .057, -.249];
      wrist = [side * .252, elbow[1] + .136, -.467];
      fingers = unit([.025, .06, -1]);
    }
    segment(`person-${name}-upper-arm`, shoulder, elbow, .062, "clothing");
    segment(`person-${name}-forearm`, elbow, wrist, .048, "clothing");
    if (!active) {
      const end = add(wrist, mul(unit(sub(wrist, elbow)), .082));
      segment(`person-${name}-resting-hand`, wrist, end, .037, skin, .024);
      continue;
    }

    const prefix = `person-${name}`;
    // Hand coordinates: +Y goes to the fingertips and +Z is the back of the
    // hand. Mirror the order of the digits for the left hand.
    const align = quaternionBetween(vertical, fingers);
    const rollAngle = pointArm?.roll ?? { point: .16, show: 2.57, vertical: .35, diagonal: .56, thumb: 1.12, six: .83 }[pose.shape];
    const roll = [0, Math.sin(rollAngle / 2), 0, Math.cos(rollAngle / 2)];
    const handRotation = multiplyRotation(align, roll);
    const handPoint = (v) => add(wrist, rotate(v, handRotation));
    const fingerSegment = (name, a, b, radius) => segment(`${prefix}-${name}`, handPoint(a), handPoint(b), radius, skin);
    const fist = ["diagonal", "vertical"].includes(pose.shape);
    const closedPalm = fist || ["thumb", "six"].includes(pose.shape);
    ellipsoid(`${prefix}-palm`, handPoint([0, .034, 0]), [.041, closedPalm ? .040 : .043, closedPalm ? .023 : .019], skin, handRotation);
    handCenter = world(handPoint([0, .075, 0]));
    if (pointArm) {
      pointingHand = {
        forward: rotate(fingers, yawRotation),
        landmarks: {
          elbow: world(elbow),
          wrist: world(wrist),
          palm: world(handPoint([0, .034, 0])),
        },
      };
    }

    const fingersLayout = [["index", -.030, .064, .0093], ["middle", -.006, .071, .0096],
      ["ring", .015, .066, .0088], ["little", .032, .051, .0074]];
    for (const [digit, offset, length, radius] of fingersLayout) {
      const isPointing = pose.shape === "point" && (digit === "index" || digit === "middle");
      const pairSide = digit === "index" ? -1 : 1;
      // Standard fingertips meet along their sides. The natural variant adds
      // a small, controlled opening around these roots.
      const pointRoot = pointArm ? -.018 + pairSide * .0074 : offset - pairSide * .003;
      const x = (isPointing ? pointRoot : offset) * side;
      const start = [x, .060 - (digit === "little" ? .007 : 0), .002];
      const extended = isPointing || pose.shape === "show" || (pose.shape === "six" && digit === "little");
      if (extended) {
        const spread = pose.shape === "six" ? .021 * side
          : pose.shape === "show" ? .11 * x
            : pairSide * (pointArm ? (pointArm.extraSpread ?? 0) : .001) * side;
        const flex = pose.shape === "show" ? -.011 : (pointArm?.fingerBend ?? -.002);
        const reach = length * (pointArm?.fingerReach ?? 1);
        const end = add(start, [spread, reach, flex]);
        if (detailed) {
          const joint = add(start, [spread * .61, reach * .61, flex * .28]);
          fingerSegment(digit, start, joint, radius);
          fingerSegment(`${digit}-tip`, joint, end, radius * .85);
          if (pointingHand && isPointing) {
            pointingHand.landmarks[digit] = {
              base: world(handPoint(start)),
              joint: world(handPoint(joint)),
              tip: world(handPoint(end)),
            };
          }
        } else {
          fingerSegment(digit, start, end, radius);
        }
      } else {
        const bend = add(start, pointArm ? [-.001 * side, .009, -.019] : [0, .013, -.017]);
        const end = add(start, pointArm ? [-.004 * side, -.014, -.022] : [0, -.011, -.024]);
        if (detailed) {
          fingerSegment(digit, start, bend, radius);
          fingerSegment(`${digit}-tip`, bend, end, radius * .87);
        } else {
          fingerSegment(digit, add(start, [0, .008, -.008]), end, radius);
        }
      }
    }

    const thumbRoot = [-.033 * side, .031, -.007];
    if (pose.shape === "thumb") {
      const upInPalm = rotate(vertical, handRotation.slice(0, 3).map((v) => -v).concat(handRotation[3]));
      const knuckle = add(thumbRoot, mul(upInPalm, .031));
      fingerSegment("thumb-base", thumbRoot, knuckle, .014);
      fingerSegment("thumb-tip", knuckle, add(knuckle, mul(upInPalm, .031)), .0105);
    } else if (pose.shape === "six") {
      const knuckle = add(thumbRoot, [-.021 * side, .022, -.003]);
      const tip = add(knuckle, [-.015 * side, .028, 0]);
      fingerSegment("thumb-base", thumbRoot, knuckle, .013);
      fingerSegment("thumb-tip", knuckle, tip, .0105);
    } else if (pose.shape === "show") {
      const knuckle = add(thumbRoot, [-.018 * side, .018, -.004]);
      const tip = add(knuckle, [-.019 * side, .023, -.004]);
      fingerSegment("thumb-base", thumbRoot, knuckle, .013);
      fingerSegment("thumb-tip", knuckle, tip, .0105);
    } else {
      const thumbTip = pointArm ? [-.003 * side, .053, -.024] : [-.006 * side, .061, -.024];
      fingerSegment("thumb-closed", thumbRoot, thumbTip, .012);
    }
  }

  const side = activeSide;
  const shoulder = world([side * .183, shoulderY, -.012]);
  const aim = mid(shoulder, handCenter);
  const sideDistance = pose.shape === "point" ? .90 : .92;
  const closeX = Math.min(1.31, Math.max(-1.31, aim[0] + side * sideDistance));
  const closeHeight = pose.shape === "point" ? .45 : .23;
  // A camera too far forward projects a vertical fist onto the driver's face.
  const closeZ = aim[2] + (pose.shape === "vertical" ? .14 : -.36);
  const reachingAcross = pose.shape === "point" && !seated;
  const closeEye = reachingAcross ? add(origin, [-.55, 2.04, .68])
    : [closeX, Math.max(1.58, Math.min(2.01, handCenter[1] + closeHeight)), Math.max(-.66, closeZ)];
  const closeAim = reachingAcross || (pose.shape === "diagonal" && !seated) ? add(aim, [0, .08, 0]) : aim;
  const rearAim = [origin[0] * .72, seated ? 1.14 : 1.30, -.30];
  const rearLeft = !alternate && ["thumb", "six"].includes(pose.shape) ? [-1.19, 1.995, .60] : [-1.03, 2.005, 1.34];
  const views = [
    { id: "rear-left", label: "左后上方 · 司机室宽景", camera: { eye: rearLeft, target: rearAim, fov: 61, far: 160 } },
    { id: "rear-right", label: "右后上方 · 司机与台面", camera: { eye: [1.20, 1.995, 1.345], target: rearAim, fov: 59, far: 160 } },
    { id: "gesture-side", label: pose.shape === "vertical" ? "动作侧 · 手势近景" : "侧前方 · 手势近景", camera: { eye: closeEye, target: closeAim, fov: 47, far: 160 } },
  ];
  return { nodes, views, origin, handCenter, pointingHand };
}

export function buildScene(pose, { detail = "workbench", position = "standard" } = {}) {
  if (!["workbench", "full"].includes(detail)) throw new Error(`Unknown detail ${detail}`);
  if (!["standard", "alternate"].includes(position)) throw new Error(`Unknown position ${position}`);
  const detailed = detail === "full";
  const driver = buildDriver(pose, position, detailed);
  const nodes = [...(detailed ? cab.nodes : liteCab), ...driver.nodes];
  const ids = (field) => new Set(nodes.map((node) => node[field]));
  const usedGeometries = ids("geometry");
  const usedMaterials = ids("material");
  const geometries = cab.geometries.filter(({ id }) => usedGeometries.has(id));
  const materials = [...cab.materials, ...personMaterials].filter(({ id }) => usedMaterials.has(id));
  if (!detailed && nodes.length > 64) throw new Error(`${pose.code} has ${nodes.length} nodes`);
  return {
    title: `HXD2B 0196 I · ${pose.code} ${pose.label}`,
    description: `${pose.role}。对应项点 ${pose.checkpoint}。${pose.targetLabel ? `指向目标 ${pose.targetLabel}。` : ""}HXD2B 0196 I 端 v3 布局。提供左右后上方与手势侧前方三个机位。`,
    group_id: groupId,
    recipe: { ...cab, geometries, materials, nodes, camera: driver.views[2].camera },
    views: driver.views,
    driverOrigin: driver.origin,
    handCenter: driver.handCenter,
  };
}

export function buildSeatedCrewScene(pose, { pointStage = "standard" } = {}) {
  if (pose.posture !== "sit") throw new Error(`${pose.code} requires a standing driver`);
  if (!Object.hasOwn(crewPointStages, pointStage) || (pointStage !== "standard" && pose.code !== "xcbzdz02")) {
    throw new Error(`Unsupported seated crew stage: ${pose.code} / ${pointStage}`);
  }
  const calibratedArms = pose.code === "xcbzdz02" ? crewPointStages[pointStage] : undefined;
  const driver = buildDriver(pose, "standard", true, seatLayoutV18.driver, calibratedArms?.driver);
  const assistant = buildDriver(pose, "standard", true, seatLayoutV18.assistant, calibratedArms?.assistant);
  const assistantNodes = assistant.nodes.map((node) => ({
    ...node,
    id: `assistant-${node.id}`,
    material: node.material === "clothing" ? "assistant-clothing" : node.material,
  }));
  const camera = { eye: [0, 1.98, 1.40], target: [0, 1.13, -.54], fov: 63, far: 160 };
  const views = [
    { id: "crew-rear", label: "双人手势 · 正后上方", camera },
    { id: "crew-rear-left", label: "双人手势 · 左后上方",
      camera: { eye: [-1.16, 2.07, .86], target: [.08, 1.16, -.58], fov: 69, far: 160 } },
    { id: "crew-rear-right", label: "双人手势 · 右后上方",
      camera: { eye: [.93, 2.02, 1.34], target: [-.04, 1.17, -.51], fov: 64, far: 160 } },
  ];
  if (calibratedArms) {
    views.push(
      {
        id: "crew-gesture-side",
        label: "双人手势 · 右侧腕角校对",
        camera: { eye: [1.32, 1.90, -.09], target: [.04, 1.06, -.30], fov: 70, far: 160 },
      },
      {
        id: "crew-rear-eye-level",
        label: "双人手势 · 正后平视校对",
        camera: { eye: [0, 1.42, 1.37], target: [0, 1.42, -.62], fov: 60, far: 160 },
      },
      {
        id: "crew-side-eye-level",
        label: "双人手势 · 右侧平视校对",
        camera: { eye: [1.33, 1.42, .19], target: [.15, 1.42, -.34], fov: 77, far: 160 },
      },
    );
  }
  return {
    title: `HXD2B 0196 I · 双人 ${pose.code} ${pose.label}`,
    description: `HXD2B 0196 I 端 ${seatedCrewCabVersion} 布局。两位司机并排坐在默认座位上，同时做${pose.label}。`,
    recipe: {
      ...recipeV22,
      nodes: [...recipeV22.nodes, ...driver.nodes, ...assistantNodes],
      materials: [...recipeV22.materials, ...personMaterials,
        { id: "assistant-clothing", color: [.29, .34, .40], roughness: .9 }],
      camera,
    },
    views,
    driverOrigin: driver.origin,
    assistantOrigin: assistant.origin,
    ...(pointStage !== "standard" && { pointStage }),
    ...(calibratedArms && {
      gestureHands: {
        left: { ...driver.pointingHand, nodePrefix: "person-right-" },
        right: { ...assistant.pointingHand, nodePrefix: "assistant-person-right-" },
      },
    }),
  };
}
