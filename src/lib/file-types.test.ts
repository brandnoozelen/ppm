import { describe, expect, it } from "vitest";
import { classifyFile, extensionOf, formatBytes, isPreviewable, kindOf, looksExecutable } from "./file-types";

const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));
const PNG = b64("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGP4z8AAQQxwFgBB0gX7h/C5SAAAAABJRU5ErkJggg==");
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x10, 0x00, 0x08, 0x00, 0, 0]);
const PDF = new TextEncoder().encode("%PDF-1.7\n...");

describe("file types", () => {
  it("previews images by their bytes, whatever the name says", () => {
    expect(classifyFile("logo.png", PNG)).toMatchObject({ ok: true, mime: "image/png", image: { width: 3, height: 2 } });
    expect(classifyFile("animation.gif", GIF)).toMatchObject({ ok: true, mime: "image/gif", image: { width: 16, height: 8 } });
    expect(classifyFile("scan.PDF", PNG)).toMatchObject({ ok: true, mime: "image/png" });
  });
  it("rejects fake images and unknown or executable files", () => {
    expect(classifyFile("bild.png", PDF)).toEqual({ ok: false, code: "invalid_image" });
    expect(classifyFile("setup.exe", new Uint8Array([0x4d, 0x5a, 0x90]))).toEqual({ ok: false, code: "type_not_allowed" });
    expect(classifyFile("rechnung.pdf", new Uint8Array([0x4d, 0x5a, 0x90]))).toEqual({ ok: false, code: "type_not_allowed" });
    expect(classifyFile("run.sh", new TextEncoder().encode("#!/bin/sh"))).toEqual({ ok: false, code: "type_not_allowed" });
    expect(classifyFile("ohne-endung", PDF)).toEqual({ ok: false, code: "type_not_allowed" });
  });
  it("takes the MIME type from the extension for documents", () => {
    expect(classifyFile("Angebot.docx", new Uint8Array([0x50, 0x4b, 3, 4]))).toEqual({ ok: true, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", image: null });
    expect(classifyFile("Briefing.pdf", PDF)).toEqual({ ok: true, mime: "application/pdf", image: null });
  });
  it("helpers", () => {
    expect(extensionOf("a.b.XLSX ")).toBe("xlsx");
    expect(extensionOf("README")).toBe("");
    expect(kindOf("application/pdf", "x.pdf")).toBe("pdf");
    expect(kindOf("image/heic", "x.heic")).toBe("image");
    expect(isPreviewable("image/gif")).toBe(true);
    expect(isPreviewable("image/svg+xml")).toBe(false);
    expect(looksExecutable(new Uint8Array([0x7f, 0x45, 0x4c, 0x46]))).toBe(true);
    expect(formatBytes(1536, "de-DE")).toBe("1,5 KB");
    expect(formatBytes(50 * 1024 * 1024, "en-GB")).toBe("50 MB");
  });
});
