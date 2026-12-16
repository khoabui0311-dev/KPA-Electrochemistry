// Pure view state for a disposable mock; no scientific calculations or persistence.
export function loadWorkbook(payload) {
  if (payload?.schema !== 'eis01a.mock.v1' || payload?.source !== 'synthetic-only' || !Array.isArray(payload.datasets) || !payload.datasets.length) {
    throw new Error('Unsupported mock contract');
  }
  const ids = new Set();
  for (const dataset of payload.datasets) {
    if (typeof dataset.id !== 'string' || ids.has(dataset.id) || !Array.isArray(dataset.rows)) throw new Error('Invalid dataset identity');
    ids.add(dataset.id);
    const rowIds = new Set();
    for (const row of dataset.rows) {
      if (typeof row.row_id !== 'string' || rowIds.has(row.row_id)) throw new Error('Invalid row identity');
      rowIds.add(row.row_id);
    }
  }
  return { datasets: payload.datasets, activeId: payload.datasets[0].id, selected: null, tab: 'workbook' };
}
export function selectDataset(state, id) {
  if (!state.datasets.some(d => d.id === id)) throw new Error('Unknown dataset');
  return { ...state, activeId: id, selected: null };
}
export function activeDataset(state) { return state.datasets.find(d => d.id === state.activeId); }
export function selectRow(state, rowId) {
  if (!activeDataset(state).rows.some(r => r.row_id === rowId)) throw new Error('Unknown row');
  return { ...state, selected: { datasetId: state.activeId, rowId } };
}
export function changeTab(state, tab) {
  if (!['workbook', 'graph', 'analysis', 'results'].includes(tab)) throw new Error('Unknown tab');
  return { ...state, tab };
}
