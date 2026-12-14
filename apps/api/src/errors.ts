/** Fehler mit festem Code und HTTP-Status; wird vom Fehler-Handler im einheitlichen Format ausgegeben. */
export class AppError extends Error {
  readonly statusCode: number;
  constructor(
    statusCode: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
  }
}

export const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Bitte anmelden.');
export const forbidden = (message = 'Zugriff verweigert.') =>
  new AppError(403, 'FORBIDDEN', message);
export const notFound = (what = 'Ressource') =>
  new AppError(404, 'NOT_FOUND', `${what} nicht gefunden.`);
