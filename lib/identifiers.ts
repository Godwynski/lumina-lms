/**
 * Library card numbers, patron IDs and QR codes are stored in capitals
 * (LIB-2026-A1B2C3D4, STU-123456, FAC-JUAN.CRUZ, QR-6010), so a typed
 * "stu-123456" is the same ID as "STU-123456".
 */
export function toIdentifier(value: string): string {
  return value.trim().toUpperCase();
}
