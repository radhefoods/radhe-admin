"use client";

import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { StatusBadge } from "@/components/domain/status-badge";
import { SectionTitle } from "@/components/shell/page";
import { ScrollX } from "@/components/ui/scroll-x";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import type {
  AccountingCountAmount,
  AccountingDashboardPosition,
  AccountingPositionAccount,
  AccountingTaxObligation,
} from "@/lib/api/types";
import { plural } from "@/lib/format/names";
import { routes } from "@/lib/routes";
import { cents, day, readable } from "../shared/format";
import { Statement, Tile, Tiles, type StatementRow } from "../shared/parts";

// The financial position of now (38, `position` of `GET dashboard` and of
// `GET cash-flow`): what is on the accounts, what is to pay and to receive,
// the taxes that come due. It is of today whatever the date filter says, and
// every amount is the API's: money on accounts and open documents are no
// entries of the books, so none of these figures opens a list of entries.

function SectionLink({ href, children }: { href: Route; children: ReactNode }) {
  return (
    <Link href={href} className="text-13 font-medium text-link hover:underline">
      {children}
    </Link>
  );
}

/** How many documents an open amount is made of, as the API counted them. */
function open(figure: AccountingCountAmount): string {
  return plural(figure.count, "document");
}

/** The days to a deadline, as the API counted them; it is negative once the day has passed. */
function dueText(daysLeft: number): string {
  if (daysLeft < 0) return "deadline passed";
  if (daysLeft === 0) return "due today";
  return `${plural(daysLeft, "day")} left`;
}

/** The accounts with what is on each, as the API lists them. */
export function AccountBalances({
  accounts,
  caption,
}: {
  accounts: AccountingPositionAccount[];
  caption: string;
}) {
  if (accounts.length === 0) {
    return <p className="text-13 text-ink-muted">There is no account yet.</p>;
  }
  return (
    <ScrollX label={caption}>
      <table className="w-full min-w-[22rem] text-13">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              Account
            </th>
            <th scope="col" className="py-2 pr-3">
              Type
            </th>
            <th scope="col" className="py-2 text-right">
              Balance
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {accounts.map((account) => (
            <tr key={account.id}>
              <td className="py-2 pr-3 text-ink">{account.name}</td>
              <td className="py-2 pr-3 text-ink-muted">
                {readable(account.type)}
              </td>
              <td className="py-2 text-right whitespace-nowrap text-ink tabular">
                {cents(account.balance)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

function UpcomingTaxes({ items }: { items: AccountingTaxObligation[] }) {
  if (items.length === 0) {
    return (
      <p className="text-13 text-ink-muted">
        No tax is due in the next 90 days, and none is overdue.
      </p>
    );
  }
  return (
    <ScrollX label="Taxes that come due">
      <table className="w-full min-w-[44rem] text-13">
        <caption className="sr-only">Taxes that come due</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs font-medium text-ink-subtle">
            <th scope="col" className="py-2 pr-3">
              What
            </th>
            <th scope="col" className="py-2 pr-3">
              Due
            </th>
            <th scope="col" className="py-2 pr-3">
              State
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              To pay
            </th>
            <th scope="col" className="py-2 pr-3 text-right">
              Paid
            </th>
            <th scope="col" className="py-2 text-right">
              Left to pay
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {items.map((item) => (
            <tr key={item.id} className="align-top">
              <td className="py-2 pr-3 text-ink">
                {item.title}
                <span className="block text-xs text-ink-subtle tabular">
                  {item.period}
                </span>
              </td>
              <td className="py-2 pr-3 whitespace-nowrap text-ink tabular">
                {day(item.dueDate)}
                <span className="block text-xs text-ink-subtle">
                  {dueText(item.daysLeft)}
                </span>
              </td>
              <td className="py-2 pr-3">
                <StatusBadge kind="accountingObligation" value={item.state} />
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                {cents(item.amount)}
              </td>
              <td className="py-2 pr-3 text-right whitespace-nowrap text-ink tabular">
                {cents(item.paid)}
              </td>
              <td className="py-2 text-right whitespace-nowrap text-ink tabular">
                {cents(item.outstanding)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

/** Where the business stands today: funds, what is to pay and to receive, taxes that come due. */
export function PositionSection({
  position,
}: {
  position: AccountingDashboardPosition;
}) {
  const funds: StatementRow[] = [
    { label: "Bank", value: cents(position.bank), indent: true },
    { label: "Cash", value: cents(position.cash), indent: true },
    { label: "Other funds", value: cents(position.otherFunds), indent: true },
    {
      label: "Available funds",
      value: cents(position.availableFunds),
      strong: true,
    },
    {
      label: "Pending payouts",
      hint: "What Stripe and PayPal hold and have not paid out",
      value: cents(position.pendingPayouts),
    },
  ];
  const openItems: StatementRow[] = [
    {
      label: "Supplier bills",
      hint: open(position.supplierPayables),
      value: cents(position.supplierPayables.amount),
      indent: true,
    },
    {
      label: "Expense bills",
      hint: open(position.expensePayables),
      value: cents(position.expensePayables.amount),
      indent: true,
    },
    {
      label: "Bills to pay",
      hint: open(position.payables),
      value: cents(position.payables.amount),
      strong: true,
    },
    {
      label: "Of these overdue",
      hint: open(position.overduePayables),
      value: (
        <span
          className={
            position.overduePayables.count > 0 ? "text-danger-fg" : undefined
          }
        >
          {cents(position.overduePayables.amount)}
        </span>
      ),
    },
    {
      label: "Taxes that come due",
      hint: "The next 90 days and what is overdue; only amounts that are known",
      value: cents(position.upcomingTaxes.amount),
    },
    {
      label: "Commitments",
      hint: "Everything known that is to pay: bills and taxes",
      value: cents(position.commitments),
      strong: true,
    },
    {
      label: "Receivables",
      hint: open(position.receivables),
      value: cents(position.receivables.amount),
    },
    {
      label: "After commitments",
      value: cents(position.afterCommitments),
      strong: true,
    },
  ];

  return (
    <section className="flex flex-col gap-4">
      <SectionTitle
        description={`As of ${day(position.asOf)}, whatever the date filter says.`}
      >
        Financial position
      </SectionTitle>
      <Tiles>
        <Tile
          label="Available funds"
          value={cents(position.availableFunds)}
          detail="Bank, cash and other funds"
        />
        <Tile
          label="Pending payouts"
          value={cents(position.pendingPayouts)}
          detail="Held by Stripe and PayPal"
        />
        <Tile
          label="Commitments"
          value={cents(position.commitments)}
          detail="Bills and taxes to pay"
        />
        <Tile
          label="After commitments"
          value={cents(position.afterCommitments)}
          {...(position.afterCommitments < 0
            ? { tone: "danger" as const }
            : {})}
        />
      </Tiles>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Funds"
            description="What is on the accounts today."
            actions={
              <SectionLink href={routes.accountingPayments}>
                Payments & Transactions
              </SectionLink>
            }
          />
          <CardBody className="flex flex-col gap-4">
            <Statement rows={funds} />
            <AccountBalances
              accounts={position.accounts}
              caption="The accounts and what is on them today"
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader
            title="To pay and to receive"
            description="Approved documents that are not paid in full, and taxes."
            actions={
              <SectionLink href={routes.accountingDocuments}>
                Invoices & Documents
              </SectionLink>
            }
          />
          <CardBody>
            <Statement rows={openItems} />
          </CardBody>
        </Card>
      </div>
      <Card>
        <CardHeader
          title="Taxes that come due"
          description="The deadlines of the next 90 days and the ones that have passed."
          actions={
            <SectionLink href={routes.accountingTaxCalendar}>
              Tax Calendar & Payments
            </SectionLink>
          }
        />
        <CardBody>
          <UpcomingTaxes items={position.upcomingTaxes.items} />
        </CardBody>
      </Card>
    </section>
  );
}
