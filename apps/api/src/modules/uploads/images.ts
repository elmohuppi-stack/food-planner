import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const FULL_SIZE = 1600;
export const THUMB_SIZE = 400;
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
/** Schutz vor Dekompressionsbomben: größere Bilder werden abgelehnt */
const MAX_INPUT_PIXELS = 50_000_000;

export class InvalidImageError extends Error {
  constructor(
    readonly reason: 'UNSUPPORTED_TYPE' | 'UNREADABLE',
    message: string,
  ) {
    super(message);
    this.name = 'InvalidImageError';
  }
}

export type ImageVariant = 'full' | 'thumb';

/** Dateiname einer Variante; `base` ist ein Zufallsname, nie Benutzereingabe. */
export const imageFile = (base: string, variant: ImageVariant) =>
  variant === 'thumb' ? `${base}-thumb.webp` : `${base}.webp`;

const BASE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isImageBase = (v: string) => BASE_RE.test(v);

/**
 * Prüft das Bild am Inhalt (nicht am Dateinamen oder Content-Type), dreht es nach EXIF,
 * entfernt alle Metadaten (EXIF, GPS) und erzeugt WebP in zwei Größen.
 */
export async function processImage(input: Buffer): Promise<{ full: Buffer; thumb: Buffer }> {
  let format: string | undefined;
  try {
    format = (await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS }).metadata()).format;
  } catch {
    // Kein erkennbares Bildformat (Text, PDF, Skript …): wie ein nicht erlaubter Typ behandeln
    throw new InvalidImageError('UNSUPPORTED_TYPE', 'Erlaubt sind nur JPEG, PNG und WebP.');
  }
  if (!format || !ALLOWED_FORMATS.has(format)) {
    throw new InvalidImageError('UNSUPPORTED_TYPE', 'Erlaubt sind nur JPEG, PNG und WebP.');
  }
  const render = (size: number) =>
    sharp(input, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate() // EXIF-Ausrichtung anwenden; danach werden Metadaten nicht mitgeschrieben
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  try {
    const [full, thumb] = await Promise.all([render(FULL_SIZE), render(THUMB_SIZE)]);
    return { full, thumb };
  } catch (cause) {
    throw new InvalidImageError('UNREADABLE', `Die Bilddatei ist nicht lesbar: ${String(cause)}`);
  }
}

/** Dateiablage für Rezeptbilder (ein Volume, in Docker eingehängt). */
export class ImageStore {
  private readonly dir: string;
  constructor(root: string) {
    this.dir = join(root, 'recipes');
  }

  async save(images: { full: Buffer; thumb: Buffer }): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    const base = randomUUID();
    await Promise.all([
      writeFile(join(this.dir, imageFile(base, 'full')), images.full),
      writeFile(join(this.dir, imageFile(base, 'thumb')), images.thumb),
    ]);
    return base;
  }

  async read(base: string, variant: ImageVariant): Promise<Buffer | null> {
    if (!isImageBase(base)) return null;
    try {
      return await readFile(join(this.dir, imageFile(base, variant)));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async remove(base: string): Promise<void> {
    if (!isImageBase(base)) return;
    await Promise.all([
      rm(join(this.dir, imageFile(base, 'full')), { force: true }),
      rm(join(this.dir, imageFile(base, 'thumb')), { force: true }),
    ]);
  }
}
