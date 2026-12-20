import { Badge } from "@/components/ui/badge";
import type { SubscriptionSource } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { SUBSCRIPTION_SOURCE } from "./rules";

/**
 * How the yes was given, as a tag: "Signed in", "Guest", or a quiet
 * "Unknown" for a yes from before the source was kept. The hint says what
 * the word means.
 */
export function SubscriptionSourceTag({
  value,
}: {
  value: SubscriptionSource;
}) {
  const source = SUBSCRIPTION_SOURCE[value];
  // A value the panel does not know yet is shown as the API sent it.
  if (!source) return value ? <Badge dot={false}>{value}</Badge> : null;
  return (
    <Badge
      tone={source.tone}
      dot={false}
      title={source.hint}
      className={cn(
        source.quiet &&
          "bg-transparent font-medium text-ink-subtle ring-1 ring-line ring-inset",
      )}
    >
      {source.label}
    </Badge>
  );
}
