import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ApiError,
  buildQrCodeUrl,
  clearOrganizerToken,
  createConference,
  exportRegistrationsCsv,
  extractApiDetail,
  getConferenceOverview,
  listConferences,
  listRegistrations,
  loadOrganizerToken,
  ORGANIZER_TOKEN_STORAGE_KEY,
  parseContentDispositionFilename,
  saveOrganizerToken,
  submitCheckin,
  verifyOrganizerToken,
} from "../src/api/client.ts";
import {
  applyTheme,
  DEFAULT_THEME,
  isDarkTheme,
  isValidTheme,
  loadSavedTheme,
  THEME_STORAGE_KEY,
  THEMES,
} from "../src/theme.ts";
import {
  formatAnnouncementLevelLabel,
  formatCheckinMethodLabel,
  formatDateTimeShort,
  formatMaterialCategoryLabel,
  formatRegistrationStatusLabel,
  formatRoleDistribution,
  isSafeMaterialUrl,
  normalizeCheckinInput,
  validateSessionTimes,
} from "../src/utils/format.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, "..");

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
  };
}

function collectFiles(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("theme.ts", () => {
  let originalWindow;
  let originalLocalStorage;
  let originalDocument;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalLocalStorage = globalThis.localStorage;
    originalDocument = globalThis.document;

    const localStorageMock = createMemoryStorage();
    globalThis.localStorage = localStorageMock;
    globalThis.window = { localStorage: localStorageMock };
    globalThis.document = {
      documentElement: {
        dataset: {},
      },
    };
  });

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.localStorage = originalLocalStorage;
    globalThis.document = originalDocument;
  });

  it("defines scholar as default and lists 4 themes in exact order", () => {
    assert.equal(DEFAULT_THEME, "scholar");
    assert.deepEqual(
      THEMES.map((item) => item.id),
      ["scholar", "sky", "cream", "midnight"]
    );
  });

  it("validates theme ids and identifies dark themes accurately", () => {
    assert.equal(isValidTheme("scholar"), true);
    assert.equal(isValidTheme("sky"), true);
    assert.equal(isValidTheme("cream"), true);
    assert.equal(isValidTheme("midnight"), true);
    assert.equal(isValidTheme("invalid"), false);
    assert.equal(isValidTheme(null), false);

    assert.equal(isDarkTheme("scholar"), false);
    assert.equal(isDarkTheme("sky"), false);
    assert.equal(isDarkTheme("cream"), false);
    assert.equal(isDarkTheme("midnight"), true);
  });

  it("persists theme and sets both data-theme and data-skin on documentElement", () => {
    assert.equal(loadSavedTheme(), DEFAULT_THEME);

    applyTheme("midnight");
    assert.equal(globalThis.document.documentElement.dataset.theme, "midnight");
    assert.equal(globalThis.document.documentElement.dataset.skin, "midnight");
    assert.equal(globalThis.localStorage.getItem(THEME_STORAGE_KEY), "midnight");
    assert.equal(loadSavedTheme(), "midnight");

    globalThis.localStorage.setItem(THEME_STORAGE_KEY, "unknown-theme");
    assert.equal(loadSavedTheme(), DEFAULT_THEME);
  });
});

describe("api/client.ts utilities and token storage", () => {
  let originalWindow;
  let originalSessionStorage;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalSessionStorage = globalThis.sessionStorage;

    const sessionStorageMock = createMemoryStorage();
    globalThis.sessionStorage = sessionStorageMock;
    globalThis.window = { sessionStorage: sessionStorageMock };
  });

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.sessionStorage = originalSessionStorage;
  });

  it("extracts API detail from string, FastAPI 422 array, or falls back", () => {
    assert.equal(extractApiDetail("  权限不足  ", "fallback"), "权限不足");
    assert.equal(extractApiDetail({ detail: "未找到会议" }, "fallback"), "未找到会议");
    assert.equal(
      extractApiDetail(
        {
          detail: [
            { loc: ["body", "email"], msg: "邮箱格式不正确" },
            { loc: ["body", "name"], msg: "不能为空" },
          ],
        },
        "fallback"
      ),
      "email: 邮箱格式不正确；name: 不能为空"
    );
    assert.equal(extractApiDetail({}, "默认错误"), "默认错误");
    assert.equal(extractApiDetail("", "默认错误"), "默认错误");
  });

  it("parses Content-Disposition filenames and blocks path traversal", () => {
    assert.equal(
      parseContentDispositionFilename('attachment; filename="ptu-2026-list.csv"', "fallback.csv"),
      "ptu-2026-list.csv"
    );
    assert.equal(
      parseContentDispositionFilename(
        "attachment; filename*=UTF-8''%E5%8F%82%E4%BC%9A%E5%90%8D%E5%8D%95.csv",
        "fallback.csv"
      ),
      "参会名单.csv"
    );
    assert.equal(
      parseContentDispositionFilename('attachment; filename="../secret.csv"', "fallback.csv"),
      "fallback.csv"
    );
    assert.equal(
      parseContentDispositionFilename('attachment; filename="dir/file.csv"', "fallback.csv"),
      "fallback.csv"
    );
    assert.equal(
      parseContentDispositionFilename('attachment; filename="dir\\file.csv"', "fallback.csv"),
      "fallback.csv"
    );
    assert.equal(parseContentDispositionFilename(null, "fallback.csv"), "fallback.csv");
  });

  it("encodes params in buildQrCodeUrl", () => {
    assert.equal(
      buildQrCodeUrl("PTU 2026", "CK/001?a=1"),
      "/api/v1/conferences/PTU%202026/registrations/CK%2F001%3Fa%3D1/qrcode"
    );
  });

  it("loads, saves, and clears organizer token via sessionStorage", () => {
    assert.equal(loadOrganizerToken(), "");

    saveOrganizerToken("ptu-demo-2026");
    assert.equal(globalThis.sessionStorage.getItem(ORGANIZER_TOKEN_STORAGE_KEY), "ptu-demo-2026");
    assert.equal(loadOrganizerToken(), "ptu-demo-2026");

    clearOrganizerToken();
    assert.equal(loadOrganizerToken(), "");
  });

  it("sets ApiError status flags for 401, 404, 409, and network errors", () => {
    const err401 = new ApiError(401, "未授权");
    assert.equal(err401.isUnauthorized, true);
    assert.equal(err401.isNotFound, false);
    assert.equal(err401.isConflict, false);
    assert.equal(err401.isNetworkError, false);

    const err404 = new ApiError(404, "不存在");
    assert.equal(err404.isNotFound, true);
    assert.equal(err404.isUnauthorized, false);

    const err409 = new ApiError(409, "冲突");
    assert.equal(err409.isConflict, true);

    const errNet = new ApiError(0, "网络异常", { isNetworkError: true });
    assert.equal(errNet.isNetworkError, true);
    assert.equal(errNet.status, 0);
  });
});

describe("api/client.ts header isolation", () => {
  let originalWindow;
  let originalSessionStorage;
  let originalFetch;
  let calls;

  beforeEach(() => {
    originalWindow = globalThis.window;
    originalSessionStorage = globalThis.sessionStorage;
    originalFetch = globalThis.fetch;

    const sessionStorageMock = createMemoryStorage();
    globalThis.sessionStorage = sessionStorageMock;
    globalThis.window = { sessionStorage: sessionStorageMock };
    saveOrganizerToken("ptu-secret-token");

    calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url, init, headers: new Headers(init.headers) });
      if (String(url).includes("/export.csv")) {
        return new Response("name,email\nAlice,a@example.com\n", {
          status: 200,
          headers: {
            "Content-Disposition": 'attachment; filename="ptu-2026-registrations.csv"',
          },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
  });

  afterEach(() => {
    globalThis.window = originalWindow;
    globalThis.sessionStorage = originalSessionStorage;
    globalThis.fetch = originalFetch;
  });

  it("sends X-Organizer-Token on protected organizer endpoints", async () => {
    await verifyOrganizerToken("explicit-token");
    await createConference({
      code: "PTU-2027",
      title: "Demo Conf",
      theme: "AI",
      dates_text: "2027-05-01",
      venue: "PTU",
      organizer: "PTU",
    });
    await listRegistrations("PTU-2026");
    await exportRegistrationsCsv("PTU-2026");

    assert.equal(calls.length, 4);
    assert.equal(calls[0].headers.get("X-Organizer-Token"), "explicit-token");
    assert.equal(calls[1].headers.get("X-Organizer-Token"), "ptu-secret-token");
    assert.equal(calls[2].headers.get("X-Organizer-Token"), "ptu-secret-token");
    assert.equal(calls[3].headers.get("X-Organizer-Token"), "ptu-secret-token");
  });

  it("does NOT send X-Organizer-Token on public endpoints", async () => {
    await getConferenceOverview("PTU-2026");
    await submitCheckin("PTU-2026", { checkin_code: "CK001" });
    await listConferences();

    assert.equal(calls.length, 3);
    for (const call of calls) {
      assert.equal(call.headers.has("X-Organizer-Token"), false);
    }
  });
});

describe("static compliance checks", () => {
  it("index.css has zero 'transition: all', supports reduced-motion, and defines all 4 skin selectors", () => {
    const cssPath = path.join(FRONTEND_DIR, "src", "index.css");
    const css = fs.readFileSync(cssPath, "utf8");

    assert.equal(
      /transition\s*:\s*all\b/i.test(css),
      false,
      "frontend/src/index.css must not use 'transition: all'"
    );
    assert.equal(
      /prefers-reduced-motion\s*:\s*reduce/i.test(css),
      true,
      "frontend/src/index.css must include prefers-reduced-motion: reduce"
    );

    for (const skin of ["scholar", "sky", "cream", "midnight"]) {
      assert.equal(
        css.includes(`[data-skin="${skin}"]`) && css.includes(`[data-theme="${skin}"]`),
        true,
        `frontend/src/index.css must define selectors for ${skin}`
      );
    }
  });

  it("frontend/index.html and frontend/src/ contain zero occurrences of forbidden university name", () => {
    const forbidden = "\u8386\u7530";
    const filesToCheck = [
      path.join(FRONTEND_DIR, "index.html"),
      ...collectFiles(path.join(FRONTEND_DIR, "src")),
    ];

    for (const filePath of filesToCheck) {
      const content = fs.readFileSync(filePath, "utf8");
      assert.equal(
        content.includes(forbidden),
        false,
        `Forbidden university name found in ${path.relative(FRONTEND_DIR, filePath)}`
      );
    }
  });

  it("frontend/src/utils/ and frontend/src/components/ have zero 'transition: all' and zero stopPropagation()", () => {
    const targetDirs = [
      path.join(FRONTEND_DIR, "src", "utils"),
      path.join(FRONTEND_DIR, "src", "components"),
    ];

    for (const dirPath of targetDirs) {
      const files = collectFiles(dirPath);
      assert.equal(files.length > 0, true, `Expected files in ${dirPath}`);
      for (const filePath of files) {
        const content = fs.readFileSync(filePath, "utf8");
        const rel = path.relative(FRONTEND_DIR, filePath);
        assert.equal(
          /transition\s*:\s*all\b/i.test(content),
          false,
          `${rel} must not use 'transition: all'`
        );
        assert.equal(
          content.includes("stopPropagation("),
          false,
          `${rel} must not use stopPropagation()`
        );
      }
    }
  });
});

describe("utils/format.ts", () => {
  it("formatRoleDistribution excludes cancelled, sorts descending by count, and sums to 100%", () => {
    const result = formatRoleDistribution([
      { role: "学生代表", status: "registered" },
      { role: "特邀嘉宾", status: "checked_in" },
      { role: "学生代表", status: "checked_in" },
      { role: "特邀嘉宾", status: "cancelled" },
      { role: "学生代表", status: "registered" },
      { role: "企业嘉宾", status: "registered" },
      { role: "", status: "registered" },
    ]);

    assert.deepEqual(result, [
      { role: "学生代表", count: 3, pct: 50 },
      { role: "参会代表", count: 1, pct: 17 },
      { role: "企业嘉宾", count: 1, pct: 17 },
      { role: "特邀嘉宾", count: 1, pct: 16 },
    ]);
    assert.equal(
      result.reduce((sum, item) => sum + item.pct, 0),
      100
    );
    assert.deepEqual(
      formatRoleDistribution([{ role: "特邀嘉宾", status: "cancelled" }]),
      []
    );
  });

  it("formats registration status, checkin method, material category, and announcement level labels", () => {
    assert.equal(formatRegistrationStatusLabel("registered"), "已报名");
    assert.equal(formatRegistrationStatusLabel("checked_in"), "已签到");
    assert.equal(formatRegistrationStatusLabel("cancelled"), "已取消");

    assert.equal(formatCheckinMethodLabel("qr"), "二维码核销");
    assert.equal(formatCheckinMethodLabel("code"), "签到码核销");
    assert.equal(formatCheckinMethodLabel("manual"), "人工核销");

    assert.equal(formatMaterialCategoryLabel("slides"), "汇报幻灯片");
    assert.equal(formatMaterialCategoryLabel("handbook"), "会务手册");
    assert.equal(formatMaterialCategoryLabel("poster"), "墙报海报");
    assert.equal(formatMaterialCategoryLabel("paper"), "论文集");

    assert.equal(formatAnnouncementLevelLabel("important"), "重要公告");
    assert.equal(formatAnnouncementLevelLabel("info"), "常规通知");
  });

  it("normalizeCheckinInput trims/strips spaces and uppercases CF- codes and CONFMIND: payloads", () => {
    assert.equal(normalizeCheckinInput("   "), "");
    assert.equal(normalizeCheckinInput("  cf-2026 001a  "), "CF-2026001A");
    assert.equal(
      normalizeCheckinInput("  confmind: ptu-2026 : ck 001  "),
      "CONFMIND:PTU-2026:CK001"
    );
    assert.equal(normalizeCheckinInput("  ck001  "), "ck001");
  });

  it("isSafeMaterialUrl accepts safe relative/http(s) URLs and rejects unsafe schemes or control chars", () => {
    assert.equal(isSafeMaterialUrl("/files/a.pdf"), true);
    assert.equal(isSafeMaterialUrl("https://example.com/a.pdf"), true);
    assert.equal(isSafeMaterialUrl("http://localhost:8000/x"), true);

    assert.equal(isSafeMaterialUrl("//evil.com"), false);
    assert.equal(isSafeMaterialUrl("javascript:alert(1)"), false);
    assert.equal(isSafeMaterialUrl("data:text/html,<script>alert(1)</script>"), false);
    assert.equal(isSafeMaterialUrl("/files/a\\b.pdf"), false);
    assert.equal(isSafeMaterialUrl("/files/a\rb.pdf"), false);
    assert.equal(isSafeMaterialUrl("/files/a\nb.pdf"), false);
    assert.equal(isSafeMaterialUrl("/files/a\tb.pdf"), false);
    assert.equal(isSafeMaterialUrl("   "), false);
    assert.equal(isSafeMaterialUrl(""), false);
  });

  it("validateSessionTimes detects end <= start, allows end > start, and allows freeform strings", () => {
    assert.equal(
      validateSessionTimes("2026-05-16T10:00", "2026-05-16T09:30"),
      "结束时间必须晚于开始时间"
    );
    assert.equal(
      validateSessionTimes("2026-05-16 10:00", "2026-05-16 10:00"),
      "结束时间必须晚于开始时间"
    );
    assert.equal(
      validateSessionTimes("2026-05-16T09:00", "2026-05-16T10:30"),
      null
    );
    assert.equal(validateSessionTimes("上午场", "下午场"), null);
  });

  it("formatDateTimeShort formats ISO strings compactly and falls back to '—' for null/empty", () => {
    assert.equal(formatDateTimeShort(null), "—");
    assert.equal(formatDateTimeShort(undefined), "—");
    assert.equal(formatDateTimeShort("   "), "—");
    assert.equal(formatDateTimeShort("2026-05-16T09:30:00+08:00"), "2026-05-16 09:30");
    assert.equal(formatDateTimeShort("2026-05-16 14:05"), "2026-05-16 14:05");
  });
});
