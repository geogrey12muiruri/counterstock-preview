import { redirect } from "next/navigation";

/** Primary ops surface is Inventory (on-hand), not warehouse admin. */
export default function WorkspaceIndexPage() {
  redirect("/workspace/inventory");
}
