/**
 * Resolve Google OIDC claims → UserIdentity → User → BKG session.
 *
 * OAuth establishes identity only — never org/store/platform/subscription.
 */

import type { SessionUser } from "@/lib/auth/get-session";
import { DEFAULT_PUBLIC_SIGNUP_ROLE } from "@/lib/rbac";
import {
  isSelfServeEnabled,
  SELF_SERVE_SIGNUP_PLAN,
} from "@/lib/onboarding/self-serve";
import { safeInternalPath } from "@/lib/auth/safe-next-path";
import { prisma } from "@/server/db/client";
import type { GoogleIdClaims } from "@/server/identity/oauth/google";
import type { OAuthMode } from "@/server/identity/oauth/state";

export type OAuthResolveSuccess = {
  ok: true;
  user: SessionUser;
  redirectTo: string;
};

export type OAuthResolveFailure = {
  ok: false;
  /** Safe redirect query code — never reveals account existence details. */
  code:
    | "oauth_failed"
    | "oauth_unavailable"
    | "oauth_unverified_email"
    | "oauth_disabled"
    | "oauth_link_conflict"
    | "oauth_link_required_session";
  redirectTo: string;
};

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

function workspaceNameFromClaims(claims: GoogleIdClaims): string {
  if (claims.name) return `${claims.name}'s workspace`.slice(0, 80);
  if (claims.email) {
    const local = claims.email.split("@")[0] ?? "Workspace";
    return `${local}'s workspace`.slice(0, 80);
  }
  return "My workspace";
}

function displayNameFromClaims(claims: GoogleIdClaims): string {
  if (claims.name) return claims.name;
  if (claims.email) return claims.email.split("@")[0] ?? "User";
  return "User";
}

function fail(
  code: OAuthResolveFailure["code"],
  path = "/login",
): OAuthResolveFailure {
  const sep = path.includes("?") ? "&" : "?";
  return {
    ok: false,
    code,
    redirectTo: `${path}${sep}oauth=${code.replace(/^oauth_/, "")}`,
  };
}

/**
 * After Google ID token validation — attach identity / login / signup.
 */
export async function resolveGoogleOAuthLogin(params: {
  claims: GoogleIdClaims;
  mode: OAuthMode;
  sessionUserId: string | null;
  returnPath: string | null;
}): Promise<OAuthResolveSuccess | OAuthResolveFailure> {
  const { claims, mode } = params;
  const safeReturn =
    safeInternalPath(params.returnPath) ??
    (mode === "link" ? "/workspace/account" : null);

  if (mode === "link") {
    return resolveLink({
      claims,
      sessionUserId: params.sessionUserId,
      returnPath: safeReturn ?? "/workspace/account",
    });
  }

  return resolveLogin({
    claims,
    returnPath: safeReturn,
  });
}

async function resolveLogin(params: {
  claims: GoogleIdClaims;
  returnPath: string | null;
}): Promise<OAuthResolveSuccess | OAuthResolveFailure> {
  const { claims } = params;

  const existingIdentity = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: {
        provider: "google",
        providerAccountId: claims.sub,
      },
    },
    select: {
      userId: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          image: true,
          status: true,
        },
      },
    },
  });

  if (existingIdentity) {
    const user = existingIdentity.user;
    if (user.status === "disabled") {
      return fail("oauth_disabled");
    }
    if (user.status === "pending_verification") {
      // Identity already linked but still pending — do not activate via OAuth email match.
      return fail(
        "oauth_unavailable",
        `/verify-email/pending?email=${encodeURIComponent(user.email)}`,
      );
    }
    if (user.status !== "active") {
      return fail("oauth_failed");
    }

    // Refresh provider email metadata (non-authoritative for authz).
    await prisma.userIdentity.update({
      where: {
        provider_providerAccountId: {
          provider: "google",
          providerAccountId: claims.sub,
        },
      },
      data: {
        providerEmail: claims.email,
        providerEmailVerified: claims.emailVerified,
      },
    });

    return {
      ok: true,
      user: toSessionUser(user),
      redirectTo: params.returnPath ?? "/",
    };
  }

  // New identity — require verified email for signup/collision checks.
  if (!claims.email || !claims.emailVerified) {
    return fail("oauth_unverified_email");
  }

  const emailUser = await prisma.user.findUnique({
    where: { email: claims.email },
    select: { id: true, status: true },
  });

  if (emailUser) {
    // Never silently merge. Same generic outcome as unknown/unavailable —
    // do not disclose that a BKG account already exists. Explicit linking
    // remains available only after the user authenticates (Connect Google).
    return fail("oauth_unavailable");
  }

  if (!isSelfServeEnabled()) {
    return fail("oauth_unavailable");
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          name: displayNameFromClaims(claims),
          email: claims.email!,
          passwordHash: null,
          role: DEFAULT_PUBLIC_SIGNUP_ROLE,
          platformRole: null,
          status: "active",
          emailVerifiedAt: new Date(),
          image: claims.picture,
          plan: SELF_SERVE_SIGNUP_PLAN,
        },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          image: true,
          platformRole: true,
        },
      });

      if (user.platformRole != null) {
        throw new Error("PLATFORM_ROLE_FORBIDDEN");
      }

      await tx.organization.create({
        data: {
          name: workspaceNameFromClaims(claims),
          status: "active",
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
      });

      await tx.userIdentity.create({
        data: {
          userId: user.id,
          provider: "google",
          providerAccountId: claims.sub,
          providerEmail: claims.email,
          providerEmailVerified: true,
        },
      });

      return user;
    });

    return {
      ok: true,
      user: toSessionUser(created),
      redirectTo: params.returnPath ?? "/",
    };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      // Race: email or identity taken — same generic response (no enumeration).
      return fail("oauth_unavailable");
    }
    return fail("oauth_failed");
  }
}

async function resolveLink(params: {
  claims: GoogleIdClaims;
  sessionUserId: string | null;
  returnPath: string;
}): Promise<OAuthResolveSuccess | OAuthResolveFailure> {
  const { claims, sessionUserId } = params;
  if (!sessionUserId) {
    return fail("oauth_link_required_session");
  }

  const sessionUser = await prisma.user.findUnique({
    where: { id: sessionUserId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      image: true,
      status: true,
    },
  });

  if (!sessionUser || sessionUser.status !== "active") {
    return fail("oauth_link_required_session");
  }

  const existing = await prisma.userIdentity.findUnique({
    where: {
      provider_providerAccountId: {
        provider: "google",
        providerAccountId: claims.sub,
      },
    },
    select: { userId: true },
  });

  if (existing) {
    if (existing.userId !== sessionUser.id) {
      return fail("oauth_link_conflict", "/workspace/account");
    }
    // Already linked to this user — idempotent success.
    return {
      ok: true,
      user: toSessionUser(sessionUser),
      redirectTo: `${params.returnPath}?oauth=linked`,
    };
  }

  try {
    await prisma.userIdentity.create({
      data: {
        userId: sessionUser.id,
        provider: "google",
        providerAccountId: claims.sub,
        providerEmail: claims.email,
        providerEmailVerified: claims.emailVerified,
      },
    });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      return fail("oauth_link_conflict", "/workspace/account");
    }
    return fail("oauth_failed", "/workspace/account");
  }

  return {
    ok: true,
    user: toSessionUser(sessionUser),
    redirectTo: `${params.returnPath}${params.returnPath.includes("?") ? "&" : "?"}oauth=linked`,
  };
}
