'use strict';

const assert = require('node:assert/strict');
const { CueBall, Ball, ballDiameter, table, stepBalls, predictShot,
        throwRatio, rollingRatio } = require('./load.cjs');
const close = (a, b, tolerance = 1e-7) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

// A frozen, head-on hit isolates speed and sidespin from pre-impact travel.
function throwAngle(power, x, y = 0) {
  const cue = new CueBall(300, 225);
  const red = new Ball({ x: 300 + ballDiameter, y: 225 });
  const paths = predictShot([cue, red], Math.PI, power, { object: true }, { x, y });
  const { from, to } = paths[0];
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  cue.shoot(Math.PI, power / 100, { x, y });
  stepBalls([cue, red]);
  close(angle, Math.atan2(red.vy, red.vx));
  return angle * 180 / Math.PI;
}

for (const x of [0, 0.1, 0.25]) close(throwAngle(14, x), throwAngle(100, x));
const peak = Math.atan(0.055) * 180 / Math.PI;
close(throwAngle(14, 0.5), -peak);
close(throwAngle(14, -0.5), peak);
assert.ok(Math.abs(throwAngle(14, 1)) < peak);
assert.ok(Math.abs(throwAngle(43, 0.5)) < peak);
assert.ok(Math.abs(throwAngle(100, 0.5)) < Math.abs(throwAngle(43, 0.5)));
close(throwAngle(100, 1), -0.4, 0.02);
close(throwAngle(43, 0.5, -0.7), throwAngle(43, 0.5, 0.7));
assert.ok(Math.abs(throwAngle(43, 0.5, 0.7)) < Math.abs(throwAngle(43, 0.5)));

// A 30° cut has a tangential fraction of 0.5. A 40% outside tip
// offset cancels slip. More outside spin reverses the throw.
const normal = Math.sqrt(0.75);
close(throwRatio(normal, 0.5, 0.4, 0, 1), 0);
assert.ok(throwRatio(normal, 0.5, 0, 0, 1) > 0);
assert.ok(throwRatio(normal, 0.5, 0.6, 0, 1) < 0);
for (let cut = -89; cut <= 89; cut++) {
  const a = cut * Math.PI / 180;
  for (let i = -20; i <= 20; i++) {
    for (const roll of [-1.25, 0, 1]) {
      for (const speed of [0.1, 0.447, 1.34, 3.13]) {
        const ratio = throwRatio(Math.cos(a), Math.sin(a), i / 20, roll, speed);
        assert.ok(Math.abs(ratio) <= 0.055);
      }
    }
  }
}

// A center strike slides for 12 v² / (49 μg). A draw shot passes through
// zero rotation before picking up forward roll. Overspin settles from above.
const g = 9.81, mu = 0.15;
close(rollingRatio(2, 0, 12 * 4 / (49 * mu * g)), 1);
close(rollingRatio(2, -1.25, 0.375 * 4 / (mu * g)), 0);
close(rollingRatio(2, -1.25, 2), 1);
assert.ok(rollingRatio(2, 1.25, 0.02) > 1);
close(rollingRatio(2, 1.25, 1), 1);

function atImpact(power, x, y, distance) {
  const cue = new CueBall(55, 180);
  const red = new Ball({ x: 55 + distance + ballDiameter, y: 180 });
  cue.shoot(Math.PI, power / 100, { x, y });
  let result;
  for (let i = 0; i < 500 && !result; i++) {
    stepBalls([cue, red], (kind, b) => {
      if (b === cue && kind === 'ball') result = { roll: b.followSpin, side: b.sideSpin };
    });
  }
  assert.ok(result);
  return result;
}
for (const power of [25, 50, 75, 100]) close(atImpact(power, 0, 0, 760).roll, 1);
assert.ok(atImpact(100, 0, 0, 80).roll < atImpact(50, 0, 0, 80).roll);
assert.ok(atImpact(100, 0, -1, 150).roll < 0);
assert.ok(atImpact(30, 0, -1, 150).roll > 0);
const short = atImpact(60, 0.8, 0, 20).side;
const long = atImpact(60, 0.8, 0, 700).side;
assert.ok(short < 0.8 && long > 0 && long < short);
assert.ok(long < atImpact(100, 0.8, 0, 700).side);
close(atImpact(60, -0.8, 0, 700).side, -long);
close(atImpact(30, 0.05, 0, 650).side, 0);

// Measure follow along the line of centers at contact. A cut also leaves
// sideways motion, even when the cue has no forward roll.
function cueTravel([cx, cy, x, y, slope], power, spin) {
  const cue = new CueBall(cx, cy);
  const balls = [cue, new Ball({ x, y })];
  const aim = Math.atan2(-slope, -1);
  const guides = { first: true, deflection: true, object: true, objectBank: true };
  const paths = predictShot(balls, aim, power, guides, spin);
  const path = paths.find(p => p.name === 'deflection');
  assert.equal(path.end, 'stop');
  assert.equal(paths.find(p => p.name === 'object').end, 'rail');

  cue.shoot(aim, power / 100, spin);
  for (let i = 0; i < 500 && cue.isMoving(); i++) stepBalls(balls);
  assert.ok(!cue.isMoving());
  close(cue.x, path.to.x);
  close(cue.y, path.to.y);
  const nx = (x - path.from.x) / ballDiameter;
  const ny = (y - path.from.y) / ballDiameter;
  const dx = cue.x - path.from.x;
  const dy = cue.y - path.from.y;
  return { forward: dx * nx + dy * ny, sideways: dy * nx - dx * ny,
           bankEnd: paths.find(p => p.name === 'objectBank').end };
}

// Nearly straight 19% shot. Strong draw should leave very little follow.
const soft = [175.506, 109.159, 297.024, 112.116, 0.03055];
for (let power = 17; power <= 22; power++) {
  const distances = [-1, -0.9, -0.5, 0, 0.5, 1].map(y => cueTravel(soft, power, { x: 0, y }).forward);
  for (let i = 1; i < distances.length; i++) assert.ok(distances[i] > distances[i - 1]);
  assert.ok(Math.abs(distances[0]) < 2 * ballDiameter);
}
const bottom = cueTravel(soft, 19, { x: 0.15, y: -Math.sqrt(1 - 0.15 ** 2) });
assert.ok(bottom.forward > 0 && bottom.forward < ballDiameter);
const top = cueTravel(soft, 19, { x: -0.12, y: Math.sqrt(1 - 0.12 ** 2) });
close(top.forward, 169.12919, 0.001); // Previous topspin result.

// The 36% shot is a slight cut. The red ball should still bank twice.
const cut = [216.08897, 208.86006, 360.38925, 155.11585, -0.36025];
const draw = { x: 0.065, y: -Math.sqrt(1 - 0.065 ** 2) };
const stun = cueTravel(cut, 36, draw);
assert.ok(Math.abs(stun.forward) < ballDiameter / 4);
assert.ok(stun.sideways > 0);
assert.equal(stun.bankEnd, 'rail');
close(cueTravel(cut, 36, { x: 0, y: 1 }).forward, 366.21139, 0.01);
const straight = [216, 200, 216 + 135 + ballDiameter, 200, 0];
assert.ok(Math.abs(cueTravel(straight, 36, { x: 0, y: -1 }).forward) < ballDiameter / 4);
let previous = Infinity;
for (let power = 32; power <= 40; power++) {
  const { forward } = cueTravel(cut, power, draw);
  assert.ok(forward < previous, 'Draw should increase smoothly near stun');
  previous = forward;
}
assert.ok(previous < 0);

// Remove the target after the hit to measure uninterrupted post-impact
// travel through a rebound. A real second hit would change the result.
function spinTravel(power, y) {
  const cue = new CueBall(450, 180);
  const balls = [cue, new Ball({ x: 450 + ballDiameter, y: 180 })];
  let length = 0, firstRail;
  const move = cue.move;
  cue.move = function (time) {
    length += time * Math.hypot(this.vx, this.vy);
    move.call(this, time);
  };
  cue.shoot(Math.PI, power / 100, { x: 0, y });
  stepBalls(balls);
  balls.pop();
  for (let i = 0; i < 500 && cue.isMoving(); i++) {
    stepBalls(balls, kind => {
      if (kind === 'rail' && !firstRail) firstRail = cue.x;
    });
  }
  assert.ok(!cue.isMoving());
  assert.ok(y * ((firstRail || cue.x) - 450) > 0);
  return length;
}
for (const sign of [-1, 1]) {
  const full = spinTravel(100, sign);
  close(full, 1.25 * (table.right - table.left));
  assert.ok(spinTravel(40, sign) < full);
}
console.log('PASS: throw, gearing, roll acquisition, sidespin decay, soft shots and maximum range.');
