"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  Mail,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { useReception } from "./reception-provider";
import {
  Field,
  Modal,
  errorMessage,
  inputClass,
  primaryClass,
  secondaryClass,
} from "./admin/shared";

type CodeDelivery = {
  message: string;
  retryAfterSeconds: number;
  expiresInSeconds: number;
};

export function AccountEmailDialog({
  currentEmail,
  close,
}: {
  currentEmail?: string;
  close: () => void;
}) {
  const { online, refresh, notify } = useReception();
  const [step, setStep] = useState<"details" | "verify">("details");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "confirm" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [retryAt, setRetryAt] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const codeInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === "verify" && !busy) codeInput.current?.focus();
  }, [step, busy]);
  useEffect(() => {
    if (!expiresAt) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [expiresAt]);

  const resendSeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const expirySeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const expired = step === "verify" && expirySeconds === 0;
  const normalizedEmail = email.trim().toLowerCase();
  const sameEmail =
    !!currentEmail && normalizedEmail === currentEmail.toLowerCase();

  function dismiss() {
    setPassword("");
    setCode("");
    close();
  }

  async function sendCode(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || !online || resendSeconds > 0 || sameEmail) return;
    setBusy("send");
    setError("");
    setMessage("");
    try {
      const response = await api<CodeDelivery>(
        "/api/auth/email-change/request",
        {
          method: "POST",
          body: JSON.stringify({ email: normalizedEmail, password }),
        },
      );
      const sentAt = Date.now();
      setNow(sentAt);
      setEmail(normalizedEmail);
      setRetryAt(sentAt + response.retryAfterSeconds * 1000);
      setExpiresAt(sentAt + response.expiresInSeconds * 1000);
      setCode("");
      setMessage(response.message);
      setStep("verify");
      codeInput.current?.focus();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  async function confirmCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !online || expired || !/^\d{6}$/.test(code)) return;
    setBusy("confirm");
    setError("");
    try {
      await api("/api/auth/email-change/confirm", {
        method: "POST",
        body: JSON.stringify({ email: normalizedEmail, code }),
      });
      setPassword("");
      setCode("");
      await refresh();
      notify("Your account email has been updated.");
      close();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Modal
      title="Account email"
      description="Keep your password recovery address up to date."
      close={dismiss}
    >
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-[#e2e9da] bg-[#f5f8ef] p-4">
        <Mail
          aria-hidden
          size={19}
          className="mt-0.5 shrink-0 text-[#687d56]"
        />
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-[#69745f]">
            Your registered email
          </p>
          <p className="mt-1 break-all text-sm text-[#405039]">
            {currentEmail || "No recovery email added yet"}
          </p>
        </div>
      </div>
      {!online && (
        <p
          role="status"
          className="mb-4 flex items-start gap-2 rounded-xl bg-[#fbf4e5] p-3 text-xs leading-relaxed text-[#796641]"
        >
          <WifiOff aria-hidden size={16} className="mt-0.5 shrink-0" />
          Connect to the internet to update your account email.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-[#fff0eb] p-3 text-sm leading-relaxed text-[#9d4f40]"
        >
          {error}
        </p>
      )}
      {step === "details" ? (
        <form onSubmit={sendCode} className="space-y-5">
          <Field
            label="New email address"
            hint="We’ll send a six-digit verification code to this address."
          >
            <input
              autoFocus
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className={inputClass}
              placeholder="you@example.com"
              disabled={!!busy}
            />
          </Field>
          <Field
            label="Current password"
            hint="Confirm it’s you before changing your recovery address."
          >
            <div className="relative">
              <input
                aria-label="Current password"
                name="password"
                type={showPassword ? "text" : "password"}
                required
                maxLength={72}
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={`${inputClass} pr-12`}
                disabled={!!busy}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-1 top-0.5 flex h-11 w-11 items-center justify-center rounded-lg text-[#68775e] hover:bg-[#f0f4e9]"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </Field>
          {sameEmail && (
            <p className="text-xs text-[#796641]">
              This is already your registered email. Enter a different address
              to change it.
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-[#e7ecdf] pt-4">
            <button type="button" className={secondaryClass} onClick={dismiss}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!!busy || !online || sameEmail || resendSeconds > 0}
              className={primaryClass}
            >
              {busy === "send" ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Mail size={16} />
              )}
              {busy === "send"
                ? "Sending code…"
                : resendSeconds > 0
                  ? `Send code in ${resendSeconds}s`
                  : "Send verification code"}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={confirmCode} className="space-y-5">
          <div>
            <p className="text-sm leading-relaxed text-[#526246]">
              Enter the six-digit code sent to{" "}
              <strong className="break-all font-medium text-[#344d34]">
                {email}
              </strong>
              .
            </p>
            <p className="mt-2 text-xs leading-relaxed text-[#69765f]">
              Your registered email stays the same until the code is verified.
              Check your spam folder if the message hasn’t arrived.
            </p>
          </div>
          {message && (
            <p role="status" className="text-xs leading-relaxed text-[#5c764b]">
              {message}
            </p>
          )}
          <Field label="Verification code">
            <input
              ref={codeInput}
              name="code"
              type="text"
              required
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              autoComplete="one-time-code"
              value={code}
              onChange={(event) =>
                setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
              }
              onPaste={(event) => {
                event.preventDefault();
                setCode(
                  event.clipboardData
                    .getData("text")
                    .replace(/\D/g, "")
                    .slice(0, 6),
                );
              }}
              className={`${inputClass} h-14 text-center font-mono text-2xl tracking-[.3em]`}
              placeholder="000000"
              disabled={!!busy}
            />
          </Field>
          {expired ? (
            <p role="alert" className="text-xs text-[#9d4f40]">
              This code has expired. Send a new code to continue.
            </p>
          ) : (
            <p className="flex items-center gap-1.5 text-xs text-[#69765f]">
              <ShieldCheck aria-hidden size={13} />
              Code expires in {Math.floor(expirySeconds / 60)}:
              {String(expirySeconds % 60).padStart(2, "0")}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[#5c744c] disabled:opacity-50"
              disabled={!!busy}
              onClick={() => {
                setStep("details");
                setCode("");
                setError("");
                setMessage("");
              }}
            >
              <ArrowLeft size={14} />
              Use a different email
            </button>
            <button
              type="button"
              className="min-h-11 text-xs font-medium text-[#5c744c] disabled:opacity-60"
              disabled={!!busy || !online || resendSeconds > 0}
              onClick={() => void sendCode()}
            >
              {busy === "send"
                ? "Sending code…"
                : resendSeconds > 0
                  ? `Resend code in ${resendSeconds}s`
                  : "Resend code"}
            </button>
          </div>
          <button
            type="submit"
            disabled={!!busy || !online || expired || !/^\d{6}$/.test(code)}
            className={`${primaryClass} w-full`}
          >
            {busy === "confirm" ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <ShieldCheck size={16} />
            )}
            {busy === "confirm" ? "Verifying…" : "Verify & update email"}
            {!busy && <ArrowRight size={15} />}
          </button>
        </form>
      )}
    </Modal>
  );
}
