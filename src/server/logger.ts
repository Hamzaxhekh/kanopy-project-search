type LogContext = Readonly<Record<string, string | number | boolean>>;

function write(
  level: "info" | "error",
  event: string,
  context?: LogContext,
): void {
  console[level](
    JSON.stringify({
      level,
      event,
      timestamp: new Date().toISOString(),
      ...context,
    }),
  );
}

export const logger = {
  info: (event: string, context?: LogContext) => write("info", event, context),
  error: (event: string, context?: LogContext) =>
    write("error", event, context),
};
