import { afterEach, describe, expect, it, vi } from "vitest";
import { postHref, requireLoginToPost } from "./postAccess";

afterEach(() => vi.unstubAllEnvs());

describe("login switch for posting", () => {
  it("is off by default: buttons open the no-login quick form", () => {
    vi.stubEnv("NEXT_PUBLIC_REQUIRE_LOGIN_TO_POST", "");
    expect(requireLoginToPost()).toBe(false);
    expect(postHref()).toBe("/post/quick");
  });
  it("brings the login wall back when set to true", () => {
    vi.stubEnv("NEXT_PUBLIC_REQUIRE_LOGIN_TO_POST", " TRUE ");
    expect(requireLoginToPost()).toBe(true);
    expect(postHref()).toBe("/post");
  });
  it("treats any other value as off", () => {
    vi.stubEnv("NEXT_PUBLIC_REQUIRE_LOGIN_TO_POST", "yes");
    expect(requireLoginToPost()).toBe(false);
  });
});
