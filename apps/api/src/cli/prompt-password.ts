import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { MIN_PASSWORD_LENGTH } from '@myfood/shared';

/**
 * Fragt ein Passwort verdeckt ab (zweimal). Für Skripte: Umgebungsvariable MYFOOD_PASSWORD.
 * Das Passwort gehört nie in die Kommandozeile (Shell-Verlauf, ps).
 */
export async function askPassword(label = 'Passwort'): Promise<string> {
  const fromEnv = process.env.MYFOOD_PASSWORD;
  if (fromEnv) return fromEnv;
  if (!process.stdin.isTTY) {
    throw new Error('Kein Terminal: Passwort über MYFOOD_PASSWORD übergeben.');
  }
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  try {
    process.stdout.write(`${label} (mindestens ${MIN_PASSWORD_LENGTH} Zeichen): `);
    muted = true;
    const first = await rl.question('');
    muted = false;
    process.stdout.write('\nPasswort wiederholen: ');
    muted = true;
    const second = await rl.question('');
    muted = false;
    process.stdout.write('\n');
    if (first !== second) throw new Error('Die Passwörter stimmen nicht überein.');
    return first;
  } finally {
    rl.close();
  }
}
