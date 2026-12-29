'use strict';

const guideControls = {
  first: document.getElementById('guideFirst'),
  deflection: document.getElementById('guideDeflection'),
  bank: document.getElementById('guideBank'),
  object: document.getElementById('guideObject'),
  objectDeflection: document.getElementById('guideObjectDeflection'),
  objectBank: document.getElementById('guideObjectBank')
};

function requirePath(path, ...guides) {
  function sync() {
    for (const guide of guides) {
      guide.disabled = !path.checked;
      if (!path.checked) guide.checked = false;
      guide.closest('label').classList.toggle('unavailable', !path.checked);
    }
  }
  path.addEventListener('change', sync);
  sync();
}

requirePath(guideControls.first, guideControls.deflection, guideControls.bank);
requirePath(guideControls.object, guideControls.objectDeflection, guideControls.objectBank);

// Ball and rail callbacks already observe the exact centers at impact.
function guideEndpoint(ball, kind, target) {
  if (kind === 'pocket') {
    // Extend the marker slightly into the pocket along the approach line
    // so it sits over the opening when capture starts at the rim.
    const speed = Math.hypot(ball.vx, ball.vy) || 1;
    const ux = ball.vx / speed;
    const uy = ball.vy / speed;
    const depth = (target.visualX - ball.x) * ux + (target.visualY - ball.y) * uy;
    const extra = Math.max(0, Math.min(ball.radius, depth));
    return point(ball.x + ux * extra, ball.y + uy * extra);
  }
  // Contact circles and stopping points both use the simulated center.
  return point(ball.x, ball.y);
}

// Use the same tick, collisions, spin and pocket timing as an actual shot.
// Track the cue and the first object it hits, even across hidden segments.
function predictShot(liveBalls, angle, power, enabled, spin = { x: 0, y: 0 }) {
  if (!power || liveBalls.some(ball => ball.sinking)) return [];
  const copies = copyLayout(liveBalls);
  const cue = copies.find(ball => ball.isCue);
  if (!cue) return [];
  cue.shoot(angle, power / 100, spin);

  const active = new Map();
  const paths = [];
  const wantBank = Boolean(enabled.first && enabled.bank);
  const wantObject = enabled.object;
  const wantDeflection = enabled.first && enabled.deflection;
  const wantObjectDeflection = enabled.object && enabled.objectDeflection;

  function begin(ball, name, from, visible = enabled[name]) {
    const path = { name, from, radius: ball.radius, via: [] };
    active.set(ball, path);
    if (visible) paths.push(path);
  }

  function finish(ball, kind, target) {
    const path = active.get(ball);
    active.delete(ball);
    path.to = guideEndpoint(ball, kind, target);
    path.end = kind;

    switch (path.name) {
      case 'first':
      case 'bank':
        // A hidden bank can still identify the struck object. Only a direct
        // ball-first hit qualifies for the cue's deflection guide.
        if (kind === 'rail' && path.name === 'first' &&
            (wantBank || wantObject)) {
          begin(cue, 'bank', path.to, wantBank);
        } else if (kind === 'ball') {
          if (path.name === 'first' && wantDeflection) begin(cue, 'deflection', path.to);
          if (wantObject) begin(target, 'object', point(target.x, target.y));
        }
        break;

      case 'object':
        // A rail and a ball are mutually exclusive first contacts. The
        // rebound finishes at its next contact without a second guide.
        if (kind === 'rail' && enabled.objectBank) {
          begin(ball, 'objectBank', path.to);
        } else if (kind === 'ball' && wantObjectDeflection) {
          begin(ball, 'objectDeflection', path.to);
        }
        break;
    }
  }

  // A tightly packed rack may push back several times without a visible
  // gap. A cushion rebound or a gap of one table pixel starts a new hit.
  let touching = [];
  function clearSeparated(rebounding) {
    if (!touching.length) return;
    touching = touching.filter(([a, b]) => a !== rebounding && b !== rebounding &&
      !a.sinking && !b.sinking && Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius + 1
    );
  }

  function onContact(kind, ball, target) {
    clearSeparated(kind === 'rail' ? ball : null);
    const trackingTarget = kind === 'ball' && active.has(target);
    if (!active.has(ball) && !trackingTarget) return;
    if (kind === 'ball') {
      if (touching.some(([a, b]) => a === ball && b === target)) return;
      touching.push([ball, target]);
    }
    if (active.has(ball)) finish(ball, kind, target);
    if (trackingTarget) finish(target, kind, ball);
  }

  function sampleCurve(ball) {
    clearSeparated();
    const path = active.get(ball);
    if (path) path.via.push(point(ball.x, ball.y));
  }

  begin(cue, 'first', point(cue.x, cue.y));
  while (active.size) {
    stepBalls(copies, onContact, sampleCurve);
    clearSeparated();
    for (const ball of active.keys()) {
      if (!ball.isMoving()) finish(ball, 'stop');
    }
  }
  return paths;
}

// Clip the lines to the outside of all the endpoint circles. This keeps
// the markers hollow even when a draw shot comes back along the same line.
function traceGuides(context, paths) {
  const markers = [];
  context.save();
  for (const { to, radius } of paths) {
    if (markers.some(p => Math.hypot(p.to.x - to.x, p.to.y - to.y) < 1)) continue;
    markers.push({ to, radius });
    context.beginPath();
    context.rect(0, 0, width, height);
    context.moveTo(to.x + radius, to.y);
    context.arc(to.x, to.y, radius, 0, 2 * Math.PI);
    context.clip('evenodd');
  }
  context.beginPath();
  for (const { from, via, to } of paths) {
    context.moveTo(from.x, from.y);
    for (const p of via) context.lineTo(p.x, p.y);
    context.lineTo(to.x, to.y);
  }
  context.stroke();
  context.restore();

  for (const { to, radius } of markers) {
    context.beginPath();
    context.arc(to.x, to.y, radius, 0, 2 * Math.PI);
    context.stroke();
  }
}

let lastGuideKey = '';
let lastGuides = [];

function drawShotGuides(context, balls, angle, power, spin) {
  const enabled = {};
  for (const [name, control] of Object.entries(guideControls)) {
    enabled[name] = !control.disabled && control.checked;
  }
  if (!power || !context.canvas.clientWidth || !Object.values(enabled).some(Boolean)) {
    lastGuideKey = '';
    lastGuides = [];
    return;
  }

  // Simulate only after a change to the shot, layout or controls.
  const key = [angle, power, spin.x, spin.y, ...Object.values(enabled),
    ...balls.map(ball => [ball.x, ball.y])].join(',');
  if (key !== lastGuideKey) {
    lastGuides = predictShot(balls, angle, power, enabled, spin);
    lastGuideKey = key;
  }

  context.save();
  context.strokeStyle = '#fff';
  const scale = context.canvas.clientWidth / context.canvas.width;
  context.lineWidth = Math.max(2.4, Math.min(4, 0.85 / scale));
  context.lineCap = 'butt';
  context.lineJoin = 'round';
  traceGuides(context, lastGuides);
  context.restore();
}
