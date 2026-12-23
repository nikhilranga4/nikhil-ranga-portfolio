import { useEffect, useMemo } from "react";
import { RBox as RoundedBox } from "./geometry";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import { useGLTF, useTexture } from "@react-three/drei";
import { DOOR } from "./Corridor";
import { bake, reflections, type Box, type Emitter, type Surface } from "./bake";
import { codeTexture, radialTexture } from "./textures";

/** Interior bounds: the room runs from the back of the corridor wall to the window wall. */
export const ROOM = { halfW: 3.4, back: -8, height: 3.2 };
/** The window in the back wall (the glass that breaks; see GlassWindow) */
export const WINDOW = { x0: -2.4, x1: 2.4, y0: 0.8, y1: 2.9 };
const FRONT = -DOOR.wall;
const LENGTH = FRONT - ROOM.back;
const MID_Z = (FRONT + ROOM.back) / 2;

// Models and surfaces: Poly Haven (CC0), textures shrunk for the web
const MODELS = {
  chair: "modern_arm_chair_01",
  desk: "metal_office_desk",
  lamp: "desk_lamp_arm_01",
  plant: "potted_plant_02",
  pot: "potted_plant_04",
  books: "book_encyclopedia_set_01",
} as const;
const url = (name: string) => `/models/room/${name}/${name}.gltf`;
const surface = (name: string) => [`/textures/room/${name}-diff.jpg`, `/textures/room/${name}-nor.jpg`, `/textures/room/${name}-rough.jpg`];
Object.values(MODELS).forEach((name) => useGLTF.preload(url(name)));

interface PropProps {
  model: THREE.Object3D;
  position: [number, number, number];
  rotation?: number;
  scale?: number | [number, number, number];
}

/** One placed copy of a model (geometry and materials are shared). */
function Prop({ model, position, rotation = 0, scale = 1 }: PropProps) {
  const copy = useMemo(() => model.clone(true), [model]);
  return <primitive object={copy} position={position} rotation={[0, rotation, 0]} scale={scale} />;
}

function Shelves({ side, ledColor, books, pot }: { side: 1 | -1; ledColor: THREE.Material; books: THREE.Object3D; pot: THREE.Object3D }) {
  const x = side * (ROOM.halfW - 0.2);
  // [shelf height, position along the wall]; the right side is barely in view
  const sets = side < 0 ? [[0.92, -2.4], [0.92, -4.4], [1.52, -3.3], [2.12, -2.2], [2.12, -4.6]] : [[0.92, -3], [1.52, -4.2]];
  return (
    <group>
      {[0.9, 1.5, 2.1].map((y) => (
        <group key={y}>
          <mesh position={[x, y, -3.55]}>
            <boxGeometry args={[0.36, 0.035, 3.9]} />
            <meshStandardMaterial color="#1b2224" roughness={0.6} />
          </mesh>
          <mesh material={ledColor} position={[x - side * 0.16, y - 0.025, -3.55]}>
            <boxGeometry args={[0.015, 0.012, 3.85]} />
          </mesh>
        </group>
      ))}
      {sets.map(([y, z]) => (
        <Prop key={`${y}${z}`} model={books} position={[x, y + 0.018, z]} rotation={-side * (Math.PI / 2)} scale={1.15} />
      ))}
      <Prop model={pot} position={[x, 1.52, -2.0]} />
      <Prop model={pot} position={[x, 2.12, -3.4]} />
      <Prop model={pot} position={[x, 0.92, -5.1]} />
    </group>
  );
}

// ── Baked light ─────────────────────────────────────────────────────────────

const H = ROOM.height;
const W = ROOM.halfW;
/** What casts shadows: desk top and legs, monitors, chair, shelves */
const BLOCKERS: Box[] = [
  [[-1.28, 0.73, -6.9], [1.28, 0.79, -6.1]],
  [[-1.25, 0.1, -6.88], [-0.7, 0.73, -6.12]],
  [[1.2, 0, -6.88], [1.27, 0.73, -6.12]],
  [[-1.03, 0.93, -6.75], [-0.03, 1.55, -6.64]],
  [[0.03, 0.93, -6.75], [1.03, 1.55, -6.64]],
  [[0.5, 0.2, -5.7], [1.2, 0.55, -5.0]],
  [[0.6, 0.55, -5.15], [1.25, 0.95, -4.95]],
  [[-W, 0.88, -5.5], [-W + 0.36, 0.92, -1.6]],
  [[W - 0.36, 0.88, -5.5], [W, 0.92, -1.6]],
];

const roomLights = (neonA: string, neonB: string): Emitter[] => [
  // Window, the two screens, the lamp, the ceiling coves
  { at: [0, 1.85, -7.9], u: [2.4, 0, 0], v: [0, 1.05, 0], color: "#6f93c9", power: 5 },
  { at: [-0.53, 1.25, -6.62], u: [0.45, 0, 0], v: [0, 0.26, 0], color: "#8fe9df", power: 1.6 },
  { at: [0.53, 1.25, -6.62], u: [0.45, 0, 0], v: [0, 0.26, 0], color: "#8fe9df", power: 1.6 },
  { at: [0.92, 1.3, -6.6], color: neonB, power: 2.4 },
  { at: [-W + 0.15, H - 0.12, -4], v: [0, 0, 3.5], color: neonA, power: 2.6 },
  { at: [W - 0.15, H - 0.12, -4], v: [0, 0, 3.5], color: neonA, power: 2.6 },
];

const SURFACES: Record<"left" | "right" | "ceiling" | "floor", Surface> = {
  left: { at: [-W, H / 2, MID_Z], u: [0, 0, -LENGTH / 2], v: [0, H / 2, 0], n: [1, 0, 0] },
  right: { at: [W, H / 2, MID_Z], u: [0, 0, LENGTH / 2], v: [0, H / 2, 0], n: [-1, 0, 0] },
  ceiling: { at: [0, H, MID_Z], u: [W, 0, 0], v: [0, 0, LENGTH / 2], n: [0, -1, 0] },
  floor: { at: [0, 0, MID_Z], u: [W, 0, 0], v: [0, 0, -LENGTH / 2], n: [0, 1, 0] },
};

interface RoomProps {
  neonA: string;
  neonB: string;
}

export function Room({ neonA, neonB }: RoomProps) {
  const textures = useMemo(
    () => ({
      codeA: codeTexture(8),
      codeB: codeTexture(17),
      glow: radialTexture("rgba(255,255,255,0.9)", "rgba(255,255,255,0)"),
    }),
    []
  );
  useEffect(() => () => Object.values(textures).forEach((t) => t.dispose()), [textures]);
  const plaster = useTexture(surface("plastered_wall"));
  const planks = useTexture(surface("wood_floor_deck"));
  useMemo(() => {
    for (const [set, x, y] of [[plaster, 4, 2], [planks, 3, 4]] as const) {
      set.forEach((t) => {
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(x, y);
        t.anisotropy = 8;
      });
      set[0].colorSpace = THREE.SRGBColorSpace;
    }
  }, [plaster, planks]);

  const loaded = useGLTF(Object.values(MODELS).map(url)) as unknown as { scene: THREE.Group }[];
  const models = useMemo(() => Object.fromEntries(Object.keys(MODELS).map((key, i) => [key, loaded[i].scene])) as Record<keyof typeof MODELS, THREE.Group>, [loaded]);

  const mats = useMemo(
    () => ({
      led: new THREE.MeshBasicMaterial({ color: new THREE.Color(neonA).lerp(new THREE.Color("#ffffff"), 0.3), toneMapped: false }),
      bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(neonB).lerp(new THREE.Color("#ffffff"), 0.6), toneMapped: false }),
      screenA: new THREE.MeshBasicMaterial({ map: textures.codeA, toneMapped: false }),
      screenB: new THREE.MeshBasicMaterial({ map: textures.codeB, toneMapped: false }),
      // Soft additive halos stand in for bloom around the screens and the bulb
      screenGlow: new THREE.MeshBasicMaterial({ map: textures.glow, color: "#8fe9df", transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      bulbGlow: new THREE.MeshBasicMaterial({ map: textures.glow, color: neonB, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      wall: new THREE.MeshStandardMaterial({ map: plaster[0], normalMap: plaster[1], roughnessMap: plaster[2], color: "#33494c" }),
      floor: new THREE.MeshStandardMaterial({ map: planks[0], normalMap: planks[1], roughnessMap: planks[2], color: "#8fa0a0" }),
      dark: new THREE.MeshStandardMaterial({ color: "#15191b", roughness: 0.32, metalness: 0.6 }),
    }),
    [textures, plaster, planks, neonA, neonB]
  );
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);

  // One wall material per surface, each carrying its own baked light
  const lit = useMemo(() => {
    const lights = roomLights(neonA, neonB);
    const make = (surface: Surface) => {
      const m = mats.wall.clone();
      m.lightMap = bake(surface, lights, BLOCKERS, "#2b3d40");
      m.lightMapIntensity = 2.6;
      return m;
    };
    const floor = mats.floor.clone();
    floor.lightMap = bake(SURFACES.floor, lights, BLOCKERS, "#2b3d40", 96);
    floor.lightMapIntensity = 2.6;
    return {
      left: make(SURFACES.left),
      right: make(SURFACES.right),
      ceiling: make(SURFACES.ceiling),
      floor,
    };
  }, [mats, neonA, neonB]);
  useEffect(
    () => () =>
      Object.values(lit).forEach((m) => {
        m.lightMap?.dispose();
        m.dispose();
      }),
    [lit]
  );

  const gl = useThree((s) => s.gl);
  const env = useMemo(() => reflections(gl, roomLights(neonA, neonB), [0, 1.3, -4]), [gl, neonA, neonB]);
  useEffect(() => () => env.dispose(), [env]);
  useMemo(() => {
    mats.dark.envMap = env.texture;
    // The models reflect the room too, not the sky of the road scene
    Object.values(models).forEach((model) =>
      model.traverse((o) => {
        const material = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (material) material.envMap = env.texture;
      })
    );
  }, [mats, models, env]);

  const deskZ = -6.5;

  return (
    <group>
      {/* Shell */}
      {[-1, 1].map((s) => (
        <mesh key={s} material={s < 0 ? lit.left : lit.right} position={[s * ROOM.halfW, ROOM.height / 2, MID_Z]} rotation={[0, -s * (Math.PI / 2), 0]}>
          <planeGeometry args={[LENGTH, ROOM.height]} />
        </mesh>
      ))}
      <mesh material={lit.floor} position={[0, 0.004, MID_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ROOM.halfW * 2, LENGTH]} />
      </mesh>
      <mesh material={lit.ceiling} position={[0, ROOM.height, MID_Z]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[ROOM.halfW * 2, LENGTH]} />
      </mesh>
      {/* Back wall around the window (an opening: the glass and the view are GlassWindow's) */}
      <mesh material={mats.wall} position={[0, WINDOW.y0 / 2, ROOM.back]}>
        <planeGeometry args={[ROOM.halfW * 2, WINDOW.y0]} />
      </mesh>
      <mesh material={mats.wall} position={[0, (WINDOW.y1 + ROOM.height) / 2, ROOM.back]}>
        <planeGeometry args={[ROOM.halfW * 2, ROOM.height - WINDOW.y1]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} material={mats.wall} position={[s * (WINDOW.x1 + ROOM.halfW) / 2, (WINDOW.y0 + WINDOW.y1) / 2, ROOM.back]}>
          <planeGeometry args={[ROOM.halfW - WINDOW.x1, WINDOW.y1 - WINDOW.y0]} />
        </mesh>
      ))}
      {/* Window frame and mullions */}
      {[-2.4, -0.8, 0.8, 2.4].map((x) => (
        <mesh key={x} material={mats.dark} position={[x, 1.85, ROOM.back + 0.05]}>
          <boxGeometry args={[0.07, 2.18, 0.06]} />
        </mesh>
      ))}
      {[0.8, 2.9].map((y) => (
        <mesh key={y} material={mats.dark} position={[0, y, ROOM.back + 0.05]}>
          <boxGeometry args={[4.87, 0.07, 0.06]} />
        </mesh>
      ))}
      {/* Ceiling LED coves */}
      {[-1, 1].map((s) => (
        <mesh key={s} material={mats.led} position={[s * (ROOM.halfW - 0.05), ROOM.height - 0.04, MID_Z]}>
          <boxGeometry args={[0.02, 0.02, LENGTH]} />
        </mesh>
      ))}

      <Shelves side={-1} ledColor={mats.led} books={models.books} pot={models.pot} />
      <Shelves side={1} ledColor={mats.led} books={models.books} pot={models.pot} />

      {/* Desk */}
      <group position={[0, 0, deskZ]}>
        <Prop model={models.desk} position={[0, 0, 0]} scale={[1.28, 1, 1]} />

        {/* Two monitors full of code */}
        {(
          [
            [-0.53, 0.13, mats.screenA],
            [0.53, -0.13, mats.screenB],
          ] as const
        ).map(([x, ry, screen], i) => (
          <group key={i} position={[x, 1.24, -0.18]} rotation={[0, ry, 0]}>
            <RoundedBox args={[1.02, 0.62, 0.04]} radius={0.015} smoothness={3} material={mats.dark} />
            <mesh material={screen} position={[0, 0.01, 0.021]}>
              <planeGeometry args={[0.96, 0.56]} />
            </mesh>
            <mesh material={mats.screenGlow} position={[0, 0.01, 0.05]} scale={[1.9, 1.3, 1]}>
              <planeGeometry args={[1, 1]} />
            </mesh>
            <mesh material={mats.dark} position={[0, -0.38, -0.04]}>
              <boxGeometry args={[0.05, 0.2, 0.03]} />
            </mesh>
          </group>
        ))}
        <mesh material={mats.dark} position={[0, 0.8, -0.2]}>
          <boxGeometry args={[0.5, 0.02, 0.16]} />
        </mesh>

        {/* Keyboard with an underglow, mouse and mug */}
        <RoundedBox args={[0.66, 0.03, 0.21]} radius={0.01} smoothness={2} position={[0, 0.805, 0.17]} material={mats.dark} />
        <mesh material={mats.led} position={[0, 0.79, 0.28]}>
          <boxGeometry args={[0.6, 0.006, 0.006]} />
        </mesh>
        <RoundedBox args={[0.06, 0.025, 0.1]} radius={0.012} smoothness={2} position={[0.48, 0.8, 0.18]} material={mats.dark} />
        <mesh position={[0.75, 0.84, 0.05]}>
          <cylinderGeometry args={[0.045, 0.04, 0.1, 16]} />
          <meshLambertMaterial color="#d9d4cc" />
        </mesh>

        {/* Desk lamp */}
        <Prop model={models.lamp} position={[1.08, 0.79, -0.18]} rotation={-0.5} />
        <mesh material={mats.bulbGlow} position={[0.86, 1.28, 0.1]} scale={0.45}>
          <planeGeometry args={[1, 1]} />
        </mesh>
        <pointLight position={[0.86, 1.25, 0.1]} color={neonB} intensity={4} distance={5} decay={1.6} />

        <Prop model={models.pot} position={[-1.05, 0.79, -0.15]} />
      </group>

      {/* Armchair, turned toward the door */}
      <Prop model={models.chair} position={[0.85, 0, deskZ + 1.15]} rotation={0.5} scale={0.95} />

      <Prop model={models.plant} position={[-2.75, 0, -7.3]} scale={1.5} />
      <Prop model={models.plant} position={[2.7, 0, -7.2]} rotation={2} scale={1.3} />

      {/* One fill light for the room (plus the lamp): the screens, LEDs and city are unlit
          emissive surfaces with additive halos, so they glow without costing lights. */}
      <pointLight position={[0, 2.5, -4.8]} color="#7fd6d8" intensity={9} distance={9} decay={1.3} />
    </group>
  );
}
