import nodemailer from "nodemailer";
import { z } from "zod";
import { DataError } from "@/lib/data";

const unavailable = "Email verification is unavailable. Please contact the reception administrator.";
const MailConfigurationSchema = z.object({
  host: z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/),
  port: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(65535)),
  secure: z.enum(["true", "false"]).transform((value) => value === "true"),
  user: z.string().min(1).max(512),
  pass: z.string().min(1).max(4096),
  from: z.email().max(254),
}).refine((value) => value.port !== 465 || value.secure, { message: "Port 465 requires implicit TLS." });

function mailConfiguration() {
  const parsed = MailConfigurationSchema.safeParse({ host: process.env.SMTP_HOST, port: process.env.SMTP_PORT, secure: process.env.SMTP_SECURE, user: process.env.SMTP_USER, pass: process.env.SMTP_PASS, from: process.env.SMTP_FROM });
  if (!parsed.success) throw new DataError("MAIL_NOT_CONFIGURED", unavailable, 503);
  return parsed.data;
}

/** Validate local settings only; this never sends a message or opens a connection. */
export function assertMailConfiguration(): void { mailConfiguration(); }

const AccountCodeSchema = z.object({
  to: z.email().max(254), name: z.string().trim().min(1).max(120).regex(/^[^\r\n\0]*$/),
  code: z.string().regex(/^\d{6}$/), purpose: z.enum(["password-reset", "email-change"]),
}).strict();
export type AccountCodeMessage = z.infer<typeof AccountCodeSchema>;

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

export async function sendAccountCode(input: AccountCodeMessage): Promise<void> {
  const config = mailConfiguration();
  const parsed = AccountCodeSchema.safeParse(input);
  if (!parsed.success) throw new DataError("MAIL_DELIVERY_FAILED", unavailable, 503);
  const { to, name, code, purpose } = parsed.data;
  const action = purpose === "password-reset" ? "reset your password" : "confirm your new email address";
  const heading = purpose === "password-reset" ? "Reset your password" : "Confirm your email";
  let transport: ReturnType<typeof nodemailer.createTransport> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    transport = nodemailer.createTransport({
      host: config.host, port: config.port, secure: config.secure,
      auth: { user: config.user, pass: config.pass },
      // STARTTLS must succeed before authentication when TLS is not immediate.
      requireTLS: !config.secure, ignoreTLS: false, opportunisticTLS: false,
      tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
      connectionTimeout: 8_000, greetingTimeout: 5_000, socketTimeout: 10_000, dnsTimeout: 5_000,
      pool: false, logger: false, debug: false,
      disableFileAccess: true, disableUrlAccess: true,
    });
    const message = {
      from: { name: "Ever After Reception", address: config.from },
      to: { name, address: to },
      subject: `${heading} · Ever After`,
      text: `Hi ${name},\n\nUse this code to ${action}:\n\n${code}\n\nThe code expires in 10 minutes and can be used once. Enter it only in the Ever After app. Never share this code with anyone.\n\nIf you did not request this, you can ignore this email.\n\nEver After Reception`,
      html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;background:#f5f3ed;color:#243f36;font-family:Arial,sans-serif"><table role="presentation" style="width:100%;max-width:480px;margin:auto;border-collapse:collapse;background:#ffffff;border:1px solid #e3e6dd"><tr><td style="padding:32px"><p style="margin:0 0 28px;font-size:12px;letter-spacing:3px;color:#63776b">EVER AFTER · RECEPTION</p><h1 style="margin:0 0 20px;font-size:26px">${heading}</h1><p style="font-size:16px;line-height:1.6">Hi ${escapeHtml(name)},</p><p style="font-size:16px;line-height:1.6">Use this code to ${action}:</p><p style="padding:20px 12px;margin:24px 0;background:#eef3ed;text-align:center;font-family:monospace;font-size:36px;font-weight:bold;letter-spacing:5px">${code}</p><p style="font-size:14px;line-height:1.6">This code expires in <strong>10 minutes</strong> and can be used once. Enter it only in the Ever After app. Never share this code with anyone.</p><p style="margin-top:28px;font-size:13px;line-height:1.6;color:#63776b">If you did not request this, you can ignore this email.</p></td></tr></table></body></html>`,
      disableFileAccess: true, disableUrlAccess: true,
      headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
    };
    const delivery = transport.sendMail(message);
    const timeout = new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(new Error("mail_timeout")), 20_000); });
    const result = await Promise.race([delivery, timeout]);
    if (!result.accepted?.length || result.rejected?.length) throw new Error("mail_rejected");
  } catch {
    // SMTP exceptions can contain credentials, recipient addresses and message
    // bodies. Never attach the provider error as a cause, detail or log value.
    throw new DataError("MAIL_DELIVERY_FAILED", unavailable, 503);
  } finally {
    if (deadline) clearTimeout(deadline);
    try { transport?.close(); } catch { /* Cleanup errors must not expose SMTP details. */ }
  }
}
