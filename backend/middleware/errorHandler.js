// An error with an HTTP status code and an optional message for each field.
export class AppError extends Error {
  constructor(statusCode, message, fields) {
    super(message);
    this.statusCode = statusCode;
    this.fields = fields;
  }
}

export function notFound(req, res) {
  res.status(404).json({ error: `No API found at ${req.method} ${req.path}` });
}

// Express sends every error here, so all errors look the same to the frontend.
export function errorHandler(error, req, res, next) {
  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "The request body is not valid JSON." });
  }
  const statusCode = error.statusCode || 500;
  if (statusCode >= 500) console.error(error);
  res.status(statusCode).json({
    error: statusCode >= 500 ? "Something went wrong on the server." : error.message,
    ...(error.fields && { fields: error.fields }),
  });
}
