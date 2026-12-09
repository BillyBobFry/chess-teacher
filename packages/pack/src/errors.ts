export type PackErrorCode =
  "invalid_pack" | "invalid_fen" | "invalid_input" | "eval_error" | "invalid_opening";

export class PackError extends Error {
  constructor(
    readonly code: PackErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "PackError";
  }
}
