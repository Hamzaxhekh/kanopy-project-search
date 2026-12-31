export class AppError extends Error {
  constructor(
    message: string,
    readonly code = "INVALID_REQUEST",
  ) {
    super(message);
    this.name = "AppError";
  }
}
