import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { cacheDir } from "../../src/cache-dir.ts";

test("ZDH_CACHE_DIR wins on every platform", () => {
  for (const platform of ["linux", "darwin", "win32"] as const) {
    assert.equal(cacheDir({ ZDH_CACHE_DIR: "/x/cache" }, platform, "/home/u"), "/x/cache");
  }
});

test("otherwise the OS cache directory plus zero-day-hat", () => {
  assert.equal(cacheDir({}, "linux", "/home/u"), join("/home/u", ".cache", "zero-day-hat"));
  assert.equal(cacheDir({ XDG_CACHE_HOME: "/xdg" }, "linux", "/home/u"), join("/xdg", "zero-day-hat"));
  assert.equal(cacheDir({}, "darwin", "/Users/u"), join("/Users/u", "Library", "Caches", "zero-day-hat"));
  assert.equal(cacheDir({ LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" }, "win32", "C:\\Users\\u"), join("C:\\Users\\u\\AppData\\Local", "zero-day-hat"));
  // Windows without LOCALAPPDATA: the folder it normally names.
  assert.equal(cacheDir({}, "win32", "C:\\Users\\u"), join("C:\\Users\\u", "AppData", "Local", "zero-day-hat"));
});

test("an empty or relative XDG_CACHE_HOME is ignored, as the XDG spec says", () => {
  assert.equal(cacheDir({ XDG_CACHE_HOME: "" }, "linux", "/home/u"), join("/home/u", ".cache", "zero-day-hat"));
  assert.equal(cacheDir({ XDG_CACHE_HOME: "rel/cache" }, "linux", "/home/u"), join("/home/u", ".cache", "zero-day-hat"));
});
