"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Package } from "lucide-react";
import { useId, useState } from "react";
import { PageBody, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/controls";
import { Select } from "@/components/ui/input";
import {
  Alert,
  Card,
  CardBody,
  CardHeader,
  Separator,
} from "@/components/ui/surface";
import { api } from "@/lib/api/client";
import { queryKeys } from "@/lib/api/query-keys";
import type {
  AccountingExportFormat,
  AccountingExportInput,
  AccountingReportInfo,
  AccountingReportList,
  AccountingSpanQuery,
} from "@/lib/api/types";
import { param, useUrlState } from "@/lib/hooks/use-url-state";
import { AccountingAction, AccountingPage } from "../shared/access";
import { useDownload } from "../shared/download";
import { count, readable } from "../shared/format";
import { Loaded } from "../shared/parts";
import { CUSTOM_RANGE_HINT, SpanFilter, useSpan } from "../shared/span";
import { FigureState, ReportPreview, useReportPreview } from "./report-preview";

// Reports & CA Export (38, section 16). The reports are data: the screen
// lists what `GET reports` answers, in the folders the answer names, and
// knows none of them by id. A report is looked at as a preview; the ticked
// ones go into one file (`POST reports/export`), which is saved under the
// name the API gives it. The "Steuerberater package" is the ZIP with every
// report. Whether figures are preliminary or final is the answer's to say.

/** `POST reports/export` takes at most this many ids (the type file). */
const EXPORT_REPORTS_MAX = 40;

/** The format of the package for the tax adviser; it has its own button. */
const PACKAGE_FORMAT: AccountingExportFormat = "zip";

const FORMAT_LABEL: Record<AccountingExportFormat, string> = {
  pdf: "PDF",
  xlsx: "Excel",
  csv: "CSV",
  datev: "DATEV",
  zip: "ZIP",
};

/** What the file of a format holds (tax-accounting.md, section 16). */
const FORMAT_NOTE: Record<AccountingExportFormat, string> = {
  pdf: "The ticked reports in one PDF.",
  xlsx: "One workbook with a sheet per table. Amounts are numbers.",
  csv: "One file for one report, a ZIP of files for several.",
  datev:
    "The bookings of these days as a DATEV Buchungsstapel, whatever is ticked. The first import is to be tested by the Steuerberater.",
  zip: "The package for the Steuerberater.",
};

function formatLabel(format: string): string {
  return (
    (FORMAT_LABEL as Partial<Record<string, string>>)[format] ??
    readable(format)
  );
}

/** Used only when the browser cannot read the name the API sent. */
function fallbackName(format: AccountingExportFormat, reports: number): string {
  switch (format) {
    case "pdf":
      return "reports.pdf";
    case "xlsx":
      return "reports.xlsx";
    case "csv":
      return reports === 1 ? "report.csv" : "reports.zip";
    case "datev":
      return "EXTF_Buchungsstapel.csv";
    case "zip":
      return "Steuerberater.zip";
    default:
      return "reports";
  }
}

interface ReportGroup {
  folder: string;
  reports: AccountingReportInfo[];
}

/** The reports under the folders the answer names, both in the order of the answer. */
function groupsOf(items: readonly AccountingReportInfo[]): ReportGroup[] {
  const groups: ReportGroup[] = [];
  for (const report of items) {
    const group = groups.find((entry) => entry.folder === report.folder);
    if (group) group.reports.push(report);
    else groups.push({ folder: report.folder, reports: [report] });
  }
  return groups;
}

/** The report on the screen as a preview: its id, as the list gives it. */
const REPORT_PARAMS = { report: param.text(40) };

export function ReportsView() {
  return (
    <AccountingPage>
      <Reports />
    </AccountingPage>
  );
}

function Reports() {
  const span = useSpan({ periods: true });
  const [address, setAddress] = useUrlState(REPORT_PARAMS);
  const list = useQuery({
    queryKey: queryKeys.accounting.part("reports"),
    queryFn: ({ signal }) => api.accounting.reports.list(signal),
  });

  return (
    <>
      <PageHeader
        title="Reports & CA Export"
        description="The reports of the books on the screen and as files, and the package for the Steuerberater."
      />
      <PageBody>
        <SpanFilter span={span} />
        {span.query === null ? (
          <Alert tone="info">{CUSTOM_RANGE_HINT}</Alert>
        ) : null}
        <Loaded
          query={list}
          label="Loading the reports"
          title="The reports could not be loaded"
        >
          {(data) => (
            <ReportsBody
              list={data}
              span={span.query}
              previewId={address.report}
              onPreview={(id) => setAddress({ report: id })}
            />
          )}
        </Loaded>
      </PageBody>
    </>
  );
}

function ReportsBody({
  list,
  span,
  previewId,
  onPreview,
}: {
  list: AccountingReportList;
  /** The days of the date filter; `null` while a custom range is not complete. */
  span: AccountingSpanQuery | null;
  /** The id in the address; empty: no preview. */
  previewId: string;
  onPreview: (id: string) => void;
}) {
  const id = useId();
  const download = useDownload();
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const [format, setFormat] = useState<AccountingExportFormat | null>(null);
  const [withDocuments, setWithDocuments] = useState(true);

  // Only a report of the list is asked for: the id comes from the address.
  const previewed = list.items.find((report) => report.id === previewId);
  const preview = useReportPreview(previewed?.id ?? null, span);

  // What is ticked and still listed, in the order of the list.
  const chosen = list.items.filter((report) => ticked.has(report.id));
  const everyTicked = chosen.length === list.items.length;

  // The formats of one file; the package has its own button.
  const fileFormats = list.formats.filter((entry) => entry !== PACKAGE_FORMAT);
  const packageOffered = list.formats.includes(PACKAGE_FORMAT);
  const current =
    format !== null && fileFormats.includes(format)
      ? format
      : (fileFormats[0] ?? null);
  // A DATEV file holds the bookings of the days, not reports.
  const needsReports = current !== "datev";

  function toggle(reportId: string, on: boolean) {
    setTicked((before) => {
      const next = new Set(before);
      if (on) next.add(reportId);
      else next.delete(reportId);
      return next;
    });
  }

  const blocked =
    span === null
      ? "Choose the first and the last day of the range first."
      : needsReports && chosen.length === 0
        ? "Tick at least one report."
        : needsReports && chosen.length > EXPORT_REPORTS_MAX && !everyTicked
          ? `One export takes at most ${EXPORT_REPORTS_MAX} reports. Tick fewer, or all of them.`
          : null;

  function exportFile() {
    if (span === null || current === null || blocked !== null) return;
    const input: AccountingExportInput = { ...span, format: current };
    // Every report ticked and more than the API takes as ids: left out
    // means all of them.
    if (needsReports && chosen.length <= EXPORT_REPORTS_MAX) {
      input.reports = chosen.map((report) => report.id);
    }
    void download.run(
      "export",
      () => api.accounting.reports.export(input),
      fallbackName(current, chosen.length),
    );
  }

  function exportPackage() {
    if (span === null) return;
    // Every report: `reports` is left out.
    const input: AccountingExportInput = {
      ...span,
      format: PACKAGE_FORMAT,
      documents: withDocuments,
    };
    void download.run(
      "package",
      () => api.accounting.reports.export(input),
      fallbackName(PACKAGE_FORMAT, list.items.length),
    );
  }

  return (
    <>
      <Card>
        <CardHeader
          title="Reports"
          description={`${count(chosen.length)} of ${count(list.items.length)} ticked. They stand under their folder in the Steuerberater package.`}
          actions={
            <>
              <Button
                size="sm"
                disabled={list.items.length === 0 || everyTicked}
                onClick={() =>
                  setTicked(new Set(list.items.map((report) => report.id)))
                }
              >
                Select all
              </Button>
              <Button
                size="sm"
                disabled={chosen.length === 0}
                onClick={() => setTicked(new Set())}
              >
                Deselect all
              </Button>
            </>
          }
        />
        <CardBody>
          {list.items.length === 0 ? (
            <p className="text-13 text-ink-muted">The API lists no report.</p>
          ) : (
            <div className="grid grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-2">
              {groupsOf(list.items).map((group) => (
                <section key={group.folder} className="min-w-0">
                  <h3 className="border-b border-line pb-1.5 text-xs font-medium break-all text-ink-subtle">
                    {group.folder}
                  </h3>
                  <ul className="divide-y divide-line">
                    {group.reports.map((report) => {
                      const boxId = `${id}-${report.id}`;
                      const open = previewed?.id === report.id;
                      return (
                        <li
                          key={report.id}
                          className="flex items-start gap-2.5 py-2.5"
                        >
                          <Checkbox
                            id={boxId}
                            className="mt-0.5"
                            checked={ticked.has(report.id)}
                            onCheckedChange={(checked) =>
                              toggle(report.id, checked === true)
                            }
                          />
                          <label
                            htmlFor={boxId}
                            className="min-w-0 flex-1 text-sm text-ink"
                          >
                            {report.title}
                            <span className="block text-13 text-ink-muted">
                              {report.description}
                            </span>
                          </label>
                          <Button
                            variant={open ? "soft" : "ghost"}
                            size="sm"
                            aria-pressed={open}
                            aria-label={`Preview: ${report.title}`}
                            onClick={() => onPreview(open ? "" : report.id)}
                          >
                            Preview
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Export"
          description="One file for the days chosen above. It is saved under the name the API gives it."
          actions={
            preview.data ? (
              <FigureState preliminary={preview.data.preliminary} />
            ) : null
          }
        />
        <CardBody className="flex flex-col gap-5">
          <p className="text-13 text-ink-muted">
            {preview.data
              ? preview.data.preliminary
                ? "Preliminary: a month of these days is not closed yet, so the figures can still change. Every file says so too."
                : "Final: every month of these days is closed."
              : "Whether the figures of these days are preliminary or final is said with the preview of a report, and in every exported file."}
          </p>

          {current === null ? (
            <Alert tone="info">
              The API lists no format for a file of reports.
            </Alert>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${id}-format`}
                    className="text-13 font-medium text-ink"
                  >
                    Format
                  </label>
                  <Select
                    id={`${id}-format`}
                    value={current}
                    onChange={(event) => {
                      const next = fileFormats.find(
                        (entry) => entry === event.target.value,
                      );
                      if (next) setFormat(next);
                    }}
                    className="w-40"
                  >
                    {fileFormats.map((entry) => (
                      <option key={entry} value={entry}>
                        {formatLabel(entry)}
                      </option>
                    ))}
                  </Select>
                </div>
                <AccountingAction
                  permission="accounting.export"
                  variant="primary"
                  icon={<Download aria-hidden="true" />}
                  loading={download.pending === "export"}
                  disabled={download.busy}
                  blocked={blocked}
                  onClick={exportFile}
                >
                  Export
                </AccountingAction>
              </div>
              <p className="text-13 text-ink-muted">
                {(FORMAT_NOTE as Partial<Record<string, string>>)[current] ??
                  ""}
              </p>
            </div>
          )}

          {packageOffered ? (
            <>
              <Separator />
              <div className="flex flex-col gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Steuerberater package
                  </h3>
                  <p className="mt-0.5 text-13 text-ink-muted">
                    One ZIP with every report as PDF and Excel in its folder,
                    the DATEV file and the original documents, for the days
                    chosen above.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <Checkbox
                    id={`${id}-documents`}
                    checked={withDocuments}
                    disabled={download.busy}
                    onCheckedChange={(checked) =>
                      setWithDocuments(checked === true)
                    }
                  />
                  <label
                    htmlFor={`${id}-documents`}
                    className="text-sm text-ink"
                  >
                    With the original documents
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <AccountingAction
                    permission="accounting.export"
                    quiet
                    icon={<Package aria-hidden="true" />}
                    loading={download.pending === "package"}
                    disabled={download.busy}
                    blocked={
                      span === null
                        ? "Choose the first and the last day of the range first."
                        : null
                    }
                    onClick={exportPackage}
                  >
                    Steuerberater package
                  </AccountingAction>
                  {download.pending === "package" ? (
                    <p role="status" className="text-13 text-ink-muted">
                      The package is being made. With many documents this can
                      take a while. It is asked for only once.
                    </p>
                  ) : null}
                </div>
              </div>
            </>
          ) : null}
        </CardBody>
      </Card>

      {previewId !== "" && !previewed ? (
        <Alert
          tone="info"
          title="This report is not in the list"
          actions={<Button onClick={() => onPreview("")}>Close preview</Button>}
        >
          The address names a report the API does not list.
        </Alert>
      ) : null}
      {previewed ? (
        span === null ? null : (
          <ReportPreview
            key={previewed.id}
            report={previewed}
            query={preview}
            onClose={() => onPreview("")}
          />
        )
      ) : null}
    </>
  );
}
