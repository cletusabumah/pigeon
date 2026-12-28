import { reconstructGame } from './reconstruct.js'

onmessage = ({ data: { id, cells } }) => postMessage({ id, moves: reconstructGame(cells) })
