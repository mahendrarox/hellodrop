/** Lets unit tests import app components that `import "./x.css"` (Next handles CSS; plain Node cannot). Import this FIRST. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
(require as unknown as { extensions: Record<string, () => void> }).extensions[".css"] = () => {};
