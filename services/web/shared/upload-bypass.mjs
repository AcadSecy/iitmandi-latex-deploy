export const UPLOAD_ENCODING_HEADER = 'X-Overleaf-Upload-Encoding'
export const UPLOAD_ENCODING_BASE64 = 'base64'
export const UPLOAD_METADATA_ENCODING_HEADER =
  'X-Overleaf-Upload-Metadata-Encoding'
export const UPLOAD_CHUNK_HEADER_PREFIX = 'X-Overleaf-Upload-'
export const UPLOAD_CHUNK_ID_HEADER = 'X-Overleaf-Upload-Id'
export const UPLOAD_CHUNK_INDEX_HEADER = 'X-Overleaf-Upload-Chunk-Index'
export const UPLOAD_CHUNK_TOTAL_HEADER = 'X-Overleaf-Upload-Chunk-Total'
export const UPLOAD_CHUNK_FINALIZE_HEADER = 'X-Overleaf-Upload-Finalize'
export const UPLOAD_CHUNK_ENDPOINT = '/upload-chunk'
export const UPLOAD_CHUNK_RAW_BYTES = 6 * 1024 * 1024
export const UPLOAD_CHUNK_MAX_TOTAL = 1000
export const UPLOAD_CHUNK_ENCODED_MAX_BYTES =
  Math.ceil(UPLOAD_CHUNK_RAW_BYTES / 3) * 4 + 4096
