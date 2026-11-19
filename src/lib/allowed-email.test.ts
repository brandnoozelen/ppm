import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const env = vi.hoisted(() => ({ ALLOWED_EMAIL_DOMAINS: [] as string[], SUPERADMIN_EMAILS: ["chef@gmail.com"], TESTER_EMAILS: ["test@web.de"] }));
vi.mock("@/lib/env", () => ({ env }));
vi.mock("@/lib/session", () => ({ getSession: async () => null, requireUser: async () => null }));

const { domainAllowed, emailAllowed, refusal } = await import("./allowed-email");
const t = { auth: { freemail: "freemail", domainNotAllowed: (d: string) => `nur ${d}` } };

describe("allowed e-mail domains (company instance)", () => {
  beforeEach(() => {
    env.ALLOWED_EMAIL_DOMAINS = [];
  });

  it("without a list: company addresses, operators and testers", () => {
    expect(emailAllowed("lea@firma.de")).toBe(true);
    expect(emailAllowed("lea@gmail.com")).toBe(false);
    expect(emailAllowed("chef@gmail.com")).toBe(true);
    expect(domainAllowed("lea@gmail.com")).toBe(true);
    expect(refusal(t)).toBe("freemail");
  });

  it("with a list: only those domains, exactly, without exceptions", () => {
    env.ALLOWED_EMAIL_DOMAINS = ["brandnooz.de", "niceria.de"];
    expect(emailAllowed("Lea@Brandnooz.de ")).toBe(true);
    expect(emailAllowed("tom@niceria.de")).toBe(true);
    expect(emailAllowed("tom@firma.de")).toBe(false);
    expect(emailAllowed("x@mail.brandnooz.de")).toBe(false);
    expect(emailAllowed("x@brandnooz.de.evil.com")).toBe(false);
    expect(emailAllowed("chef@gmail.com")).toBe(false);
    expect(emailAllowed("test@web.de")).toBe(false);
    expect(domainAllowed("kein-at-zeichen")).toBe(false);
    expect(refusal(t)).toBe("nur @brandnooz.de, @niceria.de");
  });
});
