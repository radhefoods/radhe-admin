import { describe, expect, it } from "vitest";
import { fileFrom, filenameOf } from "./files";

describe("the name of a file the API answers", () => {
  it("reads the plain and the quoted name", () => {
    expect(filenameOf('attachment; filename="vat-2026-11.csv"')).toBe(
      "vat-2026-11.csv",
    );
    expect(filenameOf("attachment; filename=report.pdf")).toBe("report.pdf");
  });

  it("prefers the UTF-8 name", () => {
    expect(
      filenameOf(
        "attachment; filename=\"Uberschuss.pdf\"; filename*=UTF-8''%C3%9Cberschuss.pdf",
      ),
    ).toBe("Überschuss.pdf");
  });

  it("never keeps a folder", () => {
    expect(filenameOf('attachment; filename="../../etc/passwd"')).toBe(
      "passwd",
    );
    expect(filenameOf('attachment; filename="C:\\\\tmp\\\\a.zip"')).toBe(
      "a.zip",
    );
  });

  it("is null when the header names no file", () => {
    expect(filenameOf(null)).toBeNull();
    expect(filenameOf("inline")).toBeNull();
    expect(filenameOf('attachment; filename=""')).toBeNull();
  });

  it("reads an answer as a file with its name and type", async () => {
    const file = await fileFrom(
      new Response("a;b\n1;2\n", {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="entries.csv"',
        },
      }),
    );
    expect(file.filename).toBe("entries.csv");
    expect(file.type).toContain("text/csv");
    expect(await file.blob.text()).toBe("a;b\n1;2\n");
  });
});
