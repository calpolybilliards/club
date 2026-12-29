'use strict';

// Run with "node tests/power.cjs". Load the same two scripts used by index.html.
const assert = require('node:assert/strict');
const { CueBall, Ball, predictShot, stepBalls, ballDiameter, copyLayout } = require('./load.cjs');

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const close = (a, b) => assert.ok(distance(a, b) < 1e-6, JSON.stringify([a, b]));
const guides = { first: true, deflection: true, object: true };
const draw = { x: 0, y: -1 };
const angle = Math.atan2(0.01256, -1);

// Approximate centers from the 60% screenshot, mapped onto the 900 x 450 felt.
// The red ball returns from the right rail just clear of the yellow below it.
const scene = [
  [827.5, 637.5], [1293.9, 633], [383, 405.5], [1151, 456], [1388.5, 423],
  [1533, 390.5], [1634.5, 494], [1653, 581], [1363.5, 690.5], [1427, 793],
  [1385, 902], [878, 778.5], [839.5, 758], [485, 916], [369, 895]
].map(([px, py], index) => {
  const x = (px - 281) * 900 / 1492;
  const y = (py - 283) * 450 / 746;
  return index ? new Ball({ x, y }) : new CueBall(x, y);
});

assert.equal(predictShot(scene, angle, 0, guides, draw).length, 0);
let previous = 0;
let firstContact;
for (let power = 1; power <= 100; power++) {
  const paths = predictShot(scene, angle, power, guides, draw);
  const first = paths.find(p => p.name === 'first');
  const cuePath = paths.find(p => p.name === 'deflection');
  const redPath = paths.find(p => p.name === 'object');

  // The same aim must always hit the same point on the red ball. At low
  // power the cue can pick up forward roll. Once draw survives the trip,
  // more power should bring it farther back until a collision intervenes.
  if (cuePath) {
    if (!firstContact) firstContact = first.to;
    close(first.to, firstContact);
    if (power <= 50) assert.ok(cuePath.to.x > first.to.x);
    if (power >= 60) {
      const drawDistance = first.to.x - cuePath.to.x;
      assert.ok(drawDistance > 0 && drawDistance >= previous - 1e-6,
                'Draw shortened at ' + power + '%');
      previous = drawDistance;
    }
  }

  // Independently observe the live shot through the next cue contact or stop.
  const live = copyLayout(scene);
  const [cue, red] = live;
  const hits = [];
  let redHit;
  cue.shoot(angle, power / 100, draw);
  for (let tick = 0; tick < 500 && cue.isMoving() && hits.length < 2; tick++) {
    stepBalls(live, (kind, ball, target) => {
      if (ball === cue || target === cue) {
        hits.push({ kind, x: cue.x, y: cue.y });
        if (hits.length === 1) {
          assert.equal(target, red);
          assert.ok(Math.abs(distance(cue, red) - ballDiameter) < 1e-7);
        }
      } else if (ball === red && !redHit) {
        redHit = { kind, x: red.x, y: red.y };
      }
    });
  }
  assert.equal(first.end, hits[0]?.kind || 'stop');
  close(first.to, hits[0] || cue);
  if (cuePath) {
    assert.equal(cuePath.end, hits[1]?.kind || 'stop');
    close(cuePath.to, hits[1] || cue);
    if (power >= 45) {
      assert.equal(redHit.kind, 'rail');
      close(redPath.to, redHit);
      assert.ok(Math.abs(redHit.x - 858.625) < 1e-6);
    }
  }
}

// A true tangent transfers no impulse. Even a very thin cut must register.
for (const offset of [0, 0.0001, -0.0001]) {
  const layout = [new CueBall(300, 225), new Ball({ x: 600, y: 225 + ballDiameter + offset })];
  for (let power = 20; power <= 100; power++) {
    const [path] = predictShot(layout, Math.PI, power, { first: true });
    assert.equal(path.end, offset < 0 ? 'ball' : 'rail');
  }
}

// A real second hit can happen within one tick of the first contact.
const closeBank = [new CueBall(834, 225), new Ball({ x: 858, y: 225 })];
const rebound = predictShot(closeBank, Math.PI, 100, guides);
assert.equal(rebound.find(p => p.name === 'object').end, 'rail');
assert.equal(rebound.find(p => p.name === 'deflection').end, 'ball');

// Scratching must never start the next shot inside an object ball.
const scratch = [new CueBall(450, 100), new Ball({ x: 150, y: 225 })];
scratch[0].shoot(Math.PI / 2, 0.5);
for (let i = 0; i < 30; i++) stepBalls(scratch);
assert.equal(scratch[0].y, 225);
assert.ok(distance(...scratch) >= ballDiameter);
console.log('PASS: 0–100% power, live shots and guides, tangents, thin cuts and rapid rebounds.');
