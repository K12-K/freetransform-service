/** An error whose message is safe to show to the person who uploaded the file. */
export class UserError extends Error {
  constructor(message, status = 422) {
    super(message);
    this.name = "UserError";
    this.userMessage = message;
    this.status = status;
  }
}
