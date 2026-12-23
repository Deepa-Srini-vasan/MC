/** Staff password and first-admin rules. No server imports, so scripts/setup can use them too. */
export const MIN_PASSWORD = 10;

/** Returns an error message, or null if the password is acceptable. */
export function checkPassword(pw: string) {
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use letters and at least one number";
  if (/^(.)\1+$/.test(pw) || /password|admin123|12345678/i.test(pw)) return "That password is too easy to guess";
  return null;
}

/** The sample admin's number from prisma/seed.ts. It is public, so a real store must never use it. */
export const SAMPLE_ADMIN_PHONE = "9000000001";

/** Why this login can't be a real store's admin, or null if it can. */
export function firstAdminProblem(phone: string, password: string): string | null {
  if (!/^[6-9]\d{9}$/.test(phone)) return "Enter a 10-digit Indian mobile number";
  if (phone === SAMPLE_ADMIN_PHONE) return `${SAMPLE_ADMIN_PHONE} is the public sample number. Use your own mobile number`;
  return checkPassword(password);
}

/** The sample data wipes the store first and adds a sample admin, so it may only run on a local SQLite file. */
export function canLoadSampleData(databaseUrl: string | undefined): boolean {
  return !!databaseUrl?.startsWith("file:");
}
