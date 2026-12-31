import { AppError } from "../errors";

export function appOrigin(): string {
  const value = process.env.APP_URL;
  if (!value)
    throw new AppError(
      "Set APP_URL before using email invitations.",
      "CONFIGURATION_REQUIRED",
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AppError("APP_URL must be an absolute URL.");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(
        local &&
        process.env.NODE_ENV !== "production" &&
        url.protocol === "http:"
      ))
  ) {
    throw new AppError(
      "APP_URL must use HTTPS, except localhost in development.",
    );
  }
  return url.origin;
}

export function deliverySecret(): string {
  const secret = process.env.DELIVERY_SECRET;
  if (!secret || secret.length < 32)
    throw new AppError(
      "Set DELIVERY_SECRET to at least 32 random characters before sending invitations.",
      "CONFIGURATION_REQUIRED",
    );
  return secret;
}
