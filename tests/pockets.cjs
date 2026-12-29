'use strict';

const assert = require('node:assert/strict');
const { CueBall, Ball, predictShot, stepBalls, ballDiameter, pockets, pocketLipScale } = require('./load.cjs');

assert.equal(pockets.length, 6);
for (const pocket of pockets) {
  // Approach the table-facing tip of the painted rim along its normal.
  const corner = pocket.type === 'corner';
  const nx = corner ? pocket.sx / Math.SQRT2 : 0;
  const ny = corner ? pocket.sy / Math.SQRT2 : pocket.sy;
  const extent = (corner ? pocket.visualRx : pocket.visualRy) * pocketLipScale;
  const at = distance => ({
    x: pocket.visualX + nx * (extent + distance),
    y: pocket.visualY + ny * (extent + distance)
  });
  for (const fraction of [0.4899, 0.49, 0.4901, 0.75]) {
    const pos = at((0.5 - fraction) * ballDiameter);
    for (const ball of [new Ball(pos), new CueBall(pos.x, pos.y)]) {
      stepBalls([ball]);
      assert.equal(Boolean(ball.sinking), fraction >= 0.49, pocket.name + ' ' + fraction);
    }
  }

  // Even a stroke that would cross the entire opening in one tick
  // must start sinking at the threshold.
  for (const speed of [0.15, 0.16, 6, 60]) {
    const ball = new Ball({ ...at(4), vx: -nx * speed, vy: -ny * speed });
    for (let frame = 0; frame < 60 && !ball.sinking; frame++) stepBalls([ball]);
    if (speed === 0.15) {
      assert.ok(!ball.isMoving() && !ball.sinking, "A ball that stops short must stay up");
      continue;
    }
    assert.ok(ball.sinking, pocket.name + ' speed ' + speed);
    const edge = at(0.01 * ballDiameter);
    assert.ok(Math.hypot(ball.x - edge.x, ball.y - edge.y) < 1e-7);
  }
}

// Screenshot reconstruction. The red ball clips one jaw and crosses the
// rim before the opposite jaw can send it out. Test all four reflections.
for (const sx of [1, -1]) for (const sy of [1, -1]) {
  const x = value => sx === 1 ? value : 900 - value;
  const y = value => sy === 1 ? value : 450 - value;
  const cue = new CueBall(x(46.500981), y(311.379987));
  const red = new Ball({ x: x(45.676913), y: y(174.820144), color: 'red' });
  const balls = [cue, red];
  const angle = Math.atan2(sy, sx * 0.00905);
  const paths = predictShot(balls, angle, 17, { first: true, object: true, objectBank: true });
  assert.equal(paths.find(p => p.name === 'object').end, 'rail');
  assert.equal(paths.find(p => p.name === 'objectBank').end, 'pocket');
  const hits = [];
  cue.shoot(angle, 0.17);
  for (let i = 0; i < 500 && balls.includes(red); i++) {
    stepBalls(balls, (kind, b, target) => {
      if (b !== red) return;
      hits.push(kind);
      if (kind === 'pocket') {
        assert.equal(target.sx, sx);
        assert.equal(target.sy, sy);
      }
    });
  }
  assert.deepEqual(hits, ['rail', 'pocket']);
  assert.ok(!balls.includes(red));
}
console.log('PASS: 49% overhang at six pockets, fast and slow entries, and four mirrored 17% shots.');
