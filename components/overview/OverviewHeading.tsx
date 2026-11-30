import Link from "next/link";
import { PageIntro } from "@/components/layout/PageIntro";
import { ArrowRightIcon } from "@/components/overview/OverviewIcons";
import { BRAND_ACTION } from "@/lib/ui/data-surface-styles";

type OverviewHeadingProps = {
  firstName: string | null;
  storeName: string;
  attentionCount: number;
  action: { label: string; href: string } | null;
};

export function OverviewHeading({
  firstName,
  storeName,
  attentionCount,
  action,
}: OverviewHeadingProps) {
  const allClear = attentionCount === 0;

  return (
    <PageIntro
      title={firstName ? `Good day, ${firstName}` : "Overview"}
      description="What needs attention before you sell."
      status={{
        tone: allClear ? "teal" : "amber",
        text: allClear
          ? `${storeName} looks clear — you can open the till when ready.`
          : `${attentionCount} ${attentionCount === 1 ? "item needs" : "items need"} attention at ${storeName}.`,
      }}
      actions={
        action ? (
          <Link href={action.href} className={BRAND_ACTION}>
            {action.label}
            <ArrowRightIcon className="size-4" />
          </Link>
        ) : null
      }
    />
  );
}
