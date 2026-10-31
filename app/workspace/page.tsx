import { redirect } from "next/navigation";

/** Primary ops surface is Warehouses. */
export default function WorkspaceIndexPage() {
  redirect("/workspace/warehouses");
}
