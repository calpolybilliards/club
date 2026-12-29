'use strict';

// Exercise the same release and Undo handlers that the browser runs.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { CueBall, Ball, copyLayout } = require('./load.cjs');

const stub = () => ({
  style: {}, setAttribute() {}, hasPointerCapture: () => false,
  addEventListener(type, handler) { this[type] = handler; }
});
const undo = stub();
const app = vm.createContext({
  document: { getElementById: id => id === 'undoButton' ? undo : stub() },
  window: stub(), tableWrapper: stub(), canvas: stub(), shootButton: stub(),
  copyLayout, draggingCue: false, cueAnimation: null, pendingFrames: 0,
  aimAngle: Math.PI, shotPower: 30, setShotPower(p) { app.shotPower = p; },
  balls: [new CueBall(100, 225), new Ball({ x: 300, y: 225, color: 'red' }),
          new Ball({ x: 500, y: 225, color: 'yellow' })]
});
for (const name of ['controls.js', 'placement.js']) {
  vm.runInContext(readFileSync(join(__dirname, '..', name), 'utf8'), app, { filename: name });
}
const run = code => vm.runInContext(code, app);
function place(index, x, cancel = false) {
  const ball = app.balls[index];
  app.drag = { ball, startX: ball.x, startY: ball.y };
  run('placementDrag = drag');
  ball.x = x;
  app.endPlacement(cancel);
}
const positions = () => Array.from(app.balls, ball => ball.x);
const settings = () => [app.aimAngle, app.shotPower, run('spin.y')];

place(0, 100);
place(2, 600, true);
assert.ok(undo.disabled);
assert.deepEqual(positions(), [100, 300, 500]);

place(2, 550);
run('setSpin(0, -0.5); rememberShot()');
// Pocketing the first object changes the index of the second.
app.balls.splice(1, 1);
app.balls[0].x = 200;
place(1, 600);
run('aimAngle = 1; setShotPower(70); setSpin(0, 1)');
undo.click();
assert.deepEqual(positions(), [200, 550]);
assert.deepEqual(settings(), [1, 70, 1]);
assert.ok(!undo.disabled);
undo.click();
assert.deepEqual(positions(), [100, 300, 550]);
assert.deepEqual(settings(), [Math.PI, 30, -0.5]);
assert.ok(app.balls[0] instanceof CueBall);
undo.click();
assert.deepEqual(positions(), [100, 300, 500]);
assert.ok(undo.disabled);

place(0, 125);
place(0, 150);
undo.click();
assert.deepEqual(positions(), [125, 300, 500]);
undo.click();
assert.deepEqual(positions(), [100, 300, 500]);
assert.ok(undo.disabled);
console.log('PASS: Undo for shots, pocketed balls, repeated placements, clicks and cancellations.');
