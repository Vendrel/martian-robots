import assert from 'node:assert/strict';
import { extractStateTransferParams, stateTransferUsesPermalink, stateTransferValue } from '../dist/state-transfer.mjs';

const validRover = rover => ['curiosity', 'perseverance', 'spirit', 'opportunity'].includes(rover);
const serialized = 'rover=curiosity&sol=3869&yaw=12.300&cv=v1j.example';

assert.equal(stateTransferUsesPermalink(''), false);
assert.equal(stateTransferUsesPermalink('https://vendrel.github.io/martian-robots/'), true);
assert.equal(stateTransferValue(serialized), `#${serialized}`);
assert.equal(stateTransferValue(serialized, 'https://vendrel.github.io/martian-robots/#previous'), `https://vendrel.github.io/martian-robots/#${serialized}`);

for (const source of [
  `#${serialized}`,
  `?${serialized}`,
  `https://vendrel.github.io/martian-robots/#${serialized}`,
  `https://vendrel.github.io/martian-robots/?${serialized}`,
]) {
  const params = extractStateTransferParams(source, { isValidRover: validRover });
  assert.ok(params, source);
  assert.equal(params.get('rover'), 'curiosity');
  assert.equal(params.get('sol'), '3869');
  assert.equal(params.get('cv'), 'v1j.example');
}

assert.equal(extractStateTransferParams('', { isValidRover: validRover }), null);
assert.equal(extractStateTransferParams('#rover=unknown&sol=4', { isValidRover: validRover }), null);
assert.equal(extractStateTransferParams('#rover=curiosity&sol=0', { isValidRover: validRover }), null);
assert.equal(extractStateTransferParams('#rover=curiosity&sol=4'), null);

console.log('state-transfer regressions: passed');
