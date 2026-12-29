'use strict';

// Run the same scripts as the browser with only the DOM stubs they need.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const document = {
  getElementById() {
    return {
      width: 900, height: 450, checked: true,
      addEventListener() {},
      closest: () => ({ classList: { toggle() {} } })
    };
  }
};
const context = vm.createContext({ document });
for (const name of ['physics.js', 'guides.js']) {
  vm.runInContext(readFileSync(join(__dirname, '..', name), 'utf8'), context, { filename: name });
}
module.exports = vm.runInContext(
  '({ CueBall, Ball, predictShot, stepBalls, ballDiameter, copyLayout, throwRatio, rollingRatio, table, pockets, pocketLipScale })',
  context
);
