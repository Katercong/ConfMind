import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import ts from "typescript";
import * as client from "../src/api/client.ts";
import * as format from "../src/utils/format.ts";
import * as muse from "../src/utils/muse.ts";
import * as qrScanner from "../src/utils/qrScanner.ts";
import * as theme from "../src/theme.ts";

const require = createRequire(import.meta.url);
const compiled = new Map();
const noop = () => {};
const overview = (code) => ({
  conference: { code, title: code, stats: client.createEmptyConferenceStats() },
  sessions: [], registrations: [], materials: [], announcements: [],
});

// Run real hooks and event handlers, leaving the returned child elements unmounted.
async function mount(t, name, props = {}, api = {}) {
  if (!compiled.has(name)) {
    const file = name === "App" ? name : "components/" + name;
    const source = readFileSync(new URL("../src/" + file + ".tsx", import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } });
    compiled.set(name, new Function("require", "exports", outputText));
  }
  const exports = {};
  const toasts = [];
  const onToast = (toast) => toasts.push(toast);
  compiled.get(name)((id) => {
    if (id.endsWith("api/client")) return { ...client, ...api };
    if (id.endsWith("/format")) return format;
    if (id.endsWith("/muse")) return muse;
    if (id.endsWith("/qrScanner")) return qrScanner;
    if (id === "./theme") return theme;
    if (id.endsWith("/ToastStack")) return { useToasts: () => ({ pushToast: onToast }) };
    if (id.startsWith(".")) return new Proxy({}, { get: (_, key) => key });
    return require(id);
  }, exports);
  const Component = exports[name] ?? exports.default;
  const storage = new Map();
  const previous = { window: global.window, document: global.document, IS_REACT_ACT_ENVIRONMENT: global.IS_REACT_ACT_ENVIRONMENT };
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.document = { addEventListener: noop, body: { style: {} } };
  global.window = {
    document, HTMLIFrameElement: class {}, addEventListener: noop, removeEventListener: noop,
    setTimeout: noop, clearTimeout: noop, open: noop,
    sessionStorage: { getItem: key => storage.get(key), setItem: (k,v) => storage.set(k,v), removeItem: k => storage.delete(k) },
  };
  const root = createRoot({ nodeType: 1, tagName: "DIV", ownerDocument: document, addEventListener: noop });
  t.after(async () => {
    await act(() => root.unmount());
    Object.assign(global, previous);
  });
  const defaults = overview("A");
  let tree;
  function Probe() {
    tree = Component({ open: true, onToast, onRequestUnlock: noop, onClose: noop,
      isOrganizerUnlocked: true, conferenceCode: "A", ...defaults, ...props });
    return null;
  }
  const render = (patch) => act(async () => {
    Object.assign(props, patch);
    root.render(createElement(Probe));
  });
  await render();
  function nodes(node) {
    if (Array.isArray(node)) return node.flatMap(nodes);
    return node?.props ? [node, ...nodes(node.props.children)] : [node];
  }
  const find = (type) => nodes(tree).filter(n => n?.type === type).map(n => n.props);
  const buttons = label => find("button").filter(b => nodes(b.children).includes(label));
  const button = label => buttons(label)[0];
  const click = (label) => act(async () => { button(label).onClick(); });
  return { render, find, button, buttons, click, toasts, text: () => nodes(tree).filter(n => typeof n === "string").join("") };
}

for (const outcome of ["resolve", "reject"]) {
  test("Muse ignores stale draft after A → B → A: " + outcome, async t => {
    const request = Promise.withResolvers();
    const ui = await mount(t, "MuseSidebar", { overview: overview("A") }, { askAiAssistant: () => request.promise });
    await ui.click("草拟会务公告");
    await ui.render({ overview: overview("B") });
    await ui.render({ overview: overview("A") });
    await act(async () => request[outcome]({ answer: "旧会议", mode: "offline_grounded" }));
    assert.equal(!!ui.button("批准并发布"), false);
    assert.doesNotMatch(ui.text(), /旧会议|后端接口暂不可达/);
  });
}

const draftApi = {
  askAiAssistant: async () => ({ answer: "草稿", mode: "offline_grounded" }),
};

test("approval for a previous conference cannot request unlock or publish", async t => {
  let attempts = 0;
  const ui = await mount(t, "MuseSidebar", {
    overview: overview("A"), isOrganizerUnlocked: false, onRequestUnlock: () => attempts++,
  }, { ...draftApi, createAnnouncement: () => attempts++ });
  await ui.click("草拟会务公告");
  const approve = ui.button("批准并发布").onClick;
  await ui.render({ overview: overview("B") });
  await act(async () => approve());
  assert.equal(attempts, 0);
});

for (const result of ["false", "throw"]) {
  test("published once when board refresh fails: " + result, async t => {
    let posts = 0;
    const ui = await mount(t, "MuseSidebar", {
      overview: overview("A"), onChanged: async () => {
        if (result === "throw") throw new Error("offline");
        return false;
      },
    }, { ...draftApi, createAnnouncement: async () => { posts++; } });
    await ui.click("草拟会务公告");
    const approve = ui.button("批准并发布").onClick;
    await act(async () => { approve(); approve(); });
    await act(async () => approve());
    assert.equal(posts, 1);
    assert.match(ui.text(), /已发布/);
    assert.equal(ui.toasts.at(-1).title, "公告已发布，但看板刷新失败");
  });
}

async function app(t, api = {}) {
  const ui = await mount(t, "App", {}, {
    listConferences: async () => ["A", "B", "C"].map(code => ({ code })),
    getConferenceOverview: async code => overview(code),
    verifyOrganizerToken: async () => ({}),
    ...api,
  });
  const top = () => ui.find("TopBar")[0];
  return {
    ...ui, top, board: () => ui.find("MuseSidebar")[0],
    select: code => act(async () => top().onSelectConference(code)),
  };
}

for (const outcome of ["resolve", "reject"]) {
  test("latest selection wins over stale " + outcome, async t => {
    const slow = Promise.withResolvers();
    const ui = await app(t, { getConferenceOverview: code => code === "B" ? slow.promise : overview(code) });
    await ui.select("B");
    await ui.select("C");
    await act(async () => slow[outcome](overview("B")));
    assert.equal(ui.board().overview.conference.code, "C");
    assert.equal(ui.toasts.at(-1).title, "已切换至会议 C");
  });
}

test("failed switch clears old overview and old board callbacks cannot restore it", async t => {
  const ui = await app(t, { getConferenceOverview: async code => {
    if (code === "B") throw new Error("offline");
    return overview(code);
  } });
  const oldChanged = ui.board().onChanged;
  await ui.select("B");
  await act(async () => { await oldChanged(); });
  assert.equal(ui.top().activeCode, "B");
  assert.equal(ui.board().overview, null);
  assert.equal(ui.find("ErrorRetryState").length, 1);
});

test("late bootstrap cannot replace a manual selection", async t => {
  const slow = Promise.withResolvers();
  const ui = await app(t, { getConferenceOverview: code => code === "A" ? slow.promise : overview(code) });
  await ui.select("B");
  await act(async () => slow.resolve(overview("A")));
  assert.equal(ui.board().overview.conference.code, "B");
});

test("board refresh returns false on failure", async t => {
  let online = true;
  const ui = await app(t, { listConferences: async () => {
    if (!online) throw new Error("offline");
    return [{ code: "A" }];
  } });
  online = false;
  await act(async () => assert.equal(await ui.board().onChanged(), false));
});

test("top refresh advances registrations revision even if totals did not change", async t => {
  const ui = await app(t);
  await act(async () => ui.top().onTabChange("registrations"));
  const revision = () => ui.find("RegistrationsPanel")[0].refreshSeq;
  const before = revision();
  await act(async () => ui.top().onRefresh());
  assert.ok(revision() > before);
});

const row = { id: 1, name: "演示", checkin_code: "CF-100000", status: "registered", created_at: "" };
const submit = ui => act(async () => ui.find("form").at(-1).onSubmit({ preventDefault: noop }));

for (const trigger of ["refresh", "409"]) {
  test("registration list reloads on " + trigger, async t => {
    let calls = 0;
    const ui = await mount(t, "RegistrationsPanel", { refreshSeq: 0 }, {
      listRegistrations: async () => { calls++; return [row]; },
      updateRegistrationStatus: async () => { throw new client.ApiError(409, "conflict"); },
    });
    assert.equal(calls, 1);
    if (trigger === "409") {
      await ui.click("取消报名");
      await submit(ui);
    } else {
      await ui.render({ refreshSeq: 1 });
    }
    assert.equal(calls, 2);
  });
}

test("cancelled tickets cannot open and a refresh revokes an open QR", async t => {
  let status = "registered";
  const ui = await mount(t, "RegistrationsPanel", { refreshSeq: 0, onQuickCheckin: noop }, {
    listRegistrations: async () => [{ ...row, status }],
  });
  await ui.click("电子票据");
  assert.equal(ui.find("img").length, 1);
  status = "cancelled";
  await ui.render({ refreshSeq: 1 });
  assert.equal(ui.button("电子票据").disabled, true);
  assert.equal(ui.find("img").length, 0);
  assert.equal(ui.button("前往核销台"), undefined);
});

const session = {
  id: 1, sort_order: 9999, title: "主题报告", track: "主会场", speaker: "讲者",
  affiliation: "", abstract: "", room: "会场", start_time: "上午场", end_time: "下午场",
};
function fill(ui, values) {
  return act(async () => {
    for (const [id, value] of Object.entries(values)) {
      [...ui.find("input"), ...ui.find("textarea")].find(i => i.id === id).onChange({ target: { value } });
    }
  });
}

test("agenda creation caps the default at 9999", async t => {
  const ui = await mount(t, "AgendaPanel", { sessions: [session] });
  await ui.click("新增议程");
  assert.equal(ui.find("input").find(i => i.id === "cm-agenda-sort").value, "9999");
});

test("agenda editor rejects manual order 10000 before submit", async t => {
  let calls = 0;
  const ui = await mount(t, "AgendaPanel", { sessions: [session] }, { updateSession: () => calls++ });
  await ui.click("编辑");
  await fill(ui, { "cm-agenda-sort": "10000" });
  await submit(ui);
  assert.equal(calls, 0);
  assert.match(ui.text(), /9999/);
});

const materials = [1, 2].map(id => ({
  id, title: "资料" + id, file_url: "HTTPS://example.org/" + id, category: "slides", published_at: "",
}));

test("downloads lock A and B independently, including same-tick clicks and retry", async t => {
  const calls = [];
  const a = Promise.withResolvers();
  const ui = await mount(t, "MaterialsPanel", { materials, onChanged: async () => true }, {
    recordMaterialDownload: (_, id) => { calls.push(id); return id === 1 ? a.promise : Promise.resolve(); },
  });
  const [first, second] = ui.buttons("下载 / 查看");
  await act(async () => { first.onClick(); second.onClick(); first.onClick(); });
  assert.deepEqual(calls, [1, 2]);
  assert.equal(ui.button("处理中...").disabled, true);
  await act(async () => a.reject(new Error("offline")));
  await ui.click("下载 / 查看");
  assert.deepEqual(calls, [1, 2, 1]);
});

test("download opens uppercase HTTPS and rejects whitespace without trimming", async t => {
  const opened = [];
  const counted = [];
  const ui = await mount(t, "MaterialsPanel", {
    materials: [materials[0], { ...materials[1], file_url: " /docs/a.pdf" }], onChanged: async () => true,
  }, { recordMaterialDownload: (_, id) => counted.push(id) });
  window.open = url => opened.push(url);
  for (const b of ui.buttons("下载 / 查看")) {
    await act(async () => b.onClick());
  }
  assert.deepEqual(opened, [materials[0].file_url]);
  assert.deepEqual(counted, [1]);
  assert.match(ui.buttons("下载 / 查看")[1].title, /链接格式不受信任/);
});

test("runtime 401 clears only the organizer session and opens unlock for all panels", async t => {
  const ui = await app(t);
  await act(async () => ui.find("UnlockModal")[0].onVerify("expired"));
  assert.equal(ui.top().isOrganizerUnlocked, true);
  const invalidate = ui.board().onUnauthorized;
  assert.equal(typeof invalidate, "function");
  for (const tab of ["agenda", "materials", "registrations"]) {
    await act(async () => ui.top().onTabChange(tab));
    const panel = tab[0].toUpperCase() + tab.slice(1) + "Panel";
    assert.equal(ui.find(panel)[0].onUnauthorized, invalidate);
  }
  assert.equal(ui.find("CreateConferenceModal")[0].onUnauthorized, invalidate);
  await act(async () => invalidate());
  assert.equal(ui.top().isOrganizerUnlocked, false);
  assert.equal(client.loadOrganizerToken(), "");
  assert.equal(ui.find("UnlockModal")[0].open, true);
  assert.equal(ui.find("UnlockModal")[0].initialToken, "");
  assert.equal(ui.top().activeCode, "A");
});

for (const [name, method, action] of [
  ["RegistrationsPanel", "listRegistrations", noop],
  ["RegistrationsPanel", "exportRegistrationsCsv", ui => ui.click("导出 CSV")],
  ["RegistrationsPanel", "updateRegistrationStatus", async ui => {
    await ui.click("取消报名"); await submit(ui);
  }],
  ["AgendaPanel", "updateSession", async ui => { await ui.click("编辑"); await submit(ui); }],
  ["AgendaPanel", "deleteSession", async ui => { await ui.click("删除"); await ui.click("确认删除"); }],
  ["MaterialsPanel", "createMaterial", async ui => {
    await fill(ui, { "mat-title-input": "资料", "mat-url-input": "/docs/a.pdf" });
    await act(async () => ui.find("form")[0].onSubmit({ preventDefault: noop }));
  }],
  ["MaterialsPanel", "createAnnouncement", async ui => {
    await fill(ui, { "ann-title-input": "公告", "ann-body-input": "通知" });
    await submit(ui);
  }],
  ["MuseSidebar", "createAnnouncement", async ui => {
    await ui.click("草拟会务公告"); await ui.click("批准并发布");
  }],
  ["CreateConferenceModal", "onCreate", async ui => {
    await fill(ui, { "conf-code": "ABC", "conf-title": "会议", "conf-venue": "会场" });
    await submit(ui);
  }],
]) {
  test(name + " invalidates organizer on 401 from " + method, async t => {
    let invalidated = 0;
    let calls = 0;
    const fail = async () => { calls++; throw new client.ApiError(401, "expired"); };
    const ui = await mount(t, name, {
      overview: overview("A"), sessions: [session], onUnauthorized: () => invalidated++, onCreate: fail,
    }, { ...draftApi, listRegistrations: async () => [row], [method]: fail });
    await action(ui);
    assert.equal(calls, 1, "protected request reached");
    assert.equal(invalidated, 1);
  });
}

for (const status of [404, 409, 422]) {
  test("status " + status + " keeps organizer session", async t => {
    let invalidated = 0;
    const ui = await mount(t, "RegistrationsPanel", { onUnauthorized: () => invalidated++ }, {
      listRegistrations: async () => [row],
      updateRegistrationStatus: async () => { throw new client.ApiError(status, "failed"); },
    });
    await ui.click("取消报名");
    await submit(ui);
    assert.match(ui.text(), /failed/);
    assert.equal(invalidated, 0);
  });
}

test("public overview and check-in types omit contact, protected rows require it", () => {
  const path = require.resolve("../src/types.ts");
  const program = ts.createProgram([path], { skipLibCheck: true, strictNullChecks: true });
  const checker = program.getTypeChecker();
  const types = program.getSourceFile(path).statements;
  const type = name => checker.getTypeAtLocation(types.find(n => n.name?.text === name));
  const field = (name, key) => checker.getTypeOfSymbol(type(name).getProperty(key));
  const rows = field("ConferenceOverview", "registrations");
  assert.equal(checker.getIndexTypeOfType(rows, ts.IndexKind.Number).getProperty("contact")?.name, undefined);
  assert.equal(field("CheckinResult", "registration").getProperty("contact")?.name, undefined);
  assert.equal(checker.typeToString(field("RegistrationItem", "contact")), "string");
  assert.equal(checker.typeToString(field("RegistrationStatusResult", "registration")), "RegistrationItem");
});

test("CheckinPanel renders QR scan, image upload, and continuous-scan controls", async t => {
  const ui = await mount(t, "CheckinPanel", {
    conferenceCode: "PTU-2026",
    sampleRegistrations: [],
    onChanged: async () => true,
  });
  const buttons = ui.find("button");
  const byTestId = (id) => buttons.find((b) => b["data-testid"] === id);
  assert.ok(byTestId("toggle-camera-scan-btn"));
  assert.ok(byTestId("upload-qr-image-btn"));
  assert.ok(byTestId("continuous-scan-toggle"));
  assert.equal(byTestId("continuous-scan-toggle")["aria-pressed"], false);
});

test("CheckinPanel continuous scan clears input and schedules refocus after valid check-in", async t => {
  const submitted = [];
  const scheduled = [];
  const ui = await mount(t, "CheckinPanel", {
    conferenceCode: "PTU-2026",
    sampleRegistrations: [],
    onChanged: async () => true,
  }, {
    submitCheckin: async (code, payload) => {
      submitted.push({ code, payload });
      return {
        already_checked_in: false,
        checked_in_at: "2026-05-16T08:45:00Z",
        checked_in_count: 1,
        registration_count: 10,
        method: payload.method,
        operator: payload.operator,
        registration: {
          id: 1,
          conference_code: "PTU-2026",
          name: "测试参会者",
          organization: "PTU",
          role: "学生代表",
          checkin_code: "CF-123456",
          status: "checked_in",
          created_at: "2026-05-01T10:00:00Z",
          checked_in_at: "2026-05-16T08:45:00Z",
        },
      };
    },
  });
  window.setTimeout = (fn, delay) => {
    scheduled.push({ fn, delay });
    return scheduled.length;
  };

  const toggle = () => ui.find("button").find((b) => b["data-testid"] === "continuous-scan-toggle");
  await act(async () => { toggle().onClick(); });
  assert.equal(toggle()["aria-pressed"], true);

  await fill(ui, { "checkin-code-input": "CONFMIND:PTU-2026:CF-123456" });
  await submit(ui);

  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].code, "PTU-2026");
  assert.equal(submitted[0].payload.checkin_code, "CONFMIND:PTU-2026:CF-123456");
  assert.equal(ui.find("input").find((i) => i.id === "checkin-code-input").value, "");
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 60);
  assert.doesNotThrow(() => scheduled[0].fn());
});
