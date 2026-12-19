export const SYNTHETIC_GEOMETRY_FORMAT = 'mars-rover-360-synthetic-geometry/v1';

const finiteVector = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
const finiteQuaternion = value => Array.isArray(value) && value.length === 4 && value.every(Number.isFinite);
const canonicalId = image => String(image?.imageid || image?.image_id || image?.filename || '');

function canonicalImage(image) {
  return {
    imageid: canonicalId(image), rover: image?.rover, sol: Number(image?.sol), instrument: image?.instrument,
    https_url: image?.https_url || image?.url, width: Number(image?.width), height: Number(image?.height),
  };
}

function geometryFrom(reference, pixelScale = { x: 1, y: 1 }) {
  const model = reference?.model;
  if (!model || model.type !== 'CAHV' || !finiteVector(model.C) || !finiteVector(model.A) || !finiteVector(model.H) || !finiteVector(model.V) || !finiteQuaternion(model.orientation?.q) || !Number.isFinite(pixelScale?.x) || !Number.isFinite(pixelScale?.y) || pixelScale.x <= 0 || pixelScale.y <= 0) return null;
  return {
    modelType: 'CAHV',
    components: { C: [...model.C], A: [...model.A], H: model.H.map(value => value * pixelScale.x), V: model.V.map(value => value * pixelScale.y) },
    attitude: [...model.orientation.q],
  };
}

export function createTransferredImage({ candidate, reference, locationKey, pixelScale, quality = {} } = {}) {
  const source = canonicalImage(candidate), geometry = geometryFrom(reference, pixelScale);
  if (!geometry || !source.imageid || !source.rover || !Number.isInteger(source.sol) || !source.instrument || !source.https_url || !Number.isInteger(source.width) || !Number.isInteger(source.height)) return null;
  return {
    ...source,
    camera_model_type: 'CAHV',
    camera_model_component_list: [geometry.components.C, geometry.components.A, geometry.components.H, geometry.components.V].map(component => `(${component.join(',')})`).join(';'),
    geometry_attitude: geometry.attitude,
    status: 'accepted', synthetic: true, sourceInstrument: source.instrument,
    references: [{ imageId: canonicalId(reference), role: 'geometry-source' }],
    synthetic_geometry: { modelType: geometry.modelType, components: geometry.components, locationKey },
    quality: { inliers: 0, inlierRatio: 1, angularResidualDeg: 0, coverage: 1, pixelScale, ...quality },
    decision: { reason: 'verified-product-family-transfer', reviewRequired: true },
  };
}

function validImage(image, rover, sol) {
  const geometry = image?.synthetic_geometry, components = geometry?.components;
  return image?.status === 'accepted' && image?.synthetic === true && image?.rover === rover && Number(image?.sol) === sol
    && typeof image?.imageid === 'string' && image.imageid.length > 0 && typeof image?.instrument === 'string' && image.instrument.length > 0
    && typeof image?.https_url === 'string' && /^https:\/\//.test(image.https_url) && Number.isInteger(image?.width) && image.width > 0 && Number.isInteger(image?.height) && image.height > 0
    && image?.camera_model_type === 'CAHV' && finiteQuaternion(image?.geometry_attitude)
    && geometry?.modelType === 'CAHV' && finiteVector(components?.C) && finiteVector(components?.A) && finiteVector(components?.H) && finiteVector(components?.V)
    && Array.isArray(image?.references) && image.references.length > 0 && image.references.every(reference => typeof reference?.imageId === 'string' && reference.imageId && typeof reference?.role === 'string' && reference.role)
    && typeof image?.decision?.reason === 'string' && typeof image?.decision?.reviewRequired === 'boolean';
}

export function validateSyntheticSidecar(value, { requireReviewed = false } = {}) {
  const rover = value?.rover, sol = Number(value?.sol);
  if (value?.format !== SYNTHETIC_GEOMETRY_FORMAT || !/^(curiosity|perseverance|spirit|opportunity)$/.test(rover) || !Number.isInteger(sol) || sol < 1 || !Array.isArray(value?.images)) return { valid: false, reason: 'invalid-sidecar-header' };
  if (!value?.algorithm?.name || !value?.algorithm?.version || !value?.createdAt) return { valid: false, reason: 'missing-provenance' };
  if (requireReviewed && (value?.review?.status !== 'approved' || typeof value?.review?.reviewedAt !== 'string')) return { valid: false, reason: 'review-not-approved' };
  const duplicate = new Set;
  for (const image of value.images) {
    if (!validImage(image, rover, sol)) return { valid: false, reason: 'invalid-synthetic-image' };
    if (duplicate.has(image.imageid)) return { valid: false, reason: 'duplicate-image-id' };
    duplicate.add(image.imageid);
  }
  return { valid: true, value };
}

export function createSidecar({ rover, sol, locationKey, createdAt, algorithm, images = [], results = [] } = {}) {
  const value = { format: SYNTHETIC_GEOMETRY_FORMAT, rover, sol, locationKey, createdAt, algorithm, review: { status: 'pending' }, images: [...images].sort((a, b) => a.imageid.localeCompare(b.imageid)), results: [...results].sort((a, b) => String(a.imageId).localeCompare(String(b.imageId))) };
  const validation = validateSyntheticSidecar(value);
  if (!validation.valid) throw Error(validation.reason);
  return value;
}

export function stableJson(value) {
  const sort = item => Array.isArray(item) ? item.map(sort) : item && typeof item === 'object' ? Object.fromEntries(Object.keys(item).sort().map(key => [key, sort(item[key])])) : item;
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}
