'use strict';

// Run with "node tests/guides.cjs". No browser or npm packages required.
const assert = require('node:assert/strict');
const { CueBall, Ball, predictShot } = require('./load.cjs');
const keys = ['first', 'deflection', 'bank', 'object', 'objectDeflection', 'objectBank'];

function check(positions, [dx, dy], expected) {
  const balls = positions.map(([x, y], i) => i ? new Ball({ x, y }) : new CueBall(x, y));
  for (let mask = 0; mask < 64; mask++) {
    const enabled = Object.fromEntries(keys.map((key, i) => [key, Boolean(mask & (1 << i))]));
    const paths = predictShot(balls, Math.atan2(-dy, -dx), 80, enabled);
    const visible = { ...enabled };
    if (!visible.first) visible.deflection = visible.bank = false;
    if (!visible.object) visible.objectDeflection = visible.objectBank = false;
    const wanted = Object.keys(expected).filter(name => visible[name]).sort();
    assert.deepEqual(Array.from(paths, p => p.name).sort(), wanted, 'Toggle mask ' + mask);
    for (const path of paths) {
      if (expected[path.name]) assert.equal(path.end, expected[path.name]);
      if (path.name === 'objectBank') {
        const object = paths.find(p => p.name === 'object');
        assert.equal(object.end, 'rail');
        assert.deepEqual(path.from, object.to);
      }
      if (path.name === 'deflection' || path.name === 'objectDeflection') {
        const parent = paths.find(p => p.name === (path.name === 'deflection' ? 'first' : 'object'));
        assert.equal(parent.end, 'ball');
        assert.deepEqual(path.from, parent.to);
      }
    }
  }
}

// Cue banks into a ball. That object can still deflect off the next ball.
check([[790, 205], [763, 153.4], [730, 143]], [1, -0.3], {
  first: 'rail', bank: 'ball', object: 'ball', objectDeflection: null
});

// Object banks into another ball. Its bank ends there, even if hidden.
check([[300, 225], [800, 216], [810, 156]], [1, 0], {
  first: 'ball', deflection: null, object: 'rail', objectBank: 'ball'
});

// Both ball-first contacts allow deflections. A scratch allows neither.
check([[450, 225], [510, 225], [564, 232]], [1, 0], {
  first: 'ball', deflection: null, object: 'ball', objectDeflection: null
});
check([[450, 225]], [0, -1], { first: 'pocket' });
// The object guide can follow a kick even if cue Path was omitted.
const kick = [new CueBall(790, 205), new Ball({ x: 763, y: 153.4 })];
const hidden = predictShot(kick, Math.atan2(0.3, -1), 80, { bank: true, object: true });
assert.deepEqual(Array.from(hidden, path => path.name), ['object']);
console.log('PASS: 256 guide combinations for cue banks, object banks, direct hits and pockets.');
