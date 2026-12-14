import { hash, verify } from '@node-rs/argon2';

// Argon2id mit den Standardparametern der Bibliothek (OWASP-konform).
export const hashPassword = (password: string): Promise<string> => hash(password);

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Prüft gegen einen Platzhalter-Hash, wenn die E-Mail unbekannt ist. So dauert die Antwort
 * bei unbekannten und bekannten Konten etwa gleich lang (kein Rückschluss auf vorhandene Konten).
 */
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword('dummy-password-for-timing');
  await verifyPassword(await dummyHash, password);
}
