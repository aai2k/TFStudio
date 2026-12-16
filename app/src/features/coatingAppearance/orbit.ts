import { at, dot, scale, type Vec3 } from './rays.js';

export type OrbitAxis = 'free' | 'x' | 'y' | 'z';
export interface ViewAngles { yawDeg: number; pitchDeg: number; rollDeg: number }
export const radians = (deg: number) => deg * Math.PI / 180;
// Avoid showing roundoff such as 59.99999999999999° in the camera controls.
const degrees = (rad: number) => Number((rad * 180 / Math.PI).toFixed(12));

/** Right-handed rotation about a fixed scene axis. */
export function rotationAbout(axis: Exclude<OrbitAxis, 'free'>, angleDeg: number): (v: Vec3) => Vec3 {
  if (angleDeg === 0) return v => v;
  const c = Math.cos(radians(angleDeg)), s = Math.sin(radians(angleDeg));
  if (axis === 'x') return ([x, y, z]) => [x, c * y - s * z, s * y + c * z];
  if (axis === 'y') return ([x, y, z]) => [c * x + s * z, y, -s * x + c * z];
  return ([x, y, z]) => [c * x - s * y, s * x + c * y, z];
}

/** Camera or lamp axes expressed in the part's coordinates. The front normal tilts toward +Y. */
export function directionFrame(azimuth: number, elevation: number, sampleTiltDeg = 0, rollDeg = 0) {
  const az = radians(azimuth), el = radians(elevation), roll = radians(rollDeg);
  const x = Math.sin(az), z = Math.cos(az), y = Math.sin(el), horizontal = Math.cos(el);
  const right: Vec3 = [z, 0, -x], up: Vec3 = [-x * y, horizontal, -z * y];
  const toPart = rotationAbout('x', sampleTiltDeg);
  return {
    forward: toPart([x * horizontal, y, z * horizontal]),
    right: toPart(at(scale(right, Math.cos(roll)), up, Math.sin(roll))),
    up: toPart(at(scale(up, Math.cos(roll)), right, -Math.sin(roll))),
  };
}

function anglesFromFrame(forward: Vec3, right: Vec3, poleYaw: number): ViewAngles {
  const horizontal = Math.hypot(forward[0], forward[2]);
  // At a pole yaw is arbitrary. Carry the stored yaw and recover the orientation from right.
  const yawDeg = horizontal < 1e-12 ? poleYaw : degrees(Math.atan2(forward[0], forward[2]));
  const pitchDeg = degrees(Math.atan2(forward[1], horizontal));
  const upright = directionFrame(yawDeg, pitchDeg);
  return { yawDeg, pitchDeg, rollDeg: degrees(Math.atan2(dot(right, upright.up), dot(right, upright.right))) };
}

export function rotateLockedView(view: ViewAngles, axis: Exclude<OrbitAxis, 'free'>, deltaDeg: number): ViewAngles {
  const { forward, right } = directionFrame(view.yawDeg, view.pitchDeg, 0, view.rollDeg);
  const rotate = rotationAbout(axis, deltaDeg);
  return anglesFromFrame(rotate(forward), rotate(right), view.yawDeg);
}

/** Rotate in the plane of the drag and the eye, using the screen axes at pointer down. */
export function rotateFreeView(view: ViewAngles, dxDeg: number, dyDeg: number): ViewAngles {
  const { yawDeg, pitchDeg, rollDeg } = view;
  const angle = Math.hypot(dxDeg, dyDeg);
  if (!angle) return { yawDeg, pitchDeg, rollDeg };
  const { forward, right, up } = directionFrame(yawDeg, pitchDeg, 0, rollDeg);
  const x = dxDeg / angle;
  const drag = at(scale(right, x), up, -dyDeg / angle);
  const c = Math.cos(radians(angle)), s = Math.sin(radians(angle));
  // Orbit the eye opposite the drag so the near side of the part follows the pointer.
  const nextForward = at(scale(forward, c), drag, -s);
  const nextRight = at(at(right, drag, x * (c - 1)), forward, x * s);
  return anglesFromFrame(nextForward, nextRight, yawDeg);
}
