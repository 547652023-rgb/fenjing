import "@testing-library/jest-dom/vitest";

// Component tests use object URLs as opaque handles. Keep them independent of
// the jsdom-to-Node Blob conversion used by some Vitest versions.
let nextObjectUrl = 0;
Object.defineProperties(URL, {
  createObjectURL: {
    configurable: true,
    writable: true,
    value: () => `blob:storyboard-test/${++nextObjectUrl}`,
  },
  revokeObjectURL: {
    configurable: true,
    writable: true,
    value: () => undefined,
  },
});
