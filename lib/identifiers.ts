/**
 * Library card numbers, patron IDs and QR codes are stored in capitals
 * (LIB-2026-A1B2C3D4, STU-123456, FAC-JUAN.CRUZ, QR-6010), so a typed
 * "stu-123456" is the same ID as "STU-123456".
 */
export function toIdentifier(value: string): string {
  return value.trim().toUpperCase();
}

/** Record IDs are UUIDs; checking the shape first turns a mistyped URL into "not found" instead of a database error. */
export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
