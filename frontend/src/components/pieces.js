const files = import.meta.glob('../assets/pieces/*.svg', { eager: true, query: '?url', import: 'default' })

/** The picture of each piece, drawn by Colin M.L. Burnett (see third-party.txt): PIECES.wK is the white king, PIECES.bP a black pawn. */
export const PIECES = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.match(/(\w+)\.svg$/)[1], url]))
