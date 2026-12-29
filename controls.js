'use strict';

// Shot settings live outside the rolling cue ball. Adjusting them while
// balls are moving changes the next shot without changing the current one.
const spinControl = document.getElementById('spinControl');
const spinDot = document.getElementById('spinDot');
const spin = { x: 0, y: 0 }; // right is positive x, follow is positive y
let spinPointer = null;
const spinTravel = 0.8; // fraction of the radius available to the dot's center

function setSpin(x, y) {
  const length = Math.hypot(x, y);
  const scale = length < 0.045 ? 0 : 1 / Math.max(1, length);
  spin.x = x * scale;
  spin.y = y * scale;
  spinDot.style.left = (50 + 50 * spinTravel * spin.x) + '%';
  spinDot.style.top = (50 - 50 * spinTravel * spin.y) + '%';

  const parts = [];
  if (spin.x) parts.push(Math.round(100 * Math.abs(spin.x)) + '% ' + (spin.x > 0 ? 'right' : 'left'));
  if (spin.y) parts.push(Math.round(100 * Math.abs(spin.y)) + '% ' + (spin.y > 0 ? 'follow' : 'draw'));
  spinControl.setAttribute('aria-label', 'Cue ball spin, ' + (parts.join(', ') || 'center'));
}

function spinFromPointer(event) {
  const rect = spinControl.getBoundingClientRect();
  const x = (event.clientX - rect.left) * 2 / rect.width - 1;
  const y = 1 - (event.clientY - rect.top) * 2 / rect.height;
  setSpin(x / spinTravel, y / spinTravel);
}

spinControl.addEventListener('pointerdown', event => {
  if (event.button !== 0 || spinPointer !== null) return;
  event.preventDefault();
  spinPointer = event.pointerId;
  spinControl.focus({ preventScroll: true });
  spinControl.setPointerCapture(event.pointerId);
  spinFromPointer(event);
});
spinControl.addEventListener('pointermove', event => {
  if (spinPointer === event.pointerId) spinFromPointer(event);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  spinControl.addEventListener(type, event => {
    if (spinPointer !== event.pointerId) return;
    if (event.type === 'pointerup') spinFromPointer(event);
    spinPointer = null;
  });
}
spinControl.addEventListener('keydown', event => {
  const step = event.shiftKey ? 0.025 : 0.1;
  switch (event.key) {
    case 'ArrowLeft':  setSpin(spin.x - step, spin.y); break;
    case 'ArrowRight': setSpin(spin.x + step, spin.y); break;
    case 'ArrowUp':    setSpin(spin.x, spin.y + step); break;
    case 'ArrowDown':  setSpin(spin.x, spin.y - step); break;
    case 'Home':       setSpin(0, 0); break;
    default: return;
  }
  event.preventDefault();
});
spinControl.addEventListener('click', event => {
  if (event.detail === 0) setSpin(0, 0); // Keyboard or assistive technology activation
});
setSpin(0, 0);

const undoButton = document.getElementById('undoButton');
const undoHistory = [];

function updateUndoButton() {
  undoButton.disabled = !undoHistory.length || draggingCue || Boolean(placementDrag);
}

// Undoing a shot recreates the balls in their original order. An index
// still identifies the moved ball even when its old object was replaced.
function rememberPlacement({ ball, startX, startY }) {
  undoHistory.push({
    type: 'placement', index: balls.indexOf(ball), x: startX, y: startY
  });
}

function rememberShot() {
  undoHistory.push({
    type: 'shot',
    balls: copyLayout(balls),
    angle: aimAngle,
    power: shotPower,
    spin: { ...spin }
  });
  updateUndoButton();
}

undoButton.addEventListener('click', () => {
  if (!undoHistory.length || draggingCue || placementDrag) return;
  const action = undoHistory.pop();
  if (action.type === 'placement') {
    const ball = balls[action.index];
    ball.x = action.x;
    ball.y = action.y;
  } else {
    cueAnimation = null;
    pendingFrames = 0;
    balls = action.balls;
    aimAngle = action.angle;
    setShotPower(action.power);
    setSpin(action.spin.x, action.spin.y);
    shootButton.disabled = false;
  }
  updateUndoButton();
});
