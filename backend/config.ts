export const PORT = Number(process.env.PORT || 4000);
export const TEMPORAL_ADDRESS = process.env.TEMPORAL_ADDRESS || '127.0.0.1:7233';
export const TEMPORAL_NAMESPACE = process.env.TEMPORAL_NAMESPACE || 'default';
export const SUPPLIER_BASE_URL = process.env.SUPPLIER_BASE_URL || `http://127.0.0.1:${PORT}`;
