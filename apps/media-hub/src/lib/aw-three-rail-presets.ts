import type { MediaAwThreeScene } from "@acme/validators";

interface RailPreset {
  id: string;
  label: string;
  scene: MediaAwThreeScene;
  cameraId: string;
  timeSeconds: number;
}

// Camera setups from AW Three HXD2B v22 and the dual-track loop.
const hxd2bCab: MediaAwThreeScene = {
  version: 1,
  projectId: "cab-gestures",
  mapId: "hxd2b-0196",
  driver: "seated-crew",
  driverCount: 2,
  assistantPosture: "seated-crew",
  driverCaps: { primary: false, assistant: false },
  driverMotion: true,
  props: ["water-bottle", "clipboard", "cup"],
  seed: 42,
  lighting: "day",
  weather: { mode: "clear", intensity: 0.75 },
  cameras: [
    {
      id: "gesture-side",
      name: "副司机侧机位",
      position: [1.32, 1.9, -0.09],
      target: [0.42, 1.25, -0.36],
      up: [0, 1, 0],
      fov: 66,
    },
    {
      id: "rear",
      name: "后上方",
      position: [-0.97, 2.005, 1.36],
      target: [0.34, 1.04, -0.43],
      up: [0, 1, 0],
      fov: 66,
    },
  ],
};

const seatedGestures = [
  ["xcbzdz02", "双指向前"],
  ["xcbzdz07", "握拳斜上"],
  ["xcbzdz09", "握拳向上"],
] as const;

export const awThreeRailPresets: readonly RailPreset[] = [
  ...seatedGestures.map(([gesture, label]) => ({
    id: `hxd2b-${gesture}`,
    label: `HXD2B ${gesture} · ${label}（坐姿）`,
    cameraId: "gesture-side",
    timeSeconds: 1.2,
    scene: {
      ...hxd2bCab,
      driverProfiles: {
        primary: { gesture, gestureVariant: "standard" },
        assistant: { gesture: "idle", gestureVariant: "standard" },
      },
    },
  })),
  {
    id: "rail-forward-meet-station",
    label: "邻线对向会车 · 环线站台",
    cameraId: "station",
    timeSeconds: 17.5,
    scene: {
      version: 1,
      mapId: "rail-forward-meet",
      projectId: "long-range",
      driver: "none",
      driverCount: 0,
      driverMotion: false,
      trainSpeedsKmh: { own: 72, oncoming: 72 },
      weather: { mode: "clear", intensity: 0.75 },
      props: [],
      seed: 42,
      lighting: "day",
      cameras: [
        {
          id: "station",
          name: "车站站台",
          position: [-27, 18, -139],
          target: [2, 2, -201],
          up: [0, 1, 0],
          fov: 48,
          far: 1000,
        },
      ],
    },
  },
];
