import { cache } from "react";
import { redirect } from "next/navigation";
import {
  getSessionUser,
  type SessionUser,
} from "@/lib/auth/get-session";
import {
  getCurrentStoreIdHint,
  listAccessibleStores,
  resolvePostLoginPath,
  setCurrentStoreCookie,
  type AccessibleStore,
} from "@/lib/auth/post-login-path";
import { resolveStoreAccess } from "@/server/tenancy/store-access";
import { setCurrentOrganizationCookie } from "@/server/tenancy/organization-context";
import { prisma } from "@/server/db/client";

export type WorkspaceStore = {
  id: string;
  name: string;
  code: string | null;
  _count: {
    warehouses: number;
    suppliers: number;
    customers: number;
  };
};

export type WorkspaceContext = {
  user: SessionUser;
  store: WorkspaceStore;
  stores: AccessibleStore[];
};

/**
 * Session + active store gate for all `/workspace/*` routes.
 * Cached per request so layout and pages share one resolution.
 */
export const requireWorkspaceContext = cache(
  async (): Promise<WorkspaceContext> => {
    const user = await getSessionUser();
    if (!user) redirect("/login");

    const stores = await listAccessibleStores(user);
    if (stores.length === 0) {
      redirect(await resolvePostLoginPath(user));
    }

    let storeId = await getCurrentStoreIdHint();
    if (storeId) {
      const access = await resolveStoreAccess(user, storeId);
      if (!access) storeId = null;
    }

    if (!storeId) {
      if (stores.length === 1) {
        storeId = stores[0]!.id;
        await setCurrentStoreCookie(storeId);
        await setCurrentOrganizationCookie(stores[0]!.organizationId);
      } else {
        redirect("/stores/select");
      }
    }

    const store = await prisma.store.findUnique({
      where: { id: storeId },
      select: {
        id: true,
        name: true,
        code: true,
        organizationId: true,
        _count: {
          select: {
            warehouses: true,
            suppliers: true,
            customers: true,
          },
        },
      },
    });

    if (!store) {
      redirect("/stores/select");
    }

    // Re-verify membership for the resolved store (fail closed).
    const access = await resolveStoreAccess(user, store.id);
    if (!access) {
      redirect("/stores/select");
    }

    return {
      user,
      store: {
        id: store.id,
        name: store.name,
        code: store.code,
        _count: store._count,
      },
      stores,
    };
  },
);
