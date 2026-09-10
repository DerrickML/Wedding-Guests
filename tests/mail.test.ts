import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assertMailConfiguration, sendAccountCode } from "@/lib/server/mail";
import { DataError } from "@/lib/data";

const mail = vi.hoisted(() => ({ createTransport: vi.fn(), sendMail: vi.fn(), close: vi.fn() }));
vi.mock("nodemailer", () => ({ default: { createTransport: mail.createTransport } }));

beforeEach(() => {
  vi.clearAllMocks();
  for (const [key, value] of Object.entries({ SMTP_HOST: "smtp.example.test", SMTP_PORT: "587", SMTP_SECURE: "false", SMTP_USER: "smtp-test-user", SMTP_PASS: "smtp-test-secret", SMTP_FROM: "reception@example.test" })) vi.stubEnv(key, value);
  mail.sendMail.mockReset().mockResolvedValue({ accepted: ["guest@example.test"], rejected: [] });
  mail.createTransport.mockReset().mockReturnValue({ sendMail: mail.sendMail, close: mail.close });
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); vi.restoreAllMocks(); });

const input = { to: "guest@example.test", name: "Example Guest", code: "012345", purpose: "password-reset" as const };

describe("account verification mail", () => {
  it("validates all required settings without connecting or leaking their values", () => {
    expect(() => assertMailConfiguration()).not.toThrow(); expect(mail.createTransport).not.toHaveBeenCalled();
    for (const key of ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM"]) {
      const original = process.env[key]; vi.stubEnv(key, "");
      try { assertMailConfiguration(); throw new Error("Expected configuration rejection"); } catch (error) {
        expect(error).toBeInstanceOf(DataError); expect((error as DataError).status).toBe(503); expect((error as Error).message).not.toContain("smtp-test"); expect((error as DataError).details).toBeUndefined();
      }
      vi.stubEnv(key, original!);
    }
  });

  it("requires a valid port, explicit TLS mode and one sender address", () => {
    for (const [key, value] of [["SMTP_PORT", "70000"], ["SMTP_PORT", "587trailing"], ["SMTP_SECURE", "yes"], ["SMTP_FROM", "first@example.test,second@example.test"], ["SMTP_HOST", "https://smtp.example.test"]]) {
      const original = process.env[key]; vi.stubEnv(key, value); expect(() => assertMailConfiguration()).toThrow(DataError); vi.stubEnv(key, original!);
    }
    vi.stubEnv("SMTP_PORT", "465"); expect(() => assertMailConfiguration()).toThrow(DataError);
    vi.stubEnv("SMTP_SECURE", "true"); expect(() => assertMailConfiguration()).not.toThrow();
  });

  it("forces STARTTLS, certificate validation, bounded timeouts and disabled content access", async () => {
    await sendAccountCode(input);
    const options = mail.createTransport.mock.calls[0][0];
    expect(options).toMatchObject({ host: "smtp.example.test", port: 587, secure: false, requireTLS: true, ignoreTLS: false, opportunisticTLS: false, tls: { minVersion: "TLSv1.2", rejectUnauthorized: true }, auth: { user: "smtp-test-user", pass: "smtp-test-secret" }, logger: false, debug: false, disableFileAccess: true, disableUrlAccess: true });
    expect(options.connectionTimeout).toBeLessThanOrEqual(10_000); expect(options.greetingTimeout).toBeLessThanOrEqual(10_000); expect(options.socketTimeout).toBeLessThanOrEqual(15_000); expect(options.dnsTimeout).toBeLessThanOrEqual(10_000); expect(mail.close).toHaveBeenCalledOnce();
  });

  it("supports implicit TLS on port 465", async () => {
    vi.stubEnv("SMTP_PORT", "465"); vi.stubEnv("SMTP_SECURE", "true"); await sendAccountCode(input);
    expect(mail.createTransport.mock.calls[0][0]).toMatchObject({ port: 465, secure: true, requireTLS: false, ignoreTLS: false, tls: { rejectUnauthorized: true } });
  });

  it("sends one recipient, escapes HTML names and supplies both purpose-specific formats", async () => {
    await sendAccountCode({ ...input, name: "<img src=x> & 'Guest'", purpose: "email-change" });
    const message = mail.sendMail.mock.calls[0][0];
    expect(message.to).toEqual({ name: "<img src=x> & 'Guest'", address: "guest@example.test" });
    expect(message.from).toEqual({ name: "Ever After Reception", address: "reception@example.test" });
    expect(message.subject).toContain("Confirm your email"); expect(message.subject).not.toContain(input.code);
    expect(message.text).toContain("confirm your new email address"); expect(message.text).toContain("012345"); expect(message.text).toContain("10 minutes"); expect(message.text).toContain("used once");
    expect(message.html).toContain("&lt;img src=x&gt; &amp; &#39;Guest&#39;"); expect(message.html).not.toContain("<img src=x>"); expect(message.html).toContain("012345"); expect(message.html).not.toContain("http://"); expect(message.html).not.toContain("https://");
    await sendAccountCode(input); expect(mail.sendMail.mock.calls[1][0].text).toContain("reset your password");
  });

  it("rejects invalid codes, multiple recipients and header injection without contacting SMTP", async () => {
    for (const value of [{ ...input, code: "12345" }, { ...input, code: "abcdef" }, { ...input, to: "a@example.test,b@example.test" }, { ...input, name: "Guest\r\nBcc:other@example.test" }]) await expect(sendAccountCode(value)).rejects.toMatchObject({ code: "MAIL_DELIVERY_FAILED", status: 503 });
    expect(mail.createTransport).not.toHaveBeenCalled();
  });

  it("sanitizes provider errors and recipient rejections without logging secrets", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined); const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mail.sendMail.mockRejectedValueOnce(new Error("SMTP smtp-test-secret guest@example.test code 012345 raw AUTH transcript"));
    await expect(sendAccountCode(input)).rejects.toMatchObject({ code: "MAIL_DELIVERY_FAILED", status: 503, message: "Email verification is unavailable. Please contact the reception administrator." });
    expect(log).not.toHaveBeenCalled(); expect(warning).not.toHaveBeenCalled(); expect(mail.close).toHaveBeenCalled();
    mail.sendMail.mockResolvedValueOnce({ accepted: [], rejected: ["guest@example.test"] }); await expect(sendAccountCode(input)).rejects.toMatchObject({ code: "MAIL_DELIVERY_FAILED", status: 503 });
  });

  it("stops waiting for a stalled SMTP provider at the overall deadline", async () => {
    vi.useFakeTimers(); mail.sendMail.mockReturnValue(new Promise(() => undefined));
    const result = expect(sendAccountCode(input)).rejects.toMatchObject({ code: "MAIL_DELIVERY_FAILED", status: 503 });
    await vi.advanceTimersByTimeAsync(20_000); await result; expect(mail.close).toHaveBeenCalledOnce();
  });
});
