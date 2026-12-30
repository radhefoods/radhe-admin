"use client";

import { Coins as CoinsIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { DataTable, type Column } from "@/components/data/data-table";
import { customerOf } from "@/components/domain/customer";
import { ActionButton } from "@/components/domain/permission";
import { DateTime, Money, TwoLine } from "@/components/domain/values";
import { SectionTitle } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState, Skeleton } from "@/components/ui/surface";
import { FigureTile } from "@/features/analytics/kpi";
import { errorMessage } from "@/lib/api/error-text";
import { hasErrorCode } from "@/lib/api/errors";
import type { Id, RewardAccountDetail, RewardCoins } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/format/money";
import { personName, type PersonLike } from "@/lib/format/names";
import { pageFailed } from "@/lib/query/page-state";
import { routes, withQuery } from "@/lib/routes";
import { AdjustDialog } from "./adjust-dialog";
import { useRewardAccount } from "./queries";
import { REWARD_TYPE_LABEL, coinsText } from "./rules";
import { TransactionCard, transactionColumns } from "./transaction-columns";

const columns = transactionColumns(["customer"]);
const count = (value: number) => value.toLocaleString("en");

/**
 * What a credit is: its type with the order it belongs to. Coins from
 * before 2026-12-30 are one entry without a type and without dates.
 */
const creditLabel = (coins: RewardCoins): string =>
  !coins.type
    ? "Earlier coins"
    : coins.orderNumber
      ? `${REWARD_TYPE_LABEL[coins.type]} · ${coins.orderNumber}`
      : REWARD_TYPE_LABEL[coins.type];

/** The day pending coins can be redeemed; "Now" for coins that are available. */
function RedeemableFrom({ coins }: { coins: RewardCoins }) {
  if (coins.state !== "pending") return "Now";
  return coins.availableAt ? (
    <DateTime value={coins.availableAt} short />
  ) : (
    "Pending"
  );
}

function ValidUntil({ coins }: { coins: RewardCoins }) {
  return coins.expiresAt ? (
    <DateTime value={coins.expiresAt} short />
  ) : (
    <span className="text-ink-subtle">No expiry</span>
  );
}

/** The coins of an account by credit (30): what is left, from when, until when. */
export const creditColumns: Column<RewardCoins>[] = [
  {
    id: "credit",
    header: "Credit",
    cell: ({ row }) => (
      <TwoLine
        primary={creditLabel(row.original)}
        secondary={
          row.original.creditedAt ? (
            <>
              Credited <DateTime value={row.original.creditedAt} short />
            </>
          ) : !row.original.type ? (
            "Credited before 30 December 2026"
          ) : undefined
        }
      />
    ),
    meta: { skeleton: "w-32", className: "max-w-64" },
  },
  {
    id: "coins",
    header: "Coins left",
    cell: ({ row }) => (
      <span className="flex flex-col items-end">
        <span className="font-semibold text-ink tabular">
          {count(row.original.coins)}
        </span>
        <Money
          cents={row.original.amount}
          className="text-13 text-ink-subtle"
        />
      </span>
    ),
    meta: { align: "right", skeleton: "w-12" },
  },
  {
    id: "availableAt",
    header: "Redeemable from",
    cell: ({ row }) => <RedeemableFrom coins={row.original} />,
    meta: { skeleton: "w-24" },
  },
  {
    id: "expiresAt",
    header: "Valid until",
    cell: ({ row }) => <ValidUntil coins={row.original} />,
    meta: { skeleton: "w-24" },
  },
];

/** The coins of one credit as a card, for phones. */
export function CreditCard({ coins }: { coins: RewardCoins }) {
  return (
    <div className="glass-card flex flex-col gap-1.5 rounded-xl p-3.5">
      <span className="flex items-center gap-2.5">
        <span className="text-sm font-semibold text-ink">
          {creditLabel(coins)}
        </span>
        <span className="ml-auto font-semibold text-ink tabular">
          {coinsText(coins.coins)}
        </span>
      </span>
      <span className="flex flex-wrap items-center gap-x-1 text-13 text-ink-muted">
        <Money cents={coins.amount} /> ·{" "}
        {coins.state === "pending" ? (
          <>
            Redeemable from <RedeemableFrom coins={coins} />
          </>
        ) : (
          "Redeemable now"
        )}{" "}
        · Valid until <ValidUntil coins={coins} />
      </span>
    </div>
  );
}

/** The balance and the latest rows of one customer's account (30), with the adjustment by hand. */
export function AccountDetail({
  customerId,
  customer,
  /** In the narrow column of the customer page. */
  compact = false,
}: {
  customerId: Id;
  /** The customer as the page knows them; the account names them otherwise. */
  customer?: PersonLike | null;
  compact?: boolean;
}) {
  const detail = useRewardAccount(customerId);
  const [adjusting, setAdjusting] = useState(false);

  if (pageFailed(detail)) {
    return hasErrorCode(detail.error, "CUSTOMER_NOT_FOUND") ? (
      <EmptyState icon={<CoinsIcon />} title="This customer does not exist">
        The link may be old, or the address was mistyped.
      </EmptyState>
    ) : (
      <Alert
        tone="danger"
        title="The coins could not be loaded"
        actions={
          <Button onClick={() => void detail.refetch()}>Try again</Button>
        }
      >
        {errorMessage(detail.error)}
      </Alert>
    );
  }
  const data = detail.data;
  if (!data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-20 rounded-lg" />
        <Skeleton className="h-40 rounded-lg" />
      </div>
    );
  }
  const name = personName(
    customer ?? customerOf(customerId, data.account.customer),
  );
  return (
    <div className="flex flex-col gap-6">
      <Balance data={data} compact={compact} />
      {data.account.coins.length > 0 ? (
        <section className="flex flex-col gap-3">
          <SectionTitle description="What is left of every credit: the pending coins first, then the available ones by the day they expire.">
            Coins by credit
          </SectionTitle>
          <DataTable
            caption={`Coins of ${name} by credit`}
            columns={creditColumns}
            data={data.account.coins}
            getRowId={(coins) => coins.id ?? "earlier"}
            card={(coins) => <CreditCard coins={coins} />}
            className={cn(compact && "[&_th]:static [&>div]:overflow-x-auto")}
            empty={null}
          />
        </section>
      ) : null}
      <section className="flex flex-col gap-3">
        <SectionTitle
          description="The latest 50 movements. The ledger has them all."
          actions={
            <span className="flex flex-wrap items-center gap-2">
              <Link
                href={withQuery(routes.rewards, { tab: "ledger", customerId })}
                className="text-13 font-medium text-link hover:underline"
              >
                In the ledger
              </Link>
              <ActionButton
                permission="rewards.manage"
                variant="secondary"
                size="sm"
                onClick={() => setAdjusting(true)}
              >
                Adjust coins
              </ActionButton>
            </span>
          }
        >
          History
        </SectionTitle>
        <DataTable
          caption={`Coin movements of ${name}`}
          columns={columns}
          data={data.transactions}
          getRowId={(row) => row.id}
          card={(row) => <TransactionCard row={row} />}
          className={cn(compact && "[&_th]:static [&>div]:overflow-x-auto")}
          empty={
            <EmptyState
              icon={<CoinsIcon />}
              title="No coins yet"
              className="py-10"
            >
              Coins arrive with the verified sign-up, a delivered order, a
              friend’s first delivered order and a published review, as the
              rules allow.
            </EmptyState>
          }
        />
      </section>
      <AdjustDialog
        customerId={customerId}
        account={data.account}
        name={name}
        open={adjusting}
        onOpenChange={setAdjusting}
      />
    </div>
  );
}

function Balance({
  data,
  compact,
}: {
  data: RewardAccountDetail;
  compact: boolean;
}) {
  const { account } = data;
  return (
    <div className="flex flex-col gap-2">
      <div
        className={cn(
          "grid gap-3",
          compact ? "sm:grid-cols-2" : "sm:grid-cols-2 xl:grid-cols-5",
        )}
      >
        <FigureTile
          label="Available"
          value={count(account.available)}
          detail={
            account.balance < 0
              ? `The exact balance is ${count(account.balance)}: coins were taken back and must be earned off.`
              : `${formatMoney(account.availableAmount)}, spendable at checkout`
          }
          tone={account.balance < 0 ? "danger" : undefined}
        />
        <FigureTile
          label="Pending"
          value={count(account.pending)}
          detail={
            account.pending > 0 ? (
              <>
                {formatMoney(account.pendingAmount)}
                {account.nextAvailableAt ? (
                  <>
                    , next redeemable{" "}
                    <DateTime value={account.nextAvailableAt} short />
                  </>
                ) : null}
              </>
            ) : (
              "Credited, not redeemable yet"
            )
          }
        />
        <FigureTile
          label="Reserved"
          value={count(account.reserved)}
          detail="Held by orders waiting for their payment"
          tone={account.reserved > 0 ? "attention" : undefined}
        />
        <FigureTile label="Earned in all" value={count(account.earnedTotal)} />
        <FigureTile
          label="Redeemed in all"
          value={count(account.redeemedTotal)}
        />
      </div>
      <p className="text-13 text-ink-muted">
        {account.lastActivityAt ? (
          <>
            Last movement <DateTime value={account.lastActivityAt} />.
          </>
        ) : (
          "No movement yet."
        )}{" "}
        {account.expiresAt && account.expiringCoins > 0 ? (
          <>
            {coinsText(account.expiringCoins)}{" "}
            {account.expiringCoins === 1 ? "expires" : "expire"} on{" "}
            <DateTime value={account.expiresAt} />.
          </>
        ) : null}
      </p>
    </div>
  );
}
