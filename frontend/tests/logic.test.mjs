import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import "./panels.test.mjs";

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
  isValidSortOrder,
  normalizeCheckinInput,
  validateSessionTimes,
} from "../src/utils/format.ts";
import {
  buildAnnouncementDraft,
  buildCommandItems,
  buildRetrievalTrace,
  detectSessionConflicts,
  formatAiModeLabel,
  formatSourceCardLabel,
  isAnnouncementDraftIntent,
  mapSourceCardToBoard,
} from "../src/utils/muse.ts";
import { buildBentoMetrics } from "../src/utils/overview.ts";
import {
  createScanCooldownGuard,
  decodeImageDataQr,
  parseScannedCheckinPayload,
} from "../src/utils/qrScanner.ts";
import QRCode from "qrcode";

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

  it("README.md contains zero occurrences of forbidden 4-character university name", () => {
    const forbidden = "\u8386\u7530\u5b66\u9662";
    const readmePath = path.resolve(FRONTEND_DIR, "..", "README.md");
    const content = fs.readFileSync(readmePath, "utf8");
    assert.equal(
      content.includes(forbidden),
      false,
      "Forbidden university name found in README.md"
    );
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

  it("requires an HTTP(S) host and rejects raw whitespace and controls anywhere", () => {
    for (const url of [
      "https://", "https:///a", "https://?file", "https://#file", "https://:80",
      "https://user@/", "https://exam ple.org/file", "/a b", "/a\u0000b", "/a\u007fb",
      "/a\u009fb", " https://example.org", "/a\n", "//example.org", "https://a\\b",
    ]) {
      assert.equal(isSafeMaterialUrl(url), false, JSON.stringify(url));
    }
    assert.equal(isSafeMaterialUrl("HtTpS://example.org:8080/a%20b"), true);
    assert.equal(isSafeMaterialUrl("/files/a%20b"), true);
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

  it("rejects impossible calendar dates and clocks even alongside free text", () => {
    for (const invalid of [
      "2026-02-30 09:00", "2026-02-29T10:00Z", "2026-13-01", "2026-04-31",
      "2026-04-30 24:00", "2026-04-30T09:60", "2026-04-30T10:00+24:00",
    ]) {
      assert.ok(validateSessionTimes(invalid, "下午场"), invalid);
      assert.ok(validateSessionTimes("上午场", invalid), invalid);
    }
    assert.equal(validateSessionTimes("2028-02-29 09:00", "2028-02-29T09:01"), null);
  });

  it("rejects mixed timezone awareness and orders timestamps by instant", () => {
    assert.ok(validateSessionTimes("2026-05-16 09:00", "2026-05-16T10:00Z"));
    assert.ok(validateSessionTimes("2026-05-16 09:00+08:00", "2026-05-16 10:00"));
    assert.ok(validateSessionTimes("2026-05-16 09:00+08:00", "2026-05-16T01:00Z"));
    assert.equal(validateSessionTimes("2026-05-16 09:00+08:00", "2026-05-16T01:00:01Z"), null);
  });

  it("accepts only integer session sort orders from 0 through 9999", () => {
    for (const value of [0, 1, 9999]) assert.equal(isValidSortOrder(value), true);
    for (const value of [-1, 0.5, 10000, NaN]) assert.equal(isValidSortOrder(value), false);
  });

  it("formatDateTimeShort formats ISO strings compactly and falls back to '—' for null/empty", () => {
    assert.equal(formatDateTimeShort(null), "—");
    assert.equal(formatDateTimeShort(undefined), "—");
    assert.equal(formatDateTimeShort("   "), "—");
    assert.equal(formatDateTimeShort("2026-05-16T09:30:00+08:00"), "2026-05-16 09:30");
    assert.equal(formatDateTimeShort("2026-05-16 14:05"), "2026-05-16 14:05");
  });
});

describe("utils/muse.ts", () => {
  function createSampleOverview() {
    return {
      conference: {
        id: 1,
        code: "PTU-2026",
        title: "PTU 智能计算与校园服务研讨会",
        subtitle: "AI + 校园服务",
        venue: "PTU 学术报告厅",
        start_date: "2026-05-16",
        end_date: "2026-05-17",
        organizer: "PTU 会务组",
        status: "ongoing",
        is_demo: true,
        stats: {
          registration_count: 120,
          checked_in_count: 85,
          session_count: 2,
          material_count: 2,
          announcement_count: 2,
          checkin_rate: 70.8,
        },
      },
      sessions: [
        {
          id: 1,
          conference_code: "PTU-2026",
          title: "大模型与校园知识库实践",
          speaker: "林教授",
          affiliation: "PTU 信息学院",
          track: "主论坛",
          room: "101 报告厅",
          start_time: "2026-05-16 09:00",
          end_time: "2026-05-16 10:30",
          abstract: "介绍 RAG 架构在高校会议中的应用",
          sort_order: 1,
        },
        {
          id: 2,
          conference_code: "PTU-2026",
          title: "边缘计算与智慧教室",
          speaker: "陈研究员",
          affiliation: "PTU 实验中心",
          track: "分论坛",
          room: "202 会议室",
          start_time: "2026-05-16 10:30",
          end_time: "2026-05-16 12:00",
          abstract: "探讨低延迟边缘部署",
          sort_order: 2,
        },
      ],
      registrations: [
        {
          id: 101,
          conference_code: "PTU-2026",
          name: "张明",
          organization: "PTU 计算机系",
          role: "学生代表",
          contact: "13800138001",
          checkin_code: "CF-2026001",
          status: "checked_in",
          created_at: "2026-05-01T09:00:00",
          checked_in_at: "2026-05-16T08:30:00",
        },
        {
          id: 102,
          conference_code: "PTU-2026",
          name: "李华",
          organization: "PTU 科研处",
          role: "特邀嘉宾",
          contact: "lihua-secret@example.edu.cn",
          checkin_code: "CF-2026002",
          status: "registered",
          created_at: "2026-05-02T10:00:00",
          checked_in_at: null,
        },
      ],
      materials: [
        {
          id: 201,
          conference_code: "PTU-2026",
          session_id: 1,
          title: "大会议程与报到手册",
          category: "handbook",
          file_url: "/files/handbook.pdf",
          file_size: "2.4 MB",
          summary: "包含交通指引与会场平面图",
          download_count: 42,
          published_at: "2026-05-10T10:00:00",
        },
        {
          id: 202,
          conference_code: "PTU-2026",
          session_id: 2,
          title: "边缘计算报告幻灯片",
          category: "slides",
          file_url: "/files/edge-slides.pdf",
          file_size: "5.1 MB",
          summary: "第二场分论坛演讲稿",
          download_count: 18,
          published_at: "2026-05-15T18:00:00",
        },
      ],
      announcements: [
        {
          id: 301,
          conference_code: "PTU-2026",
          title: "开幕式入场核验提醒",
          body: "请提前 15 分钟到达主会场完成扫码签到。",
          level: "important",
          published_at: "2026-05-15T20:00:00",
        },
        {
          id: 302,
          conference_code: "PTU-2026",
          title: "茶歇安排通知",
          body: "上午 10:30 在大厅提供茶歇。",
          level: "info",
          published_at: "2026-05-15T21:00:00",
        },
      ],
    };
  }

  it("detectSessionConflicts detects overlapping time ranges and returns empty for non-overlapping sessions", () => {
    const overview = createSampleOverview();
    assert.deepEqual(detectSessionConflicts(overview.sessions), []);

    const overlapping = [
      ...overview.sessions,
      {
        ...overview.sessions[1],
        id: 3,
        title: "并行圆桌讨论",
        start_time: "2026-05-16 10:00",
        end_time: "2026-05-16 11:00",
      },
    ];
    const conflicts = detectSessionConflicts(overlapping);
    assert.equal(conflicts.length, 2);
    assert.equal(conflicts[0].first.id, 1);
    assert.equal(conflicts[0].second.id, 3);
    assert.match(conflicts[0].summary, /时间重叠/);
    assert.equal(conflicts[1].first.id, 2);
    assert.equal(conflicts[1].second.id, 3);
  });

  it("buildRetrievalTrace lists only enabled scopes with privacy filter note and handles all-false", () => {
    const overview = createSampleOverview();

    const fullTrace = buildRetrievalTrace(
      { stats: true, sessions: true, materials: true, announcements: true },
      overview
    );
    assert.equal(
      fullTrace,
      "已检索 会务实时统计 / 议程(2场) / 资料(2份) / 公告(2条) · 已过滤隐私字段"
    );

    const partialTrace = buildRetrievalTrace(
      { stats: false, sessions: true, materials: false, announcements: true },
      overview
    );
    assert.equal(partialTrace, "已检索 议程(2场) / 公告(2条) · 已过滤隐私字段");

    const noneTrace = buildRetrievalTrace(
      { stats: false, sessions: false, materials: false, announcements: false },
      overview
    );
    assert.equal(noneTrace, "未勾选检索范围 · 仅使用基础会议信息");
  });

  it("isAnnouncementDraftIntent and buildAnnouncementDraft detect draft intents, set level, and exclude contact PII", () => {
    assert.equal(isAnnouncementDraftIntent("帮我草拟一条签到提醒公告"), true);
    assert.equal(isAnnouncementDraftIntent("请拟定会务公告"), true);
    assert.equal(isAnnouncementDraftIntent("请问主会场在哪里？"), false);
    assert.equal(isAnnouncementDraftIntent("目前有多少人已签到？"), false);

    const overview = createSampleOverview();
    const normalDraft = buildAnnouncementDraft(overview, "草拟一条报到通知");
    assert.equal(normalDraft.level, "info");
    assert.equal(normalDraft.title.includes("PTU"), true);
    assert.equal(normalDraft.body.includes("PTU"), true);

    const urgentDraft = buildAnnouncementDraft(overview, "起草一条重要紧急通知");
    assert.equal(urgentDraft.level, "important");

    for (const draft of [normalDraft, urgentDraft]) {
      const combined = `${draft.title}\n${draft.body}`;
      for (const reg of overview.registrations) {
        assert.equal(
          combined.includes(reg.contact),
          false,
          `Attendee contact PII leaked in announcement draft: ${reg.contact}`
        );
      }
    }
  });

  it("limits Muse announcement titles and bodies to publishable lengths", () => {
    const overview = createSampleOverview();
    overview.conference.title = "会".repeat(160);
    overview.sessions[0].title = "议".repeat(2000);
    const draft = buildAnnouncementDraft(overview, "草拟一条重要公告");
    assert.deepEqual([draft.title.length, draft.body.length], [120, 2000]);
    assert.equal(draft.level, "important");
  });

  it("keeps Muse announcement text well-formed at a surrogate boundary", () => {
    const overview = createSampleOverview();
    const prefix = `${overview.conference.code} PTU 会务提醒：`;
    overview.conference.title = "会".repeat(119 - prefix.length) + "📢";
    const draft = buildAnnouncementDraft(overview, "公告草稿");
    assert.ok(draft.title.length <= 120);
    assert.ok(draft.title.isWellFormed());
  });

  it("mapSourceCardToBoard, formatSourceCardLabel, and formatAiModeLabel handle all kinds and modes", () => {
    assert.equal(mapSourceCardToBoard("session"), "agenda");
    assert.equal(mapSourceCardToBoard("registration_stats"), "checkin");
    assert.equal(mapSourceCardToBoard("material"), "materials");
    assert.equal(mapSourceCardToBoard("announcement"), "materials");
    assert.equal(mapSourceCardToBoard("conference"), null);

    assert.equal(
      formatSourceCardLabel({ kind: "conference", title: "PTU-2026", detail: "", ref_id: null }),
      "会议信息 · PTU-2026"
    );
    assert.equal(
      formatSourceCardLabel({
        kind: "session",
        title: "这是一场标题特别特别长超过十八个字符的学术报告",
        detail: "",
        ref_id: 1,
      }),
      "议程 · 这是一场标题特别特别长超过十八个字符…"
    );
    assert.equal(
      formatSourceCardLabel({ kind: "registration_stats", title: "  ", detail: "", ref_id: null }),
      "实时统计"
    );
    assert.equal(
      formatSourceCardLabel({ kind: "material", title: "会务手册", detail: "", ref_id: 201 }),
      "资料 · 会务手册"
    );
    assert.equal(
      formatSourceCardLabel({ kind: "announcement", title: "入场提醒", detail: "", ref_id: 301 }),
      "公告 · 入场提醒"
    );

    assert.equal(formatAiModeLabel("offline_grounded"), "离线有据模式");
    assert.equal(formatAiModeLabel("llm_augmented"), "云端增强模式");
  });

  it("buildCommandItems omits cancelled check-in shortcuts by name and code", () => {
    const overview = createSampleOverview();
    const attendee = overview.registrations[1];
    const hasShortcut = (query) => buildCommandItems(overview, query, true)
      .some(({ action }) => action.type === "checkin" && action.code === attendee.checkin_code);
    assert.ok(hasShortcut(attendee.name));
    attendee.status = "cancelled";
    assert.equal(hasShortcut(attendee.name), false);
    assert.equal(hasShortcut(attendee.checkin_code), false);
  });

  it("buildCommandItems returns quick actions, filters entities, caps at 8, and never leaks contact PII", () => {
    const overview = createSampleOverview();

    const defaultItems = buildCommandItems(overview, "", false);
    assert.equal(defaultItems.length, 7);
    assert.equal(defaultItems.every((item) => item.category === "action"), true);
    assert.equal(
      defaultItems.some((item) => item.id === "action-auth" && item.label === "解锁主办方口令"),
      true
    );

    const unlockedNullOverview = buildCommandItems(null, "", true);
    assert.equal(
      unlockedNullOverview.some(
        (item) => item.id === "action-auth" && item.label === "锁定主办方口令"
      ),
      true
    );

    const regResults = buildCommandItems(overview, "张明", true);
    assert.equal(regResults.some((item) => item.category === "registration" && item.label.includes("CF-2026001")), true);

    const sessionResults = buildCommandItems(overview, "林教授", true);
    assert.equal(sessionResults.some((item) => item.category === "session" && item.label.includes("大模型")), true);

    const materialResults = buildCommandItems(overview, "幻灯片", true);
    assert.equal(materialResults.some((item) => item.category === "material" && item.label.includes("边缘计算")), true);

    const announcementResults = buildCommandItems(overview, "茶歇", true);
    assert.equal(announcementResults.some((item) => item.category === "announcement" && item.label.includes("茶歇安排")), true);

    const broadResults = buildCommandItems(overview, "PTU", true);
    assert.equal(broadResults.length <= 8, true);

    const queriesToCheck = ["", "PTU", "张明", "李华", "13800138001", "lihua-secret@example.edu.cn", "CF-"];
    for (const q of queriesToCheck) {
      const items = buildCommandItems(overview, q, true);
      assert.equal(items.length <= 8, true);
      for (const item of items) {
        for (const reg of overview.registrations) {
          assert.equal(
            item.label.includes(reg.contact) || item.meta.includes(reg.contact),
            false,
            `Attendee contact PII leaked in command item for query "${q}"`
          );
        }
      }
    }
  });
});

describe("Phase 2 E2E visual regression guards", () => {
  it("styles aria-checked / data-active segmented pills with accent foreground", () => {
    const css = fs.readFileSync(path.join(FRONTEND_DIR, "src", "index.css"), "utf8");
    assert.match(css, /\.cm-seg-btn\[aria-checked="true"\]/);
    assert.match(css, /\.cm-seg-btn\[data-active="true"\]/);
    assert.match(css, /\.cm-modal-backdrop\s*\{[^}]*z-index:\s*90;/);
    assert.match(css, /\.cm-bento-hero\s*\{[^}]*display:\s*grid;/);
    assert.match(css, /\.cm-topbar-inner\s*\{[^}]*height:\s*64px;/);
  });

  it("renders ModalFrame via document.body portal to escape stacking contexts", () => {
    const modalSource = fs.readFileSync(
      path.join(FRONTEND_DIR, "src", "components", "ModalFrame.tsx"),
      "utf8"
    );
    assert.match(modalSource, /createPortal\(modalContent,\s*document\.body\)/);
  });

  it("TopBar and OverviewBoard satisfy single-row & Bento structural contracts", () => {
    const topBarSource = fs.readFileSync(
      path.join(FRONTEND_DIR, "src", "components", "TopBar.tsx"),
      "utf8"
    );
    const navBarSource = fs.readFileSync(
      path.join(FRONTEND_DIR, "src", "components", "SpringNavBar.tsx"),
      "utf8"
    );
    const overviewSource = fs.readFileSync(
      path.join(FRONTEND_DIR, "src", "components", "OverviewBoard.tsx"),
      "utf8"
    );

    assert.equal(topBarSource.includes('data-testid="conference-switcher-btn"'), true);
    assert.equal(topBarSource.includes('data-testid="conference-create-btn"'), true);
    assert.equal(topBarSource.includes('data-testid="theme-palette-btn"'), true);
    assert.equal(topBarSource.includes("theme-option-"), true);
    assert.equal(topBarSource.includes('data-testid="organizer-lock-btn"'), true);
    assert.equal(topBarSource.includes('data-testid="refresh-btn"'), true);
    assert.equal(topBarSource.includes('data-testid="open-muse-btn"'), true);

    assert.equal(navBarSource.includes("nav-tab-"), true);
    assert.equal(navBarSource.includes("cm-topbar-center"), true);

    assert.equal(overviewSource.includes('data-testid="overview-qr-trigger"'), true);
    assert.equal(overviewSource.includes('data-testid="overview-qr-popover"'), true);
    assert.equal(overviewSource.includes('data-testid="bento-card-agenda"'), true);
    assert.equal(overviewSource.includes('data-testid="bento-card-registrations"'), true);
    assert.equal(overviewSource.includes('data-testid="bento-card-checkin"'), true);
    assert.equal(overviewSource.includes('data-testid="bento-card-materials"'), true);
  });
});

describe("utils/overview.ts buildBentoMetrics", () => {
  it("computes Bento summaries accurately for populated conference overview", () => {
    const metrics = buildBentoMetrics({
      conference: {
        id: 1,
        code: "PTU-2026",
        title: "PTU 智慧会议",
        subtitle: "",
        venue: "主报告厅",
        start_date: "2026-05-16",
        end_date: "2026-05-17",
        organizer: "PTU 会务组",
        status: "ongoing",
        is_demo: true,
        stats: {
          registration_count: 10,
          checked_in_count: 6,
          session_count: 3,
          material_count: 4,
          announcement_count: 2,
          checkin_rate: 60,
        },
      },
      sessions: [
        {
          id: 1,
          conference_code: "PTU-2026",
          title: "开幕式主旨报告",
          speaker: "林教授",
          affiliation: "PTU",
          track: "主论坛",
          room: "101",
          start_time: "2026-05-16T09:00:00",
          end_time: "2026-05-16T10:30:00",
          abstract: "",
          sort_order: 1,
        },
      ],
      registrations: [
        {
          id: 1,
          conference_code: "PTU-2026",
          name: "张三",
          organization: "PTU",
          role: "学生代表",
          contact: "13800000000",
          checkin_code: "CF-001",
          status: "registered",
          created_at: "2026-05-01T10:00:00",
          checked_in_at: null,
        },
        {
          id: 2,
          conference_code: "PTU-2026",
          name: "李四",
          organization: "PTU",
          role: "特邀嘉宾",
          contact: "13900000000",
          checkin_code: "CF-002",
          status: "checked_in",
          created_at: "2026-05-01T10:05:00",
          checked_in_at: "2026-05-16T08:40:00",
        },
        {
          id: 3,
          conference_code: "PTU-2026",
          name: "王五",
          organization: "PTU",
          role: "学生代表",
          contact: "13700000000",
          checkin_code: "CF-003",
          status: "cancelled",
          created_at: "2026-05-01T10:10:00",
          checked_in_at: null,
        },
      ],
      materials: [
        {
          id: 1,
          conference_code: "PTU-2026",
          session_id: 1,
          title: "会议手册 PDF",
          category: "handbook",
          file_url: "/files/handbook.pdf",
          file_size: "2MB",
          summary: "",
          download_count: 10,
          published_at: "2026-05-10T10:00:00",
        },
      ],
      announcements: [
        {
          id: 1,
          conference_code: "PTU-2026",
          title: "请提前 15 分钟入场",
          body: "主会场将于 08:45 开放检票。",
          level: "important",
          published_at: "2026-05-15T18:00:00",
        },
      ],
    });

    assert.equal(metrics.agenda.count, 3);
    assert.equal(metrics.agenda.nextLabel, "2026-05-16 09:00 · 开幕式主旨报告");
    assert.equal(metrics.registrations.total, 10);
    assert.equal(metrics.registrations.pendingCount, 1);
    assert.equal(metrics.registrations.checkinRate, 60);
    assert.equal(metrics.checkin.checkedIn, 6);
    assert.equal(metrics.checkin.total, 10);
    assert.equal(metrics.checkin.rate, 60);
    assert.equal(metrics.materials.materialCount, 4);
    assert.equal(metrics.materials.announcementCount, 2);
    assert.equal(metrics.materials.latestTitle, "请提前 15 分钟入场");
  });

  it("handles empty arrays, zero totals, and NaN rates safely", () => {
    const metrics = buildBentoMetrics({
      conference: {
        id: 2,
        code: "PTU-EMPTY",
        title: "空白测试会议",
        subtitle: "",
        venue: "待定",
        start_date: "2026-06-01",
        end_date: "2026-06-02",
        organizer: "PTU",
        status: "upcoming",
        is_demo: false,
        stats: {
          registration_count: 0,
          checked_in_count: 0,
          session_count: 0,
          material_count: 0,
          announcement_count: 0,
          checkin_rate: Number.NaN,
        },
      },
      sessions: [],
      registrations: [],
      materials: [],
      announcements: [],
    });

    assert.deepEqual(metrics, {
      agenda: { count: 0, nextLabel: "暂无议程" },
      registrations: { total: 0, pendingCount: 0, checkinRate: 0 },
      checkin: { checkedIn: 0, total: 0, rate: 0 },
      materials: { materialCount: 0, announcementCount: 0, latestTitle: "暂无资料与公告" },
    });
  });
});

describe("utils/qrScanner.ts", () => {
  it("parseScannedCheckinPayload accepts valid conference payloads and direct codes, rejects mismatch and garbage", () => {
    assert.deepEqual(
      parseScannedCheckinPayload("CONFMIND:PTU-2026:CF-123456", "PTU-2026"),
      {
        ok: true,
        payload: "CONFMIND:PTU-2026:CF-123456",
        checkinCode: "CF-123456",
        method: "qr",
      }
    );

    const mismatch = parseScannedCheckinPayload("CONFMIND:OTHER-2026:CF-123456", "PTU-2026");
    assert.equal(mismatch.ok, false);
    assert.match(mismatch.reason, /OTHER-2026/);
    assert.match(mismatch.reason, /PTU-2026/);

    assert.deepEqual(parseScannedCheckinPayload("  cf-123456  ", "PTU-2026"), {
      ok: true,
      payload: "CF-123456",
      checkinCode: "CF-123456",
      method: "qr",
    });

    assert.equal(parseScannedCheckinPayload("", "PTU-2026").ok, false);
    assert.equal(parseScannedCheckinPayload("   ", "PTU-2026").ok, false);
    assert.equal(parseScannedCheckinPayload("ab", "PTU-2026").ok, false);
    assert.equal(parseScannedCheckinPayload("CONFMIND:PTU-2026", "PTU-2026").ok, false);
    assert.equal(parseScannedCheckinPayload("CONFMIND:PTU-2026:12", "PTU-2026").ok, false);
  });

  it("createScanCooldownGuard suppresses duplicates within window, allows distinct codes and resets cleanly", () => {
    const guard = createScanCooldownGuard(2500);
    assert.equal(guard.shouldAccept("CF-123456", 1000), true);
    assert.equal(guard.shouldAccept("cf-123456", 2000), false);
    assert.equal(guard.shouldAccept("CF-999999", 2100), true);
    assert.equal(guard.shouldAccept("CF-123456", 3499), false);
    assert.equal(guard.shouldAccept("CF-123456", 3500), true);
    assert.equal(guard.shouldAccept("   ", 4000), false);

    guard.reset();
    assert.equal(guard.shouldAccept("CF-123456", 3600), true);
  });

  it("decodeImageDataQr decodes a synthetic white-backed RGBA QR buffer with quiet zone", () => {
    const payload = "CONFMIND:PTU-2026:CF-123456";
    const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
    const size = qr.modules.size;
    const scale = 4;
    const quietZone = 4;
    const dim = (size + quietZone * 2) * scale;
    const data = new Uint8ClampedArray(dim * dim * 4).fill(255);

    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!qr.modules.data[r * size + c]) continue;
        const startY = (r + quietZone) * scale;
        const startX = (c + quietZone) * scale;
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            const idx = ((startY + dy) * dim + (startX + dx)) * 4;
            data[idx] = 0;
            data[idx + 1] = 0;
            data[idx + 2] = 0;
            data[idx + 3] = 255;
          }
        }
      }
    }

    assert.equal(decodeImageDataQr({ data, width: dim, height: dim }), payload);
    assert.equal(decodeImageDataQr({ data: new Uint8ClampedArray(0), width: 0, height: 0 }), null);
  });
});
