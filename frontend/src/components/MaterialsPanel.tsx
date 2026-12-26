import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  BookOpen,
  CalendarClock,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Lock,
  Megaphone,
  Plus,
} from "lucide-react";
import {
  ApiError,
  createAnnouncement,
  createMaterial,
  recordMaterialDownload,
} from "../api/client";
import type {
  AnnouncementCreate,
  AnnouncementItem,
  AnnouncementLevel,
  MaterialCategory,
  MaterialCreate,
  MaterialItem,
  SessionItem,
} from "../types";
import {
  formatAnnouncementLevelLabel,
  formatDateTimeShort,
  formatMaterialCategoryLabel,
  isSafeMaterialUrl,
} from "../utils/format";
import { ModalFrame } from "./ModalFrame";
import { SpringSegment, type SegmentOption } from "./SpringSegment";
import type { PushToastInput } from "./ToastStack";

export interface MaterialsPanelProps {
  conferenceCode: string;
  materials: MaterialItem[];
  announcements: AnnouncementItem[];
  sessions: SessionItem[];
  isOrganizerUnlocked: boolean;
  onUnauthorized: (afterUnlock?: () => void) => void;
  onRequestUnlock: (afterUnlock?: () => void) => void;
  onChanged: () => Promise<boolean>;
  onToast: (toast: PushToastInput) => void;
}

type SubTabId = "materials" | "announcements";
type MaterialCategoryFilter = "all" | MaterialCategory;

const CATEGORY_FILTERS: Array<{ id: MaterialCategoryFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "slides", label: "汇报幻灯片" },
  { id: "handbook", label: "会务手册" },
  { id: "poster", label: "墙报海报" },
  { id: "paper", label: "论文集" },
];

const MATERIAL_CATEGORY_OPTIONS: Array<{ value: MaterialCategory; label: string }> = [
  { value: "slides", label: "汇报幻灯片" },
  { value: "handbook", label: "会务手册" },
  { value: "poster", label: "墙报海报" },
  { value: "paper", label: "论文集" },
];

const ANNOUNCEMENT_LEVEL_OPTIONS: Array<{ value: AnnouncementLevel; label: string }> = [
  { value: "info", label: "常规通知" },
  { value: "important", label: "重要公告" },
];

export function MaterialsPanel({
  conferenceCode,
  materials,
  announcements,
  sessions,
  isOrganizerUnlocked,
  onRequestUnlock,
  onUnauthorized,
  onChanged,
  onToast,
}: MaterialsPanelProps) {
  const [subTab, setSubTab] = useState<SubTabId>("materials");
  const [categoryFilter, setCategoryFilter] = useState<MaterialCategoryFilter>("all");
  const [downloadDeltas, setDownloadDeltas] = useState<Record<number, number>>({});
  const inflight = useRef(new Set<number>());
  const [downloadingIds, setDownloadingIds] = useState(new Set<number>());

  const [materialModalOpen, setMaterialModalOpen] = useState(false);
  const [matTitle, setMatTitle] = useState("");
  const [matCategory, setMatCategory] = useState<MaterialCategory>("slides");
  const [matFileUrl, setMatFileUrl] = useState("");
  const [matFileSize, setMatFileSize] = useState("");
  const [matSummary, setMatSummary] = useState("");
  const [matSessionId, setMatSessionId] = useState<string>("");
  const [matError, setMatError] = useState<string | null>(null);
  const [matSubmitting, setMatSubmitting] = useState(false);

  const [announcementModalOpen, setAnnouncementModalOpen] = useState(false);
  const [annTitle, setAnnTitle] = useState("");
  const [annLevel, setAnnLevel] = useState<AnnouncementLevel>("info");
  const [annBody, setAnnBody] = useState("");
  const [annError, setAnnError] = useState<string | null>(null);
  const [annSubmitting, setAnnSubmitting] = useState(false);

  useEffect(() => {
    setDownloadDeltas({});
  }, [materials]);

  const segmentOptions = useMemo<SegmentOption<SubTabId>[]>(
    () => [
      { id: "materials", label: `会议资料 (${materials.length})` },
      { id: "announcements", label: `大会公告 (${announcements.length})` },
    ],
    [materials.length, announcements.length]
  );

  const sessionTitleById = useMemo(() => {
    const map = new Map<number, string>();
    for (const session of sessions) {
      map.set(session.id, session.title);
    }
    return map;
  }, [sessions]);

  const filteredMaterials = useMemo(() => {
    if (categoryFilter === "all") {
      return materials;
    }
    return materials.filter((item) => item.category === categoryFilter);
  }, [materials, categoryFilter]);

  const resetMaterialForm = () => {
    setMatTitle("");
    setMatCategory("slides");
    setMatFileUrl("");
    setMatFileSize("");
    setMatSummary("");
    setMatSessionId("");
    setMatError(null);
    setMatSubmitting(false);
  };

  const resetAnnouncementForm = () => {
    setAnnTitle("");
    setAnnLevel("info");
    setAnnBody("");
    setAnnError(null);
    setAnnSubmitting(false);
  };

  const handleOpenMaterialModal = () => {
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => {
        resetMaterialForm();
        setMaterialModalOpen(true);
      });
      return;
    }
    resetMaterialForm();
    setMaterialModalOpen(true);
  };

  const handleOpenAnnouncementModal = () => {
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => {
        resetAnnouncementForm();
        setAnnouncementModalOpen(true);
      });
      return;
    }
    resetAnnouncementForm();
    setAnnouncementModalOpen(true);
  };

  const handleDownloadMaterial = async (item: MaterialItem) => {
    if (inflight.current.has(item.id)) return;
    if (!isSafeMaterialUrl(item.file_url)) {
      onToast({ tone: "warn", title: "资料链接格式不受信任" });
      return;
    }
    inflight.current.add(item.id);
    setDownloadingIds(new Set(inflight.current));
    setDownloadDeltas((prev) => ({
      ...prev,
      [item.id]: (prev[item.id] ?? 0) + 1,
    }));

    try {
      if (typeof window !== "undefined") {
        window.open(item.file_url, "_blank", "noopener,noreferrer");
      }
      await recordMaterialDownload(conferenceCode, item.id);
      await onChanged();
    } catch (err) {
      setDownloadDeltas((prev) => ({
        ...prev,
        [item.id]: Math.max(0, (prev[item.id] ?? 1) - 1),
      }));
      const detail =
        err instanceof ApiError
          ? err.detail || err.message
          : err instanceof Error
            ? err.message
            : "记录下载次数失败";
      onToast({
        tone: "bad",
        title: "资料下载记录失败",
        detail,
      });
    } finally {
      inflight.current.delete(item.id);
      setDownloadingIds(new Set(inflight.current));
    }
  };

  const handleSubmitMaterial = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = matTitle.trim();
    const fileUrl = matFileUrl;
    const fileSize = matFileSize.trim();
    const summary = matSummary.trim();

    if (title.length < 2 || title.length > 120) {
      setMatError("资料标题长度需在 2 至 120 个字符之间。");
      return;
    }
    if (!isSafeMaterialUrl(fileUrl)) {
      setMatError("资料链接格式不合法：仅允许以 /、http:// 或 https:// 开头的安全地址。");
      return;
    }

    const parsedSessionId = matSessionId ? Number(matSessionId) : null;
    const payload: MaterialCreate = {
      title,
      category: matCategory,
      file_url: fileUrl,
      ...(fileSize ? { file_size: fileSize } : {}),
      ...(summary ? { summary } : {}),
      ...(parsedSessionId !== null && Number.isFinite(parsedSessionId)
        ? { session_id: parsedSessionId }
        : { session_id: null }),
    };

    setMatSubmitting(true);
    setMatError(null);
    try {
      const created = await createMaterial(conferenceCode, payload);
      setMaterialModalOpen(false);
      onToast({
        tone: "ok",
        title: "会议资料已发布",
        detail: `${created.title}（${formatMaterialCategoryLabel(created.category)}）`,
      });
      await onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onUnauthorized();
        setMatError("主办方口令已失效，请重新解锁后再试。");
      } else if (err instanceof ApiError) {
        setMatError(err.detail || err.message);
      } else if (err instanceof Error) {
        setMatError(err.message);
      } else {
        setMatError("发布资料失败，请稍后重试。");
      }
    } finally {
      setMatSubmitting(false);
    }
  };

  const handleSubmitAnnouncement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = annTitle.trim();
    const body = annBody.trim();

    if (title.length < 1 || title.length > 120) {
      setAnnError("公告标题长度需在 1 至 120 个字符之间。");
      return;
    }
    if (body.length < 1 || body.length > 2000) {
      setAnnError("公告正文长度需在 1 至 2000 个字符之间。");
      return;
    }

    const payload: AnnouncementCreate = {
      title,
      level: annLevel,
      body,
    };

    setAnnSubmitting(true);
    setAnnError(null);
    try {
      const created = await createAnnouncement(conferenceCode, payload);
      setAnnouncementModalOpen(false);
      onToast({
        tone: "ok",
        title: "大会公告已发布",
        detail: created.title,
      });
      await onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onUnauthorized();
        setAnnError("主办方口令已失效，请重新解锁后再试。");
      } else if (err instanceof ApiError) {
        setAnnError(err.detail || err.message);
      } else if (err instanceof Error) {
        setAnnError(err.message);
      } else {
        setAnnError("发布公告失败，请稍后重试。");
      }
    } finally {
      setAnnSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="cm-panel">
        <div className="cm-toolbar-row">
          <div className="flex flex-wrap items-center gap-3">
            <SpringSegment
              options={segmentOptions}
              value={subTab}
              onChange={setSubTab}
              ariaLabel="资料与公告切换"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab === "materials" ? (
              <button
                type="button"
                className="cm-btn cm-btn-primary cm-btn-sm"
                onClick={handleOpenMaterialModal}
              >
                {isOrganizerUnlocked ? (
                  <FilePlus2 size={14} aria-hidden="true" />
                ) : (
                  <Lock size={14} aria-hidden="true" />
                )}
                <span>发布资料</span>
              </button>
            ) : (
              <button
                type="button"
                className="cm-btn cm-btn-primary cm-btn-sm"
                onClick={handleOpenAnnouncementModal}
              >
                {isOrganizerUnlocked ? (
                  <Plus size={14} aria-hidden="true" />
                ) : (
                  <Lock size={14} aria-hidden="true" />
                )}
                <span>发布公告</span>
              </button>
            )}
          </div>
        </div>

        {subTab === "materials" ? (
          <div className="space-y-4">
            <div className="cm-filter-bar" role="group" aria-label="资料分类筛选">
              {CATEGORY_FILTERS.map((filter) => {
                const active = categoryFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    className={active ? "cm-chip cm-chip-active" : "cm-chip"}
                    aria-pressed={active}
                    onClick={() => setCategoryFilter(filter.id)}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            {filteredMaterials.length === 0 ? (
              <div className="cm-empty-inline">
                {materials.length === 0
                  ? "当前会议暂未发布会议资料，点击右上角「发布资料」即可添加。"
                  : "当前分类下暂无会议资料，可切换其他分类查看。"}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredMaterials.map((item) => {
                  const linkedSessionTitle =
                    item.session_id !== null ? sessionTitleById.get(item.session_id) : undefined;
                  const displayDownloads =
                    item.download_count + (downloadDeltas[item.id] ?? 0);
                  const safeUrl = isSafeMaterialUrl(item.file_url);

                  return (
                    <article
                      key={item.id}
                      className="cm-card cm-card-interactive flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="cm-badge cm-badge-accent">
                            {formatMaterialCategoryLabel(item.category)}
                          </span>
                          <span className="text-xs tabular" style={{ color: "var(--cm-muted)" }}>
                            {formatDateTimeShort(item.published_at)}
                          </span>
                        </div>

                        <h3 className="m-0 flex items-start gap-2 text-sm font-bold leading-snug">
                          <FileText
                            size={16}
                            className="mt-0.5 shrink-0"
                            aria-hidden="true"
                            style={{ color: "var(--cm-accent)" }}
                          />
                          <span>{item.title}</span>
                        </h3>

                        {linkedSessionTitle ? (
                          <div
                            className="flex items-center gap-1.5 text-xs"
                            style={{ color: "var(--cm-ink2)" }}
                          >
                            <BookOpen size={13} className="shrink-0" aria-hidden="true" />
                            <span className="truncate">关联议程：{linkedSessionTitle}</span>
                          </div>
                        ) : null}

                        {item.summary ? (
                          <p
                            className="m-0 text-xs leading-relaxed"
                            style={{ color: "var(--cm-muted)" }}
                          >
                            {item.summary}
                          </p>
                        ) : null}
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs"
                        style={{ borderColor: "var(--cm-border)" }}
                      >
                        <div className="flex items-center gap-3 tabular" style={{ color: "var(--cm-muted)" }}>
                          <span>{item.file_size || "在线文档"}</span>
                          <span>下载 {displayDownloads} 次</span>
                        </div>

                        <button
                          type="button"
                          className="cm-btn cm-btn-sm"
                          disabled={downloadingIds.has(item.id)}
                          onClick={() => handleDownloadMaterial(item)}
                          title={safeUrl ? "记录下载并打开资料" : "资料链接格式不受信任"}
                        >
                          {safeUrl ? (
                            <ExternalLink size={13} aria-hidden="true" />
                          ) : (
                            <Download size={13} aria-hidden="true" />
                          )}
                          <span>{downloadingIds.has(item.id) ? "处理中..." : "下载 / 查看"}</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {announcements.length === 0 ? (
              <div className="cm-empty-inline">
                当前会议暂无大会公告，点击右上角「发布公告」即可发布通知。
              </div>
            ) : (
              <div className="space-y-3">
                {announcements.map((item) => {
                  const isImportant = item.level === "important";
                  return (
                    <article
                      key={item.id}
                      className="cm-card space-y-2"
                      style={
                        isImportant
                          ? { borderColor: "var(--cm-warn)" }
                          : undefined
                      }
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={
                              isImportant ? "cm-badge cm-badge-warn" : "cm-badge cm-badge-accent"
                            }
                          >
                            <Megaphone size={12} aria-hidden="true" />
                            <span>{formatAnnouncementLevelLabel(item.level)}</span>
                          </span>
                          <h3 className="m-0 text-sm font-bold">{item.title}</h3>
                        </div>

                        <span
                          className="flex items-center gap-1 text-xs tabular"
                          style={{ color: "var(--cm-muted)" }}
                        >
                          <CalendarClock size={12} aria-hidden="true" />
                          <span>{formatDateTimeShort(item.published_at)}</span>
                        </span>
                      </div>

                      <p
                        className="m-0 whitespace-pre-line text-xs leading-relaxed"
                        style={{ color: "var(--cm-ink2)" }}
                      >
                        {item.body}
                      </p>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 发布资料 Modal */}
      <ModalFrame
        open={materialModalOpen}
        onClose={() => setMaterialModalOpen(false)}
        width="md"
        title="发布会议资料"
        subtitle={`将为会议 ${conferenceCode} 新增资料条目，参会者可在小程序与工作台即时查看下载。`}
      >
        <form onSubmit={handleSubmitMaterial} className="space-y-3.5">
          <div className="cm-field">
            <label htmlFor="mat-title-input" className="cm-label">
              资料标题 *
            </label>
            <input
              id="mat-title-input"
              type="text"
              className="cm-input"
              maxLength={120}
              required
              placeholder="例如：主旨报告幻灯片 · 高校 AI 校园服务实践"
              value={matTitle}
              onChange={(e) => {
                setMatTitle(e.target.value);
                if (matError) setMatError(null);
              }}
            />
          </div>

          <div className="cm-form-grid">
            <div className="cm-field">
              <label htmlFor="mat-category-select" className="cm-label">
                资料分类 *
              </label>
              <select
                id="mat-category-select"
                className="cm-select"
                value={matCategory}
                onChange={(e) => setMatCategory(e.target.value as MaterialCategory)}
              >
                {MATERIAL_CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="cm-field">
              <label htmlFor="mat-size-input" className="cm-label">
                文件大小（选填）
              </label>
              <input
                id="mat-size-input"
                type="text"
                className="cm-input"
                maxLength={40}
                placeholder="例如：4.2 MB"
                value={matFileSize}
                onChange={(e) => setMatFileSize(e.target.value)}
              />
            </div>
          </div>

          <div className="cm-field">
            <label htmlFor="mat-url-input" className="cm-label">
              资料地址 *
            </label>
            <input
              id="mat-url-input"
              type="text"
              className="cm-input font-mono"
              maxLength={500}
              required
              placeholder="/docs/ptu-2026-handbook.pdf 或 https://example.edu/slides.pdf"
              value={matFileUrl}
              onChange={(e) => {
                setMatFileUrl(e.target.value);
                if (matError) setMatError(null);
              }}
            />
            <span className="text-xs" style={{ color: "var(--cm-muted)" }}>
              仅允许以 /、http:// 或 https:// 开头的安全地址（自动拦截 javascript: 等危险协议）。
            </span>
          </div>

          <div className="cm-field">
            <label htmlFor="mat-session-select" className="cm-label">
              关联议程（选填）
            </label>
            <select
              id="mat-session-select"
              className="cm-select"
              value={matSessionId}
              onChange={(e) => setMatSessionId(e.target.value)}
            >
              <option value="">不关联特定议程（全局会议资料）</option>
              {sessions.map((session) => (
                <option key={session.id} value={String(session.id)}>
                  {session.title}（{session.speaker}）
                </option>
              ))}
            </select>
          </div>

          <div className="cm-field">
            <label htmlFor="mat-summary-input" className="cm-label">
              资料简介（选填）
            </label>
            <textarea
              id="mat-summary-input"
              className="cm-textarea"
              maxLength={500}
              placeholder="简要说明资料内容、适用议程或阅读提示"
              value={matSummary}
              onChange={(e) => setMatSummary(e.target.value)}
            />
          </div>

          {matError ? (
            <div className="cm-banner-msg cm-banner-bad flex items-start gap-2" role="alert">
              <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{matError}</span>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="cm-btn"
              onClick={() => setMaterialModalOpen(false)}
              disabled={matSubmitting}
            >
              取消
            </button>
            <button
              type="submit"
              className="cm-btn cm-btn-primary"
              disabled={matSubmitting}
            >
              {matSubmitting ? "发布中..." : "确认发布"}
            </button>
          </div>
        </form>
      </ModalFrame>

      {/* 发布公告 Modal */}
      <ModalFrame
        open={announcementModalOpen}
        onClose={() => setAnnouncementModalOpen(false)}
        width="md"
        title="发布大会公告"
        subtitle={`向会议 ${conferenceCode} 全体参会代表推送会务通知。`}
      >
        <form onSubmit={handleSubmitAnnouncement} className="space-y-3.5">
          <div className="cm-field">
            <label htmlFor="ann-title-input" className="cm-label">
              公告标题 *
            </label>
            <input
              id="ann-title-input"
              type="text"
              className="cm-input"
              maxLength={120}
              required
              placeholder="例如：主会场签到时间与路线调整通知"
              value={annTitle}
              onChange={(e) => {
                setAnnTitle(e.target.value);
                if (annError) setAnnError(null);
              }}
            />
          </div>

          <div className="cm-field">
            <label htmlFor="ann-level-select" className="cm-label">
              重要级别
            </label>
            <select
              id="ann-level-select"
              className="cm-select"
              value={annLevel}
              onChange={(e) => setAnnLevel(e.target.value as AnnouncementLevel)}
            >
              {ANNOUNCEMENT_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cm-field">
            <label htmlFor="ann-body-input" className="cm-label">
              公告正文 *
            </label>
            <textarea
              id="ann-body-input"
              className="cm-textarea"
              rows={5}
              maxLength={2000}
              required
              placeholder="请输入详细会务通知内容（1~2000 字）"
              value={annBody}
              onChange={(e) => {
                setAnnBody(e.target.value);
                if (annError) setAnnError(null);
              }}
            />
          </div>

          {annError ? (
            <div className="cm-banner-msg cm-banner-bad flex items-start gap-2" role="alert">
              <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{annError}</span>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="cm-btn"
              onClick={() => setAnnouncementModalOpen(false)}
              disabled={annSubmitting}
            >
              取消
            </button>
            <button
              type="submit"
              className="cm-btn cm-btn-primary"
              disabled={annSubmitting}
            >
              {annSubmitting ? "发布中..." : "确认发布"}
            </button>
          </div>
        </form>
      </ModalFrame>
    </div>
  );
}
