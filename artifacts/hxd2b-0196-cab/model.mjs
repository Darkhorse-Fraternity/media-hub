// Metres, floor y = 0, forward -Z. Interior dimensions are estimates from the
// four supplied JPEGs and 00:01.15, 00:06.20, 00:09.25 and 00:11.40 in the MOV.
const nodes = [];
const geometries = [
  { id: "box", type: "box", bevel: 0 },
  { id: "rounded", type: "box", bevel: 0.10, subdivisions: 3 },
  { id: "upholstery", type: "box", bevel: 0.23, subdivisions: 5 },
  { id: "cylinder", type: "cylinder", segments: 32, bevel: 0.025 },
  { id: "sphere", type: "sphere", segments: 28, rings: 18 },
];
const X = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const Y = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const Z = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
function part(id, geometry, translation, scale, material, rotation) {
  nodes.push({ id, geometry, translation, scale, material, ...(rotation && { rotation }) });
}
const box = (id, p, s, m, r) => part(id, "box", p, s, m, r);
const round = (id, p, s, m, r) => part(id, "rounded", p, s, m, r);
// Crucible's cylinder starts at radius 1 with height 1, and its sphere at
// radius 1. The authored arguments below are outside dimensions.
const cyl = (id, p, [w, h, d], m, r) => part(id, "cylinder", p, [w / 2, h, d / 2], m, r);
const globe = (id, p, s, m) => part(id, "sphere", p, s.map((length) => length / 2), m);
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
function roundedRect(x0, y0, x1, y1, radius) {
  const corners = [
    [x0 + radius, y0 + radius, Math.PI],
    [x1 - radius, y0 + radius, Math.PI * 1.5],
    [x1 - radius, y1 - radius, 0],
    [x0 + radius, y1 - radius, Math.PI * .5],
  ];
  return corners.flatMap(([x, y, from]) => Array.from({ length: 7 }, (_, i) => {
    const angle = from + i * Math.PI / 12;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  }));
}
const circle = (x, y, radius, count = 8) => Array.from({ length: count }, (_, i) => {
  const a = i * 2 * Math.PI / count;
  return [x + Math.cos(a) * radius, y + Math.sin(a) * radius];
});
function prism(id, contour, depth, p, material, rotation, holes = []) {
  const geometry = `${id}-form`;
  geometries.push({ id: geometry, type: "extrude", contour, holes, depth, bevel: 0 });
  part(id, geometry, p, [1, 1, 1], material, rotation);
}
function tube(id, path, radius, material, closed = false) {
  const geometry = `${id}-form`;
  geometries.push({ id: geometry, type: "tube", path, radius, segments: Math.max(12, path.length * 3), radialSegments: 8, closed });
  part(id, geometry, [0, 0, 0], [1, 1, 1], material);
}
function labelGeometry(text, size) {
  const codePoints = Array.from(text, (letter) => letter.codePointAt(0).toString(36)).join("-");
  const id = `label-${codePoints}-${Math.round(size * 10000)}`;
  if (!geometries.some((geometry) => geometry.id === id)) {
    geometries.push({ id, type: "text", text, size, depth: .0007, align: "center", curveSegments: 3 });
  }
  return id;
}
function label(id, text, size, p, material = "ink", rotation) {
  part(id, labelGeometry(text, size), p, [1, 1, 1], material, rotation);
}

box("floor", [0, -.045, .06], [2.91, .09, 2.95], "floor");
box("rear-partition", [0, 1.075, 1.49], [2.91, 2.15, .09], "shell");
round("rear-access-panel", [-.35, 1.08, 1.43], [.82, 1.96, .025], "panel");
round("rear-door-latch", [.018, .98, 1.40], [.04, .13, .032], "dark");
box("front-lower-bulkhead", [0, .643, -1.36], [2.77, 1.29, .13], "shell");

// Single broad windshield, raked in profile and narrower at the top.
const rake = .285;
const front = (x, v, offset = 0) => [
  x, 1.345 + v * Math.cos(rake) - offset * Math.sin(rake),
  -1.31 + v * Math.sin(rake) + offset * Math.cos(rake),
];
const aperture = [[-1.245, .035], [1.245, .035], [1.119, .815], [-1.119, .815]];
const pane = (id, contour, depth, offset, material, holes) =>
  prism(id, contour, depth, front(0, 0, offset), material, X(rake), holes);
pane("windshield-surround", [[-1.45, 0], [1.45, 0], [1.45, .875], [-1.45, .875]], .083, -.035, "shell", [aperture]);
pane("windshield-glass", aperture, .009, -.009, "glass");
pane("windshield-rubber", [[-1.273, .013], [1.273, .013], [1.141, .839], [-1.141, .839]], .017, .061, "dark", [aperture]);
pane("windshield-bottom-baffle", [[-1.267, .013], [1.267, .013], [1.260, .082], [-1.260, .082]], .029, .059, "dark");
tube("blind-roller", [front(-1.123, .799, .071), front(1.123, .799, .071)], .036, "dark");
pane("roller-sunshade", [[-1.11, .465], [1.11, .465], [1.11, .779], [-1.11, .779]], .005, .070, "shade");
tube("sunshade-pull-bar", [front(-1.132, .465, .079), front(1.132, .465, .079)], .009, "shade-edge");
for (const x of [-1.071, -.34, .34, 1.071]) round(`roller-bracket-${x < 0 ? "l" : "r"}-${Math.abs(x) < .5 ? "in" : "out"}`, front(x, .806, .108), [.048, .073, .052], "trim", X(rake));
for (const [name, s] of [["left", -1], ["right", 1]]) {
  tube(`shade-guide-${name}`, [front(s * 1.118, .788, .066), front(s * 1.169, .097, .058)], .003, "metal");
  const pillar = [[s * 1.36, .10], [s * 1.447, .15], [s * 1.447, .865], [s * 1.143, .865], [s * 1.185, .671], [s * 1.265, .655]];
  pane(`front-corner-trim-${name}`, pillar, .047, .028, "shell");
  const column = [[s * 1.249, .09], [s * 1.350, .09], [s * 1.255, .65], [s * 1.159, .65]];
  pane(`tell-tale-housing-${name}`, column, .018, .047, "panel");
  for (let i = 0; i < 8; i++) {
    const v = .137 + .066 * i;
    const x = s * (1.293 - (v - .09) * .167);
    const id = `lamp-${name}-${i}`;
    cyl(`${id}-bezel`, front(x, v, .074), [.052, .018, .052], "dark", X(Math.PI / 2 + rake));
    cyl(id, front(x, v, .086), [.034, .010, .034], ["amber", "red", "amber", "amber", "amber", "green", "amber", "green"][i], X(Math.PI / 2 + rake));
  }
}
tube("right-wiper-drive", [front(.47, .82, -.042), front(.73, .59, -.043), front(.92, .315, -.044)], .011, "dark");
tube("right-wiper-link", [front(.60, .82, -.046), front(.84, .505, -.048)], .006, "dark");
tube("right-wiper-blade", [front(.80, .553, -.048), front(1.04, .161, -.048)], .012, "dark");
round("fleet-number-plate", [0, 2.138, -.911], [.31, .029, .011], "trim");
label("fleet-number-stamp", "HXD2B0196 I", .022, [0, 2.130, -.903]);

// Side wall coordinates are [longitudinal z, height y]. Shift the window,
// frame, rail and perforated lining together when fitting the side-wall span.
const sideRotation = Y(-Math.PI / 2);
const windowShift = { left: .12, right: .20 };
const doorZ = (z) => -.08 + (z - .13) * .94;
const doorOutline = (front, bottom, rear, top, radius) =>
  roundedRect(doorZ(front), bottom, doorZ(rear), top, radius);
const sideDoor = doorOutline(.13, .12, 1.22, 1.84, .11);
const narrowerDoor = doorOutline(.151, .145, 1.198, 1.814, .092);
const doorWindow = doorOutline(.40, 1.03, .98, 1.64, .038);
for (const [name, s] of [["left", -1], ["right", 1]]) {
  const dz = windowShift[name];
  const windowOutline = (front, bottom, rear, top, radius) =>
    roundedRect(front + dz, bottom, rear + dz, top, radius);
  const narrow = windowOutline(-.885, 1.01, -.535, 1.62, .019);
  const outer = s > 0 ? 1.46 : -1.385;
  const recess = s * 1.378;
  const windows = name === "right" ? [narrow, sideDoor] : [narrow];
  prism(`${name}-side-wall`, rect(-1.33, 0, 1.46, 2.19), .075, [outer, 0, 0], "shell", sideRotation, windows);
  prism(`${name}-window-surround`, windowOutline(-.958, .95, -.461, 1.69, .025), .015, [recess + .005, 0, 0], "dark", sideRotation, [narrow]);
  prism(`${name}-window-rebate`, narrow, .040, [recess - s * .005, 0, 0], "metal", sideRotation, [windowOutline(-.861, 1.034, -.559, 1.596, .012)]);
  prism(`${name}-side-glass`, narrow, .008, [s * 1.41, 0, 0], "glass", sideRotation);
  tube(`${name}-side-grab-rail`, [[s * 1.37, 1.88, -.92 + dz], [s * 1.30, 1.88, -.88 + dz], [s * 1.30, 1.88, -.42 + dz], [s * 1.37, 1.88, -.38 + dz]], .013, "metal");
  for (const [i, [z, y]] of [[-.921, 1.652], [-.490, 1.652], [-.921, .987], [-.490, .987]].entries()) {
    cyl(`${name}-window-fastener-${i}`, [s * 1.356, y, z + dz], [.012, .008, .012], "trim", Z(Math.PI / 2));
  }
}
prism("right-door-leaf", sideDoor, .042, [1.426, 0, 0], "panel", sideRotation, [doorWindow]);
prism("right-door-seal", doorOutline(.118, .105, 1.235, 1.855, .123), .017, [1.384, 0, 0], "dark", sideRotation, [narrowerDoor]);
prism("right-door-window-bezel", doorOutline(.326, .94, 1.067, 1.72, .048), .022, [1.385, 0, 0], "trim", sideRotation, [doorWindow]);
prism("right-door-window-gasket", doorWindow, .023, [1.391, 0, 0], "dark", sideRotation, [doorOutline(.425, 1.055, .955, 1.615, .021)]);
prism("right-door-glass", doorWindow, .011, [1.412, 0, 0], "glass", sideRotation);
round("right-door-latch", [1.345, .93, doorZ(.297)], [.05, .12, .044], "metal");
round("right-door-latch-recess", [1.332, .93, doorZ(.297)], [.018, .071, .028], "dark");
round("right-door-window-lock", [1.344, 1.637, doorZ(.689)], [.052, .059, .073], "dark");
for (const [i, y] of [.37, 1.51].entries()) {
  round(`right-door-hinge-${i}`, [1.371, y, doorZ(1.178)], [.039, .095, .060], "metal");
}

const sidePerforations = [];
for (let row = 0; row < 12; row++) {
  for (let col = 0; col < 10; col++) sidePerforations.push(circle(-.136 + col * .029 + (row % 2) * .007, -.159 + row * .029, .0048, 6));
}
prism("right-side-lining-perforated", rect(-.163, -.189, .164, .189), .008, [1.373, 1.868, -.704 + windowShift.right], "panel", sideRotation, sidePerforations);
box("right-side-lining-backing", [1.381, 1.868, -.704 + windowShift.right], [.011, .376, .323], "perforation-shadow");
prism("right-roof-cove", [[1.173, 2.151], [1.387, 2.151], [1.387, 1.985], [1.335, 2.076]], .498, [0, 0, .746], "shell");

// Connected desk with swept returns and the single central knee recess.
const layout = [[-1.39, -1.28], [1.39, -1.28], [1.38, -.27], [1.28, -.20], [1.13, -.16], [1.00, -.20], [.89, -.31], [.77, -.48], [.70, -.55], [-.31, -.55], [-.37, -.53], [-.47, -.446], [-.61, -.376], [-.78, -.296], [-.94, -.252], [-1.38, -.21]];
prism("desk-with-knee-recess", layout, .058, [0, 1.0, 0], "worktop", X(Math.PI / 2));
prism("desk-edge", layout.map(([x, z]) => [x * 1.0025, z + .003]), .014, [0, .964, 0], "desk-edge", X(Math.PI / 2));
const lowerPanel = (name, x, span, inset) => {
  prism(`${name}-under-desk-cabinet`, [[1.26, .033], [-inset + .27, .033], [-inset, .941], [1.26, .941]],
    span, [x - span / 2, 0, 0], "console", Y(Math.PI / 2));
};
// In this side profile local X is -Z.
lowerPanel("left", -1.045, .66, -.24);
lowerPanel("right", 1.09, .57, -.25);
box("kneewell-back", [.045, .448, -1.245], [1.53, .89, .12], "console");
const apronAngle = .284;
for (const [name, x, width] of [["left", -1.045, .60], ["right", 1.09, .50]]) {
  round(`${name}-lower-panel`, [x, .63, -.317], [width, .43, .032], "panel", X(apronAngle));
  round(`${name}-lower-service-door`, [x, .258, -.434], [width - .04, .236, .029], "trim", X(apronAngle));
  round(`${name}-lower-handle`, [x + .08, .30, -.399], [.029, .064, .029], "dark", X(apronAngle));
}
round("left-cab-handset", [-1.008, .639, -.269], [.067, .28, .047], "trim", X(apronAngle));
for (const [i, y] of [.54, .61, .68].entries()) {
  cyl(`left-lower-knob-${i}`, [-.854, y, -.262 + (y - .68) * .29], [.044, .025, .044], i === 2 ? "amber" : "dark", X(Math.PI / 2 + apronAngle));
}

const panelDip = -.43;
const panels = [
  { id: "left-service", x: -1.169, z: -.758, yaw: .26, w: .430 },
  { id: "left-display", x: -.760, z: -.844, yaw: .12, w: .448 },
  { id: "main-display", x: -.277, z: -.885, yaw: .04, w: .51 },
  { id: "speed-cluster", x: .103, z: -.892, yaw: -.01, w: .25 },
  { id: "right-display", x: .478, z: -.852, yaw: -.10, w: .498 },
  { id: "right-radio", x: .941, z: -.765, yaw: -.22, w: .429 },
  { id: "right-return", x: 1.266, z: -.679, yaw: -.27, w: .236 },
];
function instrument(section, id, x, v, depth, w, h, thick, material, geometry = "rounded", spin = 0) {
  const sy = Math.sin(section.yaw), cy = Math.cos(section.yaw);
  const sp = Math.sin(panelDip), cp = Math.cos(panelDip);
  const z = sp * v + cp * depth;
  const translation = [section.x + cy * x + sy * z, 1.174 + cp * v - sp * depth, section.z - sy * x + cy * z];
  const [px, , , pw] = X(panelDip);
  const [, qy, , qw] = Y(section.yaw);
  const rotation = [qw * px, qy * pw, -qy * px, qw * pw];
  const [rx, ry, rz, rw] = rotation;
  if (geometry === "cylinder") {
    const [u, , , w2] = X(Math.PI / 2);
    cyl(id, translation, [w, thick, h], material, [
      rx * w2 + rw * u, ry * w2 + rz * u, rz * w2 - ry * u, rw * w2 - rx * u,
    ]);
  } else {
    const [, , s, c] = Z(spin);
    part(id, geometry, translation, [w, h, thick], material, [
      rx * c + ry * s, ry * c - rx * s, rz * c + rw * s, rw * c - rz * s,
    ]);
  }
}
function panelLabel(section, id, text, size, x, v, depth, material = "legend") {
  instrument(section, id, x, v, depth, 1, 1, 1, material, labelGeometry(text, size));
}
for (const p of panels) {
  instrument(p, `panel-${p.id}`, 0, 0, -.057, p.w + .021, .438, .134, "console");
  if (p.id.endsWith("display")) {
    instrument(p, `${p.id}-bezel`, 0, .015, .021, .426, .337, .034, "dark");
    instrument(p, `${p.id}-glass`, 0, .031, .042, .306, .220, .009, p.id === "right-display" ? "off" : "screen");
    if (p.id === "main-display") {
      instrument(p, "main-lcd-topbar", 0, .122, .048, .292, .020, .001, "lcd-bar", "box");
      panelLabel(p, "main-lcd-title", "HXD2B  0196", .011, -.064, .117, .051, "screenline");
      for (const [i, v] of [.095, .064, .033, .002, -.029, -.06].entries()) {
        instrument(p, `main-lcd-row-${i}`, 0, v, .048, .288, .002, .001, "lcd-bar", "box");
        panelLabel(p, `main-lcd-value-${i}`, ["0.0", "25.0", "0", "OFF", "0.00", "OK"][i], .009, .074, v + .006, .051, "screenline");
      }
      instrument(p, "main-lcd-divider", .013, .029, .048, .002, .177, .001, "lcd-bar", "box");
    } else if (p.id === "left-display") {
      for (const x of [-.071, .071]) {
        const name = x < 0 ? "left" : "right";
        instrument(p, `left-lcd-dial-ring-${name}`, x, .045, .048, .101, .101, .003, "screenline", "cylinder");
        instrument(p, `left-lcd-dial-center-${name}`, x, .045, .050, .089, .089, .003, "screen", "cylinder");
        instrument(p, `left-lcd-dial-needle-${name}`, x - .013, .050, .053, .003, .042, .002, "screenline", "box", .59);
        panelLabel(p, `left-lcd-dial-value-${name}`, "0", .011, x, -.028, .052, "screenline");
      }
      instrument(p, "left-lcd-footer", 0, -.062, .048, .283, .009, .001, "lcd-bar", "box");
    }
    for (let i = 0; i < 6; i++) {
      if (p.id === "main-display") {
        const x = -.134 + i * .050;
        instrument(p, `${p.id}-key-${i}`, x, -.112, .048, .032, .027, .012, i < 2 ? "red" : "keycap");
        panelLabel(p, `${p.id}-key-label-${i}`, i === 0 ? "F" : String(i), .010, x, -.115, .056);
      } else {
        for (const s of [-1, 1]) instrument(p, `${p.id}-key-${s < 0 ? "l" : "r"}-${i}`, s * .184, .145 - i * .044, .048, .023, .026, .012, "keycap");
      }
    }
    for (const s of [-1, 1]) instrument(p, `${p.id}-bezel-fastener-${s < 0 ? "l" : "r"}`, s * .196, .168, .042, .009, .009, .006, "trim", "cylinder");
  }
  if (p.id === "left-service") {
    instrument(p, "left-service-maintenance-panel", -.101, .012, .016, .151, .236, .019, "dark");
    instrument(p, "left-service-speaker-housing", -.112, .074, .034, .112, .062, .015, "keycap");
    for (const [i, row] of [.051, .062, .073, .084, .095].entries()) {
      instrument(p, `left-speaker-slot-${i}`, -.111, row, .044, .102, .004, .003, "dark", "box");
    }
    instrument(p, "left-service-reader-slot", -.101, -.049, .035, .105, .043, .027, "off");
    for (const [i, y] of [.026, .048, .070, .092, .114].entries()) {
      instrument(p, `left-panel-vent-slot-${i}`, -.207, y, .026, .008, .022, .002, "dark", "box");
    }
  }
  if (p.id === "left-service" || p.id === "speed-cluster") {
    const dialLevels = p.id === "left-service" ? [[.048, .100], [.048, -.082]] : [[0, .092]];
    for (const [i, [x, y]] of dialLevels.entries()) {
      instrument(p, `${p.id}-dial-rim-${i}`, x, y, .033, .154, .154, .025, "dark", "cylinder");
      instrument(p, `${p.id}-dial-face-${i}`, x, y, .051, .128, .128, .009, p.id === "left-service" ? "dial" : "off", "cylinder");
      for (let j = 0; j <= 12; j++) {
        const a = (-.70 + j * .1167) * Math.PI;
        const tone = p.id === "left-service" ? "dark" : j >= 8 ? "green" : "trim";
        instrument(p, `${p.id}-dial-${i}-tick-${j}`, x + Math.sin(a) * .052, y + Math.cos(a) * .052, .058, .004, .010, .003, tone, "box", -a);
      }
      instrument(p, `${p.id}-dial-needle-${i}`, x - .008, y + .014, .059, .005, .056, .003, p.id === "left-service" ? "dark" : "green", "box", .40);
      instrument(p, `${p.id}-dial-hub-${i}`, x, y, .061, .012, .012, .006, "metal", "cylinder");
      panelLabel(p, `${p.id}-dial-unit-${i}`, p.id === "left-service" ? "kPa" : "km/h", .010, x, y - .025, .063, p.id === "left-service" ? "ink" : "legend");
    }
    if (p.id === "speed-cluster") {
      instrument(p, "speed-red-pushbutton", .061, -.079, .048, .080, .080, .038, "red", "cylinder");
      instrument(p, "speed-lower-selector", -.056, -.079, .045, .046, .046, .028, "metal", "cylinder");
    }
  }
  if (p.id === "right-radio") {
    instrument(p, "radio-recess", -.035, 0, .020, .234, .320, .039, "dark");
    instrument(p, "radio-display", -.035, .093, .047, .174, .092, .010, "screen");
    instrument(p, "radio-display-header", -.035, .123, .054, .160, .012, .002, "lcd-bar");
    panelLabel(p, "radio-display-label", "RADIO", .011, -.034, .087, .057, "screenline");
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 5; col++) {
        const x = -.104 + col * .034, y = .008 - row * .034;
        instrument(p, `radio-key-${row}-${col}`, x, y, .053, .024, .025, .012, col < 3 ? "trim" : "keycap");
        if (col < 3) panelLabel(p, `radio-key-label-${row}-${col}`, ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"][row * 3 + col], .008, x, y - .004, .061, "ink");
      }
    }
    instrument(p, "radio-handset", .139, .047, .060, .053, .134, .056, "dark");
  }
}
const ledge = [[-1.38, -1.29], [1.38, -1.29], [1.38, -.82], [1.34, -.76], [1.25, -.74], [1.16, -.77], [.88, -.904], [.55, -.956], [.16, -.982], [-.27, -.98], [-.65, -.944], [-1.02, -.865], [-1.23, -.791], [-1.39, -.75]];
prism("windshield-equipment-ledge", ledge, .038, [0, 1.389, 0], "worktop", X(Math.PI / 2));
round("left-upright-device-case", [-1.243, 1.542, -.964], [.205, .307, .195], "panel", Y(.23));
round("left-upright-device-screen", [-1.221, 1.581, -.861], [.157, .155, .017], "screen", Y(.23));
for (let i = 0; i < 5; i++) {
  round(`upright-unit-speaker-slot-${i}`, [-1.219, 1.447 + i * .008, -.864], [.119, .003, .005], "dark", Y(.23));
}
round("left-aux-monitor-foot", [-.891, 1.408, -.999], [.232, .026, .110], "dark");
round("left-aux-monitor-case", [-.891, 1.525, -1.017], [.273, .218, .059], "dark", X(-.11));
round("left-aux-monitor-screen", [-.891, 1.528, -.981], [.237, .178, .012], "off", X(-.11));
round("right-radio-on-ledge", [1.105, 1.491, -.922], [.258, .189, .135], "dark", Y(-.12));
round("right-top-radio-screen", [1.153, 1.517, -.848], [.127, .082, .012], "screen", Y(-.12));
for (let row = 0; row < 4; row++) {
  for (let col = 0; col < 3; col++) {
    round(`ledge-radio-key-${row}-${col}`, [1.015 + col * .028, 1.523 - row * .028, -.857 + col * .0034], [.017, .014, .009], row === 0 && col === 0 ? "red" : "trim", Y(-.12));
  }
}
tube("ledge-radio-cable", [[1.211, 1.49, -.929], [1.293, 1.457, -.897], [1.254, 1.402, -.875], [1.151, 1.399, -.854]], .006, "dark");

// Equipment circled in the photo. Separate mount, case, hood and apertures.
const unitYaw = -.15;
const unitRotation = Y(unitYaw);
function unitPoint(x, y, z) {
  return [.674 + x * Math.cos(unitYaw) + z * Math.sin(unitYaw), 1.530 + y, -.985 - x * Math.sin(unitYaw) + z * Math.cos(unitYaw)];
}
round("marked-device-baseplate", [.674, 1.404, -.981], [.179, .025, .141], "metal", unitRotation);
for (const s of [-1, 1]) cyl(`marked-device-base-screw-${s < 0 ? "l" : "r"}`, unitPoint(s * .068, -.111, .032), [.011, .006, .011], "dark");
cyl("marked-device-swivel", [.674, 1.436, -.985], [.079, .044, .079], "dark");
cyl("marked-device-swivel-collar", [.674, 1.458, -.985], [.069, .019, .069], "metal");
round("marked-device-tilt-clamp", [.674, 1.482, -.987], [.111, .044, .055], "dark", unitRotation);
cyl("marked-device-tilt-knob", unitPoint(.063, -.046, -.003), [.030, .033, .030], "metal", Z(Math.PI / 2));
round("marked-device-case", unitPoint(0, .003, -.014), [.198, .080, .169], "console", unitRotation);
round("marked-device-top-lid", unitPoint(0, .041, -.019), [.184, .013, .152], "metal", unitRotation);
for (const side of [-1, 1]) {
  const suffix = side < 0 ? "left" : "right";
  round(`marked-device-${suffix}-guide`, unitPoint(side * .095, .010, -.019), [.014, .014, .155], "metal", unitRotation);
}
const opening = (x) => roundedRect(x - .032, -.019, x + .032, .021, .009);
prism("marked-device-recessed-hood", roundedRect(-.101, -.035, .101, .037, .017), .023, unitPoint(0, 0, .069), "dark", unitRotation, [opening(-.047), opening(.047)]);
for (const x of [-.047, .047]) {
  round(`marked-device-optics-${x < 0 ? "left" : "right"}`, unitPoint(x, .001, .073), [.059, .036, .006], "off", unitRotation);
}
cyl("marked-device-top-post", unitPoint(.023, .058, -.035), [.036, .028, .036], "dark");
tube("marked-device-cable", [unitPoint(.068, -.009, -.096), unitPoint(.104, -.061, -.117), unitPoint(.171, -.130, -.132), unitPoint(.255, -.132, -.103)], .005, "dark");
round("adjacent-sill-sensor", [.451, 1.460, -1.132], [.127, .107, .086], "panel");

round("traction-controller-base", [-.528, 1.062, -.710], [.354, .122, .270], "dark");
round("traction-controller-cover", [-.528, 1.128, -.720], [.322, .034, .220], "console", X(-.19));
round("traction-lever-slot", [-.639, 1.145, -.683], [.036, .008, .131], "dark", X(-.19));
round("traction-second-lever-slot", [-.422, 1.145, -.683], [.032, .008, .115], "dark", X(-.19));
tube("traction-lever", [[-.635, 1.128, -.622], [-.657, 1.258, -.680]], .013, "metal");
round("traction-red-grip", [-.657, 1.265, -.680], [.119, .032, .038], "red", Z(.06));
tube("traction-second-lever", [[-.423, 1.125, -.658], [-.445, 1.225, -.735]], .009, "metal");
round("traction-second-grip", [-.445, 1.229, -.735], [.066, .022, .025], "dark");
for (const [id, x, z, material] of [["confirm-green", -.679, -.445, "green"], ["confirm-amber", -.582, -.469, "amber"], ["red-mushroom", -.790, -.593, "red"]]) {
  cyl(`${id}-rim`, [x, 1.007, z], [.067, .017, .067], "dark");
  cyl(id, [x, 1.023, z], [.055, .024, .055], material);
}
globe("left-mushroom-protective-cap", [-.790, 1.042, -.593], [.105, .100, .105], "glass");
round("right-desk-brake-base", [1.035, 1.017, -.502], [.084, .030, .150], "dark", Y(-.15));
tube("right-desk-brake-stem", [[1.04, 1.028, -.497], [1.05, 1.132, -.548]], .010, "metal");
globe("right-desk-brake-grip", [1.05, 1.148, -.550], [.045, .068, .047], "dark");

// Driver aligns with the centre-left portion of the instrument bank. The
// second seat faces forward by the door. The footage hides the floor fixings.
export const seatLayout = {
  driver: { x: -.13, z: -.038, yaw: 0, backAngle: -.14 },
  assistant: { x: .956, z: .655, yaw: .09, backAngle: -.25 },
};
function seat(target, name, { x, z, yaw, backAngle }) {
  const pose = (dx, y, dz) => [x + dx * Math.cos(yaw) + dz * Math.sin(yaw), y, z - dx * Math.sin(yaw) + dz * Math.cos(yaw)];
  const rot = Y(yaw);
  const component = (id, shape, p, size, material, rotation) =>
    inspectionPart(target, `${name}-${id}`, shape, p, size, material, rotation);
  component("floor-base", "cylinder", pose(0, .052, 0), [.231, .104, .226], "metal");
  component("pedestal", "cylinder", pose(0, .261, 0), [.0805, .368, .0805], "dark");
  component("seat-pan", "rounded", pose(0, .472, 0), [.520, .113, .510], "dark", rot);
  component("cushion", "upholstery", pose(0, .542, -.008), [.504, .135, .490], "seat", rot);
  for (const [side, s] of [["left", -1], ["right", 1]]) {
    const path = [pose(s * .220, .464, .135), pose(s * .277, .595, .166), pose(s * .275, .765, .180)];
    inspectionTube(target, `${name}-arm-support-${side}`, path, .023, "dark");
    component(`armrest-${side}`, "upholstery", pose(s * .279, .780, .065), [.081, .073, .312], "seat", rot);
  }
  const [a, , , b] = X(backAngle), [, c, , d] = rot;
  const back = [a * d, b * c, -a * c, b * d];
  component("back-shell", "rounded", pose(0, .87, .235), [.512, .663, .154], "dark", back);
  component("back-pad", "upholstery", pose(0, .88, .173), [.486, .612, .154], "seat", back);
  component("headrest", "upholstery", pose(0, 1.192, .267), [.414, .216, .157], "seat", back);
}
for (const [name, placement] of Object.entries(seatLayout)) seat({ nodes, geometries }, name, placement);

// Perforated ceiling panels have an opaque backing, separate detectors and a dome.
box("roof-shell", [0, 2.208, .181], [2.91, .069, 2.64], "shell");
const perforations = [];
for (let row = 0; row < 10; row++) {
  for (let col = 0; col < 11; col++) perforations.push(circle(-.246 + col * .047 + (row % 2) * .010, -.218 + row * .047, .008, 6));
}
prism("roof-perforated-panel", rect(-.301, -.260, .301, .260), .009, [0, 2.153, -.651], "shell", X(Math.PI / 2), perforations);
for (const [id, x] of [["left", -.765], ["middle", 0], ["right", .742]]) {
  for (const [index, z] of [-.651, -.127, .397, .921].entries()) {
    if (id !== "middle" || index > 0) {
      part(`roof-perforated-panel-${id}-${index}`, "roof-perforated-panel-form", [x, 2.153, z], [1, 1, 1], "shell", X(Math.PI / 2));
    }
  }
  box(`roof-perforation-shadow-${id}`, [x, 2.160, .135], [.595, .009, 2.10], "perforation-shadow");
}
for (const [name, z] of [["front", -.466], ["rear", .209]]) {
  round(`roof-vent-frame-${name}`, [-.398, 2.153, z], [.137, .027, .603], "trim");
  box(`roof-vent-recess-${name}`, [-.398, 2.136, z], [.106, .013, .563], "dark");
  for (let i = 0; i < 15; i++) box(`roof-vent-louver-${name}-${i}`, [-.398, 2.127, z - .261 + i * .0373], [.102, .008, .006], "metal");
}
const ceilingDeviceOffset = -.20;
round("roof-detector-mounting-plate", [.871, 2.134, .128 + ceilingDeviceOffset], [.306, .023, .562], "panel");
for (const [i, [x, z]] of [[.750, -.111], [.992, -.111], [.750, .366], [.992, .366]].entries()) {
  cyl(`roof-detector-plate-screw-${i}`, [x, 2.121, z + ceilingDeviceOffset], [.013, .006, .013], "metal");
  box(`roof-detector-plate-slot-${i}`, [x, 2.117, z + ceilingDeviceOffset], [.008, .002, .002], "ink");
}
for (const [name, previousZ, band] of [["front", -.042, "green"], ["rear", .248, "red"]]) {
  const z = previousZ + ceilingDeviceOffset;
  const id = `roof-detector-${name}`;
  cyl(`${id}-base`, [.871, 2.104, z], [.154, .041, .154], "trim");
  cyl(`${id}-body`, [.871, 2.074, z], [.143, .039, .143], "shell");
  cyl(`${id}-intake`, [.871, 2.049, z], [.107, .021, .107], "dark");
  cyl(`${id}-cap`, [.871, 2.028, z], [.089, .024, .089], "shell");
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    round(`${id}-intake-rib-${i}`, [.871 + Math.sin(angle) * .043, 2.047, z + Math.cos(angle) * .043], [.010, .025, .025], "shell", Y(angle));
  }
  box(`${id}-marker`, [.870, 2.079, z + .071], [.035, .012, .004], band);
}
const domeZ = doorZ(.689);
round("roof-dome-baseplate", [.881, 2.141, domeZ], [.224, .018, .24], "panel");
cyl("roof-dome-mount", [.881, 2.126, domeZ], [.180, .036, .180], "panel");
globe("roof-dome-camera-housing", [.881, 2.101, domeZ], [.141, .092, .141], "shell");
globe("roof-dome-camera-lens", [.881, 2.052, domeZ + .002], [.043, .035, .045], "dark");
globe("roof-dome-inner-lens", [.881, 2.040, domeZ + .002], [.020, .018, .021], "off");

// Parallel tracks act as a perspective and horizon reference through the glass.
box("yard-ballast-ground", [0, -1.768, -73], [158, .09, 156], "ballast");
for (const [index, center] of [0, -4.6, 4.6, -9.2, 9.2].entries()) {
  box(`yard-track-bed-${index}`, [center, -1.709, -70], [2.73, .073, 137], "ballast");
  for (const [name, s] of [["left", -1], ["right", 1]]) {
    box(`yard-rail-${index}-${name}`, [center + s * .7175, -1.587, -70], [.070, .136, 137], "rail");
  }
  for (let i = 0; i < 72; i++) {
    box(`yard-sleeper-${index}-${i}`, [center, -1.661, -2.26 - i * .64], [2.43, .09, .23], "sleeper");
  }
}
for (const [row, z] of [-15, -32, -56, -87].entries()) {
  for (const [side, sign] of [["left", -1], ["right", 1]]) {
    const x = sign * 12.2;
    box(`yard-gantry-post-${row}-${side}`, [x, 1.59, z], [.152, 6.59, .152], "yard-metal");
    box(`yard-gantry-foot-${row}-${side}`, [x, -1.50, z], [.48, .40, .48], "ballast");
  }
  box(`yard-gantry-crossbeam-${row}`, [0, 4.78, z], [24.65, .127, .119], "yard-metal");
}
for (const [index, x] of [0, -4.6, 4.6, -9.2, 9.2].entries()) {
  box(`yard-wire-${index}`, [x, 3.68, -57], [.019, .019, 109], "yard-metal");
  for (const [row, z] of [-15, -32, -56, -87].entries()) {
    box(`yard-wire-support-${index}-${row}`, [x, 4.13, z], [.029, .97, .029], "yard-metal");
  }
}
for (const [index, [x, z, width, height]] of [[-15, -72, 6, 3.1], [-23, -63, 9, 3.5], [15, -54, 6.5, 4], [23, -77, 10, 3.4]].entries()) {
  box(`yard-distant-building-${index}`, [x, -1.72 + height / 2, z], [width, height, 4.6], "yard-wall");
}

const wideCamera = { eye: [-.97, 2.005, 1.36], target: [.34, 1.04, -.43], fov: 66, far: 160 };
export const views = [
  { id: "reference", label: "司机室正面", camera: { eye: [-.29, 1.77, 1.03], target: [.010, 1.451, -1.30], fov: 43, far: 160 } },
  { id: "wide", label: "后上方试生成机位", camera: wideCamera },
  { id: "left-console", label: "左操作台与台下柜", camera: { eye: [.25, 1.69, .58], target: [-.93, 1.04, -.84], fov: 48, far: 160 } },
  { id: "right-console", label: "右侧仪表与圈注设备", camera: { eye: [-.29, 1.73, .588], target: [.714, 1.365, -1.00], fov: 42 } },
  { id: "right-ceiling", label: "右侧门窗与顶棚设备", camera: { eye: [-.02, 1.55, .28], target: [1.35, 1.88, .13], fov: 53 } },
  { id: "plan", label: "俯视平面", camera: { eye: [0, 5, .06], target: [0, 0, .06], up: [0, 0, -1], projection: "orthographic", orthoScale: 3.25 }, cutaway: "top" },
  { id: "side-profile", label: "右侧门窗与座椅相对位置", camera: { eye: [-4, 1.09, .07], target: [0, 1.09, .07], projection: "orthographic", orthoScale: 2.52 }, cutaway: "left" },
  { id: "overview", label: "斜俯视结构", camera: { eye: [3.18, 3.58, 4.01], target: [0, .87, -.14], fov: 38 }, cutaway: "side" },
  { id: "rear-center", label: "中轴后机位 · 日间", camera: { eye: [0, 2.03, 1.33], target: [0, 1.10, -.49], fov: 67, far: 160 } },
  {
    id: "wide-night",
    label: "后上方宽景 · 夜间",
    camera: wideCamera,
    environment: {
      keyColor: [.58, .74, 1.08],
      keyIntensity: .19,
      ambientIntensity: .28,
      environmentIntensity: .17,
      fillIntensity: .15,
      areaLights: [{
        position: [-.17, 1.36, -.65],
        direction: [0, .08, 1],
        width: .97,
        height: .28,
        color: [.64, .80, 1],
        intensity: .95,
      }],
    },
  },
];

const materials = [
  { id: "shell", color: [.70, .707, .704], roughness: .82 },
  { id: "panel", color: [.55, .564, .568], roughness: .73 },
  { id: "floor", color: [.29, .34, .36], roughness: .91 },
  { id: "perforation-shadow", color: [.055, .058, .063], roughness: .98 },
  { id: "console", color: [.30, .324, .339], roughness: .75 },
  { id: "worktop", color: [.59, .615, .627], roughness: .54 },
  { id: "desk-edge", color: [.352, .344, .331], roughness: .59 },
  { id: "trim", color: [.58, .58, .559], roughness: .59 },
  { id: "dark", color: [.133, .148, .152], roughness: .76 },
  { id: "metal", color: [.35, .366, .371], roughness: .43, metallic: .18 },
  { id: "seat", color: [.439, .401, .361], roughness: .96 },
  { id: "off", color: [.079, .101, .105], roughness: .36 },
  { id: "screen", color: [.164, .219, .224], roughness: .35, emission: .11 },
  { id: "screenline", color: [.36, .47, .43], roughness: .80, emission: .16 },
  { id: "lcd-bar", color: [.24, .34, .41], roughness: .56, emission: .09 },
  { id: "keycap", color: [.305, .319, .324], roughness: .79 },
  { id: "ink", color: [.11, .111, .109], roughness: .76 },
  { id: "legend", color: [.74, .742, .724], roughness: .78 },
  { id: "dial", color: [.751, .720, .615], roughness: .60 },
  { id: "red", color: [.62, .165, .133], roughness: .57 },
  { id: "amber", color: [.573, .465, .231], roughness: .65 },
  { id: "green", color: [.23, .39, .304], roughness: .67 },
  { id: "glass", color: [.67, .762, .78], roughness: .25, opacity: .11, alphaMode: "blend", doubleSided: true },
  { id: "shade", color: [.60, .59, .53], roughness: .95, opacity: .73, alphaMode: "blend", doubleSided: true },
  { id: "shade-edge", color: [.52, .476, .388], roughness: .60 },
  { id: "ballast", color: [.48, .498, .50], roughness: .95 },
  { id: "rail", color: [.35, .365, .375], roughness: .50, metallic: .36 },
  { id: "sleeper", color: [.60, .615, .624], roughness: .95 },
  { id: "yard-metal", color: [.415, .447, .452], roughness: .78 },
  { id: "yard-wall", color: [.66, .67, .654], roughness: .97 },
];
export const recipe = {
  format: "crucible.scene",
  schemaVersion: 1,
  geometries,
  materials,
  nodes,
  camera: views[0].camera,
  environment: { setup: "overcast", ground: false, keyColor: [1.18, 1.13, 1.07], keyIntensity: 1.15, ambientIntensity: .96, environmentIntensity: .66, fogDensity: 0 },
  effects: { exposure: 1.16, contrast: 1.02, ambientOcclusion: .46, ambientOcclusionRadius: .21, bloom: { strength: 0 } },
  shadow: { target: [0, .8, 0], extent: 4, distance: 8, far: 30 },
};

// Keep the v3 recipe available to the published gesture references. The cab
// inspection variant adds only parts visible in the reference photographs.
const v4 = { geometries: [], nodes: [] };
function inspectionPanel(target, id, contour, depth, translation, material, rotation, holes = []) {
  const geometry = `${id}-form`;
  target.geometries.push({ id: geometry, type: "extrude", contour, holes, depth, bevel: 0 });
  target.nodes.push({ id, geometry, translation, scale: [1, 1, 1], material, rotation });
}
const headerRotation = X(rake);
inspectionPanel(v4, "front-header-trim", roundedRect(-1.152, .803, 1.152, .924, .023),
  .052, front(0, 0, .087), "shell", headerRotation);
inspectionPanel(v4, "front-header-lower-cover", roundedRect(-1.127, .799, 1.127, .848, .012),
  .025, front(0, 0, .125), "trim", headerRotation);
inspectionPanel(v4, "front-header-recess", roundedRect(.285, .815, .588, .834, .008),
  .003, front(0, 0, .151), "dark", headerRotation);
v4.geometries.push({
  id: "recessed-blind-roller-form", type: "tube",
  path: [front(-1.123, .785, .074), front(1.123, .785, .074)],
  radius: .022, segments: 12, radialSegments: 12, closed: false,
});

const doorLining = doorOutline(.188, .917, 1.145, 1.790, .052);
const linerOpening = doorOutline(.326, .940, 1.067, 1.720, .048);
const doorLiningHoles = [];
// Keep the simplified perforations within Crucible's 128-hole limit.
const liningPitch = .033;
for (let row = 0; row < 25; row++) {
  const y = .943 + liningPitch * row;
  const firstZ = doorZ(.224) + (row % 2) * liningPitch / 2;
  for (let z = firstZ; z <= doorZ(1.107); z += liningPitch) {
    if (y < 1.733 && z > doorZ(.310) && z < doorZ(1.082)) continue;
    doorLiningHoles.push(circle(z, y, .0034, 6));
  }
}
inspectionPanel(v4, "right-door-lining-backing", doorLining, .003, [1.384, 0, 0],
  "perforation-shadow", sideRotation, [linerOpening]);
inspectionPanel(v4, "right-door-perforated-lining", doorLining, .006, [1.383, 0, 0],
  "panel", sideRotation, [linerOpening, ...doorLiningHoles]);

const v4Replacements = new Map([
  ["blind-roller", { geometry: "recessed-blind-roller-form" }],
  ["fleet-number-plate", { translation: front(0, .875, .143), rotation: headerRotation }],
  ["fleet-number-stamp", { translation: front(0, .865, .153), rotation: headerRotation }],
]);
export const recipeV4 = {
  ...recipe,
  geometries: [...recipe.geometries.filter(({ id }) => id !== "blind-roller-form"), ...v4.geometries],
  nodes: [...recipe.nodes.map((node) => ({ ...node, ...v4Replacements.get(node.id) })), ...v4.nodes],
};

// The 00:09.25 and 00:11.40 frames show the right rail above the lining and
// fixed to the solid wall. Keep that relation at the estimated wall scale.
const rightRailY = 1.907;
export const recipeV5 = {
  ...recipeV4,
  geometries: recipeV4.geometries
    .filter(({ id }) => id !== "right-side-lining-perforated-form")
    .map((geometry) => geometry.id === "right-side-grab-rail-form" ? {
      ...geometry,
      path: [[1.382, rightRailY, -.755], [1.343, rightRailY, -.71],
        [1.343, rightRailY, -.234], [1.382, rightRailY, -.190]],
      radius: .0095,
    } : geometry),
  nodes: recipeV4.nodes.filter(({ id }) => !id.startsWith("right-side-lining-")),
};
for (const [index, z] of [-.649, -.329].entries()) {
  recipeV5.nodes.push({
    id: `right-side-grab-rail-mount-${index}`,
    geometry: "rounded", material: "trim",
    translation: [1.362, rightRailY + .008, z], scale: [.048, .070, .031],
  });
}

// Use the same staggered pattern on four coplanar sections around the window.
// The spacing is simplified to fit the renderer's geometry budget.
function addSideLining(target, name, [frontEdge, bottom, rearEdge, top], backingX, panelX, fit = ([z, y]) => [z, y], pitch = .050) {
  const [windowFront, windowBottom] = fit([-.885 + windowShift[name], 1.01]);
  const [windowRear, windowTop] = fit([-.535 + windowShift[name], 1.62]);
  const outline = rect(frontEdge, bottom, rearEdge, top);
  const window = rect(windowFront, windowBottom, windowRear, windowTop);
  inspectionPanel(target, `${name}-side-lining-backing`, outline, .003, [backingX, 0, 0],
    "perforation-shadow", sideRotation, [window]);

  const sections = [
    ["below", frontEdge, bottom, rearEdge, windowBottom],
    ["above", frontEdge, windowTop, rearEdge, top],
    ["ahead", frontEdge, windowBottom, windowFront, windowTop],
    ["behind", windowRear, windowBottom, rearEdge, windowTop],
  ];
  const radius = .0034;
  const edge = .006;
  for (const [section, z0, y0, z1, y1] of sections) {
    const holes = [];
    const firstRow = Math.ceil((y0 + edge - bottom) / pitch);
    for (let row = firstRow; bottom + row * pitch <= y1 - edge; row++) {
      const start = frontEdge + (row % 2) * pitch / 2;
      const firstColumn = Math.ceil((z0 + edge - start) / pitch);
      for (let column = firstColumn; start + column * pitch <= z1 - edge; column++) {
        holes.push(circle(start + column * pitch, bottom + row * pitch, radius, 6));
      }
    }
    inspectionPanel(target, `${name}-side-lining-${section}`, rect(z0, y0, z1, y1),
      .005, [panelX, 0, 0], "panel", sideRotation, holes);
  }
}
addSideLining(recipeV5, "left", [-1.055, .70, -.31, 1.965], -1.382, -1.377);
addSideLining(recipeV5, "right", [-.96, .78, -.235, 1.828], 1.386, 1.383);

// Photo 01 and video 00:01.15, fitted using the screen and gauge centres.
// The fitted lenses are comparison views, with depth still at the model scale.
export const photoViews = [
  { id: "photo-front", label: "实拍正面构图", width: 1280, height: 848, camera: {
    eye: [-.485, 1.725, .533], target: [-.375, 1.250, -1.407], up: [.0362, .9711, -.2358], fov: 51.302, far: 160,
  } },
  { id: "photo-left", label: "视频左侧构图", width: 540, height: 960, camera: {
    eye: [-.114, 1.530, 1.420], target: [-.944, 1.383, -.394], up: [-.0912, .9951, -.0389], fov: 39.812, far: 160,
  } },
];

// Trace the three visible worktop segments back onto the horizontal desk.
// Plan points are [x, z], from the left wall through the knee cutout to the right wall.
const leftDeskEdge = [[-1.38, -.470], [-.76, -.393], [-.565, -.375], [-.432, -.492]];
const rightDeskEdge = [[.225, -.492], [.38, -.405], [.70, -.301], [1.12, -.237], [1.38, -.262]];
const deskContour = [[-1.39, -1.28], [1.39, -1.28], ...rightDeskEdge.toReversed(), ...leftDeskEdge.toReversed()];
const instrumentMoves = [
  { pattern: /^(?:panel-left-display$|left-display-|left-lcd-)/, x: -.760, dx: .125, sx: .82 },
  { pattern: /^(?:panel-main-display$|main-display-|main-lcd-)/, x: -.277, dx: .046, sx: .87 },
];
const replacedCabinet = /^(?:left-lower-panel|right-lower-panel|left-cab-handset|left-lower-knob-)/;
const consoleFascia = /^panel-(?:left-service|left-display|main-display|speed-cluster|right-display|right-radio|right-return)$/;
const fitLeftWindow = ([z, y]) => [z + .18, 1.49 + .82 * (y - 1.32)];
const leftWindowForms = new Set(["left-window-surround-form", "left-window-rebate-form", "left-side-glass-form"]);
const gripDrop = { "traction-red-grip": .070, "traction-second-grip": .050 };
const leverDrop = { "traction-lever-form": .070, "traction-second-lever-form": .050 };
const fitTraction = ([x, y, z], drop = 0) => [x - .045, y - drop, z + .023];
export const recipeV6 = {
  ...recipeV5,
  geometries: recipeV5.geometries.filter(({ id }) => !id.startsWith("left-side-lining-") && id !== "left-side-grab-rail-form").map((geometry) => {
    if (geometry.id === "desk-with-knee-recess-form") return { ...geometry, contour: deskContour, depth: .026 };
    if (geometry.id === "desk-edge-form") return { ...geometry, contour: deskContour, depth: .012 };
    if (geometry.id === "left-under-desk-cabinet-form") {
      return { ...geometry, contour: [[1.26, .033], [.71, .033], [.470, .941], [1.26, .941]] };
    }
    if (geometry.id === "right-under-desk-cabinet-form") {
      return { ...geometry, contour: [[1.26, .033], [.59, .033], [.320, .941], [1.26, .941]] };
    }
    if (geometry.id === "left-side-wall-form") return { ...geometry, holes: geometry.holes.map((hole) => hole.map(fitLeftWindow)) };
    if (leftWindowForms.has(geometry.id)) {
      return { ...geometry, contour: geometry.contour.map(fitLeftWindow), holes: geometry.holes.map((hole) => hole.map(fitLeftWindow)) };
    }
    if (geometry.id in leverDrop) {
      return { ...geometry, path: geometry.path.map((point, index) => fitTraction(point, index * leverDrop[geometry.id])) };
    }
    return geometry;
  }),
  materials: [...materials,
    { id: "desk-fascia", color: [.178, .192, .20], roughness: .68 },
    { id: "cabinet-apron", color: [.335, .353, .36], roughness: .73 },
    { id: "worktop-edge", color: [.24, .205, .18], roughness: .64 },
  ],
  nodes: recipeV5.nodes.filter(({ id }) => !replacedCabinet.test(id) && !id.startsWith("left-side-lining-") && id !== "left-side-grab-rail").map((node) => {
    let current = consoleFascia.test(node.id) ? { ...node, material: "desk-fascia" } : node;
    const move = instrumentMoves.find(({ pattern }) => pattern.test(node.id));
    if (move) {
      const [x, y, z] = current.translation;
      const [sx, sy, sz] = current.scale;
      current = { ...current, translation: [move.x + move.dx + (x - move.x) * move.sx, y, z], scale: [sx * move.sx, sy, sz] };
    }
    if (node.id === "desk-edge") return { ...current, translation: [0, .974, 0], material: "worktop-edge" };
    if (node.id === "kneewell-back") return { ...current, material: "desk-fascia" };
    if (node.id.startsWith("traction-") && !(node.geometry in leverDrop)) {
      return { ...current, translation: fitTraction(current.translation, gripDrop[node.id]) };
    }
    const [x, y, z] = current.translation;
    if (node.id.startsWith("left-window-fastener-")) {
      const [newZ, newY] = fitLeftWindow([z, y]);
      return { ...current, translation: [x, newY, newZ] };
    }
    if (node.id === "left-lower-service-door" || node.id === "left-lower-handle") {
      return { ...current, translation: [x, y, z - .197] };
    }
    if (node.id === "right-lower-service-door" || node.id === "right-lower-handle") {
      return { ...current, translation: [x, y, z - .070] };
    }
    const lamp = /^lamp-left-(\d)/.exec(node.id);
    if (lamp) {
      const rise = (7 - Number(lamp[1])) * .066 * .23;
      return { ...current, translation: [x + rise * .167, y + rise * Math.cos(rake), z + rise * Math.sin(rake)] };
    }
    return current;
  }),
};
addSideLining(recipeV6, "left", [-1.055, .81, -.13, 1.965], -1.382, -1.377, fitLeftWindow, .061);
recipeV6.nodes.push({
  id: "left-service-extension", geometry: "box", material: "desk-fascia",
  translation: [-.899, 1.176, -.863], scale: [.193, .401, .078], rotation: X(panelDip),
});

// Use a continuous sloping apron with separate inlaid covers and handset cutout.
// The outer legs stay in contact with the worktop at their top edge.
function cabinetFace(id, from, to, height) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const width = Math.hypot(dx, dz);
  const yaw = -Math.atan2(dz, dx);
  const [u, , , v] = X(apronAngle);
  const [, t, , w] = Y(yaw);
  const rotation = [w * u, t * v, -t * u, w * v];
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sa = Math.sin(apronAngle), ca = Math.cos(apronAngle);
  const origin = [.5 * (from[0] + to[0]), .965, .5 * (from[1] + to[1])];
  inspectionPanel(recipeV6, id, rect(-width / 2, -height, width / 2, 0),
    .032, [origin[0] - .032 * sy * ca, origin[1] + .032 * sa, origin[2] - .032 * cy * ca], "cabinet-apron", rotation);
  return (id, x, y, depth, width, height, thickness, material, geometry = "rounded") => {
    const z = y * sa + depth * ca;
    recipeV6.nodes.push({ id, geometry, material, rotation, scale: [width, height, thickness],
      translation: [origin[0] + x * cy + z * sy, origin[1] + y * ca - depth * sa, origin[2] - x * sy + z * cy] });
  };
}
const leftCabinet = cabinetFace("left-slanted-cabinet-apron", leftDeskEdge[0], leftDeskEdge[1], .47);
leftCabinet("left-apron-access-cover", -.109, -.230, .007, .359, .377, .011, "trim");
leftCabinet("left-apron-access-lock", .017, -.222, .018, .027, .036, .017, "dark");
leftCabinet("left-apron-handset-inset", .201, -.234, .009, .180, .404, .015, "desk-fascia");
leftCabinet("left-cab-handset", .241, -.248, .029, .062, .329, .030, "trim");
for (const [color, x] of [["red", .153], ["green", .181]]) {
  leftCabinet(`left-handset-${color}-lamp`, x, -.163, .021, .019, .019, .011, color);
}
for (const [i, y] of [-.201, -.223, -.245].entries()) {
  leftCabinet(`left-handset-speaker-slot-${i}`, .168, y, .017, .047, .004, .002, "dark", "box");
}
const leftSelectors = cabinetFace("left-apron-middle", leftDeskEdge[1], leftDeskEdge[2], .43);
for (const [i, y] of [-.098, -.191, -.289].entries()) {
  leftSelectors(`left-apron-selector-${i}`, -.010, y, .018, .045, .045, .029, i ? "dark" : "trim");
}
cabinetFace("left-apron-knee-return", leftDeskEdge[2], leftDeskEdge[3], .34);
for (let i = 0; i + 1 < rightDeskEdge.length; i++) {
  cabinetFace(`right-cabinet-apron-${i}`, rightDeskEdge[i], rightDeskEdge[i + 1], .44);
}

// The two fixed comparison views constrain the left desk edge and the knee opening.
// Coordinates remain at the estimated cab scale.
const worktopRise = .052;
const leftOuterEdge = [-1.38, -.441];
const leftDeskShoulder = [-.565, -.283];
const leftKneeEdge = [-.432, -.444];
const rightKneeEdge = [.190, -.406];
const rightEdgeV7 = [rightKneeEdge, [.38, -.350], ...rightDeskEdge.slice(2)];
const deskV7 = [[-1.39, -1.28], [1.39, -1.28], ...rightEdgeV7.toReversed(), leftKneeEdge, leftDeskShoulder, leftOuterEdge];
const refineLeftWindow = ([z, y]) => [z + .18, 1.49 + .89 * (y - 1.49)];
const supersededLeftCabinet = /^left-(?:under-desk-cabinet|slanted-cabinet-apron|apron-|cab-handset|handset-|lower-service-door|lower-handle)/;
const v7Removed = (id) => supersededLeftCabinet.test(id) || id.startsWith("left-side-lining-") || id.startsWith("right-cabinet-apron-");
const deskFixtures = [
  [/^traction-/, [-.573, -.687]],
  [/^confirm-green/, [-.679, -.445]],
  [/^confirm-amber/, [-.582, -.469]],
  [/^(?:red-mushroom|left-mushroom-protective-cap)/, [-.790, -.593]],
  [/^right-desk-brake-/, [1.035, -.502]],
];
const [frontEyeX, frontEyeY, frontEyeZ] = photoViews[0].camera.eye;
const anchorFraction = worktopRise / (1 - frontEyeY);
function supportedFixturePosition([x, y, z], [anchorX, anchorZ]) {
  return [x + anchorFraction * (anchorX - frontEyeX), y + worktopRise, z + anchorFraction * (anchorZ - frontEyeZ)];
}

export const recipeV7 = {
  ...recipeV6,
  materials: [...recipeV6.materials,
    { id: "satin-worktop", color: [.426, .444, .468], roughness: .62 },
    { id: "apron-access-door", color: [.430, .436, .445], roughness: .68 },
    { id: "left-window-frame", color: [.241, .251, .254], roughness: .66 },
  ],
  geometries: recipeV6.geometries.filter(({ id }) => !v7Removed(id.replace(/-form$/, ""))).map((geometry) => {
    const { id } = geometry;
    if (id === "desk-with-knee-recess-form" || id === "desk-edge-form") return { ...geometry, contour: deskV7 };
    if (id === "left-side-wall-form") return { ...geometry, holes: geometry.holes.map((hole) => hole.map(refineLeftWindow)) };
    if (leftWindowForms.has(id)) {
      return { ...geometry, contour: geometry.contour.map(refineLeftWindow), holes: geometry.holes.map((hole) => hole.map(refineLeftWindow)) };
    }
    if (geometry.type === "tube") {
      const fixture = deskFixtures.find(([pattern]) => pattern.test(id));
      if (fixture) return { ...geometry, path: geometry.path.map((point) => supportedFixturePosition(point, fixture[1])) };
    }
    return geometry;
  }),
  nodes: recipeV6.nodes.filter(({ id }) => !v7Removed(id)).map((node) => {
    const { id, translation: [x, y, z] } = node;
    if (id === "desk-with-knee-recess") return { ...node, material: "satin-worktop", translation: [x, y + worktopRise, z] };
    if (id === "windshield-equipment-ledge") return { ...node, material: "satin-worktop" };
    if (id === "desk-edge") return { ...node, translation: [x, y + worktopRise, z] };
    if (id === "left-window-surround") return { ...node, material: "left-window-frame" };
    if (id.startsWith("left-window-fastener-")) {
      const [newZ, newY] = refineLeftWindow([z, y]);
      return { ...node, translation: [x, newY, newZ] };
    }
    const fixture = deskFixtures.find(([pattern]) => pattern.test(id));
    if (fixture && !node.geometry.endsWith("-lever-form") && id !== "right-desk-brake-stem") {
      return { ...node, translation: supportedFixturePosition(node.translation, fixture[1]) };
    }
    return node;
  }),
};
addSideLining(recipeV7, "left", [-1.055, .81, .058, 1.965], -1.382, -1.377,
  (point) => refineLeftWindow(fitLeftWindow(point)), .068);

// The upper apron slopes out towards the driver's knees. The access door
// and handset panel fit in cutouts in that plane, above a separate lower cabinet.
function apronPlane(from, to, height, pitch, target = recipeV7) {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const width = Math.hypot(dx, dz);
  const yaw = -Math.atan2(dz, dx);
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  const [rx, , , rw] = X(pitch);
  const [, ry, , yw] = Y(yaw);
  const rotation = [yw * rx, ry * rw, -ry * rx, yw * rw];
  const point = (u, v, depth = 0) => {
    const z = v * sp + depth * cp;
    return [from[0] + u * cy + z * sy, height + v * cp - depth * sp, from[1] - u * sy + z * cy];
  };
  const local = ([x, y, z]) => {
    const dx = x - from[0], dy = y - height, dz = z - from[1];
    const normal = dx * sy + dz * cy;
    return [dx * cy - dz * sy, dy * cp + normal * sp, -dy * sp + normal * cp];
  };
  return {
    width, point, local, rotation,
    plate(id, outline, material, depth = 0, thickness = .018, holes = []) {
      inspectionPanel(target, id, outline, thickness, point(0, 0, depth - thickness), material, rotation, holes);
    },
  };
}

const apronTop = .965 + worktopRise;
const apronHeight = .254;
const leftApron = apronPlane(leftOuterEdge, leftDeskShoulder, apronTop, -.405);
const accessHole = roundedRect(.064, -.241, .459, -.018, .010);
const handsetHole = roundedRect(.481, -.244, .689, -.011, .008);
leftApron.plate("left-slanted-cabinet-apron", [[0, 0], [leftApron.width, 0], [.715, -apronHeight], [.024, -apronHeight]],
  "cabinet-apron", 0, .018, [accessHole, handsetHole]);
leftApron.plate("left-apron-recess-backing", rect(.059, -.248, .693, -.006), "dark", -.015, .006);
leftApron.plate("left-apron-access-cover", roundedRect(.067, -.238, .456, -.021, .008), "apron-access-door", -.001, .008);
leftApron.plate("left-apron-access-lock", circle(.410, -.123, .010, 12), "dark", .003, .004);
leftApron.plate("left-apron-handset-inset", roundedRect(.484, -.241, .686, -.014, .006), "desk-fascia", -.004, .006);
leftApron.plate("left-cab-handset", roundedRect(.619, -.236, .669, -.027, .005), "trim", .023, .029);
for (const [color, u] of [["red", .529], ["green", .553]]) {
  leftApron.plate(`left-handset-${color}-lamp`, circle(u, -.090, .008, 12), color, .004, .007);
}
for (const [i, y] of [-.129, -.141, -.153].entries()) {
  leftApron.plate(`left-handset-speaker-slot-${i}`, rect(.522, y, .554, y + .003), "dark", -.003, .002);
}
for (const [i, [u, v]] of [[.760, -.053], [.749, -.121], [.722, -.193]].entries()) {
  leftApron.plate(`left-apron-selector-${i}`, circle(u, v, .017, 16), "dark", .007, .011);
  leftApron.plate(`left-apron-selector-cap-${i}`, circle(u, v, .011, 12), i === 0 ? "trim" : "metal", .015, .010);
}

const lowerLeft = leftApron.point(.024, -apronHeight - .005, -.006);
const lowerRight = leftApron.point(.715, -apronHeight - .005, -.006);
const lowerCabinet = apronPlane([lowerLeft[0], lowerLeft[2]], [lowerRight[0], lowerRight[2]], lowerLeft[1], .075);
lowerCabinet.plate("left-under-desk-cabinet", rect(0, -.75, lowerCabinet.width, 0), "cabinet-apron", 0, .52);
lowerCabinet.plate("left-lower-service-door", roundedRect(.063, -.475, lowerCabinet.width - .065, -.036, .011), "apron-access-door", .003, .010);
lowerCabinet.plate("left-lower-handle", circle(lowerCabinet.width - .112, -.113, .010, 12), "dark", .009, .010);

// Join the tapered apron to the knee opening with two continuous faces.
function apronTriangle(id, start, end, corner, target = recipeV7, material = "cabinet-apron") {
  const yaw = -Math.atan2(end[2] - start[2], end[0] - start[0]);
  const dx = corner[0] - start[0], dy = corner[1] - start[1], dz = corner[2] - start[2];
  const u = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const localZ = dx * Math.sin(yaw) + dz * Math.cos(yaw);
  const pitch = Math.atan(localZ / dy);
  const plane = apronPlane([start[0], start[2]], [end[0], end[2]], start[1], pitch, target);
  plane.plate(id, [[0, 0], [plane.width, 0], [u, dy / Math.cos(pitch)]], material);
}
const edgeTop = leftApron.point(leftApron.width, 0);
const edgeBottom = leftApron.point(.715, -apronHeight);
const kneeTop = [leftKneeEdge[0], apronTop, leftKneeEdge[1]];
const kneeBottom = [-.452, edgeBottom[1], -.476];
apronTriangle("left-apron-knee-return-top", edgeTop, kneeTop, edgeBottom);
apronTriangle("left-apron-knee-return-bottom", edgeBottom, kneeBottom, kneeTop);
for (let i = 0; i + 1 < rightEdgeV7.length; i++) {
  const plane = apronPlane(rightEdgeV7[i], rightEdgeV7[i + 1], apronTop, apronAngle);
  plane.plate(`right-cabinet-apron-${i}`, rect(0, -.44, plane.width, 0), "cabinet-apron", 0, .032);
}

// The outboard console turns toward the driver and reaches the side wall.
// The ledge and both faces use the same three plan points along that break.
const fasciaStart = [-1.388, -.562];
const fasciaCorner = [-1.173, -.704];
const fasciaEnd = [-.820, -.921];
const sillRise = .042;
const sillStartHeight = 1.347;
const sillEndHeight = sillStartHeight + sillRise;
const sillSlope = Math.atan2(sillRise, fasciaEnd[0] - fasciaStart[0]);
const sillHeight = (x) => sillStartHeight + (x - fasciaStart[0]) * Math.tan(sillSlope);
const hiddenLeftFascia = /^(?:panel-left-service$|left-service-|left-speaker-slot-|left-panel-vent-slot-|left-upright-device-|upright-unit-speaker-slot-|left-side-lining-)/;
const fitWindowV8 = ([z, y]) => [z + .032, y + .012];
const accessHoleV8 = roundedRect(.029, -.241, .459, -.012, .010);
const lowerDoorV8 = roundedRect(.153, -.475, lowerCabinet.width - .065, -.036, .011);

export const recipeV8 = {
  ...recipeV7,
  geometries: recipeV7.geometries.filter(({ id }) => !id.startsWith("left-side-lining-")).map((geometry) => {
    switch (geometry.id) {
      case "windshield-equipment-ledge-form":
        return { ...geometry, contour: [
          [fasciaEnd[0], -1.29], ...geometry.contour.filter(([x]) => x > fasciaEnd[0]), fasciaEnd,
        ], depth: .026 };
      case "left-slanted-cabinet-apron-form":
        return { ...geometry, holes: [accessHoleV8, handsetHole] };
      case "left-apron-recess-backing-form":
        return { ...geometry, contour: rect(.024, -.248, .693, -.006) };
      case "left-apron-access-cover-form":
        return { ...geometry, contour: roundedRect(.032, -.238, .456, -.015, .008) };
      case "left-lower-service-door-form":
        return { ...geometry, contour: lowerDoorV8 };
      case "left-apron-selector-cap-0-form":
        return { ...geometry, contour: circle(.760, -.053, .008, 12) };
      case "left-side-wall-form":
        return { ...geometry, holes: geometry.holes.map((hole) => hole.map(fitWindowV8)) };
      case "left-window-surround-form":
      case "left-window-rebate-form":
      case "left-side-glass-form":
        return { ...geometry, contour: geometry.contour.map(fitWindowV8), holes: geometry.holes.map((hole) => hole.map(fitWindowV8)) };
      default:
        return geometry;
    }
  }),
  materials: [...recipeV7.materials,
    { id: "sill-metal", color: [.22, .235, .245], roughness: .48, metallic: .24 },
    { id: "vented-fascia", color: [.33, .35, .36], roughness: .72 },
    { id: "service-cover", color: [.153, .166, .175], roughness: .72 },
    { id: "terminal-chassis", color: [.33, .36, .37], roughness: .65 },
  ],
  nodes: recipeV7.nodes.filter(({ id }) => !hiddenLeftFascia.test(id)).map((node) => {
    if (node.id === "windshield-equipment-ledge") return { ...node, material: "sill-metal" };
    if (node.id.startsWith("left-aux-monitor-")) {
      const [x, y, z] = node.translation;
      return { ...node, translation: [x - .052, y - .003, z - .021] };
    }
    if (node.id.startsWith("left-window-fastener-")) {
      const [x, y, z] = node.translation;
      const [newZ, newY] = fitWindowV8([z, y]);
      return { ...node, translation: [x, newY, newZ] };
    }
    if (node.id === "traction-controller-cover") return { ...node, material: "service-cover" };
    if (node.id === "traction-red-grip") return { ...node, scale: [.119, .022, .032] };
    return node;
  }),
};

addSideLining(recipeV8, "left", [-1.055, .81, .058, 1.965], -1.382, -1.377,
  (point) => fitWindowV8(refineLeftWindow(fitLeftWindow(point))), .068);

const fasciaBase = 1.339;
const fasciaRake = .38;
const fasciaBottom = 1 + worktopRise - .005;
const cornerShift = .047;
const planSlope = (from, to) => (to[1] - from[1]) / (to[0] - from[0]);
const instrumentRake = fasciaRake + (planSlope(fasciaStart, fasciaCorner) - planSlope(fasciaCorner, fasciaEnd))
  * cornerShift / (fasciaBase - fasciaBottom);
function consoleFace(from, to, rake, lowerShift) {
  const yaw = -Math.atan2(to[1] - from[1], to[0] - from[0]);
  const pitch = -Math.atan(rake * Math.cos(yaw));
  const surface = apronPlane(from, to, fasciaBase, pitch, recipeV8);
  const at = (x, y) => {
    const v = (y - fasciaBase) / Math.cos(pitch);
    return [(x - from[0] - v * Math.sin(pitch) * Math.sin(yaw)) / Math.cos(yaw), v];
  };
  const top = (x) => at(x, sillHeight(x) - .012);
  const outline = [at(from[0] + lowerShift[0], fasciaBottom), at(to[0] + lowerShift[1], fasciaBottom), top(to[0]), top(from[0])];
  return { ...surface, outline };
}

const leftVent = consoleFace(fasciaStart, fasciaCorner, fasciaRake, [0, cornerShift]);
const leftInstruments = consoleFace(fasciaCorner, fasciaEnd, instrumentRake, [cornerShift, 0]);
const slots = [];
for (const bottom of [-.255, -.176, -.096]) {
  for (let i = 0; i < 5; i++) {
    const x = -.012 + i * .012 + .12 * (bottom + .255);
    slots.push(roundedRect(x, bottom, x + .006, bottom + .067, .0028));
  }
}
leftVent.plate("left-return-vent-fascia", leftVent.outline, "vented-fascia", 0, .008, slots);
leftVent.plate("left-return-vent-backing", leftVent.outline, "off", -.012, .015);
leftInstruments.plate("left-instrument-fascia", leftInstruments.outline, "vented-fascia", 0, .040);

const moduleOutline = roundedRect(.079, -.262, .230, -.067, .006);
const readerOpening = roundedRect(.103, -.225, .194, -.170, .005);
const speakerHoles = [];
for (let row = 0; row < 5; row++) {
  for (let col = 0; col < 13; col++) {
    speakerHoles.push(circle(.110 + col * .006 + (row % 2) * .0025, -.145 + row * .006, .0015, 6));
  }
}
leftVent.plate("left-service-maintenance-panel", moduleOutline, "desk-fascia", .010, .008, [...speakerHoles, readerOpening]);
leftVent.plate("left-service-reader-inset", roundedRect(.110, -.218, .186, -.177, .004), "off", .004, .004);
leftVent.plate("left-service-reader-flap", roundedRect(.117, -.216, .179, -.183, .003), "dark", .008, .004);
for (const [i, [u, v]] of [[.087, -.076], [.222, -.076], [.087, -.251], [.222, -.251]].entries()) {
  leftVent.plate(`left-service-maintenance-fastener-${i}`, circle(u, v, .003), "metal", .012, .003);
}

// The blank service plate occupies the space between the dial strip and LCD.
const gaugeStrip = [[.044, -.309], [.178, -.311], [.124, .011], [.001, -.001]];
leftInstruments.plate("left-pressure-gauge-strip", gaugeStrip, "desk-fascia", .006, .009);
const blankCover = [[.175, -.243], [.420, -.222], [.408, .028], [.137, .013]];
leftInstruments.plate("left-service-blank-cover", blankCover, "service-cover", .007, .011);
for (const [i, [u, v]] of [[.181, -.231], [.414, -.211], [.401, .012], [.147, .001]].entries()) {
  leftInstruments.plate(`left-service-cover-fastener-${i}`, circle(u, v, .0038), "metal", .010, .003);
}
leftInstruments.plate("left-service-test-lamp-rim", circle(.364, -.255, .016, 20), "dark", .011, .009);
leftInstruments.plate("left-service-test-lamp", circle(.364, -.255, .011, 16), "trim", .016, .006);
for (const [i, [u, v, angle]] of [[.067, -.095, .34], [.105, -.237, -.23]].entries()) {
  const id = `left-service-dial-${i}`;
  leftInstruments.plate(`${id}-rim`, circle(u, v, .066, 28), "dark", .022, .018);
  leftInstruments.plate(`${id}-face`, circle(u, v, .055, 28), "dial", .025, .004);
  for (let j = 0; j <= 12; j++) {
    const a = (-.7 + j * .1167) * Math.PI;
    const tick = rect(-.0014, .043, .0014, .050).map(([x, y]) => [
      u + x * Math.cos(a) + y * Math.sin(a), v - x * Math.sin(a) + y * Math.cos(a),
    ]);
    leftInstruments.plate(`${id}-tick-${j}`, tick, "ink", .027, .001);
  }
  const needle = [[-.002, -.013], [.002, -.013], [.001, .043], [-.001, .043]].map(([x, y]) => [
    u + x * Math.cos(angle) + y * Math.sin(angle), v - x * Math.sin(angle) + y * Math.cos(angle),
  ]);
  leftInstruments.plate(`${id}-needle`, needle, "dark", .029, .002);
  leftInstruments.plate(`${id}-hub`, circle(u, v, .007, 12), "metal", .032, .004);
}

const sillSpan = (fasciaEnd[0] - fasciaStart[0]) / Math.cos(sillSlope);
const leftLedge = [
  [0, -1.29], [sillSpan, -1.29],
  [sillSpan, fasciaEnd[1]],
  ...[fasciaCorner, fasciaStart].map(([x, z]) => {
    const frontZ = z - (sillHeight(x) - fasciaBase) * fasciaRake;
    return [(x - fasciaStart[0]) / Math.cos(sillSlope), frontZ + .009];
  }),
];
const [sillCos, sillSin] = [Math.cos(sillSlope / 2), Math.sin(sillSlope / 2)];
const halfRoot = Math.SQRT1_2;
inspectionPanel(recipeV8, "left-sill-equipment-ledge", leftLedge, .025,
  [fasciaStart[0], sillStartHeight, 0], "sill-metal",
  [halfRoot * sillCos, halfRoot * sillSin, halfRoot * sillSin, halfRoot * sillCos]);

// Fixed equipment visible on the return ledge.
const terminal = apronPlane([-1.274, -.801], [-1.063, -.863], 1.360, -.035, recipeV8);
terminal.plate("left-upright-device-base", roundedRect(-.038, -.001, .207, .015, .005), "metal", .009, .183);
terminal.plate("left-upright-device-case", [[-.027, .015], [.197, .015], [.168, .306], [-.029, .306]],
  "terminal-chassis", .003, .145);
terminal.plate("left-upright-device-side-stiffener", [[-.024, .022], [.002, .022], [.013, .290], [-.016, .290]],
  "metal", .011, .010);
terminal.plate("left-upright-device-bezel", roundedRect(.040, .120, .162, .280, .005), "dark", .008, .006);
terminal.plate("left-upright-device-screen", roundedRect(.046, .128, .156, .272, .003), "screen", .010, .003);
for (let i = 0; i < 5; i++) {
  terminal.plate(`upright-unit-speaker-slot-${i}`, rect(.051, .054 + i * .008, .155, .057 + i * .008), "dark", .005, .002);
  terminal.plate(`upright-unit-button-${i}`, roundedRect(.050 + i * .023, .102, .061 + i * .023, .112, .002),
    "keycap", .008, .004);
}
const sideMonitor = apronPlane([-1.379, -.652], [-1.252, -.694], 1.347, -.135, recipeV8);
sideMonitor.plate("left-sill-secondary-monitor-foot", roundedRect(0, 0, .143, .014, .004), "metal", .009, .086);
sideMonitor.plate("left-sill-secondary-monitor-case", roundedRect(.007, .012, .135, .209, .008), "dark", .006, .043);
sideMonitor.plate("left-sill-secondary-monitor-screen", roundedRect(.020, .031, .124, .195, .004), "off", .009, .004);

// The switch bank sits on the worktop. The traction controller has its own
// mounting plate and two gated levers, with the lid sloping down to the driver.
const dotRow = { mul: [{ uv: "v" }, 8] };
const dotColumn = { add: [{ mul: [{ uv: "u" }, 8] }, { mul: [{ floor: dotRow }, .5] }] };
const dotX = { sub: [{ fract: dotColumn }, .5] };
const dotY = { sub: [{ fract: dotRow }, .5] };
const dotDistance = { add: [{ mul: [dotX, dotX] }, { mul: [dotY, dotY] }] };
const linerBacking = "left-side-lining-backing";
const isLinerFace = (id) => id.startsWith("left-side-lining-") && id !== linerBacking && id !== `${linerBacking}-form`;
const leftTellTales = [
  [-1.213, .369], [-1.213, .409], [-1.209, .447], [-1.210, .481],
  [-1.215, .522], [-1.216, .562], [-1.217, .616], [-1.221, .662],
];
export const recipeV9 = {
  ...recipeV8,
  geometries: recipeV8.geometries.filter(({ id }) => !/^traction-(?:second-)?lever-form$/.test(id))
    .map((geometry) => {
      if (isLinerFace(geometry.id)) return { ...geometry, holes: [] };
      if (geometry.id === "tell-tale-housing-left-form") {
        return { ...geometry, contour: [[-1.263, .324], [-1.184, .324], [-1.187, .695], [-1.267, .695]] };
      }
      return geometry;
    }),
  materials: [...recipeV8.materials,
    { id: "punched-side-lining", color: [1, 1, 1], roughness: .78, pattern: {
      type: "graph", axis: "y", size: .104, resolution: 256,
      graph: { color: { ramp: { value: dotDistance, stops: [
        [.045, [.039, .044, .049]], [.075, [.41, .424, .427]],
      ] } } },
    } },
    { id: "left-pillar-shroud", color: [.48, .483, .466], roughness: .81 },
  ],
  nodes: recipeV8.nodes.filter(({ id }) => !id.startsWith("traction-"))
    .map((node) => {
      if (isLinerFace(node.id)) return { ...node, material: "punched-side-lining" };
      const lamp = /^lamp-left-(\d)(-bezel)?$/.exec(node.id);
      if (lamp) {
        const index = Number(lamp[1]);
        const [x, v] = leftTellTales[index];
        const bezel = Boolean(lamp[2]);
        const radius = bezel ? .023 : .0155;
        const tone = ["off", "red", "off", "off", "amber", "amber", "amber", "green"][index];
        return { ...node, translation: front(x, v, bezel ? .074 : .086),
          scale: [radius, node.scale[1], radius], material: bezel ? "dark" : tone };
      }
      return node;
    }),
};

function inspectionPart(target, id, geometry, translation, scale, material, rotation) {
  target.nodes.push({ id, geometry, translation, scale, material, ...(rotation && { rotation }) });
}

function inspectionTube(target, id, path, radius, material) {
  const geometry = `${id}-form`;
  target.geometries.push({ id: geometry, type: "tube", path, radius, segments: Math.max(12, path.length), radialSegments: 8, closed: false });
  inspectionPart(target, id, geometry, [0, 0, 0], [1, 1, 1], material);
}

const worktopHeight = 1 + worktopRise;
const benchRotation = X(Math.PI / 2);
const controllerX = -.567;
const controllerOrigin = [controllerX, worktopHeight + .009, 0];
inspectionPanel(recipeV9, "traction-mounting-plate", roundedRect(-.189, -.757, .183, -.451, .017),
  .009, controllerOrigin, "dark", benchRotation);
inspectionPanel(recipeV9, "traction-controller-base",
  [[-.738, .009], [-.475, .009], [-.479, .061], [-.698, .087], [-.726, .078]],
  .319, [controllerX + .154, worktopHeight, 0], "service-cover", sideRotation);
const lidSlope = Math.atan2(.026, .219);
const lidOrigin = [controllerX, worktopHeight + .091, -.697];
const leverGates = [-.115, .103].map((u) => roundedRect(u - .018, .015, u + .018, .184, .014));
inspectionPanel(recipeV9, "traction-controller-cover",
  roundedRect(-.157, -.009, .162, .225, .012), .006,
  lidOrigin, "desk-fascia", X(Math.PI / 2 + lidSlope), leverGates);
for (const [i, [x, z]] of [[-.728, -.722], [-.406, -.722], [-.728, -.478], [-.406, -.478]].entries()) {
  inspectionPart(recipeV9, `traction-mounting-fastener-${i}`, "cylinder", [x, worktopHeight + .009, z],
    [.006, .002, .006], "metal");
}
inspectionTube(recipeV9, "traction-lever", [[-.682, 1.119, -.537], [-.678, 1.225, -.548]], .008, "metal");
inspectionTube(recipeV9, "traction-second-lever", [[-.464, 1.126, -.613], [-.488, 1.211, -.637]], .006, "metal");
inspectionPart(recipeV9, "traction-red-grip", "rounded", [-.678, 1.232, -.548], [.112, .018, .028], "red", Z(.08));
inspectionPart(recipeV9, "traction-second-grip", "rounded", [-.488, 1.215, -.637], [.055, .017, .027], "dark", Z(.12));

inspectionPanel(recipeV9, "main-worktop-switch-bank",
  [[-.371, -.855], [.182, -.855], [.238, -.696], [-.366, -.741]],
  .008, [0, worktopHeight + .008, 0], "service-cover", benchRotation);
for (const [i, [x, z]] of [[-.318, -.794], [-.154, -.789], [-.072, -.786], [.017, -.777], [.106, -.771], [.178, -.761]].entries()) {
  inspectionPart(recipeV9, `worktop-switch-foot-${i}`, "rounded", [x, worktopHeight + .013, z],
    [.041, .011, .036], "dark");
  inspectionPart(recipeV9, `worktop-switch-stem-${i}`, "rounded", [x, worktopHeight + .028, z - .004],
    [.012, .031, .015], i === 1 || i === 3 ? "metal" : "dark", X(-.24));
  inspectionPart(recipeV9, `worktop-switch-mark-${i}`, "box", [x, worktopHeight + .009, z + .031],
    [.027, .001, .006], "keycap");
}
for (const [i, x] of [-.254, -.219].entries()) {
  inspectionTube(recipeV9, `main-worktop-guard-side-${i}`,
    [[x, worktopHeight + .007, -.762], [x, worktopHeight + .081, -.800], [x, worktopHeight + .083, -.852]],
    .0045, "metal");
}
inspectionTube(recipeV9, "main-worktop-guard-bridge",
  [[-.254, worktopHeight + .083, -.852], [-.219, worktopHeight + .083, -.852]], .0045, "metal");

const apronDetails = apronPlane(leftOuterEdge, leftDeskShoulder, apronTop, -.405, recipeV9);
for (const [i, [u, v]] of [[.047, -.016], [.470, -.016], [.058, -.243], [.469, -.243], [.685, -.018]].entries()) {
  apronDetails.plate(`left-apron-fastener-${i}`, circle(u, v, .0042, 12), "metal", .004, .004);
}
for (const [i, [u, v, width]] of [[.533, -.056, .043], [.533, -.072, .037], [.756, -.080, .032], [.741, -.154, .040], [.718, -.225, .032]].entries()) {
  apronDetails.plate(`left-apron-switch-legend-${i}`, roundedRect(u - width / 2, v - .004, u + width / 2, v + .004, .002),
    "legend", .001, .002);
}
apronDetails.plate("left-apron-selector-grip", roundedRect(.743, -.131, .754, -.111, .003), "dark", .019, .008);
const cordPath = [
  apronDetails.point(.584, -.226, .008),
  apronDetails.point(.586, -.251, .018),
  ...Array.from({ length: 49 }, (_, i) => {
    const angle = i * Math.PI / 4;
    return apronDetails.point(.588 + .006 * Math.sin(angle), -.257 - i * .0019, .016 + .006 * Math.cos(angle));
  }),
  apronDetails.point(.597, -.377, .022),
];
inspectionTube(recipeV9, "left-handset-cord", cordPath, .0026, "off");

// Fold the left wall lining into the windshield jamb. The break in profile
// follows the trim visible above the terminal in the left-side footage.
const pillarTop = [[-1.385, 2.180, -.700], [-1.213, 2.180, -.921]];
const pillarFold = [[-1.383, 1.940, -.666], [-1.306, 1.940, -1.021]];
const pillarFoot = [[-1.383, 1.679, -.966], [-1.277, 1.679, -1.092]];
for (const [i, [upper, lower]] of [[pillarTop, pillarFold], [pillarFold, pillarFoot]].entries()) {
  apronTriangle(`left-pillar-shroud-${i}-upper`, ...upper, lower[0], recipeV9, "left-pillar-shroud");
  apronTriangle(`left-pillar-shroud-${i}-lower`, ...lower, upper[1], recipeV9, "left-pillar-shroud");
}

const leftWallEdgeV10 = [-1.383, -.475];
const leftShoulderV10 = [-.548, -.272];
const apronTopV10 = worktopHeight - .016;
const apronDepthV10 = .277;
const skirtLeftV10 = .024;
const skirtRightV10 = .770;
const apronVerticalScale = apronDepthV10 / apronHeight;
const deskV10 = [...deskV7.slice(0, -2), leftShoulderV10, leftWallEdgeV10];
const replacesV9 = /^(?:left-pillar-shroud-\d-|left-apron-knee-return-|panel-right-return$|right-cabinet-apron-|right-under-desk-cabinet$|right-lower-service-door$|right-lower-handle$)/;
const upperLeftApron = /^(?:left-slanted-cabinet-apron$|left-apron-|left-handset-|left-cab-handset$)/;
const lowerLeftApron = /^(?:left-under-desk-cabinet$|left-lower-service-door$|left-lower-handle$)/;
const oldApronNodes = new Map(recipeV9.nodes.map((node) => [node.geometry, node.id]));
const ledgeRadioPart = /^(?:right-radio-on-ledge$|right-top-radio-screen$|ledge-radio-key-)/;
const radioShift = -.194;
const leftServiceCoverV10 = [[.167, -.253], [.386, -.153], [.377, .035], [.108, -.016]];
const leftServiceCoverScrewsV10 = [[.175, -.238], [.376, -.149], [.366, .022], [.118, -.025]];

export const recipeV10 = {
  ...recipeV9,
  geometries: [],
  nodes: [],
  materials: [...recipeV9.materials,
    { id: "right-wing-cheek", color: [.255, .291, .32], roughness: .69 },
  ],
};

const apronV10 = apronPlane(leftWallEdgeV10, leftShoulderV10, apronTopV10, -.430, recipeV10);
const cabinetSeamL = apronV10.point(skirtLeftV10, -apronDepthV10);
const cabinetSeamR = apronV10.point(skirtRightV10, -apronDepthV10);
const lowerCabinetV10 = apronPlane(
  [cabinetSeamL[0], cabinetSeamL[2]], [cabinetSeamR[0], cabinetSeamR[2]], cabinetSeamL[1] - .003, .042, recipeV10,
);
const lowerCabinetScale = lowerCabinetV10.width / lowerCabinet.width;
function transferFaceNode(node, oldFace, newFace) {
  const [, , depth] = oldFace.local(node.translation);
  return { ...node, translation: newFace.point(0, 0, depth), rotation: newFace.rotation };
}

for (const geometry of recipeV9.geometries) {
  const id = oldApronNodes.get(geometry.id);
  if (id && replacesV9.test(id) && geometry.type === "extrude") continue;
  if (geometry.id === "desk-with-knee-recess-form" || geometry.id === "desk-edge-form") {
    const depth = geometry.id === "desk-with-knee-recess-form" ? .023 : .008;
    recipeV10.geometries.push({ ...geometry, contour: deskV10, depth });
  } else if (geometry.id === "windshield-equipment-ledge-form") {
    const contour = [
      geometry.contour[0], [1.285, -1.29], [1.285, -.752], [1.208, -.749],
      ...geometry.contour.slice(2).filter(([x]) => x < 1.20),
    ];
    recipeV10.geometries.push({ ...geometry, contour });
  } else if (geometry.id === "ledge-radio-cable-form") {
    const path = geometry.path.map(([x, y, z]) => [x + radioShift, y, z]);
    recipeV10.geometries.push({ ...geometry, path });
  } else if (geometry.id === "left-handset-cord-form") {
    const path = geometry.path.map((point) => {
      const [u, v, depth] = leftApron.local(point);
      return apronV10.point(u, v * apronVerticalScale, depth);
    });
    recipeV10.geometries.push({ ...geometry, path });
  } else if (geometry.id === "left-service-blank-cover-form") {
    recipeV10.geometries.push({ ...geometry, contour: leftServiceCoverV10 });
  } else if (geometry.id.startsWith("left-service-cover-fastener-")) {
    const index = Number(id.at(-1));
    recipeV10.geometries.push({ ...geometry, contour: circle(...leftServiceCoverScrewsV10[index], .0038) });
  } else if (id && geometry.type === "extrude" && upperLeftApron.test(id)) {
    const scaleHeight = ([u, v]) => [u, v * apronVerticalScale];
    const contour = id === "left-slanted-cabinet-apron"
      ? [[0, 0], [apronV10.width, 0], [skirtRightV10, -apronDepthV10], [skirtLeftV10, -apronDepthV10]]
      : geometry.contour.map(scaleHeight);
    recipeV10.geometries.push({ ...geometry, contour, holes: geometry.holes.map((hole) => hole.map(scaleHeight)) });
  } else if (id && geometry.type === "extrude" && lowerLeftApron.test(id)) {
    recipeV10.geometries.push({ ...geometry, contour: geometry.contour.map(([u, v]) => [u * lowerCabinetScale, v]) });
  } else {
    recipeV10.geometries.push(geometry);
  }
}

for (const node of recipeV9.nodes) {
  const { id, translation: [x, y, z] } = node;
  if (replacesV9.test(id)) continue;
  if (id === "desk-edge") {
    recipeV10.nodes.push({ ...node, translation: [x, worktopHeight - .012, z] });
  } else if (ledgeRadioPart.test(id)) {
    recipeV10.nodes.push({ ...node, translation: [x + radioShift, y, z] });
  } else if (upperLeftApron.test(id) && id !== "left-handset-cord") {
    recipeV10.nodes.push(transferFaceNode(node, leftApron, apronV10));
  } else if (lowerLeftApron.test(id)) {
    recipeV10.nodes.push(transferFaceNode(node, lowerCabinet, lowerCabinetV10));
  } else {
    recipeV10.nodes.push(node);
  }
}

function planeThrough(start, end, lowerPoint, target) {
  const yaw = -Math.atan2(end[2] - start[2], end[0] - start[0]);
  const dx = lowerPoint[0] - start[0], dy = lowerPoint[1] - start[1], dz = lowerPoint[2] - start[2];
  const pitch = Math.atan((dx * Math.sin(yaw) + dz * Math.cos(yaw)) / dy);
  return apronPlane([start[0], start[2]], [end[0], end[2]], start[1], pitch, target);
}

// The knee return is one folded sheet. Its fourth corner lies on the same
// plane as both ends of the worktop edge and the bottom of the apron.
function addLeftKneeReturn(target, apron, kneeEdge, seam) {
  const top = apron.point(apron.width, 0);
  const knee = [kneeEdge[0], apronTopV10, kneeEdge[1]];
  const profile = planeThrough(top, knee, seam, target);
  const [u, v] = profile.local(seam);
  profile.plate("left-apron-knee-return", [[0, 0], [profile.width, 0], [profile.width - .047, v], [u, v]], "cabinet-apron");
}
addLeftKneeReturn(recipeV10, apronV10, leftKneeEdge, cabinetSeamR);

// Fold only at the outer edge of the pillar. The broad face stays planar
// across its full height, including the cutback where it meets the side wall.
const pillarA = [-1.292, 2.181, -.498];
const pillarB = [-1.163, 2.181, -.645];
const pillarC = [-1.380, 1.941, -.660];
const pillarFaceV10 = planeThrough(pillarA, pillarB, pillarC, recipeV10);
const pillarOutline = [
  pillarA, pillarB, [-1.204, 1.969, -.840], [-1.260, 1.679, -1.084],
  [-1.381, 1.672, -.961], pillarC,
].map((point) => pillarFaceV10.local(point).slice(0, 2));
pillarFaceV10.plate("left-pillar-shroud", pillarOutline, "left-pillar-shroud", 0, .016);

// Cap the outboard end of the radio console before it reaches the window.
const wingTopLeft = [1.153, 1.375, -.807];
const wingTopRight = [1.285, 1.375, -.752];
const wingBottomRight = [1.285, worktopHeight - .003, -.615];
const rightWing = planeThrough(wingTopLeft, wingTopRight, wingBottomRight, recipeV10);
const [wingBottomU, wingBottomV] = rightWing.local(wingBottomRight);
rightWing.plate("right-console-end-face", [
  [0, 0], [rightWing.width, 0], [wingBottomU, wingBottomV], [wingBottomU - rightWing.width - .040, wingBottomV],
], "desk-fascia", 0, .035);
inspectionPanel(recipeV10, "right-console-side-cheek",
  [[.615, worktopHeight - .004], [.989, worktopHeight - .004], [.989, 1.373], [.752, 1.375]],
  .026, [1.259, 0, 0], "right-wing-cheek", Y(Math.PI / 2));

// Consecutive apron panels share world-space bottom vertices. A separate
// cabinet sits beneath them, with a service cover below the side window.
const rightApronHeight = .249;
const rightApronRake = .35;
const rightApronBottom = ([x, z]) => [x, apronTopV10 - rightApronHeight, z + rightApronHeight * rightApronRake];
function addRightCabinet(target, edge) {
  for (let i = 0; i + 1 < edge.length; i++) {
    const from = edge[i], to = edge[i + 1];
    const topFrom = [from[0], apronTopV10, from[1]], topTo = [to[0], apronTopV10, to[1]];
    const bottomFrom = rightApronBottom(from), bottomTo = rightApronBottom(to);
    const rightFace = planeThrough(topFrom, topTo, bottomFrom, target);
    rightFace.plate(`right-cabinet-apron-${i}`, [
      [0, 0], [rightFace.width, 0], rightFace.local(bottomTo).slice(0, 2), rightFace.local(bottomFrom).slice(0, 2),
    ], "cabinet-apron", 0, .026);
    if (i === edge.length - 2) {
      rightFace.plate("right-apron-service-door", roundedRect(.032, -.228, rightFace.width - .028, -.025, .012),
        "apron-access-door", .005, .009);
      rightFace.plate("right-apron-service-lock", circle(.084, -.121, .011, 12), "dark", .011, .009);
    }
  }
  const lowerLeft = rightApronBottom(edge[2]);
  const lowerRight = rightApronBottom(edge.at(-1));
  const lower = apronPlane([lowerLeft[0], lowerLeft[2]], [lowerRight[0], lowerRight[2]], lowerLeft[1] - .004, .045, target);
  lower.plate("right-under-desk-cabinet", rect(.008, -.740, lower.width, 0), "cabinet-apron", 0, .52);
  lower.plate("right-lower-service-door", roundedRect(.099, -.413, lower.width - .052, -.047, .012),
    "apron-access-door", .004, .010);
  lower.plate("right-lower-handle", circle(lower.width - .122, -.113, .011, 12), "dark", .010, .009);
}
addRightCabinet(recipeV10, rightEdgeV7);

// Tie the visible cabinets back to the front bulkhead under the worktop.
// The central knee space stays open between the two cases.
inspectionPanel(recipeV10, "left-cabinet-case",
  [[.50, .045], [1.32, .045], [1.32, 1.036], [.512, 1.036], [.475, .775]],
  .625, [-1.386, 0, 0], "cabinet-apron", Y(Math.PI / 2));
inspectionPanel(recipeV10, "right-cabinet-case",
  [[.39, .045], [1.32, .045], [1.32, 1.036], [.408, 1.036], [.347, .780]],
  .681, [.702, 0, 0], "cabinet-apron", Y(Math.PI / 2));

// The left return has a distinct break where the gauge bank lands on the
// worktop. Fit the common edge first, then put both faces on that edge.
export const recipeV11 = {
  ...recipeV10,
  nodes: [],
  geometries: [],
  materials: [...recipeV10.materials,
    { id: "left-jamb-casting", color: [.47, .459, .428], roughness: .78 },
    { id: "left-telltale-plate", color: [.36, .35, .32], roughness: .67 },
    { id: "left-telltale-green-lens", color: [.116, .19, .139], roughness: .53 },
    { id: "left-telltale-amber-lens", color: [.289, .208, .091], roughness: .53 },
    { id: "left-telltale-red-lens", color: [.76, .075, .055], roughness: .50, emission: .35 },
  ],
};
const ventWallTop = [-1.383, 1.339, -.557];
const ventWallFoot = [-1.383, 1.049, -.474];
const gaugeFoot = [-1.005, 1.049, -.474];
const ventV11 = planeThrough(ventWallTop, [-1.110, 1.339, -.557], gaugeFoot, recipeV11);
const gaugeHead = ventV11.point(.273, .0085);
const instrumentHead = [-.820, 1.376, -.936];
const rightAtHingeHeight = instrumentHead.map((value, i) => value
  + (gaugeFoot[i] - value) * (gaugeHead[1] - instrumentHead[1]) / (gaugeFoot[1] - instrumentHead[1]));
const instrumentsV11 = planeThrough(gaugeHead, rightAtHingeHeight, gaugeFoot, recipeV11);
function facePointAt(face, x, y) {
  const origin = face.point(0, 0);
  const width = face.point(1, 0);
  const vertical = face.point(0, 1);
  const v = (y - origin[1]) / (vertical[1] - origin[1]);
  const u = (x - origin[0] - v * (vertical[0] - origin[0])) / (width[0] - origin[0]);
  return face.point(u, v);
}
const instrumentFoot = facePointAt(instrumentsV11, -.807, 1.047);
const toFaceOutline = (face, vertices) => vertices.map((p) => face.local(p).slice(0, 2));
const ventOutlineV11 = toFaceOutline(ventV11, [ventWallFoot, gaugeFoot, gaugeHead, ventWallTop]);
const instrumentOutlineV11 = toFaceOutline(instrumentsV11, [gaugeFoot, instrumentFoot, instrumentHead, gaugeHead]);
const ventContent = /^(?:left-return-vent-|left-service-(?:maintenance-|reader-))/;
const leftInstrumentContent = /^(?:left-instrument-fascia$|left-pressure-gauge-strip$|left-service-(?:blank-cover$|cover-fastener-|test-lamp|dial-))/;
const leftEye = photoViews[1].camera.eye;
function projectToFace(oldFace, newFace, [u, v]) {
  const eye = newFace.local(leftEye);
  const target = newFace.local(oldFace.point(u, v));
  const distance = eye[2] / (eye[2] - target[2]);
  return [eye[0] + distance * (target[0] - eye[0]), eye[1] + distance * (target[1] - eye[1])];
}
const roundFaces = [
  ["dial-0", [.067, -.095]],
  ["dial-1", [.105, -.237]],
  ["test-lamp", [.364, -.255]],
];
function leftInstrumentOutline(id, contour) {
  const round = roundFaces.find(([name]) => id.startsWith(`left-service-${name}`));
  if (round) {
    const [, center] = round;
    const anchor = projectToFace(leftInstruments, instrumentsV11, center);
    return contour.map(([u, v]) => [u + anchor[0] - center[0], v + anchor[1] - center[1]]);
  }
  return contour.map((p) => projectToFace(leftInstruments, instrumentsV11, p));
}
const stripFoot = instrumentsV11.local(gaugeFoot);
const stripHead = instrumentsV11.local(gaugeHead);
const gaugeStripV11 = [
  [stripFoot[0] + .014, stripFoot[1] + .011],
  projectToFace(leftInstruments, instrumentsV11, [.178, -.331]),
  projectToFace(leftInstruments, instrumentsV11, [.124, .011]),
  [stripHead[0] + .003, stripHead[1] - .008],
];

// The signal plate has its own casting and a continuous return at the glass.
// The left edge of the inner opening follows that return to the sill.
const jambX = (v) => -1.107 - .046 * v;
const openingV11 = aperture.map(([x, v]) => [x < 0 ? jambX(v) : x, v]);
const tellTaleRail = [
  [-1.259, .172], [-1.126, .183], [-1.153, .710], [-1.279, .686],
];
const leftLampPositionsV11 = [
  [-1.191, .373], [-1.192, .409], [-1.188, .450], [-1.193, .491],
  [-1.194, .534], [-1.201, .574], [-1.201, .615], [-1.202, .662],
];
const leftLensMaterials = ["off", "left-telltale-red-lens", "left-telltale-amber-lens", "left-telltale-green-lens",
  "left-telltale-amber-lens", "left-telltale-amber-lens", "left-telltale-amber-lens", "left-telltale-green-lens"];
const retiredLeftGuide = "shade-guide-left";
const leftSillCorner = [(gaugeHead[0] - fasciaStart[0]) / Math.cos(sillSlope), gaugeHead[2] + .012];

for (const geometry of recipeV10.geometries) {
  const id = geometry.id.replace(/-form$/, "");
  if (id === retiredLeftGuide) continue;
  let adjusted = geometry;
  if (id === "windshield-surround") {
    adjusted = { ...geometry, holes: [openingV11] };
  } else if (id === "windshield-glass") {
    adjusted = { ...geometry, contour: openingV11 };
  } else if (id === "windshield-rubber") {
    const contour = geometry.contour.map(([x, v]) => [x < 0 ? jambX(v) - .018 : x, v]);
    adjusted = { ...geometry, contour, holes: [openingV11] };
  } else if (id === "windshield-bottom-baffle") {
    adjusted = { ...geometry, contour: geometry.contour.map(([x, v]) => [x < 0 ? jambX(v) - .025 : x, v]) };
  } else if (id === "tell-tale-housing-left") {
    adjusted = { ...geometry, contour: tellTaleRail, depth: .017 };
  } else if (id === "left-sill-equipment-ledge") {
    const contour = geometry.contour.map((p, i) => i === 3 ? leftSillCorner : p);
    adjusted = { ...geometry, contour };
  } else if (ventContent.test(id)) {
    const fit = (p) => projectToFace(leftVent, ventV11, p);
    const contour = id === "left-return-vent-fascia" || id === "left-return-vent-backing"
      ? ventOutlineV11 : geometry.contour.map(fit);
    const holes = geometry.holes.map((hole) => {
      if (id !== "left-return-vent-fascia") return hole.map(fit);
      const xs = hole.map(([u]) => u);
      const center = (Math.min(...xs) + Math.max(...xs)) / 2;
      return hole.map(([u, v]) => fit([center + (u - center) * 1.44, v]));
    });
    adjusted = { ...geometry, contour, holes, depth: id === "left-return-vent-fascia" ? .004 : geometry.depth };
  } else if (leftInstrumentContent.test(id)) {
    const contour = id === "left-instrument-fascia" ? instrumentOutlineV11
      : id === "left-pressure-gauge-strip" ? gaugeStripV11 : leftInstrumentOutline(id, geometry.contour);
    adjusted = { ...geometry, contour };
  }
  recipeV11.geometries.push(adjusted);
}

for (const node of recipeV10.nodes) {
  const { id } = node;
  if (id === retiredLeftGuide) continue;
  let adjusted = node;
  if (id === "tell-tale-housing-left") {
    adjusted = { ...node, translation: front(0, 0, .074), material: "left-telltale-plate" };
  } else if (ventContent.test(id)) {
    adjusted = transferFaceNode(node, leftVent, ventV11);
    if (id === "left-return-vent-fascia") adjusted.translation = ventV11.point(0, 0, -.004);
    if (id === "left-return-vent-backing") adjusted.translation = ventV11.point(0, 0, -.021);
  } else if (leftInstrumentContent.test(id)) {
    adjusted = transferFaceNode(node, leftInstruments, instrumentsV11);
    if (id === "left-instrument-fascia") adjusted.material = "console";
  } else {
    const lamp = /^lamp-left-(\d)(-bezel)?$/.exec(id);
    if (lamp) {
      const index = Number(lamp[1]);
      const [x, v] = leftLampPositionsV11[index];
      const bezel = Boolean(lamp[2]);
      const radius = bezel ? .023 : .0155;
      const material = bezel ? "dark" : leftLensMaterials[index];
      adjusted = { ...node, material, translation: front(x, v, bezel ? .095 : .106),
        scale: [radius, node.scale[1], radius] };
    }
  }
  recipeV11.nodes.push(adjusted);
}

inspectionPanel(recipeV11, "left-jamb-sill-casting",
  [[-1.292, .023], [jambX(.023) - .011, .023], [jambX(.731) - .010, .731],
    [-1.278, .709], [-1.267, .287]], .031, front(0, 0, .054), "left-jamb-casting", X(rake));
inspectionPanel(recipeV11, "left-jamb-upper-bevel",
  [[-1.282, .708], [jambX(.731) - .010, .731], [jambX(.888) - .011, .888],
    [-1.303, .888]], .036, front(0, 0, .049), "left-jamb-casting", X(rake));
for (const [i, [x, v]] of [[-1.267, .671], [-1.163, .689], [-1.242, .191], [-1.139, .207]].entries()) {
  inspectionPanel(recipeV11, `left-telltale-plate-fastener-${i}`, circle(x, v, .0042, 12), .003,
    front(0, 0, .091), "metal", X(rake));
}
inspectionPanel(recipeV11, "left-telltale-lower-pilot-rim", circle(-1.197, .296, .010, 20), .006,
  front(0, 0, .091), "metal", X(rake));
inspectionPanel(recipeV11, "left-telltale-lower-pilot", circle(-1.197, .296, .005, 16), .004,
  front(0, 0, .095), "amber", X(rake));
inspectionTube(recipeV11, retiredLeftGuide,
  [.789, .664, .380, .120].map((v) => front(jambX(v) + .003, v, .091)), .003, "metal");

inspectionTube(recipeV11, "left-fascia-worktop-seam",
  [ventWallFoot, gaugeFoot, instrumentFoot].map(([x, , z]) => [x, worktopHeight + .002, z + .002]),
  .0025, "worktop-edge");

// Refine the fittings against the 00:01.15 view on the same v11 faces.
const leanVentSlot = ([u, v]) => [u + .13 * (v + .234), v + .07 * (v + .235)];
const fitMaintenancePanel = ([u, v]) => [
  u + .075 * (u - .20) + .14 * (v + .15) + .001,
  v + .010 - .058 * (u - .20),
];
const dialFits = [
  { center: [.06364, -.08968], target: [.056, -.0903], scale: .90 },
  { center: [.08037, -.22771], target: [.0682, -.2313], scale: .88 },
];

export const recipeV12 = {
  ...recipeV11,
  nodes: [...recipeV11.nodes],
  materials: [...recipeV11.materials,
    { id: "left-speed-placard", color: [.55, .51, .415], roughness: .78 },
  ],
  geometries: recipeV11.geometries.map((geometry) => {
    const { id, contour, holes } = geometry;
    if (id === "left-return-vent-fascia-form") {
      return { ...geometry, holes: holes.map((slot) => slot.map(leanVentSlot)) };
    }
    if (/^left-service-(maintenance|reader)-/.test(id)) {
      return { ...geometry, contour: contour.map(fitMaintenancePanel),
        holes: holes.map((hole) => hole.map(fitMaintenancePanel)) };
    }
    const dial = /^left-service-dial-([01])-/.exec(id);
    if (!dial) return geometry;
    const { center, target, scale } = dialFits[Number(dial[1])];
    return { ...geometry, contour: contour.map((point) =>
      point.map((value, i) => target[i] + (value - center[i]) * scale)) };
  }),
};

for (const [i, [u, v]] of [[.067, -.161], [.091, -.299]].entries()) {
  inspectionPanel(recipeV12, `left-dial-legend-${i}`,
    roundedRect(u - .018, v - .005, u + .018, v + .005, .002), .0015,
    instrumentsV11.point(0, 0, .007), "legend", instrumentsV11.rotation);
}
for (const [i, [u, v]] of [[.015, -.026], [.123, -.012], [.032, -.302], [.125, -.307]].entries()) {
  inspectionPanel(recipeV12, `left-dial-strip-fastener-${i}`, circle(u, v, .003, 12), .002,
    instrumentsV11.point(0, 0, .0065), "metal", instrumentsV11.rotation);
}

inspectionPanel(recipeV12, "left-speed-placard",
  [[.190, -.465], [.373, -.422], [.284, -.282], [.107, -.320]], .002,
  pillarFaceV10.point(0, 0, .0005), "left-speed-placard", pillarFaceV10.rotation);
const placardRotation = pillarFaceV10.rotation;
const [px, py, pz, pw] = placardRotation;
const [, , lz, lw] = Z(.22);
const placardTextRotation = [px * lw + py * lz, py * lw - px * lz, pz * lw + pw * lz, pw * lw - pz * lz];
for (const [id, caption, size, u, v] of [
  ["left-speed-placard-title", "MAXIMUM SPEED", .011, .218, -.365],
  ["left-speed-placard-value", "120km/h", .019, .246, -.408],
]) {
  const geometry = `${id}-form`;
  recipeV12.geometries.push({ id: geometry, type: "text", text: caption,
    size, depth: .0007, align: "center", curveSegments: 3 });
  recipeV12.nodes.push({ id, geometry, translation: pillarFaceV10.point(u, v, .003),
    scale: [1, 1, 1], material: "ink", rotation: placardTextRotation });
}

// Fit the two comparison cameras independently of the pressure gauges.
export const photoViewsV13 = [
  { ...photoViews[0], camera: {
    eye: [-.51723, 1.74396, .52853], target: [-.44216, 1.48801, -.43524],
    up: [.02453, .96668, -.25482], fov: 50.45308, far: 160,
  } },
  { ...photoViews[1], camera: {
    eye: [-.10636, 1.48885, 1.42538], target: [-.52913, 1.43298, .52087],
    up: [-.08210, .99635, -.02317], fov: 38.79391, far: 160,
  } },
];

// Both fascia faces share the shifted fold. The side wall and the upper
// instrument corner at the LCD stay anchored while the pressure bank moves.
const foldShift = .032;
const shiftFold = ([x, y, z]) => [x - foldShift, y, z];
const gaugeHeadV13 = shiftFold(gaugeHead);
const gaugeFootV13 = shiftFold(gaugeFoot);
const foldHeight = (gaugeHead[1] - instrumentHead[1]) / (gaugeFoot[1] - instrumentHead[1]);
const innerAtFold = instrumentHead.map((value, i) => value + (gaugeFootV13[i] - value) * foldHeight);
const instrumentsV13 = planeThrough(gaugeHeadV13, innerAtFold, gaugeFootV13, recipeV12);
const [ventFootU, ventFootV] = ventV11.local(gaugeFoot);
const [ventHeadU, ventHeadV] = ventV11.local(gaugeHead);
const [instrumentFootU, instrumentFootV] = instrumentsV11.local(gaugeFoot);
const [instrumentHeadU, instrumentHeadV] = instrumentsV11.local(gaugeHead);
const [innerU, innerV] = instrumentsV11.local(instrumentHead);
const interpolateAt = (v, footU, footV, headU, headV) =>
  footU + (headU - footU) * (v - footV) / (headV - footV);
const ventWidthAt = (v) => interpolateAt(v, ventFootU, ventFootV, ventHeadU, ventHeadV);
const fitVentV13 = ([u, v]) => [u * (1 - foldShift / ventWidthAt(v)), v];
const instrumentFoldAt = (v) => interpolateAt(v, instrumentFootU, instrumentFootV, instrumentHeadU, instrumentHeadV);
const instrumentSpan = innerU - instrumentFoldAt(innerV);
function moveInstrumentFace([u, v]) {
  const [x, y, z] = instrumentsV11.point(u, v);
  const fromFold = (u - instrumentFoldAt(v)) / instrumentSpan;
  return [x - foldShift * (1 - fromFold), y, z];
}
const testLampV13 = /^left-service-test-lamp/;
const instrumentContentV13 = /^(?:left-dial-(?:legend|strip-fastener)-)/;
const onInstrumentFaceV13 = (id) => leftInstrumentContent.test(id) || instrumentContentV13.test(id);

export const recipeV13 = {
  ...recipeV12,
  geometries: recipeV12.geometries.map((geometry) => {
    const id = geometry.id.replace(/-form$/, "");
    if (id === "left-sill-equipment-ledge") {
      const contour = geometry.contour.map(([u, z], i) => i === 3 ? [u - foldShift / Math.cos(sillSlope), z] : [u, z]);
      return { ...geometry, contour };
    }
    if (id === "left-fascia-worktop-seam") {
      const [wall, fold, end] = geometry.path;
      const inner = moveInstrumentFace(instrumentsV11.local(instrumentFoot));
      return { ...geometry, path: [wall, shiftFold(fold), [inner[0] + end[0] - instrumentFoot[0], end[1], end[2]]] };
    }
    if (ventContent.test(id)) {
      return { ...geometry, contour: geometry.contour.map(fitVentV13),
        holes: geometry.holes.map((hole) => hole.map(fitVentV13)) };
    }
    if (!onInstrumentFaceV13(id)) return geometry;
    const point = testLampV13.test(id) ? ([u, v]) => [u - .044, v + .022] : (p) => p;
    const contour = geometry.contour.map((p) => instrumentsV13.local(moveInstrumentFace(point(p))).slice(0, 2));
    return { ...geometry, contour };
  }),
  nodes: recipeV12.nodes.map((node) => onInstrumentFaceV13(node.id)
    ? transferFaceNode(node, instrumentsV11, instrumentsV13)
    : node),
};

// The video looks up across the cab. The narrow window, door frame and
// ceiling-to-wall junction anchor the photo view independently of the fittings.
export const viewsV14 = views.map((view) => view.id === "right-ceiling" ? {
  ...view,
  width: 540,
  height: 960,
  camera: { eye: [-.98779, 1.53446, .73699], target: [-.06587, 1.83136, .48816],
    up: [-.29654, .95419, .03981], fov: 67.2672, far: 160 },
} : view);

const detectorHeightScale = .72;

export const recipeV14 = {
  ...recipeV13,
  nodes: recipeV13.nodes.filter(({ id }) => !/^roof-(?:detector|dome)-/.test(id)),
  geometries: [...recipeV13.geometries,
    { id: "roof-detector-shoulder", type: "lathe", segments: 48, profile: [
      [0, -.066], [.042, -.066], [.050, -.062], [.060, -.054], [.067, -.044], [.071, -.032],
      [.071, -.026], [0, -.026],
    ].map(([radius, y]) => [radius, y * detectorHeightScale]) },
    { id: "roof-dome-cast-profile", type: "lathe", segments: 48, profile: [
      [0, -.074], [.034, -.074], [.048, -.068], [.061, -.054], [.070, -.038],
      [.075, -.026], [.075, -.018], [0, -.018],
    ] },
  ],
  materials: [...recipeV13.materials,
    { id: "roof-device-plate", color: [.53, .54, .53], roughness: .55, metallic: .15 },
    { id: "roof-detector-cream", color: [.81, .76, .66], roughness: .48 },
    { id: "roof-detector-cap-inset", color: [.56, .63, .65], roughness: .57 },
    { id: "roof-detector-tag-blue", color: [.055, .15, .31], roughness: .55 },
    { id: "roof-dome-cast", color: [.60, .625, .63], roughness: .45, metallic: .20 },
  ],
};

const addRoofBox = (id, point, size, material, rotation) =>
  inspectionPart(recipeV14, id, "rounded", point, size, material, rotation);
const addRoofCylinder = (id, point, radius, height, material) =>
  inspectionPart(recipeV14, id, "cylinder", point, [radius, height, radius], material);

// Across the cab, the blue/green device is inboard and the red one is outboard.
const detectorZ = .642;
const detectorY = (offset) => 2.125 + offset * detectorHeightScale;
addRoofBox("roof-detector-ceiling-backing", [-.144, 2.155, detectorZ], [.628, .040, .306], "panel");
addRoofBox("roof-detector-mounting-plate", [-.174, 2.130, detectorZ], [.472, .011, .218], "roof-device-plate");
for (const [i, z] of [.521, .649, .777].entries()) {
  addRoofCylinder(`roof-detector-backing-screw-${i}`, [-.433, 2.134, z], .006, .005, "metal");
}
for (const [i, [x, z]] of [[-.385, .554], [-.385, .744], [.039, .554], [.039, .744]].entries()) {
  addRoofCylinder(`roof-detector-plate-screw-${i}`, [x, 2.122, z], .007, .007, "metal");
}
for (const [name, x, tag] of [["front", -.265, "green"], ["rear", -.015, "red"]]) {
  const id = `roof-detector-${name}`;
  const detectorPoint = (y) => [x, detectorY(y), detectorZ];
  const detectorCylinder = (suffix, y, radius, height, material) =>
    addRoofCylinder(`${id}-${suffix}`, detectorPoint(y), radius, height * detectorHeightScale, material);
  detectorCylinder("base", -.012, .071, .026, "roof-detector-cream");
  detectorCylinder("case-seam", -.025, .0705, .002, "desk-edge");
  inspectionPart(recipeV14, `${id}-body`, "roof-detector-shoulder", detectorPoint(0), [1, 1, 1], "roof-detector-cream");
  detectorCylinder("intake", -.073, .040, .018, "off");
  detectorCylinder("cap", -.087, .038, .014, "roof-detector-cream");
  for (const [i, angle] of [.36, .36 + Math.PI / 2, .36 + Math.PI, .36 + 1.5 * Math.PI].entries()) {
    addRoofBox(`${id}-intake-rib-${i}`, [x + Math.sin(angle) * .037, detectorY(-.074), detectorZ + Math.cos(angle) * .037],
      [.006, .014, .013], "roof-detector-cream", Y(angle));
  }
  addRoofBox(`${id}-marker`, [x - .070, detectorY(-.018), detectorZ - .006], [.005, .005, .027], tag);
  addRoofBox(`${id}-lower-marker`, [x - .070, detectorY(-.0265), detectorZ - .010], [.005, .004, .026],
    tag === "green" ? "roof-detector-tag-blue" : tag);
}
addRoofCylinder("roof-detector-rear-cap-inset", [-.015, detectorY(-.0945), detectorZ], .027, .003, "roof-detector-cap-inset");

// The camera is nearer the door on its own four-screw plate.
const doorCameraX = .687;
const doorCameraZ = .579;
const atDoorCamera = (y) => [doorCameraX, y, doorCameraZ];
addRoofBox("roof-dome-baseplate", atDoorCamera(2.155), [.236, .038, .226], "roof-device-plate");
for (const [i, [dx, dz]] of [[-.094, -.091], [-.094, .091], [.094, -.091], [.094, .091]].entries()) {
  addRoofCylinder(`roof-dome-plate-screw-${i}`, [doorCameraX + dx, 2.134, doorCameraZ + dz], .006, .005, "metal");
}
addRoofCylinder("roof-dome-mount", atDoorCamera(2.127), .082, .020, "roof-dome-cast");
inspectionPart(recipeV14, "roof-dome-camera-housing", "roof-dome-cast-profile", atDoorCamera(2.136), [1, 1, 1],
  "roof-dome-cast");
addRoofCylinder("roof-dome-lens-retainer", atDoorCamera(2.062), .029, .009, "metal");
inspectionPart(recipeV14, "roof-dome-camera-lens", "sphere", atDoorCamera(2.059), [.024, .017, .024], "off");
inspectionPart(recipeV14, "roof-dome-inner-lens", "sphere", atDoorCamera(2.044), [.012, .005, .012], "dark");

export const photoRightConsoleV15 = {
  id: "photo-right-console",
  label: "右侧操作台实拍构图",
  width: 1280,
  height: 849,
  camera: {
    eye: [-.29594, 1.85288, .96144], target: [.06017, 1.74065, .03376],
    up: [.0291, .99361, -.10904], fov: 42.597, far: 160,
  },
};

const oldRightConsole = /^(?:panel-right-(?:display|radio)$|right-display-|radio-|right-console-(?:end-face|side-cheek)$|right-desk-brake-|right-radio-on-ledge$|right-top-radio-screen$|ledge-radio-)/;
const rightConsoleNodes = recipeV14.nodes.filter(({ id }) => !oldRightConsole.test(id));
const retiredRightGeometries = new Set(recipeV14.nodes.filter(({ id }) => oldRightConsole.test(id))
  .map(({ geometry }) => geometry));
for (const { geometry } of rightConsoleNodes) retiredRightGeometries.delete(geometry);

const rightFasciaTop = 1.363;
const rightFasciaBottom = worktopHeight - .002;
const displayInner = [.239, rightFasciaTop, -.963];
const rightFold = [.735, rightFasciaTop, -.881];
const rightWingTop = [1.300, rightFasciaTop, -.535];
const fittedLedgeEdge = [
  [1.318, -1.29], [1.318, -.550], [1.312, -.531], [1.299, -.517], [1.280, -.514],
  [rightFold[0], rightFold[2] + .017], [displayInner[0], displayInner[2] + .013],
];
const deviceShift = [-.160, .030];
const deviceHeightScale = .65;
const fitShelfDevice = ([x, y, z]) => [x + deviceShift[0], 1.389 + (y - 1.389) * deviceHeightScale, z + deviceShift[1]];

export const recipeV15 = {
  ...recipeV14,
  materials: [...recipeV14.materials,
    { id: "right-panel-satin", color: [.237, .253, .262], roughness: .68 },
    { id: "right-key-rim", color: [.249, .262, .265], roughness: .69 },
    { id: "radio-blue-band", color: [.094, .157, .284], roughness: .50, emission: .12 },
    { id: "radio-status-glass", color: [.125, .153, .092], roughness: .48, emission: .10 },
  ],
  geometries: recipeV14.geometries.filter(({ id }) => !retiredRightGeometries.has(id)).map((geometry) => {
    if (geometry.id === "windshield-equipment-ledge-form") {
      return { ...geometry, contour: [
        geometry.contour[0], ...fittedLedgeEdge, ...geometry.contour.slice(2).filter(([x]) => x <= .16),
      ] };
    }
    if (geometry.id === "marked-device-cable-form") return { ...geometry, path: geometry.path.map(fitShelfDevice) };
    return geometry;
  }),
  nodes: rightConsoleNodes.map((node) => {
    if (!node.id.startsWith("marked-device-") || node.id === "marked-device-cable") return node;
    const [width, height, depth] = node.scale;
    const scale = node.id === "marked-device-baseplate"
      ? [.153, height * deviceHeightScale, .110]
      : [width, height * deviceHeightScale, depth];
    return { ...node, translation: fitShelfDevice(node.translation), scale };
  }),
};

// The display bay and the right return meet at a shared edge below the ledge.
const displayFaceV15 = planeThrough(displayInner, rightFold, [.239, rightFasciaBottom, -.798], recipeV15);
const displayInnerFoot = facePointAt(displayFaceV15, displayInner[0], rightFasciaBottom);
const rightFoldFoot = facePointAt(displayFaceV15, rightFold[0], rightFasciaBottom);
const radioFaceV15 = planeThrough(rightFold, rightWingTop, rightFoldFoot, recipeV15);
const rightWingFoot = facePointAt(radioFaceV15, rightWingTop[0], rightFasciaBottom);
displayFaceV15.plate("panel-right-display", toFaceOutline(displayFaceV15,
  [displayInnerFoot, rightFoldFoot, rightFold, displayInner]), "right-panel-satin", 0, .057);
radioFaceV15.plate("panel-right-radio", toFaceOutline(radioFaceV15,
  [rightFoldFoot, rightWingFoot, rightWingTop, rightFold]), "right-panel-satin", 0, .047);
inspectionPart(recipeV15, "right-fascia-inner-seal", "box", displayFaceV15.point(.002, -.174, -.022),
  [.028, .348, .041], "right-panel-satin", displayFaceV15.rotation);
inspectionPanel(recipeV15, "right-console-side-cheek", [
  [-rightWingFoot[2], rightFasciaBottom], [1.06, rightFasciaBottom],
  [1.06, rightFasciaTop], [-rightWingTop[2], rightFasciaTop],
], .024, [rightWingTop[0] - .024, 0, 0], "right-wing-cheek", Y(Math.PI / 2));

// Reuse meshes for repeated fittings within the renderer's geometry budget.
recipeV15.geometries.push({ id: "right-console-control-disc", type: "extrude",
  contour: circle(0, 0, 1, 24), holes: [], depth: 1, bevel: 0 });
const fasciaBox = (face, id, u, v, width, height, depth, thickness, material) =>
  inspectionPart(recipeV15, id, "rounded", face.point(u, v, depth - thickness / 2),
    [width, height, thickness], material, face.rotation);
const fasciaDisc = (face, id, u, v, radius, depth, thickness, material) =>
  inspectionPart(recipeV15, id, "right-console-control-disc", face.point(u, v, depth - thickness),
    [radius, radius, thickness], material, face.rotation);

const darkDisplayOpening = roundedRect(.082, -.290, .373, -.096, .009);
displayFaceV15.plate("right-display-bezel", roundedRect(.030, -.337, .427, -.025, .012),
  "dark", .008, .014, [darkDisplayOpening]);
displayFaceV15.plate("right-display-glass", darkDisplayOpening, "off", .005, .006);
for (const [side, x] of [["l", .056], ["r", .400]]) {
  for (let i = 0; i < 6; i++) {
    const v = -.103 - .036 * i;
    const id = `right-display-key-${side}-${i}`;
    fasciaBox(displayFaceV15, `${id}-rim`, x, v, .024, .022, .011, .005, "right-key-rim");
    fasciaBox(displayFaceV15, id, x, v, .016, .014, .013, .004, "dark");
  }
}
for (const [i, x] of [.201, .228, .255].entries()) {
  fasciaDisc(displayFaceV15, `right-display-status-position-${i}`, x, -.057, .0037, .010, .004, "right-key-rim");
}

// The radio terminal and the adjacent control column sit flush on the return.
radioFaceV15.plate("radio-recess", roundedRect(.130, -.333, .373, -.055, .010), "dark", .009, .013);
radioFaceV15.plate("radio-display", roundedRect(.159, -.188, .351, -.082, .006), "off", .013, .007);
for (const [i, y] of [-.096, -.163].entries()) {
  fasciaBox(radioFaceV15, `radio-display-band-${i}`, .255, y, .176, .014, .015, .003, "radio-blue-band");
}
for (const [i, material] of ["legend", "red", "amber"].entries()) {
  fasciaBox(radioFaceV15, `radio-top-label-${i}`, .185 + i * .067, -.070, .060, .012, .012, .003, material);
}
for (let row = 0; row < 5; row++) {
  for (let col = 0; col < 8; col++) {
    const x = .1595 + col * .0272;
    const v = -.2135 - row * .0224;
    const material = col === 1 && row < 4 ? "red" : col < 2 ? "keycap" : "trim";
    fasciaBox(radioFaceV15, `radio-key-${row}-${col}`, x, v, .021, .017, .016, .007, material);
  }
}
for (const [i, v] of [-.095, -.193, -.285].entries()) {
  const x = .086 - i * .010;
  fasciaDisc(radioFaceV15, `right-radio-control-rim-${i}`, x, v, .020, .007, .009, "metal");
  fasciaDisc(radioFaceV15, `right-radio-control-${i}`, x, v, .014, .014, .009, i === 0 ? "green" : "off");
  fasciaBox(radioFaceV15, `right-radio-control-legend-${i}`, x, v - .0255, .042, .007, .003, .002, "trim");
}
radioFaceV15.plate("right-radio-selector-grip", roundedRect(.068, -.205, .083, -.178, .004), "dark", .025, .012);
radioFaceV15.plate("right-console-end-face", roundedRect(.396, -.328, .641, -.042, .013),
  "right-panel-satin", .006, .011);
radioFaceV15.plate("radio-handset-cradle", roundedRect(.408, -.187, .489, -.091, .009), "dark", .014, .015);
radioFaceV15.plate("radio-handset", roundedRect(.419, -.176, .480, -.101, .009), "off", .036, .026);
for (const [i, [u, v]] of [[.609, -.062], [.619, -.309], [.408, -.303], [.361, -.069], [.143, -.320]].entries()) {
  fasciaDisc(radioFaceV15, `right-console-fastener-${i}`, u, v, .0038, .010, .005, "metal");
}
inspectionTube(recipeV15, "radio-handset-cord", [
  radioFaceV15.point(.450, -.177, .036), radioFaceV15.point(.454, -.221, .056),
  radioFaceV15.point(.493, -.271, .052), radioFaceV15.point(.544, -.319, .006),
], .0042, "dark");
fasciaDisc(radioFaceV15, "radio-handset-cord-socket", .544, -.319, .008, .009, .006, "dark");

// The small brake handle is on a recessed guide under the right display.
const rightBrakeX = .394;
const rightBrakeZ = -.535;
const brakeAt = (y) => [rightBrakeX, y, rightBrakeZ];
const brakeSlot = roundedRect(-.016, -.062, .016, .049, .009);
inspectionPanel(recipeV15, "right-desk-brake-base", roundedRect(-.055, -.090, .055, .074, .013),
  .008, brakeAt(worktopHeight + .008), "dark", benchRotation, [brakeSlot]);
inspectionPanel(recipeV15, "right-desk-brake-slot", brakeSlot, .003,
  brakeAt(worktopHeight + .004), "off", benchRotation);
inspectionPart(recipeV15, "right-desk-brake-stem", "cylinder", brakeAt(1.083), [.009, .057, .009], "metal");
recipeV15.geometries.push({ id: "right-desk-brake-grip-form", type: "lathe", segments: 40,
  profile: [[0, -.034], [.014, -.034], [.020, -.019], [.022, .010], [.019, .025], [.012, .031], [0, .032]] });
inspectionPart(recipeV15, "right-desk-brake-grip", "right-desk-brake-grip-form", brakeAt(1.133), [1, 1, 1], "off");

// The ledge unit is separate from the larger terminal below it.
const rightLedgeYaw = -.26;
const ledgeUnitRotation = Y(rightLedgeYaw);
const ledgeUnitPoint = (u, y, front) => [
  .741 + u * Math.cos(rightLedgeYaw) + front * Math.sin(rightLedgeYaw),
  1.389 + y,
  -.900 - u * Math.sin(rightLedgeYaw) + front * Math.cos(rightLedgeYaw),
];
const ledgeUnitPart = (id, u, y, front, size, material) =>
  inspectionPart(recipeV15, id, "rounded", ledgeUnitPoint(u, y, front), size, material, ledgeUnitRotation);
ledgeUnitPart("right-radio-on-ledge", 0, .093, 0, [.232, .184, .128], "dark");
ledgeUnitPart("right-top-radio-front", 0, .093, .065, [.228, .178, .012], "off");
ledgeUnitPart("right-top-radio-screen", .040, .114, .073, [.129, .086, .004], "radio-status-glass");
ledgeUnitPart("right-top-radio-display-band", .042, .142, .076, [.110, .008, .002], "screenline");
ledgeUnitPart("right-top-radio-label", 0, .167, .077, [.175, .005, .003], "legend");
for (let row = 0; row < 5; row++) {
  for (let col = 0; col < 3; col++) {
    ledgeUnitPart(`ledge-radio-key-${row}-${col}`, -.091 + col * .022, .149 - row * .025, .075,
      [.014, .012, .005], row === 0 && col === 0 ? "red" : "keycap");
  }
}
for (let i = 0; i < 5; i++) {
  ledgeUnitPart(`ledge-radio-function-${i}`, -.013 + .022 * i, .042, .075, [.015, .011, .005], i === 4 ? "green" : "keycap");
}
inspectionTube(recipeV15, "ledge-radio-cable", [
  ledgeUnitPoint(.116, .133, .022), ledgeUnitPoint(.173, .118, .041), ledgeUnitPoint(.182, .068, .042),
  ledgeUnitPoint(.147, .017, .015), ledgeUnitPoint(.116, .010, -.012),
], .005, "dark");

// The cheek is a wedge between the outer fascia fold and the side closure.
// Its narrow tip meets the ledge, and the foot spreads across the lower shelf.
const rightCheekInnerFoot = facePointAt(radioFaceV15, 1.163, rightFasciaBottom);
const rightCheekOuterFoot = [1.322, rightFasciaBottom, -.431];
const tuckRightCover = ([u, v]) => [u - .071 * (u - .396) / .245 * (-v - .042) / .286, v];

export const recipeV16 = {
  ...recipeV15,
  nodes: recipeV15.nodes.filter(({ id }) => id !== "right-console-side-cheek").map((node) => {
    if (!/^right-console-fastener-[012]$/.test(node.id)) return node;
    const [u, v, depth] = radioFaceV15.local(node.translation);
    return { ...node, translation: radioFaceV15.point(...tuckRightCover([u, v]), depth) };
  }),
  geometries: recipeV15.geometries.filter(({ id }) => id !== "right-console-side-cheek-form").map((geometry) => {
    if (geometry.id === "panel-right-radio-form") {
      return { ...geometry, contour: toFaceOutline(radioFaceV15, [
        rightFoldFoot, rightCheekInnerFoot, rightWingTop, rightFold,
      ]) };
    }
    if (geometry.id === "right-console-end-face-form") {
      return { ...geometry, contour: geometry.contour.map(tuckRightCover) };
    }
    return geometry;
  }),
};

const cheekV16 = planeThrough(rightCheekInnerFoot, rightCheekOuterFoot, rightWingTop, recipeV16);
cheekV16.plate("right-console-side-cheek", toFaceOutline(cheekV16,
  [rightCheekInnerFoot, rightCheekOuterFoot, rightWingTop]), "right-wing-cheek", 0, .015);

const rightClosureTop = [rightWingTop[0], rightFasciaTop, -1.06];
const rightClosureFoot = [rightCheekOuterFoot[0], rightFasciaBottom, -1.06];
const closureV16 = planeThrough(rightWingTop, rightClosureTop, rightClosureFoot, recipeV16);
closureV16.plate("right-console-side-closure", toFaceOutline(closureV16,
  [rightClosureFoot, rightCheekOuterFoot, rightWingTop, rightClosureTop]), "right-panel-satin", 0, .018);
inspectionTube(recipeV16, "right-console-cheek-foot-seam",
  [rightCheekInnerFoot, rightCheekOuterFoot, rightClosureFoot].map(([x, , z]) => [x, worktopHeight + .0015, z]),
  .0025, "desk-edge");

export const seatLayoutV17 = {
  driver: seatLayout.driver,
  assistant: { ...seatLayout.driver, x: .54 },
};

// The worktop has a straight front on each side of the short knee recess.
// Keep the outer edges on one datum, and leave the footwell open below the apron.
const straightEdgeZ = -.294;
const kneeEdgeZ = -.435;
const leftEdgeV17 = [[leftWallEdgeV10[0], straightEdgeZ], [leftShoulderV10[0], straightEdgeZ],
  [leftKneeEdge[0], kneeEdgeZ]];
const rightEdgeV17 = [[rightKneeEdge[0], kneeEdgeZ], [.38, straightEdgeZ], [.79, straightEdgeZ],
  [1.12, straightEdgeZ], [1.38, straightEdgeZ]];
const worktopV17 = [...deskV10.slice(0, 2), ...rightEdgeV17.toReversed(), ...leftEdgeV17.toReversed()];
const rightApronParts = /^right-(?:cabinet-apron-|apron-service-|under-desk-cabinet$|lower-service-door$|lower-handle$)/;
const rebuiltV17 = (id) => /^(?:assistant-|left-apron-knee-return$)/.test(id) || rightApronParts.test(id);
const v16Parts = new Map(recipeV16.nodes.map((node) => [node.geometry, node.id]));

export const recipeV17 = {
  ...recipeV16,
  nodes: [],
  geometries: [],
};
const leftApronV17 = apronPlane(leftEdgeV17[0], leftEdgeV17[1], apronTopV10, -.430, recipeV17);
const leftSeamL = leftApronV17.point(skirtLeftV10, -apronDepthV10);
const leftSeamR = leftApronV17.point(skirtRightV10, -apronDepthV10);
const leftLowerV17 = apronPlane([leftSeamL[0], leftSeamL[2]], [leftSeamR[0], leftSeamR[2]],
  leftSeamL[1] - .003, .042, recipeV17);
const rightCabinetInnerX = rightEdgeV17[2][0];

for (const geometry of recipeV16.geometries) {
  const id = v16Parts.get(geometry.id);
  if (id && geometry.id === `${id}-form` && rebuiltV17(id)) continue;
  if (id === "desk-with-knee-recess" || id === "desk-edge") {
    recipeV17.geometries.push({ ...geometry, contour: worktopV17 });
  } else if (id === "left-handset-cord") {
    const path = geometry.path.map((point) => leftApronV17.point(...apronV10.local(point)));
    recipeV17.geometries.push({ ...geometry, path });
  } else if (id === "left-slanted-cabinet-apron") {
    const contour = geometry.contour.map(([u, v]) => [v === 0 && u > 0 ? leftApronV17.width : u, v]);
    recipeV17.geometries.push({ ...geometry, contour });
  } else if (id === "right-cabinet-case") {
    recipeV17.geometries.push({ ...geometry, depth: 1.383 - rightCabinetInnerX });
  } else {
    recipeV17.geometries.push(geometry);
  }
}
for (const node of recipeV16.nodes) {
  if (rebuiltV17(node.id)) continue;
  if (upperLeftApron.test(node.id) && node.id !== "left-handset-cord") {
    recipeV17.nodes.push(transferFaceNode(node, apronV10, leftApronV17));
  } else if (lowerLeftApron.test(node.id)) {
    recipeV17.nodes.push(transferFaceNode(node, lowerCabinetV10, leftLowerV17));
  } else if (node.id === "right-cabinet-case") {
    recipeV17.nodes.push({ ...node, translation: [rightCabinetInnerX, 0, 0] });
  } else {
    recipeV17.nodes.push(node);
  }
}
addLeftKneeReturn(recipeV17, leftApronV17, leftEdgeV17.at(-1), leftSeamR);
addRightCabinet(recipeV17, rightEdgeV17);
seat(recipeV17, "assistant", seatLayoutV17.assistant);

const seatRowZ = seatLayoutV17.driver.z + .120;
export const seatLayoutV18 = {
  driver: { ...seatLayoutV17.driver, x: -.26, z: seatRowZ },
  assistant: { ...seatLayoutV17.assistant, z: seatRowZ },
};
export const recipeV18 = {
  ...recipeV17,
  nodes: recipeV17.nodes.filter(({ id }) => !/^(?:driver|assistant)-/.test(id)),
  geometries: recipeV17.geometries.filter(({ id }) => !/^(?:driver|assistant)-arm-support-/.test(id)),
};
for (const [name, placement] of Object.entries(seatLayoutV18)) seat(recipeV18, name, placement);

// Taper the worktop only outboard of the right cabinet's inner edge. The
// apron and service cover follow this same edge, leaving the knee recess intact.
const taperStartX = rightEdgeV17[2][0];
const outboardX = rightEdgeV17.at(-1)[0];
const rightEdgeV19 = rightEdgeV17.map(([x, z]) =>
  [x, z - .130 * Math.max(0, x - taperStartX) / (outboardX - taperStartX)]);
const worktopV19 = [...deskV10.slice(0, 2), ...rightEdgeV19.toReversed(), ...leftEdgeV17.toReversed()];
export const recipeV19 = {
  ...recipeV18,
  nodes: recipeV18.nodes.filter(({ id }) => !rightApronParts.test(id)),
  geometries: recipeV18.geometries.filter(({ id }) => !rightApronParts.test(id.replace(/-form$/, "")))
    .map((geometry) => /^(?:desk-with-knee-recess|desk-edge)-form$/.test(geometry.id)
      ? { ...geometry, contour: worktopV19 }
      : geometry),
};
addRightCabinet(recipeV19, rightEdgeV19);

// Fit the left end against the close-up of the instrument fascia. The narrow
// margin at the wall grows into the working surface towards the knee recess.
const leftEdgeV20 = [[leftWallEdgeV10[0], -.420], ...leftEdgeV17.slice(1)];
const worktopV20 = [...deskV10.slice(0, 2), ...rightEdgeV17.toReversed(), ...leftEdgeV20.toReversed()];
export const recipeV20 = { ...recipeV18, nodes: [], geometries: [] };
const apronV20 = apronPlane(leftEdgeV20[0], leftEdgeV20[1], apronTopV10, -.430, recipeV20);
const seamL20 = apronV20.point(skirtLeftV10, -apronDepthV10);
const seamR20 = apronV20.point(skirtRightV10, -apronDepthV10);
const lowerV20 = apronPlane([seamL20[0], seamL20[2]], [seamR20[0], seamR20[2]], seamL20[1] - .003, .042, recipeV20);
for (const geometry of recipeV18.geometries) {
  if (geometry.id === "left-apron-knee-return-form") continue;
  if (/^(?:desk-with-knee-recess|desk-edge)-form$/.test(geometry.id)) {
    recipeV20.geometries.push({ ...geometry, contour: worktopV20 });
  } else if (geometry.id === "left-slanted-cabinet-apron-form") {
    const contour = [[0, 0], [apronV20.width, 0], [skirtRightV10, -apronDepthV10], [skirtLeftV10, -apronDepthV10]];
    recipeV20.geometries.push({ ...geometry, contour });
  } else if (geometry.id === "left-handset-cord-form") {
    const path = geometry.path.map((point) => apronV20.point(...leftApronV17.local(point)));
    recipeV20.geometries.push({ ...geometry, path });
  } else {
    recipeV20.geometries.push(geometry);
  }
}
for (const node of recipeV18.nodes) {
  if (node.id === "left-apron-knee-return") continue;
  if (upperLeftApron.test(node.id) && node.id !== "left-handset-cord") {
    recipeV20.nodes.push(transferFaceNode(node, leftApronV17, apronV20));
  } else if (lowerLeftApron.test(node.id)) {
    recipeV20.nodes.push(transferFaceNode(node, leftLowerV17, lowerV20));
  } else {
    recipeV20.nodes.push(node);
  }
}
addLeftKneeReturn(recipeV20, apronV20, leftEdgeV20.at(-1), seamR20);

// In plan, the two outer fascia feet run along the neighboring worktop edge.
// The middle console still has a deeper working area and a knee recess.
function parallelEdgeZ([x0, z0], [x1, z1], gap) {
  const slope = (z1 - z0) / (x1 - x0);
  return (x) => z0 + slope * (x - x0) + gap * Math.hypot(1, slope);
}
const fasciaMarginV21 = .035;
const leftFootZ = parallelEdgeZ(leftEdgeV20[0], leftEdgeV20[1], -fasciaMarginV21);
const ventWallFootV21 = [ventWallFoot[0], ventWallFoot[1], leftFootZ(ventWallFoot[0])];
const ventFoldFootV21 = [gaugeFootV13[0], gaugeFootV13[1], leftFootZ(gaugeFootV13[0])];
const rightFootInner = [rightCheekInnerFoot[0], rightCheekInnerFoot[2]];
const rightFootOuter = [rightCheekOuterFoot[0], rightCheekOuterFoot[2]];
const rightOuterZ = parallelEdgeZ(rightFootInner, rightFootOuter, fasciaMarginV21);
const rightEdgeV21 = [rightEdgeV17[0], [rightEdgeV17[1][0], -.394],
  ...rightEdgeV17.slice(2).map(([x]) => [x, rightOuterZ(x)])];
const worktopV21 = [...deskV10.slice(0, 2), ...rightEdgeV21.toReversed(), ...leftEdgeV20.toReversed()];

export const recipeV21 = { ...recipeV20, geometries: [], nodes: [] };
const ventFootPlane = planeThrough(ventWallFootV21, ventFoldFootV21, ventWallTop, recipeV21);
const ventHeadAtFold = facePointAt(ventFootPlane, gaugeHeadV13[0], ventWallTop[1]);
const ventV21 = planeThrough(ventWallTop, ventHeadAtFold, ventWallFootV21, recipeV21);
const gaugeHeadV21 = facePointAt(ventV21, gaugeHeadV13[0], gaugeHeadV13[1]);
const gaugeInnerFoot = facePointAt(instrumentsV13, -.818, ventFoldFootV21[1]);
const gaugeFootPlane = planeThrough(ventFoldFootV21, gaugeInnerFoot, gaugeHeadV21, recipeV21);
const gaugeInnerHead = facePointAt(gaugeFootPlane, instrumentHead[0], gaugeHeadV21[1]);
const gaugeV21 = planeThrough(gaugeHeadV21, gaugeInnerHead, ventFoldFootV21, recipeV21);
const leftVentFaces = { previous: ventV11, fitted: ventV21 };
const leftGaugeFaces = { previous: instrumentsV13, fitted: gaugeV21 };
function leftFasciaFit(id) {
  if (ventContent.test(id)) return leftVentFaces;
  if (onInstrumentFaceV13(id)) return leftGaugeFaces;
}
for (const geometry of recipeV20.geometries) {
  const id = geometry.id.replace(/-form$/, "");
  if (rightApronParts.test(id)) continue;
  const fit = leftFasciaFit(id);
  if (id === "desk-with-knee-recess" || id === "desk-edge") {
    recipeV21.geometries.push({ ...geometry, contour: worktopV21 });
  } else if (fit) {
    const project = ([u, v]) => {
      const [x, y] = fit.previous.point(u, v);
      return fit.fitted.local(facePointAt(fit.fitted, x, y)).slice(0, 2);
    };
    recipeV21.geometries.push({ ...geometry, contour: geometry.contour.map(project),
      holes: geometry.holes.map((hole) => hole.map(project)) });
  } else if (id === "left-fascia-worktop-seam") {
    const path = [ventWallFootV21, ventFoldFootV21, gaugeInnerFoot].map(([x, , z]) =>
      [x, worktopHeight + .002, z + .002]);
    recipeV21.geometries.push({ ...geometry, path });
  } else if (id === "right-cabinet-case") {
    // The concealed case clears the inboard end of the fitted cabinet face.
    const contour = geometry.contour.map(([depth, y]) => [depth < .5 ? depth + .060 : depth, y]);
    recipeV21.geometries.push({ ...geometry, contour });
  } else {
    recipeV21.geometries.push(geometry);
  }
}
for (const node of recipeV20.nodes) {
  if (rightApronParts.test(node.id)) continue;
  const fit = leftFasciaFit(node.id);
  recipeV21.nodes.push(fit ? transferFaceNode(node, fit.previous, fit.fitted) : node);
}
addRightCabinet(recipeV21, rightEdgeV21);

// Both forward side windows share the right-hand profile in the wall's YZ plane.
const frontSideWindowPart = /^(?:window-(?:surround|rebate)|side-glass)$/;
const leftLiningV22 = { geometries: [], nodes: [] };
const leftWindowShiftV22 = windowShift.right - windowShift.left;
addSideLining(leftLiningV22, "left", [-1.055, .81, .058, 1.965], -1.382, -1.377,
  ([z, y]) => [z + leftWindowShiftV22, y], .068);

const rightWindowGeometries = new Map(recipeV21.geometries.filter(({ id }) => id.startsWith("right-"))
  .map((geometry) => [geometry.id, geometry]));
const rightWindowNodes = new Map(recipeV21.nodes.filter(({ id }) => id.startsWith("right-"))
  .map((node) => [node.id, node]));
const rightWindowOpening = rightWindowGeometries.get("right-side-glass-form").contour;

export const recipeV22 = {
  ...recipeV21,
  geometries: [
    ...recipeV21.geometries.filter(({ id }) => !id.startsWith("left-side-lining-")).map((geometry) => {
      const { id } = geometry;
      if (id === "left-side-wall-form") return { ...geometry, holes: [rightWindowOpening] };
      if (id.startsWith("left-") && frontSideWindowPart.test(id.slice(5, -5))) {
        return { ...rightWindowGeometries.get(`right-${id.slice(5)}`), id };
      }
      return geometry;
    }),
    ...leftLiningV22.geometries.map((geometry) => isLinerFace(geometry.id) ? { ...geometry, holes: [] } : geometry),
  ],
  nodes: [
    ...recipeV21.nodes.filter(({ id }) => !id.startsWith("left-side-lining-")).map((node) => {
      const { id } = node;
      if (!id.startsWith("left-")) return node;
      const part = id.slice(5);
      if (!frontSideWindowPart.test(part) && !part.startsWith("window-fastener-")) return node;
      const source = rightWindowNodes.get(`right-${part}`);
      const [x, y, z] = source.translation;
      // Side-wall polygons extrude toward -X on both sides.
      const depth = rightWindowGeometries.get(source.geometry)?.depth ?? 0;
      return { ...source, id, geometry: node.geometry, translation: [depth - x, y, z] };
    }),
    ...leftLiningV22.nodes.map((node) => isLinerFace(node.id) ? { ...node, material: "punched-side-lining" } : node),
  ],
};

export const dimensions = {
  source: "Estimates based on supplied photographs and video",
  nominalInteriorWidthMetres: 2.77,
  nominalFloorToCeilingMetres: 2.15,
  nominalFloorDepthMetres: 2.86,
};
