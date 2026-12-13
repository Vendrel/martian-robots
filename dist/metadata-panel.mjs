/**
 * Builds and renders image metadata without interpreting remote values as HTML.
 * The rover APIs are data sources, not trusted markup sources.
 */
const IMAGE_SOURCE_HOSTS = new Set([
  'mars.nasa.gov',
  'mars.jpl.nasa.gov',
  'pds-imaging.jpl.nasa.gov',
]);

export function metadataPanelRows(image, {
  labels,
  roverName,
  formatDate,
  unavailable = '—',
} = {}) {
  const axis = image?.model?.A?.map(value => Number(value).toFixed(6)).join(', ');
  return [
    [labels?.rover, roverName],
    [labels?.camera, image?.instrument || image?.camera?.instrument],
    [labels?.sol, image?.sol],
    [labels?.earthDate, formatDate?.(image?.date_taken || image?.date_taken_utc)],
    [labels?.captured, image?.date_taken || image?.date_taken_utc],
    [labels?.siteDrive, `${image?.site ?? unavailable} / ${image?.drive ?? unavailable}`],
    [labels?.cameraModel, image?.model?.type],
    [labels?.cameraAxis, axis],
    [labels?.cameraPosition, image?.camera_position || image?.camera?.camera_position || unavailable],
    [labels?.mastAngles, `${image?.extended?.mast_az ?? image?.extended?.mastAz ?? unavailable}° / ${image?.extended?.mast_el ?? image?.extended?.mastEl ?? unavailable}°`],
  ];
}

export function renderMetadataRows(container, rows, documentRef = document, unavailable = '—') {
  const elements = rows.map(([label, value]) => {
    const row = documentRef.createElement('div');
    const term = documentRef.createElement('dt');
    const description = documentRef.createElement('dd');
    term.textContent = label || unavailable;
    description.textContent = value || unavailable;
    row.append(term, description);
    return row;
  });
  container.replaceChildren(...elements);
}

export function safeExternalUrl(value) {
  try {
    const parsed = new URL(String(value || ''));
    return parsed.protocol === 'https:' && IMAGE_SOURCE_HOSTS.has(parsed.hostname) ? parsed.href : null;
  } catch {
    return null;
  }
}
