export type PackErrorCode = "invalid_pack" | "invalid_fen" | "eval_error";

export class PackError extends Error {
  constructor(
    readonly code: PackErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PackError";
  }
}
