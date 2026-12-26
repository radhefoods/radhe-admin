"use client";

import { DateTime } from "@/components/domain/values";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Skeleton,
} from "@/components/ui/surface";
import { describeError } from "@/lib/api/error-text";
import type { PaymentMethods, ShopPaymentMethod } from "@/lib/api/types";
import { cardBrandLabel } from "@/features/payments/payment-method";
import { usePaymentMethods } from "./queries";

/** What stands beside the name: the card networks, or when a wallet shows. */
function detailOf(method: ShopPaymentMethod): string | null {
  if (method.brands && method.brands.length > 0) {
    return method.brands.map(cardBrandLabel).join(", ");
  }
  // Stripe's own wallet lives in the customer's Stripe account, not in a device.
  if (method.id === "link") {
    return "Shown to customers who saved their card with Link";
  }
  if (method.kind === "wallet") {
    return "Shown to customers whose device has it";
  }
  return null;
}

function Methods({ data }: { data: PaymentMethods }) {
  return (
    <>
      {data.source === "fallback" ? (
        <Alert tone="warning" title="Stripe could not be asked">
          Meanwhile the shop names cards and PayPal, whatever is switched on at
          Stripe. This happens when no Stripe keys are set on the server, or
          when the key of the API may not read payment method configurations: a
          restricted key needs that right. Last tried:{" "}
          <DateTime value={data.checkedAt} short />.
        </Alert>
      ) : null}
      {data.methods.length > 0 ? (
        <ol
          aria-label="The ways of paying the shop offers"
          className="glass-inset divide-y divide-line rounded-lg"
        >
          {data.methods.map((method) => {
            const detail = detailOf(method);
            return (
              <li
                key={method.id}
                className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium text-ink">
                    {method.name.en}
                  </span>
                  {method.name.de !== method.name.en ? (
                    <span className="text-13 text-ink-muted">
                      In German: <span lang="de">{method.name.de}</span>
                    </span>
                  ) : null}
                </span>
                {detail ? (
                  <span className="text-13 text-ink-muted">{detail}</span>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-13 text-ink-muted">
          The API named no way of paying.
        </p>
      )}
      {data.excluded.length > 0 ? (
        <p className="text-13 text-ink">
          Switched on at Stripe, not offered by the shop:{" "}
          <span className="font-mono text-xs">{data.excluded.join(", ")}</span>
        </p>
      ) : null}
    </>
  );
}

/**
 * The ways of paying the shop offers now (11), as the API read them from
 * Stripe. Nothing is set here: there is no switch and nothing to save.
 */
export function PaymentMethodsCard() {
  const methods = usePaymentMethods();
  const data = methods.data;

  let body;
  if (data) {
    body = <Methods data={data} />;
  } else if (methods.isError) {
    const notice = describeError(methods.error);
    body = (
      <Alert
        tone="danger"
        title="The payment methods could not be loaded"
        actions={
          <Button onClick={() => void methods.refetch()}>Try again</Button>
        }
      >
        {notice.message}
        {notice.requestId ? (
          <span className="mt-1 block font-mono text-2xs break-all">
            {notice.technical} · Request {notice.requestId}
          </span>
        ) : null}
      </Alert>
    );
  } else {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true">
        <span className="sr-only" role="status">
          Loading the payment methods
        </span>
        <Skeleton className="h-9 rounded-lg" />
        <Skeleton className="h-9 rounded-lg" />
        <Skeleton className="h-9 rounded-lg" />
      </div>
    );
  }

  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="Payment methods"
        description="What the shop names and what the Stripe payment page offers now, in the order of the shop."
        actions={
          data?.source === "stripe" ? (
            <>
              <Badge tone="success">Read from Stripe</Badge>
              <DateTime
                value={data.checkedAt}
                short
                className="text-13 text-ink-muted"
              />
            </>
          ) : null
        }
      />
      <CardBody className="flex flex-col gap-4">
        {body}
        <p className="text-13 text-ink-muted">
          A way of paying is switched on or off in the Stripe Dashboard
          (Settings &gt; Payments &gt; Payment methods), not here. The shop
          follows within about ten minutes.
        </p>
      </CardBody>
    </Card>
  );
}
