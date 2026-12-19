const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

function pixel(pixels, width, x, y) { return pixels[y * width + x]; }

export function detectHarrisFeatures(pixels, width, height, { maxFeatures = 360, harrisThreshold = 900000, bounds } = {}) {
  const radius = 5, candidates = [];
  const left=Math.max(radius,Math.ceil(bounds?.left ?? 0)+radius), right=Math.min(width-radius,Math.floor(bounds?.right ?? width)-radius), top=Math.max(radius,Math.ceil(bounds?.top ?? 0)+radius), bottom=Math.min(height-radius,Math.floor(bounds?.bottom ?? height)-radius);
  for (let y = top; y < bottom; y += 1) for (let x = left; x < right; x += 1) {
    let xx = 0, yy = 0, xy = 0;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) {
      const gx = pixel(pixels, width, x + dx + 1, y + dy) - pixel(pixels, width, x + dx - 1, y + dy);
      const gy = pixel(pixels, width, x + dx, y + dy + 1) - pixel(pixels, width, x + dx, y + dy - 1);
      xx += gx * gx; yy += gy * gy; xy += gx * gy;
    }
    const determinant = xx * yy - xy * xy, trace = xx + yy, score = determinant - .04 * trace * trace;
    if (score >= harrisThreshold) candidates.push({ x, y, score });
  }
  candidates.sort((left, right) => right.score - left.score || left.y - right.y || left.x - right.x);
  const selected = [];
  for (const candidate of candidates) {
    if (selected.some(feature => Math.abs(feature.x - candidate.x) <= radius && Math.abs(feature.y - candidate.y) <= radius)) continue;
    selected.push(candidate);
    if (selected.length >= maxFeatures) break;
  }
  return selected;
}

function patchDescriptor(pixels, width, height, feature, radius = 4) {
  if (feature.x < radius || feature.y < radius || feature.x >= width - radius || feature.y >= height - radius) return null;
  const values = [];
  let sum = 0;
  for (let y = -4; y <= 4; y += 1) for (let x = -4; x <= 4; x += 1) { const value = pixel(pixels, width, feature.x + Math.round(x * radius / 4), feature.y + Math.round(y * radius / 4)); values.push(value); sum += value; }
  const mean = sum / values.length;
  let variance = 0;
  for (const value of values) variance += (value - mean) ** 2;
  const deviation = Math.sqrt(variance / values.length);
  if (deviation < 12) return null;
  return values.map(value => (value - mean) / deviation);
}

function descriptorDistance(left, right) {
  let value = 0;
  for (let index = 0; index < left.length; index += 1) { const delta = left[index] - right[index]; value += delta * delta; }
  return value;
}

function nearest(descriptors, candidates) {
  let best = null, second = null;
  for (const candidate of candidates) {
    let distance = Infinity;
    for (const descriptor of descriptors) for (const other of candidate.descriptors) distance = Math.min(distance, descriptorDistance(descriptor, other));
    if (!best || distance < best.distance) { second = best; best = { candidate, distance }; }
    else if (!second || distance < second.distance) second = { candidate, distance };
  }
  return { best, second };
}

export function mutualPatchMatches(sourcePixels, targetPixels, width, height, options = {}) {
  const describe = (pixels, feature) => ({ ...feature, descriptors: [2, 3, 4, 6, 8, 12, 16].map(radius => patchDescriptor(pixels, width, height, feature, radius)).filter(Boolean) });
  const source = detectHarrisFeatures(sourcePixels, width, height, {...options,bounds:options.sourceBounds}).map(feature => describe(sourcePixels, feature)).filter(feature => feature.descriptors.length);
  const target = detectHarrisFeatures(targetPixels, width, height, {...options,bounds:options.targetBounds}).map(feature => describe(targetPixels, feature)).filter(feature => feature.descriptors.length);
  const forward = new Map, backward = new Map;
  for (const feature of source) forward.set(feature, nearest(feature.descriptors, target));
  for (const feature of target) backward.set(feature, nearest(feature.descriptors, source));
  const matches = [];
  for (const feature of source) {
    const { best, second } = forward.get(feature);
    if (!best || !second || best.distance > second.distance * .62) continue;
    const inverse = backward.get(best.candidate);
    if (inverse?.best?.candidate !== feature || !inverse.second || inverse.best.distance > inverse.second.distance * .62) continue;
    matches.push({ source: { x: feature.x, y: feature.y }, target: { x: best.candidate.x, y: best.candidate.y }, distance: best.distance });
  }
  return { sourceFeatureCount: source.length, targetFeatureCount: target.length, matches };
}

function solveLinearSystem(matrix, values) {
  const size = values.length, augmented = matrix.map((row, index) => [...row, values[index]]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivot][column])) pivot = row;
    if (Math.abs(augmented[pivot][column]) < 1e-9) return null;
    [augmented[column], augmented[pivot]] = [augmented[pivot], augmented[column]];
    const divisor = augmented[column][column];
    for (let index = column; index <= size; index += 1) augmented[column][index] /= divisor;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = augmented[row][column];
      for (let index = column; index <= size; index += 1) augmented[row][index] -= factor * augmented[column][index];
    }
  }
  return augmented.map(row => row[size]);
}

export function homographyFromMatches(matches) {
  if (!Array.isArray(matches) || matches.length < 4) return null;
  const matrix = [], values = [];
  for (const match of matches.slice(0, 4)) {
    const { x, y } = match.source, u = match.target.x, v = match.target.y;
    matrix.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); values.push(u);
    matrix.push([0, 0, 0, x, y, 1, -v * x, -v * y]); values.push(v);
  }
  const solved = solveLinearSystem(matrix, values);
  return solved ? [...solved, 1] : null;
}

export function projectHomography(homography, point) {
  if (!homography) return null;
  const denominator = homography[6] * point.x + homography[7] * point.y + homography[8];
  if (Math.abs(denominator) < 1e-9) return null;
  return { x: (homography[0] * point.x + homography[1] * point.y + homography[2]) / denominator, y: (homography[3] * point.x + homography[4] * point.y + homography[5]) / denominator };
}

export function ransacHomography(matches, { iterations = 120, ransacThreshold = 4 } = {}) {
  if (!Array.isArray(matches) || matches.length < 4) return { inliers: [], homography: null };
  let best = [], bestHomography = null, seed = 0x9e3779b9;
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const indices = new Set;
    while (indices.size < 4) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; indices.add(Math.floor(seed / 4294967296 * matches.length)); }
    const homography = homographyFromMatches([...indices].map(index => matches[index]));
    if (!homography) continue;
    const inliers = matches.filter(match => { const projected = projectHomography(homography, match.source); return projected && Math.hypot(projected.x - match.target.x, projected.y - match.target.y) <= ransacThreshold; });
    if (inliers.length > best.length) { best = inliers; bestHomography = homography; }
  }
  return best.length >= 4 ? { inliers: best, homography: bestHomography } : { inliers: [], homography: null };
}

export function featureMeasurement(sourcePixels, targetPixels, width, height, options = {}) {
  const matched = mutualPatchMatches(sourcePixels, targetPixels, width, height, options), consensus = ransacHomography(matched.matches, options);
  const inliers = consensus.inliers;
  const xs = inliers.map(match => match.source.x), ys = inliers.map(match => match.source.y);
  const coverage = inliers.length ? ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))) / (width * height) : 0;
  return { sourceFeatureCount: matched.sourceFeatureCount, targetFeatureCount: matched.targetFeatureCount, matchCount: matched.matches.length, inlierCount: inliers.length, inlierRatio: matched.matches.length ? inliers.length / matched.matches.length : 0, coverage: clamp(coverage, 0, 1), homography: consensus.homography, inliers, ...(options.includeRawMatches ? { rawMatches: matched.matches } : {}) };
}
