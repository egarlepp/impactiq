/** A fixed UUID for a small number, for tests that need several ids they can tell apart. */
export function testUuid(n: number): string {
  return `3f2b8c1e-5d47-4a9b-9c06-${String(n).padStart(12, '0')}`
}
