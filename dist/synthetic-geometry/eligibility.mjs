const productPattern = /^(.*?)([A-Z])(\d\d)_DXXX$/i;

export function imageIdentity(image) {
  return String(image?.imageid || image?.image_id || image?.filename || image?.https_url || image?.url || '');
}

export function mastcamProduct(image) {
  const match = imageIdentity(image).match(productPattern);
  return match ? { family: match[1], type: match[2].toUpperCase(), sequence: match[3] } : null;
}

// The caller supplies only geometries from the selected location. Camera
// instrument and product family do not constrain visual overlap.
export function selectVisualReferences(candidate, references, limit = Infinity) {
  return references.filter(reference => imageIdentity(reference) !== imageIdentity(candidate)
    && reference?.https_url && reference?.model?.orientation?.q
    && ['C', 'A', 'H', 'V'].every(key => Array.isArray(reference.model[key]) && reference.model[key].length === 3 && reference.model[key].every(Number.isFinite)))
    .sort((a, b) => imageIdentity(a).localeCompare(imageIdentity(b))).slice(0, limit);
}

function dimensions(image) {
  const width = Number(image?.width ?? image?.extended?.width ?? image?.extended?.image_width);
  const height = Number(image?.height ?? image?.extended?.height ?? image?.extended?.image_height);
  return Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0 ? { width, height } : null;
}

function pixelScale(candidate, reference) {
  const target = dimensions(candidate), source = dimensions(reference);
  if (!target || !source) return null;
  const x = target.width / source.width, y = target.height / source.height;
  return Math.abs(x - y) <= 1e-9 && x > 0 ? { x, y } : null;
}

function sameCrop(candidate, reference) {
  const candidateCrop = String(candidate?.subframe_rect || candidate?.extended?.subframeRect || '');
  const referenceCrop = String(reference?.subframe_rect || reference?.extended?.subframeRect || '');
  return Boolean(candidateCrop) && candidateCrop === referenceCrop;
}

function transferReason(candidate, reference) {
  if (!candidate?.mastcamHighResolution || candidate.mastcamHighResolution.requiresDemosaic) return 'requires-demosaic-or-no-source';
  if (candidate.mastcamHighResolution.kind !== 'full-color-jpeg') return 'unverified-source-product';
  if (!reference?.model?.C || !reference?.model?.A || !reference?.model?.H || !reference?.model?.V) return 'reference-geometry-missing';
  if (reference.model.type !== 'CAHV') return 'unsupported-reference-distortion';
  if (!reference?.model?.orientation?.q) return 'reference-attitude-missing';
  if (!/^MAST_(LEFT|RIGHT)$/i.test(candidate.instrument || '') || candidate.instrument !== reference.instrument) return 'instrument-mismatch';
  if (candidate.mastcamHighResolution.productId !== imageIdentity(candidate)) return 'source-identity-mismatch';
  if (reference?.mastcamHighResolution?.productId !== imageIdentity(candidate)) return 'product-family-mismatch';
  const candidateProduct = mastcamProduct(candidate), referenceProduct = mastcamProduct(reference);
  if (!candidateProduct || !referenceProduct || candidateProduct.family !== referenceProduct.family) return 'product-family-mismatch';
  if (candidateProduct.type === referenceProduct.type) return 'identical-product-not-transfer';
  const candidateDimensions = dimensions(candidate), referenceDimensions = dimensions(reference);
  if (!candidateDimensions || !referenceDimensions) return 'dimensions-unavailable';
  if (candidateDimensions.width !== referenceDimensions.width || candidateDimensions.height !== referenceDimensions.height) {
    if (!pixelScale(candidate, reference)) return 'dimensions-or-aspect-mismatch';
  }
  if (!sameCrop(candidate, reference)) return 'crop-mismatch';
  return null;
}

/**
 * Returns a deterministic, conservative queue for level-1 geometry transfer.
 * It deliberately excludes every rover except Curiosity and never tries to
 * infer geometry from pixels.
 */
export function selectTransferCandidates({ rover, locationKey, candidates = [], references = [] } = {}) {
  const sortedCandidates = [...candidates].sort((a, b) => imageIdentity(a).localeCompare(imageIdentity(b)));
  if (rover !== 'curiosity') return sortedCandidates.map(candidate => ({ candidate, status: 'rejected', reason: 'unsupported-rover', locationKey, reference: null }));
  return sortedCandidates.map(candidate => {
    const compatible = references
      .filter(reference => reference?.instrument === candidate?.instrument && imageIdentity(reference) !== imageIdentity(candidate))
      .sort((a, b) => imageIdentity(a).localeCompare(imageIdentity(b)));
    for (const reference of compatible) {
      const reason = transferReason(candidate, reference);
      if (!reason) return { candidate, reference, status: 'eligible', reason: 'verified-product-family-transfer', locationKey, pixelScale: pixelScale(candidate, reference) };
    }
    const nearest = compatible[0] || null;
    return { candidate, reference: nearest, status: 'rejected', reason: nearest ? transferReason(candidate, nearest) || 'no-compatible-reference' : 'no-compatible-reference', locationKey };
  });
}
