import bcrypt from "bcryptjs";
import { prisma } from "@/server/db/client";
import type {
  ChangePasswordBody,
  ForgotPasswordBody,
  LoginBody,
  RegisterBody,
  ResetPasswordBody,
} from "@/lib/validations/auth";
import type { SessionUser } from "@/lib/auth/get-session";
import { DEFAULT_PUBLIC_SIGNUP_ROLE } from "@/lib/rbac";
import {
  isSelfServeEnabled,
  SELF_SERVE_SIGNUP_PLAN,
} from "@/lib/onboarding/self-serve";
import {
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  EMAIL_VERIFICATION_TTL_MS,
  PASSWORD_RESET_TTL_MS,
  hashAuthToken,
  issueAuthToken,
} from "@/server/identity/auth-token";
import {
  appBaseUrl,
  buildPasswordResetEmail,
  buildVerificationEmail,
  getEmailSender,
} from "@/server/email";

const SALT_ROUNDS = 12;

function toSessionUser(user: {
  id: string;
  email: string;
  name: string;
  role: SessionUser["role"];
  image: string | null;
}): SessionUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    image: user.image,
  };
}

export type RegisterSuccess = {
  ok: true;
  verificationRequired: true;
  email: string;
  organizationId: string;
  /** True when the verification email could not be delivered; account still pending — use resend. */
  emailDeliveryFailed?: boolean;
};

export type RegisterFailure = {
  ok: false;
  status: 403 | 409 | 500;
  error: string;
};

/**
 * Public self-serve signup — atomic customer boundary:
 * User (pending_verification) + Organization (pending) + OWNER + Free Subscription
 * + email verification token.
 *
 * Does NOT create a Store or issue a session. Gated by isSelfServeEnabled().
 */
export async function registerUser(
  input: RegisterBody,
): Promise<RegisterSuccess | RegisterFailure> {
  if (!isSelfServeEnabled()) {
    return {
      ok: false,
      status: 403,
      error: "Public signup is not available.",
    };
  }

  const email = input.email.toLowerCase();
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    return {
      ok: false,
      status: 409,
      error: "An account with this email already exists.",
    };
  }

  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  let created: {
    userId: string;
    email: string;
    name: string;
    organizationId: string;
    rawToken: string;
  };

  try {
    created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: input.name,
          email,
          passwordHash,
          role: DEFAULT_PUBLIC_SIGNUP_ROLE,
          platformRole: null,
          status: "pending_verification",
          emailVerifiedAt: null,
          // Compatibility-only — Organization.Subscription is authoritative.
          plan: SELF_SERVE_SIGNUP_PLAN,
        },
        select: {
          id: true,
          email: true,
          name: true,
          platformRole: true,
        },
      });

      if (user.platformRole != null) {
        throw new Error("PLATFORM_ROLE_FORBIDDEN");
      }

      const organization = await tx.organization.create({
        data: {
          name: input.organizationName,
          status: "pending",
          members: {
            create: {
              userId: user.id,
              role: "OWNER",
              status: "active",
            },
          },
          subscription: {
            create: {
              plan: "free",
              status: "active",
            },
          },
        },
        select: { id: true },
      });

      const { rawToken } = await issueAuthToken(tx, {
        userId: user.id,
        type: "EMAIL_VERIFICATION",
      });

      return {
        userId: user.id,
        email: user.email,
        name: user.name,
        organizationId: organization.id,
        rawToken,
      };
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return {
        ok: false,
        status: 409,
        error: "An account with this email already exists.",
      };
    }
    return { ok: false, status: 500, error: "Could not create account." };
  }

  // Email outside the DB transaction — avoid holding locks on provider latency.
  // On failure the account remains pending; client can resend verification.
  const emailDeliveryFailed = !(await sendVerificationEmail({
    email: created.email,
    name: created.name,
    rawToken: created.rawToken,
  }));

  return {
    ok: true,
    verificationRequired: true,
    email: created.email,
    organizationId: created.organizationId,
    ...(emailDeliveryFailed ? { emailDeliveryFailed: true } : {}),
  };
}

export type AuthenticateSuccess = { ok: true; user: SessionUser };
export type AuthenticateFailure =
  | { ok: false; status: 401; error: string }
  | {
      ok: false;
      status: 403;
      code: "EMAIL_VERIFICATION_REQUIRED";
      error: string;
      email: string;
    };

export async function authenticateUser(
  input: LoginBody,
): Promise<AuthenticateSuccess | AuthenticateFailure> {
  const user = await prisma.user.findUnique({
    where: { email: input.email.toLowerCase() },
  });
  if (!user?.passwordHash) {
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  if (user.status === "disabled") {
    // Same message as bad credentials — avoid account-state enumeration.
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  if (user.status === "pending_verification") {
    return {
      ok: false,
      status: 403,
      code: "EMAIL_VERIFICATION_REQUIRED",
      error: "Verify your email before signing in.",
      email: user.email,
    };
  }

  if (user.status !== "active") {
    return { ok: false, status: 401, error: "Invalid email or password." };
  }

  return {
    ok: true,
    user: toSessionUser(user),
  };
}

export type VerifyEmailSuccess = {
  ok: true;
  user: SessionUser;
  organizationId: string | null;
};

export type VerifyEmailFailure = {
  ok: false;
  status: 400 | 409;
  error: string;
};

/**
 * Consume EMAIL_VERIFICATION token and activate user + pending owned orgs.
 * Transactional: token consume + user/org activation succeed or fail together.
 */
export async function verifyEmailWithToken(
  rawToken: string,
): Promise<VerifyEmailSuccess | VerifyEmailFailure> {
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 256) {
    return { ok: false, status: 400, error: "Invalid or expired verification link." };
  }

  const tokenHash = hashAuthToken(trimmed);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const token = await tx.authToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          type: true,
          expiresAt: true,
          consumedAt: true,
        },
      });

      if (
        !token ||
        token.type !== "EMAIL_VERIFICATION" ||
        token.consumedAt != null
      ) {
        return { kind: "invalid" as const };
      }

      if (token.expiresAt.getTime() <= Date.now()) {
        return { kind: "expired" as const };
      }

      const consumed = await tx.authToken.updateMany({
        where: { id: token.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) {
        return { kind: "invalid" as const };
      }

      const user = await tx.user.findUnique({
        where: { id: token.userId },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          image: true,
          status: true,
        },
      });
      if (!user) {
        return { kind: "invalid" as const };
      }

      if (user.status === "disabled") {
        return { kind: "disabled" as const };
      }

      const now = new Date();
      await tx.user.update({
        where: { id: user.id },
        data: {
          status: "active",
          emailVerifiedAt: now,
        },
      });

      // Activate organizations this user owns that are still pending.
      const ownedPending = await tx.organizationMember.findMany({
        where: {
          userId: user.id,
          role: "OWNER",
          status: "active",
          organization: { status: "pending" },
        },
        select: { organizationId: true },
      });

      let organizationId: string | null = ownedPending[0]?.organizationId ?? null;
      if (ownedPending.length > 0) {
        await tx.organization.updateMany({
          where: {
            id: { in: ownedPending.map((m) => m.organizationId) },
            status: "pending",
          },
          data: { status: "active" },
        });
      }

      return {
        kind: "ok" as const,
        user: toSessionUser(user),
        organizationId,
      };
    });

    if (result.kind === "ok") {
      return {
        ok: true,
        user: result.user,
        organizationId: result.organizationId,
      };
    }
    if (result.kind === "expired") {
      return {
        ok: false,
        status: 400,
        error: "This verification link has expired. Request a new one.",
      };
    }
    if (result.kind === "disabled") {
      return {
        ok: false,
        status: 400,
        error: "This account cannot be verified.",
      };
    }
    return {
      ok: false,
      status: 400,
      error: "Invalid or expired verification link.",
    };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid or expired verification link.",
    };
  }
}

export type ResendVerificationResult =
  | { ok: true; email: string; emailDeliveryFailed?: boolean }
  | { ok: false; status: 400 | 429 | 500; error: string };

/**
 * Resend verification for a pending account.
 * Always returns a generic success shape for unknown emails (enumeration-safe)
 * except when the caller already authenticated as pending (login path may pass known email).
 *
 * Narrow cooldown only — full abuse protection is Slice 4.
 */
export async function resendVerificationEmail(
  emailInput: string,
): Promise<ResendVerificationResult> {
  const email = emailInput.toLowerCase().trim();
  if (!email) {
    return { ok: false, status: 400, error: "Email is required." };
  }

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      status: true,
    },
  });

  // Enumeration-safe: pretend success when account missing or already active.
  if (!user || user.status === "active") {
    return { ok: true, email };
  }

  if (user.status === "disabled") {
    return { ok: true, email };
  }

  if (user.status !== "pending_verification") {
    return { ok: true, email };
  }

  const latest = await prisma.authToken.findFirst({
    where: { userId: user.id, type: "EMAIL_VERIFICATION" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  if (
    latest &&
    Date.now() - latest.createdAt.getTime() <
      EMAIL_VERIFICATION_RESEND_COOLDOWN_MS
  ) {
    return {
      ok: false,
      status: 429,
      error: "Please wait a minute before requesting another email.",
    };
  }

  let rawToken: string;
  try {
    const issued = await prisma.$transaction(async (tx) =>
      issueAuthToken(tx, {
        userId: user.id,
        type: "EMAIL_VERIFICATION",
      }),
    );
    rawToken = issued.rawToken;
  } catch {
    return { ok: false, status: 500, error: "Could not send verification email." };
  }

  const emailDeliveryFailed = !(await sendVerificationEmail({
    email: user.email,
    name: user.name,
    rawToken,
  }));

  return {
    ok: true,
    email: user.email,
    ...(emailDeliveryFailed ? { emailDeliveryFailed: true } : {}),
  };
}

async function sendVerificationEmail(params: {
  email: string;
  name: string;
  rawToken: string;
}): Promise<boolean> {
  const verifyUrl = `${appBaseUrl()}/api/auth/verify-email?token=${encodeURIComponent(params.rawToken)}`;
  const expiresHours = Math.round(EMAIL_VERIFICATION_TTL_MS / (60 * 60 * 1000));
  const content = buildVerificationEmail({
    name: params.name,
    verifyUrl,
    expiresHours,
  });
  const result = await getEmailSender().send({
    to: params.email,
    subject: content.subject,
    html: content.html,
    text: content.text,
  });
  return result.ok;
}

const FORGOT_PASSWORD_GENERIC_MESSAGE =
  "If an account exists for that email, we sent a password reset link.";

/**
 * Unauthenticated password-recovery request.
 * Enumeration-safe: same success for unknown / pending / disabled / active.
 * Only active accounts with a password receive a usable PASSWORD_RESET token.
 */
export async function requestPasswordReset(
  input: ForgotPasswordBody,
): Promise<{ ok: true; message: string }> {
  const email = input.email.toLowerCase().trim();
  const generic = {
    ok: true as const,
    message: FORGOT_PASSWORD_GENERIC_MESSAGE,
  };

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      status: true,
      passwordHash: true,
    },
  });

  if (!user || user.status !== "active" || !user.passwordHash) {
    return generic;
  }

  let rawToken: string;
  try {
    const issued = await prisma.$transaction(async (tx) =>
      issueAuthToken(tx, {
        userId: user.id,
        type: "PASSWORD_RESET",
        ttlMs: PASSWORD_RESET_TTL_MS,
      }),
    );
    rawToken = issued.rawToken;
  } catch {
    // Do not leak provider/DB failures as existence signals.
    return generic;
  }

  // Delivery failure must not change the external response (enumeration-safe).
  await sendPasswordResetEmail({
    email: user.email,
    name: user.name,
    rawToken,
  });

  return generic;
}

export type ResetPasswordResult =
  | { ok: true; userId: string }
  | { ok: false; status: 400; error: string };

/**
 * Consume PASSWORD_RESET token, set new password, bump sessionVersion.
 * Does not issue a session — caller should send the user to login (Option A).
 * Never activates pending/disabled accounts.
 */
export async function resetPasswordWithToken(
  input: ResetPasswordBody,
): Promise<ResetPasswordResult> {
  const trimmed = input.token.trim();
  if (!trimmed || trimmed.length < 16 || trimmed.length > 256) {
    return { ok: false, status: 400, error: "Invalid or expired reset link." };
  }

  const tokenHash = hashAuthToken(trimmed);
  const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const token = await tx.authToken.findUnique({
        where: { tokenHash },
        select: {
          id: true,
          userId: true,
          type: true,
          expiresAt: true,
          consumedAt: true,
        },
      });

      if (
        !token ||
        token.type !== "PASSWORD_RESET" ||
        token.consumedAt != null
      ) {
        return { kind: "invalid" as const };
      }

      if (token.expiresAt.getTime() <= Date.now()) {
        return { kind: "expired" as const };
      }

      const user = await tx.user.findUnique({
        where: { id: token.userId },
        select: { id: true, status: true },
      });
      if (!user) {
        return { kind: "invalid" as const };
      }

      // Pending/disabled must not reset into an active session path.
      if (user.status !== "active") {
        return { kind: "ineligible" as const };
      }

      const consumed = await tx.authToken.updateMany({
        where: { id: token.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      if (consumed.count !== 1) {
        return { kind: "invalid" as const };
      }

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          sessionVersion: { increment: 1 },
        },
      });

      return { kind: "ok" as const, userId: user.id };
    });

    if (result.kind === "ok") {
      return { ok: true, userId: result.userId };
    }
    if (result.kind === "expired") {
      return {
        ok: false,
        status: 400,
        error: "This reset link has expired. Request a new one.",
      };
    }
    if (result.kind === "ineligible") {
      return {
        ok: false,
        status: 400,
        error: "This account cannot reset its password.",
      };
    }
    return { ok: false, status: 400, error: "Invalid or expired reset link." };
  } catch {
    return { ok: false, status: 400, error: "Invalid or expired reset link." };
  }
}

export type ChangePasswordResult =
  | { ok: true; userId: string }
  | { ok: false; status: 400 | 401; error: string };

/**
 * Authenticated password change for the session user only.
 * Atomically updates the hash and increments sessionVersion.
 * Caller should re-issue a session cookie with the new version.
 */
export async function changePasswordForUser(
  userId: string,
  input: ChangePasswordBody,
): Promise<ChangePasswordResult> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      status: true,
      passwordHash: true,
    },
  });

  if (!user || user.status !== "active" || !user.passwordHash) {
    return { ok: false, status: 401, error: "Unauthorized." };
  }

  const currentOk = await bcrypt.compare(
    input.currentPassword,
    user.passwordHash,
  );
  if (!currentOk) {
    return {
      ok: false,
      status: 400,
      error: "Current password is incorrect.",
    };
  }

  const passwordHash = await bcrypt.hash(input.newPassword, SALT_ROUNDS);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      sessionVersion: { increment: 1 },
    },
  });

  return { ok: true, userId: user.id };
}

async function sendPasswordResetEmail(params: {
  email: string;
  name: string;
  rawToken: string;
}): Promise<boolean> {
  const resetUrl = `${appBaseUrl()}/reset-password?token=${encodeURIComponent(params.rawToken)}`;
  const expiresMinutes = Math.round(PASSWORD_RESET_TTL_MS / (60 * 1000));
  const content = buildPasswordResetEmail({
    name: params.name,
    resetUrl,
    expiresMinutes,
  });
  const result = await getEmailSender().send({
    to: params.email,
    subject: content.subject,
    html: content.html,
    text: content.text,
  });
  return result.ok;
}
