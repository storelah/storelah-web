/**
 * An error whose message is written for the person and may be shown to them as it is. Anything else that fails (a
 * model provider's error, a model output that failed validation, a database error) can carry internals: model output,
 * lint details, SQL, hostnames. Places that turn an error into text for the browser show only these messages and a
 * generic one otherwise (the Build chat: src/app/api/build/route.ts).
 */
export class UserFacingError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "UserFacingError";
  }
}
