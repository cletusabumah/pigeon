/**
 * The app is built in two ways. Normally it talks to the FastAPI backend. Built with
 * `--mode pages` it runs from GitHub Pages without one, and keeps the games in this browser.
 */
export const ON_PAGES = import.meta.env.MODE === 'pages'

/**
 * How photos are read. OCR_PROVIDER decides that, not the user. The backend tells the app (see
 * backend/app/ocr/__init__.py). Without a backend, this is it: pigeon, the app's own reader in the
 * browser, or claude_vision, which sends photos to the scan service (see /scan-service).
 */
export const PROVIDER = import.meta.env.VITE_OCR_PROVIDER || 'pigeon'
export const USES_SCAN_SERVICE = ON_PAGES && PROVIDER === 'claude_vision'
export const SCAN_URL = (import.meta.env.VITE_SCAN_URL ?? '').replace(/\/+$/, '')
