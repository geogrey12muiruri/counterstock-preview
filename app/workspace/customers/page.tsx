import { CustomerTable } from "@/components/customers/CustomerTable";
import { canInStore } from "@/server/tenancy/store-access";
import { customerListQuerySchema } from "@/lib/validations/customer";
import { listCustomers } from "@/server/customers/customer-service";
import { requireWorkspaceContext } from "@/server/tenancy/require-workspace-store";

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function WorkspaceCustomersPage({ searchParams }: PageProps) {
  const { user, store } = await requireWorkspaceContext();
  const raw = await searchParams;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") flat[k] = v;
    else if (Array.isArray(v) && typeof v[0] === "string") flat[k] = v[0];
  }

  const parsed = customerListQuerySchema.safeParse(flat);
  const query = parsed.success
    ? parsed.data
    : { page: 1, pageSize: 25 as const };

  const result = await listCustomers(user, store.id, query);
  const items = result.ok ? result.items : [];
  const total = result.ok ? result.total : 0;

  return (
    <CustomerTable
      initialItems={items}
      total={total}
      page={query.page}
      pageSize={query.pageSize}
      statusFilter={query.status}
      q={query.q}
      canWrite={await canInStore(user, "orders.write", store.id)}
    />
  );
}
