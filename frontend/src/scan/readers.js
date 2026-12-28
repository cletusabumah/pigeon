import { ON_PAGES, USES_SCAN_SERVICE } from '../config'

/** What the Scan tab says about the reader in use. */
const ABOUT = {
  pigeon: `${
    ON_PAGES
      ? 'The photo stays on this device.'
      : 'The photo is read on this device and only goes to the Pigeon server when you save the game.'
  } Pigeon reads only the moves, so you type the names yourself. The first scan takes longer, because the reader has to be downloaded.`,
  // People have to know when their photo goes to another company.
  ...((USES_SCAN_SERVICE || !ON_PAGES) && {
    claude_vision: 'The photo is sent to Claude, an AI model made by Anthropic, which reads the moves and the names.',
  }),
}

export const aboutReader = (provider) => ABOUT[provider] ?? 'The photo is sent to the Pigeon server and read there.'
