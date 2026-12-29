'use strict';

// One table and one set of physics rules for both a live shot and its preview.
const { width, height } = document.getElementById('poolCanvas');

/* -------------------------------
   Table dimensions
--------------------------------*/
const railThickness = 32;
const ballRadius = 9.375;
const ballDiameter = 2 * ballRadius;

const table = {
  left: railThickness,
  right: width - railThickness,
  top: railThickness,
  bottom: height - railThickness
};

// The supplied angles are obtuse entrance angles. The cushion face turns by
// the supplementary acute angle as it leaves a straight rail for a pocket.
const cornerEntranceAngle = 142;
const sideEntranceAngle = 103;
const cornerJawAngle = degreesToRadians(180 - cornerEntranceAngle); // 38 deg
const sideJawAngle = degreesToRadians(180 - sideEntranceAngle);     // 77 deg

// Mouth widths are scaled from the supplied diagram relative to a ball.
const cornerMouthWidth = 2.05 * ballDiameter;
const cornerMouthOffset = cornerMouthWidth / Math.SQRT2;
const sideMouthWidth = 2.28 * ballDiameter;
const sideMouthHalf = sideMouthWidth / 2;

// Pocket liners are deliberately smaller and farther behind the cushion nose
// than in the first draft. This keeps the black wells inside the frame instead
// of clipping against the canvas or bulging into the playing surface.
const pocketLipScale = 1.07;
const cornerLipExponent = 2.55;
const pocketOverhang = 0.49; // fraction of the ball's diameter over the visible lip
const cornerPocketBack = 1.50 * ballRadius;
const cornerVisualBack = 0.65 * ballRadius;
const cornerVisualRx = 1.72 * ballRadius;
const cornerVisualRy = 1.52 * ballRadius;
const sidePocketBack = 1.92 * ballRadius;
const sideVisualRx = Math.min(sideMouthHalf * 0.86, 1.82 * ballRadius);
const sideVisualRy = 1.48 * ballRadius;
const sideFrontReveal = 0.03 * ballRadius;

// The jaw faces run from the cushion nose outward toward the wooden frame.
const cushionDepth = 20;
const cornerJawLength = cushionDepth / Math.sin(cornerJawAngle);
const sideJawLength = cushionDepth / Math.sin(sideJawAngle);
const cushionRestitution = 0.92;
const cushionTangentRetention = 0.995;
const ballRestitution = 0.98;

const friction = 0.985;
const stopSpeed = 0.1;
const maxShotSpeed = 60;
const cueSpawn = { x: 150, y: height / 2 };

// Each ball owns its position, velocity, appearance, and lifecycle.
// The table and game loop still determine the order of physics updates.
class Ball {
  constructor({ x, y, vx = 0, vy = 0, color, radius = ballRadius, isCue = false }) {
    this.x = x;
    this.y = y;
    this.vx = vx;
    this.vy = vy;
    this.color = color;
    this.radius = radius;
    this.isCue = isCue;
  }

  move(step) {
    this.x += this.vx * step;
    this.y += this.vy * step;
  }

  isMoving() {
    return Math.hypot(this.vx, this.vy) >= stopSpeed;
  }

  dampen(damping) {
    this.vx *= damping;
    this.vy *= damping;

    if (!this.isMoving()) {
      this.vx = 0;
      this.vy = 0;
    }
  }

  rebound({ nx, ny }) {
    const normal = this.vx * nx + this.vy * ny;
    const tangent = -this.vx * ny + this.vy * nx;
    let outgoing = -normal * cushionRestitution;
    let along = tangent * cushionTangentRetention;
    if (this.isCue) {
      along += this.sideSpin * normal * 0.32;
      outgoing *= 1 - this.followSpin * 0.08;
      this.sideSpin *= 0.45;
      this.followSpin *= -0.35;
      this.clearRoll();
    }
    this.vx = nx * outgoing - ny * along;
    this.vy = ny * outgoing + nx * along;
    if (this.isCue) this.startSlide(this.followSpin);
  }

  // Both centers are at first contact, before either ball has moved past it.
  collideWith(other, elapsed = 0) {
    const dx = other.x - this.x;
    const dy = other.y - this.y;
    const distance = Math.hypot(dx, dy);
    const nx = dx / distance;
    const ny = dy / distance;
    const speed = (this.vx - other.vx) * nx + (this.vy - other.vy) * ny;
    const impulse = (1 + ballRestitution) * speed / 2;
    this.vx -= impulse * nx;
    this.vy -= impulse * ny;
    other.vx += impulse * nx;
    other.vy += impulse * ny;

    if (this.isCue) this.applySpin(other, nx, ny, impulse, speed, elapsed);
    else if (other.isCue) other.applySpin(this, -nx, -ny, impulse, speed, elapsed);
  }

  beginSink(pocket) {
    this.vx = 0;
    this.vy = 0;
    this.sinking = {
      progress: 0,
      startX: this.x,
      startY: this.y,
      targetX: pocket.dropX,
      targetY: pocket.dropY
    };
  }

  // Returns whether the ball should remain in the active ball collection.
  updateSink(deltaFrames, balls) {
    if (!this.sinking) {
      return true;
    }

    this.sinking.progress = Math.min(
      1,
      this.sinking.progress + 0.060 * deltaFrames
    );

    const progress = this.sinking.progress;
    const eased = 1 - Math.pow(1 - progress, 3);
    this.x = this.sinking.startX + (this.sinking.targetX - this.sinking.startX) * eased;
    this.y = this.sinking.startY + (this.sinking.targetY - this.sinking.startY) * eased;

    if (progress < 1) {
      return true;
    }

    return this.finishSink(balls);
  }

  finishSink() {
    // Object balls disappear once they have finished sinking.
    return false;
  }

  draw(context) {
    let drawRadius = this.radius;
    let alpha = 1;

    if (this.sinking) {
      drawRadius *= 1 - 0.72 * this.sinking.progress;
      alpha = 1 - 0.82 * this.sinking.progress;
    }

    context.save();
    context.globalAlpha = Math.max(0, alpha);

    context.beginPath();
    context.arc(this.x, this.y, drawRadius, 0, Math.PI * 2);
    context.fillStyle = this.color;
    context.fill();

    context.beginPath();
    context.arc(
      this.x - drawRadius * 0.28,
      this.y - drawRadius * 0.28,
      drawRadius * 0.22,
      0,
      Math.PI * 2
    );
    context.fillStyle = 'rgba(255,255,255,0.35)';
    context.fill();

    context.restore();
  }
}

// The screen animation keeps the original speed scale. For cloth and ball
// friction, convert distances using a 2.25-inch ball and map full power to
// Dr. Dave's 7 mph fast reference. See the README for the physical constants.
const metresPerPixel = 0.05715 / ballDiameter;
const slowSpeedMps = 0.44704;
const fastSpeedMps = 7 * slowSpeedMps;
const metresPerSpeedUnit = fastSpeedMps / maxShotSpeed;
const secondsPerStep = metresPerPixel / metresPerSpeedUnit;
const slideAcceleration = 0.15 * 9.81;
const slideSpeedWeight = 0.5; // Blend with the game's existing cloth drag.
const sideDeceleration = 10 * ballRadius * metresPerPixel; // R times 10 rad/s²
const maxSpinRatio = 1.25; // surface speed / center speed at maximum tip offset
const maxThrowRatio = 0.055; // unchanged ceiling, atan(0.055) ≈ 3.15°
const maxSpinTravel = 1.25 * (table.right - table.left);
const rollInterval = ballRadius;
const rollIntervals = 36;

// The game maps power to travel almost linearly, while the sliding model's
// distance to stun grows with speed squared. On soft draw shots, let cloth
// friction use a smaller share of the distance so backspin lasts longer.
// This only affects the initial stroke. Rebounds use normal cloth friction.
function drawClothScale(power, tipY) {
  if (tipY >= 0 || power <= 0) return 1;
  // Ease out near the bottom of the spin dial so a small pointer offset
  // does not turn a stop shot into a long follow. Fade out at 63% power.
  const soft = Math.max(0, 1 - power / 0.63);
  const draw = 1 - (1 + tipY) ** 2;
  return power / (power + 1.35 * draw * soft ** 3);
}

// Dr. Dave TP 4.1. While sliding, the surface speed Rω changes by 5/2 of
// the change in center speed, in the opposite direction. Stop integrating
// at Rω = v. A negative ratio crosses stun (0) before reaching natural roll.
function rollingRatio(initialSpeed, initialRatio, distanceMetres) {
  if (initialRatio === 1 || initialSpeed <= 0) return 1;
  const slip = Math.sign(1 - initialRatio);
  const rollingSpeed = initialSpeed * (5 + 2 * initialRatio) / 7;
  const speedSquared = initialSpeed ** 2 - 2 * slip * slideAcceleration * distanceMetres;
  if (slip * (speedSquared - rollingSpeed ** 2) <= 0) return 1;
  const speed = Math.sqrt(speedSquared);
  return (initialSpeed * initialRatio + 2.5 * (initialSpeed - speed)) / speed;
}

// TP A.14 and B.25. Resolve horizontal and vertical rubbing at the contact.
// Outside spin can cancel the sideways slip from the cut (gearing). At a
// higher rubbing speed the two surfaces grip less. Scale the whole curve
// so the slow, half-english stun peak fits the original throw limit.
function throwRatio(normal, tangent, side, roll, speedMps) {
  const speed = Math.hypot(normal, tangent);
  if (normal <= 0 || !speed) return 0;
  const cosine = normal / speed;
  const horizontal = tangent / speed - maxSpinRatio * side;
  const rubbing = Math.hypot(horizontal, roll * cosine);
  if (!rubbing || !horizontal) return 0;
  // The reference charts span slow (1 mph) through fast (7 mph).
  const chartSpeed = Math.max(slowSpeedMps, Math.min(fastSpeedMps, speedMps));
  const grip = 0.009951 + 0.108 * Math.exp(-1.088 * chartSpeed * rubbing);
  const ratio = horizontal * Math.min(1 / (7 * cosine), grip / rubbing);
  const scale = maxThrowRatio / (0.5 * maxSpinRatio / 7);
  return Math.max(-maxThrowRatio, Math.min(maxThrowRatio, ratio * scale));
}

// The cue ball is a Ball with the same physics and drawing, but it can be
// shot by the player and returns to its original spawn position when sunk.
class CueBall extends Ball {
  constructor(x, y) {
    super({ x, y, color: 'white', isCue: true });
    this.clearSpin();
  }

  clearSpin() {
    this.sideSpin = this.sideLoss = this.followSpin = 0;
    this.slide = null;
    this.rangeLeft = Infinity;
    this.clearRoll();
  }

  clearRoll() {
    this.rollX = this.rollY = 0;
    this.rollSpeed = this.rollRemaining = this.nextRoll = 0;
  }

  startSlide(ratio, clothScale = 1) {
    this.followSpin = ratio;
    this.slide = {
      speed: Math.hypot(this.vx, this.vy) * metresPerSpeedUnit,
      ratio,
      clothScale,
      distance: 0
    };
  }

  move(time) {
    super.move(time);
    const distance = Math.hypot(this.vx, this.vy) * time;
    this.rangeLeft = Math.max(0, this.rangeLeft - distance);
    if (this.sideSpin) {
      // Cloth applies an approximately constant resisting torque. Stop at
      // zero so a slow shot cannot acquire spin in the opposite direction.
      this.sideSpin = Math.sign(this.sideSpin) *
        Math.max(0, Math.abs(this.sideSpin) - this.sideLoss * time);
    }
    // Keep the starting ratio until impact, even after slipping ends.
    if (this.slide && this.followSpin !== 1) {
      this.slide.distance += distance * metresPerPixel;
      this.followSpin = rollingRatio(this.slide.speed, this.slide.ratio,
                                     this.slide.distance * this.slide.clothScale);
    }
    if (this.rollRemaining) this.nextRoll -= this.rollSpeed * time;
  }

  shoot(aimAngle, powerFraction, spin = { x: 0, y: 0 }) {
    const speed = maxShotSpeed * Math.max(0, Math.min(1, powerFraction));
    this.vx = -Math.cos(aimAngle) * speed;
    this.vy = -Math.sin(aimAngle) * speed;
    this.clearSpin();
    if (!speed) return;
    this.sideSpin = spin.x;
    this.sideLoss = sideDeceleration * secondsPerStep /
      (maxSpinRatio * speed * metresPerSpeedUnit);
    this.startSlide(maxSpinRatio * spin.y, drawClothScale(powerFraction, spin.y));
  }

  applySpin(other, nx, ny, impulse, speed, elapsed) {
    // The normal collision impulse has already been exchanged. It does
    // not change relative speed along the tangent (-ny, nx).
    const tangent = (this.vy - other.vy) * nx - (this.vx - other.vx) * ny;
    const impactSpeed = Math.hypot(speed, tangent) * metresPerSpeedUnit *
      (1 - elapsed * (1 - friction));
    const sideways = impulse * throwRatio(speed, tangent, this.sideSpin,
                                         this.followSpin, impactSpeed);
    this.vx += ny * sideways;
    this.vy -= nx * sideways;
    other.vx -= ny * sideways;
    other.vy += nx * sideways;
    this.sideSpin *= 0.65;

    if (this.followSpin && !this.rollRemaining) {
      // Rω + 2.5v is constant during sliding. Two shots can both reach
      // natural roll (Rω/v = 1) at different speeds. Carry half of this
      // speed change into the spin impulse only, preserving the power scale.
      const initialRatio = this.slide?.ratio ?? this.followSpin;
      const speedRatio = (2.5 + initialRatio) / (2.5 + this.followSpin);
      const rollScale = 1 + slideSpeedWeight * (speedRatio - 1);
      // A rolling solid sphere converts 2/7 of its surface speed to linear
      // motion. Apply the change gradually to preserve the curved trajectory.
      const roll = speed * this.followSpin * rollScale * 2 / 7;
      this.rollX = nx * roll;
      this.rollY = ny * roll;
      this.rollSpeed = speed;
      this.rollRemaining = rollIntervals;
      this.nextRoll = rollInterval / 2;

      // A full hit can draw or follow at most 1.25 lengths. A cut also
      // retains tangential motion, which is independent of draw/follow.
      const lateral = tangent / (1 - friction);
      this.rangeLeft = Math.hypot(maxSpinTravel, lateral);
    }
    this.slide = null;
    this.followSpin = 0;
    // A stun cut still leaves the cue sliding along the tangent.
    if (!this.rollRemaining) this.startSlide(0);
  }

  advanceRoll() {
    // Ease in the remaining follow or draw over fixed distances. Each bend
    // happens at the same place regardless of where a display frame ends.
    const share = 1 - ((this.rollRemaining - 1) / this.rollRemaining) ** 3;
    this.vx += this.rollX * share;
    this.vy += this.rollY * share;
    this.rollX *= 1 - share;
    this.rollY *= 1 - share;
    this.rollRemaining -= 1;
    this.nextRoll = rollInterval;
    if (!this.rollRemaining) {
      this.clearRoll();
      this.followSpin = 1;
    }
  }

  isMoving() {
    return super.isMoving() || Math.hypot(this.rollX, this.rollY) >= stopSpeed;
  }

  dampen(damping) {
    this.rollSpeed *= damping;
    this.rollX *= damping;
    this.rollY *= damping;
    // Ease down toward the limit, including travel after a cushion.
    // Normal cloth drag still stops any shot that runs out of speed first.
    if (this.rangeLeft < maxSpinTravel) {
      const speed = Math.hypot(this.vx, this.vy);
      const limit = stopSpeed + this.rangeLeft * (1 - friction) *
        (1 + this.rangeLeft / maxSpinTravel);
      if (speed) damping = Math.min(damping, limit / speed);
    }
    super.dampen(damping);
    if (!this.isMoving()) this.clearSpin();
  }

  beginSink(pocket) {
    this.clearSpin();
    super.beginSink(pocket);
  }

  finishSink(balls) {
    this.x = cueSpawn.x;
    this.y = cueSpawn.y;
    // A new trajectory must start outside every other ball. If the scratch
    // spot is occupied, use the first clear position along the center line.
    for (let i = 0; i < balls.length; i++) {
      const blocker = balls.find(b => b !== this && !b.sinking &&
        Math.hypot(b.x - this.x, b.y - this.y) < this.radius + b.radius);
      if (!blocker) break;
      const separation = this.radius + blocker.radius;
      this.x = blocker.x + Math.sqrt(separation ** 2 - (blocker.y - this.y) ** 2) + 0.01;
    }
    this.vx = 0;
    this.vy = 0;
    this.sinking = null;
    return true;
  }
}

// The aiming preview and Undo both start from a stationary table.
function copyLayout(balls) {
  return balls.map(ball => ball.isCue
    ? new CueBall(ball.x, ball.y)
    : new Ball(ball));
}

/* -------------------------------
   Cushion and pocket geometry
--------------------------------*/
const cushionSegments = [];
const pockets = [];

function degreesToRadians(degrees) {
  return degrees * Math.PI / 180;
}

function point(x, y) {
  return { x, y };
}

function addCushionSegment(a, b, nx, ny, kind, name) {
  const normalLength = Math.hypot(nx, ny) || 1;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  cushionSegments.push({
    ax: a.x,
    ay: a.y,
    bx: b.x,
    by: b.y,
    tx: (b.x - a.x) / length,
    ty: (b.y - a.y) / length,
    length,
    nx: nx / normalLength,
    ny: ny / normalLength,
    kind,
    name
  });
}

function addCornerPocket(cx, cy, sx, sy, name) {
  const cosAngle = Math.cos(cornerJawAngle);
  const sinAngle = Math.sin(cornerJawAngle);

  const horizontalNose = point(cx + sx * cornerMouthOffset, cy);
  const verticalNose = point(cx, cy + sy * cornerMouthOffset);

  const horizontalOuter = point(
    horizontalNose.x - sx * cosAngle * cornerJawLength,
    horizontalNose.y - sy * sinAngle * cornerJawLength
  );
  const verticalOuter = point(
    verticalNose.x - sx * sinAngle * cornerJawLength,
    verticalNose.y - sy * cosAngle * cornerJawLength
  );

  // These normals point toward the playable side close to each finite jaw.
  addCushionSegment(
    horizontalNose,
    horizontalOuter,
    -sx * sinAngle,
    sy * cosAngle,
    'jaw',
    name + '-horizontal-jaw'
  );
  addCushionSegment(
    verticalNose,
    verticalOuter,
    sx * cosAngle,
    -sy * sinAngle,
    'jaw',
    name + '-vertical-jaw'
  );

  pockets.push({
    name,
    type: 'corner',
    cx,
    cy,
    sx,
    sy,
    dropX: cx - sx * cornerPocketBack,
    dropY: cy - sy * cornerPocketBack,
    visualX: cx - sx * cornerVisualBack,
    visualY: cy - sy * cornerVisualBack,
    visualRx: cornerVisualRx,
    visualRy: cornerVisualRy,
    visualAngle: Math.atan2(sy, sx),
    opening: [horizontalNose, horizontalOuter, verticalOuter, verticalNose]
  });
}

function addSidePocket(cy, sy, name) {
  const centerX = width / 2;
  const cosAngle = Math.cos(sideJawAngle);
  const sinAngle = Math.sin(sideJawAngle);

  const leftNose = point(centerX - sideMouthHalf, cy);
  const rightNose = point(centerX + sideMouthHalf, cy);

  const leftOuter = point(
    leftNose.x + cosAngle * sideJawLength,
    leftNose.y - sy * sinAngle * sideJawLength
  );
  const rightOuter = point(
    rightNose.x - cosAngle * sideJawLength,
    rightNose.y - sy * sinAngle * sideJawLength
  );

  addCushionSegment(
    leftNose,
    leftOuter,
    sinAngle,
    sy * cosAngle,
    'jaw',
    name + '-left-jaw'
  );
  addCushionSegment(
    rightNose,
    rightOuter,
    -sinAngle,
    sy * cosAngle,
    'jaw',
    name + '-right-jaw'
  );

  pockets.push({
    name,
    type: 'side',
    cx: centerX,
    cy,
    sy,
    dropX: centerX,
    dropY: cy - sy * sidePocketBack,
    visualX: centerX,
    visualY: cy - sy * (sideVisualRy - sideFrontReveal),
    visualRx: sideVisualRx,
    visualRy: sideVisualRy,
    visualAngle: 0,
    opening: [leftNose, leftOuter, rightOuter, rightNose]
  });
}

function buildTableGeometry() {
  const middleX = width / 2;

  // Straight cushion noses. Each one stops at a pocket mouth.
  addCushionSegment(
    point(table.left + cornerMouthOffset, table.top),
    point(middleX - sideMouthHalf, table.top),
    0,
    1,
    'rail',
    'top-left-rail'
  );
  addCushionSegment(
    point(middleX + sideMouthHalf, table.top),
    point(table.right - cornerMouthOffset, table.top),
    0,
    1,
    'rail',
    'top-right-rail'
  );
  addCushionSegment(
    point(table.left + cornerMouthOffset, table.bottom),
    point(middleX - sideMouthHalf, table.bottom),
    0,
    -1,
    'rail',
    'bottom-left-rail'
  );
  addCushionSegment(
    point(middleX + sideMouthHalf, table.bottom),
    point(table.right - cornerMouthOffset, table.bottom),
    0,
    -1,
    'rail',
    'bottom-right-rail'
  );
  addCushionSegment(
    point(table.left, table.top + cornerMouthOffset),
    point(table.left, table.bottom - cornerMouthOffset),
    1,
    0,
    'rail',
    'left-rail'
  );
  addCushionSegment(
    point(table.right, table.top + cornerMouthOffset),
    point(table.right, table.bottom - cornerMouthOffset),
    -1,
    0,
    'rail',
    'right-rail'
  );

  // sx and sy point from a corner toward the playable interior.
  addCornerPocket(table.left, table.top, 1, 1, 'top-left');
  addCornerPocket(table.right, table.top, -1, 1, 'top-right');
  addCornerPocket(table.left, table.bottom, 1, -1, 'bottom-left');
  addCornerPocket(table.right, table.bottom, -1, -1, 'bottom-right');

  // sy points from the rail toward the playable interior.
  addSidePocket(table.top, 1, 'top-side');
  addSidePocket(table.bottom, -1, 'bottom-side');
}

buildTableGeometry();

/* -------------------------------
   Physics
--------------------------------*/
// Find the first approaching contact in relative coordinates. The same
// quadratic covers moving pairs and rounded cushion ends.
const contactTolerance = 1e-9;
function circleTime(x, y, vx, vy, radius, limit) {
  if (Math.abs(x) > radius + Math.abs(vx) * limit + contactTolerance ||
      Math.abs(y) > radius + Math.abs(vy) * limit + contactTolerance) return Infinity;
  const approach = -(x * vx + y * vy);
  if (approach <= contactTolerance * radius) return Infinity;
  // In this form the discriminant divided by speed squared is the squared
  // radius minus the squared miss distance. Ignore roundoff on exact tangents.
  const speedSquared = vx * vx + vy * vy;
  const cross = x * vy - y * vx;
  const discriminant = radius * radius * speedSquared - cross * cross;
  if (discriminant <= contactTolerance * radius * speedSquared) return Infinity;
  const gap = x * x + y * y - radius * radius;
  if (gap <= contactTolerance) return 0;
  // This form of the smaller root keeps accuracy for nearly touching balls.
  return gap / (approach + Math.sqrt(discriminant));
}

function consider(event, time, kind, ball, target) {
  // A jaw cannot knock a ball back out once it has reached the drop threshold.
  const atLip = kind === 'pocket' && event.kind !== 'pocket';
  if (time > event.time || (event.kind && !atLip && time >= event.time - contactTolerance)) return;
  event.time = Math.max(0, time);
  event.kind = kind;
  event.ball = ball;
  event.target = target;
}

function checkRail(event, ball, face) {
  const { x, y, vx, vy, radius } = ball;
  const { ax, ay, bx, by, nx, ny, tx, ty, length } = face;
  const distance = (x - ax) * nx + (y - ay) * ny;
  const approach = -(vx * nx + vy * ny);
  if (distance < -contactTolerance ||
      distance - Math.max(0, approach) * event.time > radius + contactTolerance) return;

  // A cushion face is finite. Beyond it, the first contact may be with the
  // rounded nose at a pocket and have a different normal.
  if (approach > contactTolerance) {
    const time = Math.max(0, (distance - radius) / approach);
    if (time <= event.time) {
      const along = (x + vx * time - ax) * tx + (y + vy * time - ay) * ty;
      if (along >= 0 && along <= length) {
        consider(event, time, 'rail', ball, face);
        return;
      }
    }
  }

  for (let end = 0; end < 2; end++) {
    const dx = x - (end ? bx : ax);
    const dy = y - (end ? by : ay);
    const time = circleTime(dx, dy, vx, vy, radius, event.time);
    if (time > event.time) continue;
    const rx = dx + vx * time;
    const ry = dy + vy * time;
    if (rx * nx + ry * ny < -contactTolerance) continue;
    const r = Math.hypot(rx, ry);
    consider(event, time, 'rail', ball, { nx: rx / r, ny: ry / r });
  }
}

// Describe the visible opening by pairs of parallel tangents. The distance
// from the center to a tangent of a superellipse uses q = n/(n - 1).
// For a side pocket n = 2, giving the ordinary ellipse. Build these once.
function pocketLip(pocket) {
  const rx = pocket.visualRx * pocketLipScale;
  const ry = pocket.visualRy * pocketLipScale;
  const n = pocket.type === 'corner' ? cornerLipExponent : 2;
  const q = n / (n - 1);
  const axes = [];
  const count = 256;
  for (let i = 0; i < count; i++) {
    const angle = i * Math.PI / count;
    const halfWidth = (Math.abs(rx * Math.cos(angle)) ** q +
                       Math.abs(ry * Math.sin(angle)) ** q) ** (1 / q);
    axes.push({ nx: Math.cos(angle + pocket.visualAngle),
                ny: Math.sin(angle + pocket.visualAngle), halfWidth });
  }
  return { axes, reach: Math.hypot(rx, ry) };
}
const pocketLips = new Map(pockets.map(pocket => [pocket, pocketLip(pocket)]));

function checkPocket(event, ball, pocket) {
  // At 49% overhang the center can still be 1% of a diameter outside
  // the lip. The deeper dropX/dropY point is only for the sink animation.
  const allowance = ball.radius * (1 - 2 * pocketOverhang);
  const x = ball.x - pocket.visualX;
  const y = ball.y - pocket.visualY;
  const { axes, reach } = pocketLips.get(pocket);
  if (Math.abs(x) > reach + allowance + Math.abs(ball.vx) * event.time ||
      Math.abs(y) > reach + allowance + Math.abs(ball.vy) * event.time) return;

  // Intersect the time intervals inside each pair of tangents. This also
  // catches fast passes between frames and a ball already hanging at rest.
  let enter = 0;
  let leave = event.time;
  for (const { nx, ny, halfWidth } of axes) {
    const extent = halfWidth + allowance;
    const position = x * nx + y * ny;
    const velocity = ball.vx * nx + ball.vy * ny;
    if (Math.abs(velocity) < contactTolerance) {
      if (Math.abs(position) > extent + contactTolerance) return;
      continue;
    }
    const t1 = (-extent - position) / velocity;
    const t2 = (extent - position) / velocity;
    enter = Math.max(enter, Math.min(t1, t2));
    leave = Math.min(leave, Math.max(t1, t2));
    if (enter > leave + contactTolerance) return;
  }
  consider(event, Math.min(enter, event.time), 'pocket', ball, pocket);
}

// Search all moving balls together. A rebound can change which two balls
// meet next, so no ball runs ahead of an earlier collision on the table.
function nextEvent(balls, remaining) {
  const event = { time: remaining, kind: null };
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.sinking) continue;
    if (a.isCue && Number.isFinite(a.rangeLeft) && (a.vx || a.vy)) {
      consider(event, a.rangeLeft / Math.hypot(a.vx, a.vy), 'limit', a);
    }
    if (a.isCue && a.rollRemaining) {
      consider(event, a.nextRoll / a.rollSpeed, 'roll', a);
    }
    for (let j = i + 1; j < balls.length; j++) {
      const b = balls[j];
      if (b.sinking) continue;
      const time = circleTime(a.x - b.x, a.y - b.y, a.vx - b.vx, a.vy - b.vy,
                              a.radius + b.radius, event.time);
      consider(event, time, 'ball', a, b);
    }
    const reachX = a.radius + Math.abs(a.vx) * event.time;
    const reachY = a.radius + Math.abs(a.vy) * event.time;
    if (a.x > table.left + reachX && a.x < table.right - reachX &&
        a.y > table.top + reachY && a.y < table.bottom - reachY) continue;
    for (const pocket of pockets) checkPocket(event, a, pocket);
    if (a.vx || a.vy) {
      for (const face of cushionSegments) checkRail(event, a, face);
    }
  }
  return event;
}

// Advance one 1/60-second tick. A collision consumes only its exact fraction
// of the tick. Apply friction once, independent of the number of contacts.
function stepBalls(balls, onContact, onCurve) {
  for (let i = balls.length - 1; i >= 0; i--) {
    if (balls[i].sinking && !balls[i].updateSink(1, balls)) balls.splice(i, 1);
  }
  let remaining = 1;
  // A packed rack can generate many simultaneous impulses. Bound the work
  // in a degenerate pileup without ever moving through an unresolved hit.
  for (let count = 0; remaining > 0 && count < 256; count++) {
    const { time, kind, ball, target } = nextEvent(balls, remaining);
    if (time > 0) {
      for (const b of balls) if (!b.sinking) b.move(time);
      remaining -= time;
    }
    if (!kind) break;
    if (kind === 'limit') {
      ball.vx = ball.vy = 0;
      ball.clearSpin();
    } else if (kind === 'roll') {
      if (onCurve) onCurve(ball);
      ball.advanceRoll();
    } else {
      if (onContact) onContact(kind, ball, target);
      if (kind === 'ball') ball.collideWith(target, 1 - remaining);
      if (kind === 'rail') ball.rebound(target);
      if (kind === 'pocket') ball.beginSink(target);
    }
  }
  for (const ball of balls) if (!ball.sinking) ball.dampen(friction);
}
