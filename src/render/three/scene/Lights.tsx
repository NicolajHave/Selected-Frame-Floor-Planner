'use client';

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { useStage } from './stage';
import { SURROUNDINGS, hasSurroundings, shopOfLight } from './surroundings';

/**
 * Daylight from one side, with shadows. A staged still can ask for a front
 * light instead: even light from everywhere and a little from the viewer's
 * side, no shadows, so an elevation reads like a drawing — the same
 * whichever way its wall faces, with the steel dark against the wall.
 */
/**
 * The even light. With surroundings to reflect (see surroundings.ts) they
 * are the fill, and only a little is added, since they light a wall less
 * than a floor. Without them it is all there is: from everywhere, and a
 * sky from above.
 */
const EVEN = { reflecting: { ambient: 0.3, sky: 0 }, plain: { ambient: 0.75, sky: 0.5 } };
/** The front light: mostly even light, which leaves bare steel darker than a painted wall. */
const FRONT = { reflecting: { ambient: 0.5, sky: 0 }, plain: { ambient: 1.25, sky: 0.4 }, direct: 0.55 };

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
  const sky = useRef<THREE.HemisphereLight>(null);
  const aim = useRef(new THREE.Vector3());
  const kind = hasSurroundings() ? 'reflecting' : 'plain';
  useFrame(({ camera }) => {
    const staged = !!stage?.frontLight;
    if (sun.current) sun.current.visible = !staged;
    const even = staged ? FRONT[kind] : EVEN[kind];
    if (ambient.current) ambient.current.intensity = even.ambient;
    if (sky.current) sky.current.intensity = even.sky;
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
      {kind === 'reflecting' && <Surroundings />}
      <ambientLight ref={ambient} intensity={EVEN[kind].ambient} />
      {kind === 'plain' && <hemisphereLight ref={sky} args={['#FCFBF7', '#B8B2A4', EVEN.plain.sky]} />}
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
