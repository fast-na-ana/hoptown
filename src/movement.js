// Shared movement simulation for the local player and bots.
// Quake-style ground/air acceleration (bunny hops + air strafing), double jump, slide.
import { sin, cos, hypot } from './exact.js';
import { MOVE, PLAYER } from './config.js';

export function makeMoveState(pos = [0, 0, 0]) {
  return {
    pos: [...pos], vel: [0, 0, 0],
    onGround: false, height: PLAYER.height, crouching: false,
    sliding: false, slideTime: 0, slideCd: 0, slideArmed: false,
    jumpsLeft: 1, jumpPrev: false, crouchPrev: false,
    landedAt: 0, events: [],
    airTime: 0, groundJumped: false, kickT: 0,
    wallRun: false, wallN: null, wallT: 0, wallSide: 0, lastWall: null, wallKicked: null,
  };
}

export function emptyInput() {
  return { fwd: 0, right: 0, jump: false, crouch: false, yaw: 0, ads: false };
}

const tmpMin = [0, 0, 0], tmpMax = [0, 0, 0];
function boxOf(s, min = tmpMin, max = tmpMax, h = s.height) {
  const r = PLAYER.radius;
  min[0] = s.pos[0] - r; min[1] = s.pos[1]; min[2] = s.pos[2] - r;
  max[0] = s.pos[0] + r; max[1] = s.pos[1] + h; max[2] = s.pos[2] + r;
  return [min, max];
}

// Is there a tall wall right next to the player? Returns its outward normal [nx, nz] or null.
// Probes a thin slab on each side from knee to head height, so crates and rails do not count.
const wMin = [0, 0, 0], wMax = [0, 0, 0];
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function wallNear(s, world, prefer) {
  const r = PLAYER.radius, reach = 0.14;
  let best = null, bestScore = -Infinity;
  for (const [ax, az] of SIDES) {
    // slab just outside the player box on this side
    wMin[0] = ax > 0 ? s.pos[0] + r : ax < 0 ? s.pos[0] - r - reach : s.pos[0] - r * 0.6;
    wMax[0] = ax > 0 ? s.pos[0] + r + reach : ax < 0 ? s.pos[0] - r : s.pos[0] + r * 0.6;
    wMin[2] = az > 0 ? s.pos[2] + r : az < 0 ? s.pos[2] - r - reach : s.pos[2] - r * 0.6;
    wMax[2] = az > 0 ? s.pos[2] + r + reach : az < 0 ? s.pos[2] - r : s.pos[2] + r * 0.6;
    wMin[1] = s.pos[1] + 0.35; wMax[1] = s.pos[1] + 0.55;
    if (!world.overlaps(wMin, wMax)) continue;
    wMin[1] = s.pos[1] + 1.25; wMax[1] = s.pos[1] + 1.45;
    if (!world.overlaps(wMin, wMax)) continue;
    // the wall's normal points back at the player
    const n = [-ax, -az];
    const score = prefer ? -(prefer[0] * ax + prefer[1] * az) : 0;
    if (score > bestScore) { bestScore = score; best = n; }
  }
  return best;
}
const sameWall = (a, b) => a && b && a[0] === b[0] && a[1] === b[1];

function accelerate(vel, wx, wz, wishSpeed, accel, dt) {
  const cur = vel[0] * wx + vel[2] * wz;
  const add = wishSpeed - cur;
  if (add <= 0) return;
  let a = accel * wishSpeed * dt;
  if (a > add) a = add;
  vel[0] += a * wx; vel[2] += a * wz;
}

export function stepMovement(s, inp, dt, world) {
  s.events.length = 0;
  const sy = sin(inp.yaw), cy = cos(inp.yaw);
  // camera looks down -Z at yaw 0
  const fx = -sy, fz = -cy, rx = cy, rz = -sy;
  let wx = fx * inp.fwd + rx * inp.right, wz = fz * inp.fwd + rz * inp.right;
  const wl = hypot(wx, wz);
  if (wl > 1e-6) { wx /= wl; wz /= wl; } else { wx = 0; wz = 0; }

  const jumpPressed = inp.jump && !s.jumpPrev;
  const crouchPressed = inp.crouch && !s.crouchPrev;
  s.jumpPrev = inp.jump; s.crouchPrev = inp.crouch;
  if (crouchPressed) s.slideArmed = true;
  if (!inp.crouch) s.slideArmed = false;
  s.slideCd = Math.max(0, s.slideCd - dt);

  const hspeed = hypot(s.vel[0], s.vel[2]);

  // --- slide start
  if (s.onGround && !s.sliding && s.slideArmed && s.slideCd <= 0 && hspeed > MOVE.slideMinSpeed) {
    s.sliding = true; s.slideTime = 0; s.slideArmed = false; s.slideCd = MOVE.slideCooldown;
    const nx = s.vel[0] / hspeed, nz = s.vel[2] / hspeed;
    const target = Math.min(hspeed + MOVE.slideBoost, MOVE.groundSpeed + MOVE.slideBoost + 1.5);
    s.vel[0] = nx * target; s.vel[2] = nz * target;
    s.events.push('slide');
  }
  if (s.sliding) {
    s.slideTime += dt;
    if (!inp.crouch || hspeed < MOVE.slideEndSpeed || s.slideTime > MOVE.slideMaxTime && hspeed < MOVE.groundSpeed) s.sliding = false;
  }

  // --- crouch height (needs headroom to stand)
  const wantLow = inp.crouch || s.sliding;
  if (wantLow && !s.crouching) { s.crouching = true; s.height = PLAYER.crouchHeight; }
  else if (!wantLow && s.crouching) {
    const [mn, mx] = boxOf(s, tmpMin, tmpMax, PLAYER.height);
    if (!world.overlaps(mn, mx)) { s.crouching = false; s.height = PLAYER.height; }
  }

  // --- wall-run bookkeeping (before jumps so a jump can kick off the wall)
  s.airTime = s.onGround ? 0 : s.airTime + dt;
  s.kickT = s.onGround ? 0 : Math.max(0, s.kickT - dt);
  if (s.onGround) { s.groundJumped = false; s.lastWall = null; s.wallKicked = null; }
  const canWall = !inp.noWall && !s.onGround && !s.onLadder;
  const wall = canWall ? wallNear(s, world, s.wallRun ? [s.wallN[0], s.wallN[1]] : null) : null;
  if (s.wallRun) {
    const keep = wall && sameWall(wall, s.wallN) && inp.fwd > 0 && !inp.crouch && s.wallT < MOVE.wallRunTime && hspeed > 3.5;
    if (!keep) { s.wallRun = false; s.lastWall = s.wallN; s.events.push('wallrunEnd'); }
  } else if (wall && canWall && inp.fwd > 0 && !inp.crouch && hspeed > MOVE.wallRunMinSpeed && s.airTime > 0.08 && s.vel[1] < 7.5 && !sameWall(wall, s.lastWall)) {
    // run only when moving along the wall, not straight into it
    const into = -(s.vel[0] * wall[0] + s.vel[2] * wall[1]) / hspeed;
    const look = -(fx * wall[0] + fz * wall[1]);
    if (into < 0.8 && look < 0.9) {
      s.wallRun = true; s.wallN = wall; s.wallT = 0;
      // which side of the view the wall is on, for camera tilt (+1 = right)
      s.wallSide = (rx * -wall[0] + rz * -wall[1]) > 0 ? 1 : -1;
      s.vel[1] = Math.max(s.vel[1] * 0.35, 1.4);
      s.jumpsLeft = 1;
      s.events.push('wallrun');
    }
  }

  // --- jumping
  let jumped = false;
  const coyote = !s.onGround && !s.groundJumped && s.airTime < MOVE.coyoteTime && s.vel[1] <= 0.5 && !s.wallRun;
  if ((inp.jump && s.onGround) || (jumpPressed && coyote)) {
    s.vel[1] = MOVE.jumpVel; s.onGround = false; s.jumpsLeft = 1; jumped = true; s.groundJumped = true;
    if (s.sliding) { s.sliding = false; }
    s.events.push('jump');
  } else if (jumpPressed && (s.wallRun || (wall && s.jumpsLeft === 0 && !sameWall(wall, s.wallKicked)))) {
    // wall jump: kick away from the wall, keep most of the run speed, refresh the double jump
    const n = s.wallRun ? s.wallN : wall;
    s.vel[0] += n[0] * MOVE.wallJumpOut + (wl > 0 ? wx * MOVE.wallJumpFwd : 0);
    s.vel[2] += n[1] * MOVE.wallJumpOut + (wl > 0 ? wz * MOVE.wallJumpFwd : 0);
    s.vel[1] = Math.max(s.vel[1], MOVE.wallJumpUp);
    s.lastWall = n; s.wallKicked = n; s.wallRun = false; s.kickT = 0.45;
    s.jumpsLeft = 1; s.groundJumped = true;
    s.events.push('walljump');
  } else if (jumpPressed && !s.onGround && s.jumpsLeft > 0) {
    s.jumpsLeft = 0;
    s.vel[1] = Math.max(s.vel[1], MOVE.doubleJumpVel);
    if (wl > 0) { s.vel[0] += wx * MOVE.doubleJumpBoost; s.vel[2] += wz * MOVE.doubleJumpBoost; }
    s.events.push('djump');
  }

  // --- friction
  if (s.onGround && !jumped) {
    const sp = hypot(s.vel[0], s.vel[2]);
    if (sp > 0) {
      const fr = s.sliding ? MOVE.slideFriction : MOVE.friction;
      const control = s.sliding ? sp : Math.max(sp, MOVE.stopSpeed);
      const drop = control * fr * dt;
      const ns = Math.max(0, sp - drop) / sp;
      s.vel[0] *= ns; s.vel[2] *= ns;
    }
  }

  // --- acceleration
  if (s.onGround && !jumped) {
    if (!s.sliding) {
      let ws = s.crouching ? MOVE.crouchSpeed : MOVE.groundSpeed;
      if (inp.ads) ws *= MOVE.adsSpeedMul;
      if (inp.speedMul) ws *= inp.speedMul;
      if (wl > 0) accelerate(s.vel, wx, wz, ws, MOVE.groundAccel, dt);
    } else if (wl > 0) {
      // slight steering while sliding
      accelerate(s.vel, wx, wz, 1.0, 4, dt);
    }
  } else if (wl > 0) {
    accelerate(s.vel, wx, wz, MOVE.airWishCap, MOVE.airAccel, dt);
    // gentle air control when holding forward without strafing
    if (inp.fwd > 0 && Math.abs(inp.right) < 0.01 && s.kickT <= 0) {
      const sp = hypot(s.vel[0], s.vel[2]);
      if (sp > 0.5) {
        const dot = (s.vel[0] * wx + s.vel[2] * wz) / sp;
        if (dot > 0) {
          const k = MOVE.airControlFwd * dot * dot * dt;
          let nx = s.vel[0] / sp + wx * k, nz = s.vel[2] / sp + wz * k;
          const nl = hypot(nx, nz);
          s.vel[0] = nx / nl * sp; s.vel[2] = nz / nl * sp;
        }
      }
    }
  }

  // --- wall-run: hold speed along the wall, stick to it, fall slowly
  if (s.wallRun) {
    s.wallT += dt;
    const n = s.wallN;
    const vn = s.vel[0] * n[0] + s.vel[2] * n[1];
    s.vel[0] -= n[0] * (vn + 0.6); s.vel[2] -= n[1] * (vn + 0.6);   // remove push-off, press lightly in
    // run direction: along the wall, whichever way the view points
    let tx = -n[1], tz = n[0];
    if (tx * fx + tz * fz < 0) { tx = -tx; tz = -tz; }
    const along = s.vel[0] * tx + s.vel[2] * tz;
    if (along < MOVE.wallRunSpeed) { const a = Math.min(MOVE.wallRunSpeed - along, 14 * dt); s.vel[0] += tx * a; s.vel[2] += tz * a; }
  }

  // --- ladders: push toward the ladder to climb, away to let go, nothing to hang
  s.onLadder = false;
  if (world.ladders && !jumped) {
    const [mn, mx] = boxOf(s, tmpMin, tmpMax);
    for (const L of world.ladders) {
      if (mx[0] < L.min[0] || mn[0] > L.max[0] || mx[2] < L.min[2] || mn[2] > L.max[2] || mx[1] < L.min[1] || mn[1] > L.max[1]) continue;
      const toward = wx * L.dir[0] + wz * L.dir[1];
      if (toward < -0.2 || (s.onGround && toward <= 0.2)) break;
      s.vel[1] = toward > 0.2 ? 4.4 : inp.crouch ? -3.2 : 0;
      s.vel[0] *= 0.85; s.vel[2] *= 0.85;
      s.onLadder = true; s.onGround = false; s.jumpsLeft = 1;
      break;
    }
  }

  // --- gravity
  if ((!s.onGround || jumped) && !s.onLadder) {
    s.vel[1] -= MOVE.gravity * (s.wallRun ? MOVE.wallRunGravity : 1) * dt;
    if (s.wallRun && s.vel[1] < -MOVE.wallRunMaxFall) s.vel[1] = -MOVE.wallRunMaxFall;
  }

  // --- clamp horizontal speed
  const hs = hypot(s.vel[0], s.vel[2]);
  if (hs > MOVE.maxHorizSpeed) { const k = MOVE.maxHorizSpeed / hs; s.vel[0] *= k; s.vel[2] *= k; }

  // --- collide & move
  const wasGround = s.onGround;
  const [mn, mx] = boxOf(s, [0, 0, 0], [0, 0, 0]);
  const dx = s.vel[0] * dt, dz = s.vel[2] * dt;

  // try normal horizontal move
  const a0 = [...mn], a1 = [...mx];
  const rx1 = world.sweepAxis(a0, a1, 0, dx);
  const rz1 = world.sweepAxis(a0, a1, 2, dz);
  let useMin = a0, useMax = a1, hitX = rx1.hit, hitZ = rz1.hit;

  // ledge mantle: in the air (not rising fast) we may climb a bit more than a stair step
  const airborneMantle = !wasGround && s.vel[1] < 4 && (wx !== 0 || wz !== 0);
  if ((rx1.hit || rz1.hit) && (wasGround || s.vel[1] <= 0.5 || airborneMantle)) {
    // stepped move: up, across, down
    const b0 = [...mn], b1 = [...mx];
    const up = world.sweepAxis(b0, b1, 1, wasGround ? PLAYER.stepHeight : PLAYER.mantleHeight);
    const rx2 = world.sweepAxis(b0, b1, 0, dx);
    const rz2 = world.sweepAxis(b0, b1, 2, dz);
    const down = world.sweepAxis(b0, b1, 1, -up.moved);
    const d1 = hypot(a0[0] - mn[0], a0[2] - mn[2]);
    const d2 = hypot(b0[0] - mn[0], b0[2] - mn[2]);
    // only accept if we land on something (down hit) or were airborne going down
    if (d2 > d1 + 1e-4 && (down.hit || !wasGround)) {
      useMin = b0; useMax = b1; hitX = rx2.hit; hitZ = rz2.hit;
      if (b0[1] > mn[1] + 0.05) { s.events.push(wasGround ? 'step' : 'mantle'); if (!wasGround) { s.vel[1] = Math.max(0, s.vel[1]); } }
    }
  }
  if (hitX) s.vel[0] = 0;
  if (hitZ) s.vel[2] = 0;

  // vertical
  const ry = world.sweepAxis(useMin, useMax, 1, s.vel[1] * dt);
  s.onGround = false;
  if (ry.hit) {
    if (s.vel[1] < 0) {
      s.onGround = true;
      if (!wasGround) { s.events.push('land'); s.landSpeed = -s.vel[1]; }
    }
    s.vel[1] = 0;
  } else if (wasGround && !jumped && s.vel[1] <= 0) {
    // snap down stairs / small drops
    const t0 = [...useMin], t1 = [...useMax];
    const snap = world.sweepAxis(t0, t1, 1, -PLAYER.stepHeight);
    if (snap.hit) { useMin[1] = t0[1]; useMax[1] = t1[1]; s.onGround = true; s.vel[1] = 0; }
  }
  if (s.onGround) { s.jumpsLeft = 1; if (s.wallRun) { s.wallRun = false; s.events.push('wallrunEnd'); } }

  s.pos[0] = useMin[0] + PLAYER.radius;
  s.pos[1] = useMin[1];
  s.pos[2] = useMin[2] + PLAYER.radius;

  // --- jump pads
  for (const p of world.pads) {
    if (s.pos[0] > p.min[0] && s.pos[0] < p.max[0] && s.pos[2] > p.min[2] && s.pos[2] < p.max[2] &&
        s.pos[1] >= p.min[1] - 0.05 && s.pos[1] < p.max[1] + 0.3) {
      s.vel[0] = p.vel[0]; s.vel[1] = p.vel[1]; s.vel[2] = p.vel[2];
      s.onGround = false; s.jumpsLeft = 1; s.sliding = false; s.wallRun = false;
      s.events.push('pad');
    }
  }
}

// Place a box at pos; if it overlaps, try nudging upward. Returns adjusted pos or null.
export function findFreeSpot(world, pos, height = PLAYER.height) {
  const r = PLAYER.radius;
  for (let lift = 0; lift <= 1.6; lift += 0.2) {
    for (const [ox, oz] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      const p = [pos[0] + ox, pos[1] + lift, pos[2] + oz];
      if (!world.overlaps([p[0] - r, p[1], p[2] - r], [p[0] + r, p[1] + height, p[2] + r])) return p;
    }
  }
  return null;
}
