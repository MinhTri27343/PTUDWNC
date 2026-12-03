export type ErrorCode =
  | "NOT_FOUND"
  | "FORBIDDEN"
  | "INVALID_INPUT"
  | "TOO_LATE" // vi phạm rule: không đổi lịch trong vòng N giờ trước giờ chơi
  | "STALE_VERSION" // booking đã đổi/huỷ kể từ lúc bản nháp được soạn
  | "SLOT_TAKEN"; // slot (hoặc sân) đã có người đặt

export const HTTP_STATUS: Record<ErrorCode, number> = {
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  INVALID_INPUT: 400,
  TOO_LATE: 422,
  STALE_VERSION: 409,
  SLOT_TAKEN: 409,
};

export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "DomainError";
  }
}
