import { fileURLToPath } from 'node:url';

/** Library and scratch files. Defaults to ./data in the repo; set APPCEPTION_DATA to keep them elsewhere. */
export const DATA_DIR = process.env.APPCEPTION_DATA ?? fileURLToPath(new URL('../data', import.meta.url));
