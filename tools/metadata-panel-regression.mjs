import assert from 'node:assert/strict';
import { metadataPanelRows, renderMetadataRows, safeExternalUrl } from '../dist/metadata-panel.mjs';

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.textContent = '';
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
  }
}

const documentRef = { createElement: tagName => new Element(tagName) };
const hostileInstrument = '<img src=x onerror=alert(1)>';
const rows = metadataPanelRows({
  instrument: hostileInstrument,
  sol: 42,
  date_taken: '2026-01-02T03:04:05Z',
  site: 7,
  drive: 11,
  model: { A: [1, 0, 0], type: 'CAHV' },
}, {
  labels: { rover: 'Rover', camera: 'Camera', sol: 'Sol', earthDate: 'Earth date', captured: 'Captured', siteDrive: 'Site / drive', cameraModel: 'Camera model', cameraAxis: 'Camera axis', cameraPosition: 'Camera position', mastAngles: 'Mast angles' },
  roverName: 'Curiosity',
  formatDate: value => value,
});
const container = new Element('dl');
renderMetadataRows(container, rows, documentRef);

assert.equal(container.children.length, 10);
assert.equal(container.children[1].tagName, 'div');
assert.equal(container.children[1].children[0].tagName, 'dt');
assert.equal(container.children[1].children[1].tagName, 'dd');
assert.equal(container.children[1].children[1].textContent, hostileInstrument);
assert.equal(container.children[1].children[1].children.length, 0);
assert.equal(safeExternalUrl('https://mars.nasa.gov/example.jpg'), 'https://mars.nasa.gov/example.jpg');
assert.equal(safeExternalUrl('https://mars.jpl.nasa.gov/example.jpg'), 'https://mars.jpl.nasa.gov/example.jpg');
assert.equal(safeExternalUrl('https://pds-imaging.jpl.nasa.gov/example.img'), 'https://pds-imaging.jpl.nasa.gov/example.img');
assert.equal(safeExternalUrl('https://example.com/image.jpg'), null);
assert.equal(safeExternalUrl('javascript:alert(1)'), null);
assert.equal(safeExternalUrl('/relative/image.jpg'), null);

console.log('metadata-panel regressions: passed');
