import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OnboardingState } from "@/server/onboarding/onboarding-eligibility";

const { getSessionUserMock, resolveOnboardingStateMock, deriveMock } =
  vi.hoisted(() => ({
    getSessionUserMock: vi.fn(),
    resolveOnboardingStateMock: vi.fn(),
    deriveMock: vi.fn(),
  }));

class RedirectSignal extends Error {
  constructor(readonly target: string) {
    super(`NEXT_REDIRECT:${target}`);
  }
}

vi.mock("next/navigation", () => ({
  redirect: vi.fn((target: string) => {
    throw new RedirectSignal(target);
  }),
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/auth/get-session", () => ({
  getSessionUser: getSessionUserMock,
}));

vi.mock("@/server/onboarding/onboarding-eligibility", () => ({
  resolveOnboardingState: resolveOnboardingStateMock,
  deriveOnboardingEligibility: deriveMock,
}));

import OnboardingLayout from "@/app/onboarding/layout";
import OnboardingEntryPage from "@/app/onboarding/page";
import OnboardingFlowLayout from "@/app/onboarding/(flow)/layout";
import OnboardingWelcomePage from "@/app/onboarding/(flow)/welcome/page";
import OnboardingLocationPage from "@/app/onboarding/(flow)/location/page";
import OnboardingProductPage from "@/app/onboarding/(flow)/product/page";
import OnboardingReadyPage from "@/app/onboarding/ready/page";
import { FirstProductForm } from "@/components/onboarding/FirstProductForm";
import {
  onboardingEntryPath,
  onboardingReadyRedirect,
  onboardingStepRedirect,
  type OnboardingFlowStep,
} from "@/server/onboarding/onboarding-routes";

const user = { id: "u1", role: "user" as const };

const STATES = {
  notApplicable: { kind: "notApplicable" },
  needsLocation: {
    kind: "needsLocation",
    organizationId: "org-a",
    isFreshOrganization: true,
  },
  needsProduct: {
    kind: "needsProduct",
    organizationId: "org-a",
    storeId: "store-a",
    isFreshOrganization: true,
  },
  complete: {
    kind: "complete",
    organizationId: "org-a",
    isFreshOrganization: false,
  },
} satisfies Record<OnboardingState["kind"], OnboardingState>;

type StateKind = keyof typeof STATES;

/** Resolves to the redirect target, or null when the route rendered. */
async function visit(render: () => unknown): Promise<string | null> {
  try {
    await render();
    return null;
  } catch (error) {
    if (error instanceof RedirectSignal) return error.target;
    throw error;
  }
}

/** A flow URL renders through both the (flow) layout and its page. */
function flowRoute(page: () => unknown) {
  return async () => {
    await OnboardingFlowLayout({ children: null });
    return page();
  };
}

const ROUTES = {
  "/onboarding": () => OnboardingEntryPage(),
  "/onboarding/welcome": flowRoute(() => OnboardingWelcomePage()),
  "/onboarding/location": flowRoute(() => OnboardingLocationPage()),
  "/onboarding/product": flowRoute(() => OnboardingProductPage()),
  "/onboarding/ready": () => OnboardingReadyPage(),
} as const;

type RoutePath = keyof typeof ROUTES;

function findElement(
  node: ReactNode,
  type: unknown,
): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  if (node.type === type) return node as ReactElement<Record<string, unknown>>;
  return findElement(node.props.children, type);
}

function collect(node: ReactNode, acc = { text: "", hrefs: [] as string[] }) {
  if (typeof node === "string" || typeof node === "number") {
    acc.text += String(node);
  } else if (Array.isArray(node)) {
    for (const child of node) collect(child, acc);
  } else if (isValidElement<{ children?: ReactNode; href?: unknown }>(node)) {
    if (typeof node.props.href === "string") acc.hrefs.push(node.props.href);
    collect(node.props.children, acc);
  }
  return acc;
}

beforeEach(() => {
  vi.clearAllMocks();
  getSessionUserMock.mockResolvedValue(user);
});

describe("onboarding route mapping (pure)", () => {
  it.each<[StateKind, string]>([
    ["notApplicable", "/workspace"],
    ["needsLocation", "/onboarding/location"],
    ["needsProduct", "/onboarding/product"],
    ["complete", "/workspace"],
  ])("entry path for %s → %s", (kind, target) => {
    expect(onboardingEntryPath(STATES[kind])).toBe(target);
  });

  it.each<[StateKind, OnboardingFlowStep, string | null]>([
    ["needsLocation", "welcome", null],
    ["needsLocation", "location", null],
    ["needsLocation", "product", "/onboarding/location"],
    ["needsProduct", "welcome", "/onboarding/product"],
    ["needsProduct", "location", "/onboarding/product"],
    ["needsProduct", "product", null],
    ["complete", "welcome", "/workspace"],
    ["complete", "location", "/workspace"],
    ["complete", "product", "/workspace"],
    ["notApplicable", "welcome", "/workspace"],
    ["notApplicable", "location", "/workspace"],
    ["notApplicable", "product", "/workspace"],
  ])("%s on %s step → %s", (kind, step, target) => {
    expect(onboardingStepRedirect(STATES[kind], step)).toBe(target);
  });

  it.each<[StateKind, string | null]>([
    ["complete", null],
    ["notApplicable", "/workspace"],
    ["needsLocation", "/onboarding/location"],
    ["needsProduct", "/onboarding/product"],
  ])("ready route for %s → %s", (kind, target) => {
    expect(onboardingReadyRedirect(STATES[kind])).toBe(target);
  });
});

describe("direct URL access matrix", () => {
  // null = the route renders.
  const MATRIX: Record<StateKind, Record<RoutePath, string | null>> = {
    needsLocation: {
      "/onboarding": "/onboarding/location",
      "/onboarding/welcome": null,
      "/onboarding/location": null,
      "/onboarding/product": "/onboarding/location",
      "/onboarding/ready": "/onboarding/location",
    },
    needsProduct: {
      "/onboarding": "/onboarding/product",
      "/onboarding/welcome": "/onboarding/product",
      "/onboarding/location": "/onboarding/product",
      "/onboarding/product": null,
      "/onboarding/ready": "/onboarding/product",
    },
    complete: {
      "/onboarding": "/workspace",
      "/onboarding/welcome": "/workspace",
      "/onboarding/location": "/workspace",
      "/onboarding/product": "/workspace",
      "/onboarding/ready": null,
    },
    notApplicable: {
      "/onboarding": "/workspace",
      "/onboarding/welcome": "/workspace",
      "/onboarding/location": "/workspace",
      "/onboarding/product": "/workspace",
      "/onboarding/ready": "/workspace",
    },
  };

  const cases = Object.entries(MATRIX).flatMap(([kind, routes]) =>
    Object.entries(routes).map(
      ([path, target]) => [kind as StateKind, path as RoutePath, target] as const,
    ),
  );

  it.each(cases)("%s: %s → %s", async (kind, path, target) => {
    resolveOnboardingStateMock.mockResolvedValue(STATES[kind]);
    expect(await visit(ROUTES[path])).toBe(target);
  });

  it.each(Object.keys(ROUTES) as RoutePath[])(
    "unauthenticated %s → /login without resolving state",
    async (path) => {
      getSessionUserMock.mockResolvedValue(null);
      expect(await visit(ROUTES[path])).toBe("/login");
      expect(resolveOnboardingStateMock).not.toHaveBeenCalled();
    },
  );

  it("never consults the deprecated eligibility adapter", async () => {
    for (const kind of Object.keys(STATES) as StateKind[]) {
      resolveOnboardingStateMock.mockResolvedValue(STATES[kind]);
      for (const route of Object.values(ROUTES)) await visit(route);
    }
    expect(deriveMock).not.toHaveBeenCalled();
    expect(resolveOnboardingStateMock).toHaveBeenCalledWith(user);
  });
});

describe("ready route after first-product completion", () => {
  it("renders once the organization turns complete (not swallowed by the flow gate)", async () => {
    resolveOnboardingStateMock.mockResolvedValue(STATES.complete);
    const element = await OnboardingReadyPage();
    expect(isValidElement(element)).toBe(true);
    const { text, hrefs } = collect(element);
    expect(text).toContain("Go to workspace");
    expect(hrefs).toEqual(["/workspace"]);
  });

  it("root layout is presentation-only: no auth, no state, no redirect", async () => {
    const element = OnboardingLayout({ children: "child" });
    expect(isValidElement(element)).toBe(true);
    expect(getSessionUserMock).not.toHaveBeenCalled();
    expect(resolveOnboardingStateMock).not.toHaveBeenCalled();
  });
});

describe("organization isolation on the product step", () => {
  it("uses the resolver's storeId, ignoring a foreign storeId in the URL", async () => {
    resolveOnboardingStateMock.mockResolvedValue(STATES.needsProduct);
    const page = OnboardingProductPage as (props: unknown) => Promise<ReactNode>;
    const element = await page({
      searchParams: Promise.resolve({ storeId: "store-foreign" }),
    });
    const form = findElement(element, FirstProductForm);
    expect(form?.props.storeId).toBe("store-a");
  });

  it("does not render the product form when the organization has no location", async () => {
    resolveOnboardingStateMock.mockResolvedValue(STATES.needsLocation);
    expect(await visit(() => OnboardingProductPage())).toBe(
      "/onboarding/location",
    );
  });
});
