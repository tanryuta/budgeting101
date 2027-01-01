/**
 * Errors a route can throw on purpose. The error handler in app.ts turns them into
 * `{ "error": "message" }` with the given status, so the app can show the message as is.
 * Anything else becomes a 500 with a generic message, and the details go to the log only.
 */
export class HttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const notSignedIn = () => new HttpError(401, 'Please sign in again');
