"use client";

import { LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ActionButton } from "@/components/domain/permission";
import { PageBody, PageHeader } from "@/components/shell/page";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Alert, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { notify } from "@/components/ui/toast";
import type { BillingVatReturn } from "@/lib/api/types";
import { routes } from "@/lib/routes";
import { ReadOnlyNote, ReasonDialog, RecordState } from "../parts";
import { useBilling } from "../use-billing";
import { PeriodStateBadge, VatFigures } from "./parts";
import { useFileVatReturn, useReopenVatReturn, useVatReturn } from "./queries";

/** The period of the address: `2026-Q4`, `2026-11`. */
function periodOf(raw: string | undefined): string {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function CashAccountingLine({
  cashAccounting,
}: {
  cashAccounting: BillingVatReturn["cashAccounting"];
}) {
  const { t, f } = useBilling();
  const c = t.vat.cashAccounting;
  const { since, until } = cashAccounting;
  return (
    <p className="text-13 text-ink-muted">
      {since === null
        ? c.off
        : until === null
          ? c.since(f.day(since))
          : c.between(f.day(since), f.day(until))}
    </p>
  );
}

/**
 * One advance VAT return (40; billing.md, sections 10 and 17): the lines
 * by Kennzahl as the API worked them out, to copy into ELSTER. "Mark as
 * filed" keeps the figures and closes the period; "Open again" needs a
 * reason. Nothing is sent to the tax office and nothing is added up here.
 */
export function BillingVatReturnView() {
  const params = useParams<{ period: string }>();
  const period = periodOf(params.period);
  const { t, f } = useBilling();
  const v = t.vat;
  const query = useVatReturn(period);
  const file = useFileVatReturn(period);
  const reopen = useReopenVatReturn(period);
  const [filing, setFiling] = useState(false);
  const [reopening, setReopening] = useState(false);
  const data = query.data;
  const oss = data?.figures.oss;

  return (
    <>
      <PageHeader
        back={{ href: routes.billingVatReturns, label: v.back }}
        title={v.periodTitle(period)}
        badges={data ? <PeriodStateBadge {...data} /> : null}
        description={
          data
            ? `${v.range(f.day(data.from), f.day(data.to))}. ${v.dueOn}: ${f.day(data.dueDate)}.`
            : undefined
        }
        actions={
          data ? (
            data.filedAt !== null ? (
              <ActionButton
                permission="billing.manage"
                icon={<LockKeyholeOpen />}
                onClick={() => setReopening(true)}
              >
                {v.reopen}
              </ActionButton>
            ) : (
              <ActionButton
                permission="billing.manage"
                variant="primary"
                icon={<LockKeyhole />}
                blocked={data.complete ? null : v.notOverYet}
                onClick={() => setFiling(true)}
              >
                {v.markFiled}
              </ActionButton>
            )
          ) : null
        }
      />
      <PageBody>
        <RecordState query={query} />
        {data ? (
          <>
            <ReadOnlyNote />
            {data.filedAt !== null ? (
              <Alert tone="success">
                {v.filedAt(f.dateTime(data.filedAt))}
              </Alert>
            ) : data.overdue ? (
              <Alert tone="danger">{v.overdue(f.day(data.dueDate))}</Alert>
            ) : !data.complete ? (
              <Alert tone="info">{v.notOver}</Alert>
            ) : null}
            {data.differs ? (
              <Alert tone="warning" title={v.differsTitle}>
                {data.filedFigures
                  ? v.differsText(
                      f.money(data.filedFigures.payable),
                      f.money(data.figures.payable),
                    )
                  : null}
              </Alert>
            ) : null}

            <Card>
              <CardHeader
                title={data.differs ? v.figuresNow : v.figures}
                description={v.elster}
              />
              <CardBody className="flex flex-col gap-3">
                <VatFigures
                  figures={data.figures}
                  caption={v.linesCaption(data.period)}
                />
                {oss && (oss.net !== 0 || oss.vat !== 0) ? (
                  <Alert tone="info" title={v.ossTitle}>
                    {v.oss(f.money(oss.net), f.money(oss.vat))}
                  </Alert>
                ) : null}
                <CashAccountingLine cashAccounting={data.cashAccounting} />
              </CardBody>
            </Card>

            {data.differs && data.filedFigures ? (
              <Card>
                <CardHeader title={v.figuresFiled} />
                <CardBody>
                  <VatFigures
                    figures={data.filedFigures}
                    caption={`${v.linesCaption(data.period)}: ${v.figuresFiled}`}
                  />
                </CardBody>
              </Card>
            ) : null}
            {data.filedAt !== null && !data.differs ? (
              <p className="text-13 text-ink-muted">{v.sameAsFiled}</p>
            ) : null}
          </>
        ) : null}
      </PageBody>

      <ConfirmDialog
        open={filing}
        onOpenChange={setFiling}
        title={v.markFiledTitle(period)}
        description={data ? v.markFiledText(f.day(data.to)) : undefined}
        facts={
          data
            ? [
                {
                  label: v.payable,
                  value: f.money(data.figures.payable),
                  strong: true,
                },
              ]
            : undefined
        }
        confirmLabel={v.markFiled}
        cancelLabel={t.common.notNow}
        onConfirm={async () => {
          await file.mutateAsync();
          notify.success(v.markedFiled(period), v.markedFiledText);
        }}
      />
      <ReasonDialog
        open={reopening}
        onOpenChange={setReopening}
        title={v.reopenTitle(period)}
        description={v.reopenText}
        reasonLabel={v.reopenReason}
        confirmLabel={v.reopen}
        onConfirm={async (reason) => {
          await reopen.mutateAsync({ reason });
          notify.success(v.reopened(period));
        }}
      />
    </>
  );
}
