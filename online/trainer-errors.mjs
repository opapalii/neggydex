export class TrainerError extends Error {
  constructor(statusCode,message,retryAfter) {
    super(message);
    this.statusCode=statusCode;
    if(retryAfter)this.retryAfter=retryAfter;
  }
}
