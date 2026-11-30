'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStage } from './stage';

/**
 * Daylight from one side, with shadows. A staged still can ask for a front
 * light instead: even light from everywhere and a little from the viewer's
 * side, no shadows, so an elevation reads like a drawing — the same
 * whichever way its wall faces, with the steel dark against the wall.
 */
/** A little even light on top of the surroundings, which light a wall less than a floor. */
const AMBIENT = 0.3;
/** The front light: mostly even light, which leaves bare steel darker than a painted wall. */
const FRONT = { ambient: 0.5, direct: 0.55 };

/**
 * What steel and lacquer reflect: a shop of nothing but light. Panels of
 * lamps in the ceiling, pale walls and a light floor, all of them glowing
 * rather than lit, so the picture does not depend on where the room lies.
 * It is also the fill light: every surface is lit by it from all sides.
 */
function shopOfLight(): THREE.Scene {
  const scene = new THREE.Scene();
  const glow = (strength: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(strength), side: THREE.BackSide });
  const wall = glow(1);
  // Seen from 2 m up in the middle: the ceiling fills everything above 27° or so,
  // which is where a table top or a shelf looks when it is seen from above.
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 7, 20), [wall, wall, glow(0.9), glow(0.8), wall, wall]);
  room.position.y = 1.5;
  scene.add(room);
  // The lamps: what a lacquered top shows as lights, and brushed steel as a soft sheen.
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(5) });
  for (const x of [-5.5, 0, 5.5]) {
    for (const z of [-5.5, 0, 5.5]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.05, 2.2), lamp);
      panel.position.set(x, 4.95, z);
      scene.add(panel);
    }
  }
  return scene;
}

/** How strongly the surroundings light the shop: with the sun, about what a white room gives. */
const SURROUNDINGS = 0.33;

/**
 * Gives the scene its surroundings, made once for each renderer. A metal
 * shows only what it reflects: without them it has nothing to show and
 * turns black.
 */
function Surroundings() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const shop = shopOfLight();
    const target = pmrem.fromScene(shop, 0.03);
    scene.environment = target.texture;
    scene.environmentIntensity = SURROUNDINGS;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
      shop.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        for (const m of [o.material].flat()) m.dispose();
      });
    };
  }, [gl, scene]);
  return null;
}

export function Lights() {
  const stage = useStage();
  const sun = useRef<THREE.DirectionalLight>(null);
  const front = useRef<THREE.DirectionalLight>(null);
  const ambient = useRef<THREE.AmbientLight>(null);
  const aim = useRef(new THREE.Vector3());
  useFrame(({ camera }) => {
    const staged = !!stage?.frontLight;
    if (sun.current) sun.current.visible = !staged;
    if (ambient.current) ambient.current.intensity = staged ? FRONT.ambient : AMBIENT;
    if (!front.current) return;
    front.current.visible = staged;
    if (!staged) return;
    // From behind the viewer, raised and a little to one side so edges still read.
    camera.getWorldDirection(aim.current);
    const side = new THREE.Vector3().crossVectors(aim.current, camera.up).normalize();
    front.current.position.copy(camera.position).addScaledVector(aim.current, -10).addScaledVector(camera.up, 4).addScaledVector(side, -3);
    front.current.target.position.copy(camera.position).addScaledVector(aim.current, 10);
    front.current.target.updateMatrixWorld();
  });
  return (
    <>
      <Surroundings />
      <ambientLight ref={ambient} intensity={AMBIENT} />
      <directionalLight
        ref={sun}
        position={[8, 14, 6]}
        intensity={1.4}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={15}
        shadow-camera-bottom={-15}
        // Without a bias, smooth curved surfaces (podiums, mannequins) get striped self-shadows.
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      {stage && <directionalLight ref={front} intensity={FRONT.direct} visible={false} />}
    </>
  );
}
