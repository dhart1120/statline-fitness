/**
 * Testing tools (Settings → Testing, "pretend date/time"). Off unless VITE_TESTING_TOOLS=true,
 * e.g. in .env.development.local so only the dev server has them.
 */
export const testingTools = import.meta.env.VITE_TESTING_TOOLS === 'true';
