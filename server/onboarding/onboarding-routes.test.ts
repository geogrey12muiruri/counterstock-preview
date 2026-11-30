import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OnboardingState } from "@/server/onboarding/onboarding-eligibility";

const {
  getSessionUserMock,
  resolveOnboardingStateMock,
  deriveMock,
  loadStockContextMock,
} = vi.hoisted(() => ({
  getSessionUserMock: vi.fn(),
  resolveOnboardingStateMock: vi.fn(),
  deriveMock: vi.fn(),
  loadStockContextMock: vi.fn(),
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

vi.mock("@/server/onboarding/stock-step", () => ({
  loadOnboardingStockContext: loadStockContextMock,
  isOnboardingStockSkipped: vi.fn(),
  setOnboardingStockSkipped: vi.fn(),
}));

import OnboardingLayout from "@/app/onboarding/layout";
import OnboardingEntryPage from "@/app/onboarding/page";
import OnboardingFlowLayout from "@/app/onboarding/(flow)/layout";
import OnboardingWelcomePage from "@/app/onboarding/(flow)/welcome/page";
import OnboardingLocationPage from "@/app/onboarding/(flow)/location/page";
import OnboardingProductPage from "@/app/onboarding/(flow)/product/page";
import OnboardingStockPage from "@/app/onboarding/stock/page";
import OnboardingReadyPage from "@/app/onboarding/ready/page";
import { FirstProductForm } from "@/components/onboarding/FirstProductForm";
import {
  ONBOARDING_WORKSPACE_LANDING,
  onboardingEntryPath,
  onboardingReadyRedirect,
  onboardingStockRedirect,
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
    storeId: "store-a",
    isFreshOrganization: false,
  },
} satisfies Record<OnboardingState["kind"], OnboardingState>;

type StateKind = keyof typeof STATES;

const STOCK_CTX = {
  storeId: "store-a",
  warehouseId: "wh-1",
  warehouseName: "Main",
  productId: "p1",
  productName: "Coffee",
  skuId: "sku1",
  skuCode: "PRD-COFFEE",
  hasOpeningStock: false,
  stockSkipped: false,
};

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
  "/onboarding/stock": () => OnboardingStockPage(),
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
  loadStockContextMock.mockResolvedValue(STOCK_CTX);
});

describe("onboarding route mapping (pure)", () => {
  it.each<[StateKind, string]>([
    ["notApplicable", ONBOARDING_WORKSPACE_LANDING],
    ["needsLocation", "/onboarding/location"],
    ["needsProduct", "/onboarding/product"],
    ["complete", ONBOARDING_WORKSPACE_LANDING],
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
    ["complete", "welcome", ONBOARDING_WORKSPACE_LANDING],
    ["complete", "location", ONBOARDING_WORKSPACE_LANDING],
    ["complete", "product", ONBOARDING_WORKSPACE_LANDING],
    ["notApplicable", "welcome", ONBOARDING_WORKSPACE_LANDING],
    ["notApplicable", "location", ONBOARDING_WORKSPACE_LANDING],
    ["notApplicable", "product", ONBOARDING_WORKSPACE_LANDING],
  ])("%s on %s step → %s", (kind, step, target) => {
    expect(onboardingStepRedirect(STATES[kind], step)).toBe(target);
  });

  it("ready redirects incomplete states to their entry step", async () => {
    expect(await onboardingReadyRedirect(STATES.needsLocation)).toBe(
      "/onboarding/location",
    );
    expect(await onboardingReadyRedirect(STATES.needsProduct)).toBe(
      "/onboarding/product",
    );
    expect(await onboardingReadyRedirect(STATES.notApplicable)).toBe(
      ONBOARDING_WORKSPACE_LANDING,
    );
  });

  it("ready nudges complete+unaddressed stock to the stock step", async () => {
    loadStockContextMock.mockResolvedValue(STOCK_CTX);
    expect(await onboardingReadyRedirect(STATES.complete)).toBe(
      "/onboarding/stock",
    );
  });

  it("ready allows complete when stock is recorded or skipped", async () => {
    loadStockContextMock.mockResolvedValue({
      ...STOCK_CTX,
      hasOpeningStock: true,
    });
    expect(await onboardingReadyRedirect(STATES.complete)).toBeNull();

    loadStockContextMock.mockResolvedValue({
      ...STOCK_CTX,
      stockSkipped: true,
    });
    expect(await onboardingReadyRedirect(STATES.complete)).toBeNull();
  });

  it("stock step allows complete when stock is still unaddressed", async () => {
    loadStockContextMock.mockResolvedValue(STOCK_CTX);
    expect(await onboardingStockRedirect(STATES.complete)).toBeNull();
  });

  it("stock step sends addressed stock to ready", async () => {
    loadStockContextMock.mockResolvedValue({
      ...STOCK_CTX,
      hasOpeningStock: true,
    });
    expect(await onboardingStockRedirect(STATES.complete)).toBe(
      "/onboarding/ready",
    );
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
      "/onboarding/stock": "/onboarding/location",
      "/onboarding/ready": "/onboarding/location",
    },
    needsProduct: {
      "/onboarding": "/onboarding/product",
      "/onboarding/welcome": "/onboarding/product",
      "/onboarding/location": "/onboarding/product",
      "/onboarding/product": null,
      "/onboarding/stock": "/onboarding/product",
      "/onboarding/ready": "/onboarding/product",
    },
    complete: {
      "/onboarding": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/welcome": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/location": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/product": ONBOARDING_WORKSPACE_LANDING,
      // unaddressed stock → stock renders; ready redirects to stock
      "/onboarding/stock": null,
      "/onboarding/ready": "/onboarding/stock",
    },
    notApplicable: {
      "/onboarding": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/welcome": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/location": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/product": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/stock": ONBOARDING_WORKSPACE_LANDING,
      "/onboarding/ready": ONBOARDING_WORKSPACE_LANDING,
    },
  };

  const cases = Object.entries(MATRIX).flatMap(([kind, routes]) =>
    Object.entries(routes).map(
      ([path, target]) => [kind as StateKind, path as RoutePath, target] as const,
    ),
  );

  it.each(cases)("%s: %s → %s", async (kind, path, target) => {
    resolveOnboardingStateMock.mockResolvedValue(STATES[kind]);
    loadStockContextMock.mockResolvedValue(STOCK_CTX);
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

describe("ready route after stock completion", () => {
  it("renders once stock is recorded", async () => {
    resolveOnboardingStateMock.mockResolvedValue(STATES.complete);
    loadStockContextMock.mockResolvedValue({
      ...STOCK_CTX,
      hasOpeningStock: true,
    });
    const element = await OnboardingReadyPage();
    expect(isValidElement(element)).toBe(true);
    const { text, hrefs } = collect(element);
    expect(text).toContain("Inventory is ready");
    expect(text).toContain("Open inventory");
    expect(text).toContain("Done");
    expect(hrefs).toEqual([
      ONBOARDING_WORKSPACE_LANDING,
      "/workspace/products",
      "/workspace/team",
    ]);
  });

  it("shows skipped when opening stock was deferred (not inventory-ready)", async () => {
    resolveOnboardingStateMock.mockResolvedValue(STATES.complete);
    loadStockContextMock.mockResolvedValue({
      ...STOCK_CTX,
      stockSkipped: true,
    });
    const element = await OnboardingReadyPage();
    const { text } = collect(element);
    expect(text).toContain("Workspace is ready");
    expect(text).toContain("Skipped");
    expect(text).not.toContain("Inventory is ready");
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
