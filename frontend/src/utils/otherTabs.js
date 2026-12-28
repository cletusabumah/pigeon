/** Pigeon can be open in several tabs. Each one tells the others when it has changed something that is stored. */
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pigeon')

export const tellOtherTabs = () => channel?.postMessage('changed')

/** @returns {() => void} stops listening */
export function onOtherTabs(listener) {
  channel?.addEventListener('message', listener)
  return () => channel?.removeEventListener('message', listener)
}
