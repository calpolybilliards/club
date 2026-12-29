'use strict';

// A captured placement drag temporarily owns the table, including the part
// covered by the cue's transparent hit area.
let placementDrag = null;

const moveCueSwitch = document.getElementById('moveCue');
const moveObjectsSwitch = document.getElementById('moveObjects');

function canPlaceBall(ball) {
  return ball.isCue ? moveCueSwitch.checked : moveObjectsSwitch.checked;
}

function ballAtPointer(event, pointer) {
  if (cueAnimation || draggingCue || !ballsAreStationary()) return null;
  // Pick the nearest center first so a tap on a locked ball never selects
  // a different ball in a tight rack. Allow a little extra room on touch.
  const touchRadius = event.pointerType === 'touch' ? 10 * width / canvas.clientWidth : 0;
  let closest = null;
  let distance = Math.max(ballRadius, Math.min(3 * ballRadius, touchRadius));
  for (const ball of balls) {
    const gap = Math.hypot(pointer.x - ball.x, pointer.y - ball.y);
    if (gap <= distance) {
      closest = ball;
      distance = gap;
    }
  }
  // A real ball has priority. Extra touch padding must not steal a drag
  // on the white endpoint immediately beside a ball.
  if (closest && distance > closest.radius && overAimGuide(pointer, event.pointerType)) return null;
  return closest && canPlaceBall(closest) ? closest : null;
}

function placeAtPointer(event) {
  const { ball, offsetX, offsetY } = placementDrag;
  const pointer = getCanvasPointer(event);
  if (!Number.isFinite(pointer.x) || !Number.isFinite(pointer.y)) return;
  const r = ball.radius;
  let x = Math.max(table.left + r, Math.min(table.right - r, pointer.x + offsetX));
  let y = Math.max(table.top + r, Math.min(table.bottom - r, pointer.y + offsetY));

  // Keep the whole ball on the felt, including at diagonal pocket mouths.
  for (const pocket of pockets) {
    if (pocket.type !== 'corner') continue;
    const inset = (x - pocket.cx) * pocket.sx + (y - pocket.cy) * pocket.sy;
    const correction = Math.max(0, cornerMouthOffset + Math.SQRT2 * r - inset) / 2;
    x += pocket.sx * correction;
    y += pocket.sy * correction;
  }

  // Hold the last valid spot until the pointer clears a cluster. This also
  // lets the user pick up a ball from the middle of the rack without
  // disturbing any of its neighbors.
  if (balls.some(other => other !== ball &&
      Math.hypot(x - other.x, y - other.y) < r + other.radius)) return;
  ball.x = x;
  ball.y = y;
}

function endPlacement(cancelled) {
  const drag = placementDrag;
  if (!drag) return;
  placementDrag = null;
  // Store one action per completed move. Ignore clicks and rounding error
  // when a ball is dragged back to its starting position.
  if (cancelled || Math.hypot(drag.ball.x - drag.startX, drag.ball.y - drag.startY) < 0.001) {
    drag.ball.x = drag.startX;
    drag.ball.y = drag.startY;
  } else {
    rememberPlacement(drag);
  }
  updateUndoButton();
  canvas.style.cursor = '';
  if (canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
}

// Capture first, so the cue still rotates normally on all other presses.
tableWrapper.addEventListener('pointerdown', event => {
  if (placementDrag) {
    event.stopPropagation();
    return;
  }
  if (event.button !== 0 || (!moveCueSwitch.checked && !moveObjectsSwitch.checked)) return;
  const pointer = getCanvasPointer(event);
  const ball = ballAtPointer(event, pointer);
  if (!ball) return;

  event.preventDefault();
  event.stopPropagation();
  canvas.setPointerCapture(event.pointerId);
  placementDrag = {
    id: event.pointerId, ball, startX: ball.x, startY: ball.y,
    offsetX: ball.x - pointer.x, offsetY: ball.y - pointer.y
  };
  canvas.style.cursor = 'grabbing';
}, true);

canvas.addEventListener('pointermove', event => {
  if (placementDrag) {
    if (event.pointerId === placementDrag.id) placeAtPointer(event);
  } else if (!draggingCue) {
    const pointer = getCanvasPointer(event);
    const movable = (moveCueSwitch.checked || moveObjectsSwitch.checked) && ballAtPointer(event, pointer);
    canvas.style.cursor = movable || overAimGuide(pointer, event.pointerType) ? 'grab' : '';
  }
});

canvas.addEventListener('pointerup', event => {
  if (!placementDrag || event.pointerId !== placementDrag.id) return;
  placeAtPointer(event);
  endPlacement(false);
});

for (const type of ['pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, event => {
    if (placementDrag && event.pointerId === placementDrag.id) endPlacement(true);
  });
}
for (const control of [moveCueSwitch, moveObjectsSwitch]) {
  control.addEventListener('change', () => {
    if (placementDrag && !canPlaceBall(placementDrag.ball)) endPlacement(true);
    if (!placementDrag) canvas.style.cursor = '';
  });
}
window.addEventListener('blur', () => endPlacement(true));
