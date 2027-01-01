import Papa from "papaparse";
import { supplyFileFormatText } from "@/lib/api/error-text";
import {
  SUPPLY_IMPORT_LIMITS,
  SUPPLY_REQUIRED_COLUMNS,
  type SupplyFileRow,
} from "@/lib/api/types";

// The supplier's daily stock file, read in the browser (51). The rows go to
// the API as they are: every column, every cell as the text it is in the
// file, in the order of the file. Nothing is converted or trimmed here; the
// API reads the cells itself, and the row numbers of its report count the
// rows as sent.

/** A file that passed the checks of the browser. */
export interface SupplierFile {
  /** The name of the file, cut to what the API accepts. */
  name: string;
  /** The column names of the header row, as written. */
  columns: string[];
  /** The data rows; a row that is empty throughout is left out. */
  rows: SupplyFileRow[];
}

export type SupplierFileResult =
  { ok: true; file: SupplierFile } | { ok: false; reason: string };

const refuse = (reason: string): SupplierFileResult => ({ ok: false, reason });
const count = (value: number) => value.toLocaleString("en");

/** The required columns the header row lacks, whatever the case of its names. */
export function missingColumns(columns: readonly string[]): string[] {
  const found = new Set(columns.map((name) => name.trim().toLowerCase()));
  return SUPPLY_REQUIRED_COLUMNS.filter((name) => !found.has(name));
}

/**
 * Reads the text of a CSV file with a header row. The byte order mark some
 * programs write in front of the first column name is taken off; nothing
 * else is changed.
 */
export function parseSupplierCsv(
  text: string,
  name: string,
): SupplierFileResult {
  // A picture or a workbook saved under a .csv name.
  if (text.includes("\u0000")) {
    return refuse(
      "This is not a CSV file: it is not text. Export the stock file as .csv and choose it again.",
    );
  }
  const parsed = Papa.parse<Record<string, unknown>>(
    text.replace(/^\uFEFF/, ""),
    {
      header: true,
      skipEmptyLines: "greedy",
    },
  );
  const columns = parsed.meta.fields ?? [];
  if (columns.length === 0 || columns.every((column) => column.trim() === "")) {
    return refuse(
      "The file has no header row. The first line must name the columns.",
    );
  }
  const broken = parsed.errors.find(
    (error) => error.type === "Quotes" || error.code === "TooManyFields",
  );
  if (broken) {
    // Line 1 is the header row; the first data row is line 2.
    const line =
      typeof broken.row === "number" ? ` (line ${broken.row + 2})` : "";
    return refuse(
      broken.type === "Quotes"
        ? `The file cannot be read as CSV${line}: a quoted cell is not closed.`
        : `The file cannot be read as CSV${line}: a row has more cells than the header row has columns.`,
    );
  }
  const missing = missingColumns(columns);
  if (missing.length > 0) return refuse(supplyFileFormatText(missing));
  if (parsed.data.length === 0) {
    return refuse("The file has a header row and no data row.");
  }
  if (parsed.data.length > SUPPLY_IMPORT_LIMITS.rows) {
    return refuse(
      `The file has ${count(parsed.data.length)} rows: more than the ${count(SUPPLY_IMPORT_LIMITS.rows)} one upload takes.`,
    );
  }
  return {
    ok: true,
    file: {
      name: name.slice(0, SUPPLY_IMPORT_LIMITS.fileName),
      columns,
      // Without `dynamicTyping` every cell is the text of the file.
      rows: parsed.data as SupplyFileRow[],
    },
  };
}

/** The checks before any call: the name, the size, then the content. */
export async function readSupplierFile(
  file: File,
): Promise<SupplierFileResult> {
  if (!file.name.toLowerCase().endsWith(".csv")) {
    return refuse(
      "Only a .csv file is accepted. Export the stock file as .csv and choose it again.",
    );
  }
  if (file.size === 0) return refuse("The file is empty.");
  if (file.size > SUPPLY_IMPORT_LIMITS.fileBytes) {
    return refuse(
      "The file is larger than 7 MB. The supplier's daily stock file is far smaller; please check the file.",
    );
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    return refuse("The file could not be read. Choose it again.");
  }
  if (text.trim() === "") return refuse("The file is empty.");
  return parseSupplierCsv(text, file.name);
}
