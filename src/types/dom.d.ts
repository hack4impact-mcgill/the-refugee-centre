// Browser APIs every supported browser has that TypeScript's DOM types don't
// include yet. A script (no imports or exports), so these merge with them.

interface FocusOptions {
  /** Whether to show a focus ring, rather than leave it to the browser */
  focusVisible?: boolean;
}
