const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True for a value a Postgres uuid column accepts; it raises an error on any other text. */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

/** The value as Postgres writes a UUID (lower case), so ids compare as plain text. Null when it isn't one. */
export function toUuid(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null
}
