export class TrainerError extends Error {
  constructor(statusCode,message) {
    super(message);
    this.statusCode=statusCode;
  }
}
