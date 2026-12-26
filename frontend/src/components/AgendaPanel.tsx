import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Plus, Pencil, Trash2, Search, Lock, Clock, MapPin, User } from "lucide-react";
import type { SessionItem, SessionCreate } from "../types";
import {
  listSessions,
  createSession,
  updateSession,
  deleteSession,
  ApiError,
} from "../api/client";
import { ModalFrame } from "./ModalFrame";
import type { PushToastInput } from "./ToastStack";
import { isValidSortOrder, validateSessionTimes } from "../utils/format";

export interface AgendaPanelProps {
  conferenceCode: string;
  sessions: SessionItem[];
  isOrganizerUnlocked: boolean;
  onUnauthorized: (afterUnlock?: () => void) => void;
  onRequestUnlock: (afterUnlock?: () => void) => void;
  onChanged: () => Promise<boolean>;
  onToast: (toast: PushToastInput) => void;
}

interface AgendaFormState {
  title: string;
  speaker: string;
  affiliation: string;
  track: string;
  room: string;
  start_time: string;
  end_time: string;
  abstract: string;
  sort_order: string;
}

interface AgendaFormErrors {
  title?: string;
  speaker?: string;
  room?: string;
  start_time?: string;
  end_time?: string;
  sort_order?: string;
}

function createEmptyFormState(nextSortOrder: number): AgendaFormState {
  return {
    title: "",
    speaker: "",
    affiliation: "",
    track: "主会场",
    room: "",
    start_time: "",
    end_time: "",
    abstract: "",
    sort_order: String(nextSortOrder),
  };
}

function toFormState(item: SessionItem): AgendaFormState {
  return {
    title: item.title,
    speaker: item.speaker,
    affiliation: item.affiliation,
    track: item.track || "主会场",
    room: item.room,
    start_time: item.start_time,
    end_time: item.end_time,
    abstract: item.abstract,
    sort_order: String(item.sort_order),
  };
}

export function AgendaPanel({
  conferenceCode,
  sessions,
  isOrganizerUnlocked,
  onRequestUnlock,
  onUnauthorized,
  onChanged,
  onToast,
}: AgendaPanelProps) {
  const [trackFilter, setTrackFilter] = useState("");
  const [keyword, setKeyword] = useState("");
  const [debouncedKeyword, setDebouncedKeyword] = useState("");

  const [filteredSessions, setFilteredSessions] = useState<SessionItem[]>(sessions);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  // Add / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<SessionItem | null>(null);
  const [formState, setFormState] = useState<AgendaFormState>(() => createEmptyFormState(1));
  const [formErrors, setFormErrors] = useState<AgendaFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Delete confirmation modal state
  const [deletingSession, setDeletingSession] = useState<SessionItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Unique tracks derived from full sessions list
  const trackOptions = useMemo(() => {
    const seen = new Set<string>();
    for (const item of sessions) {
      const t = item.track.trim();
      if (t) {
        seen.add(t);
      }
    }
    return Array.from(seen);
  }, [sessions]);

  // Reset filters when switching conferences
  useEffect(() => {
    setTrackFilter("");
    setKeyword("");
    setDebouncedKeyword("");
    setListError(null);
  }, [conferenceCode]);

  // Debounce keyword input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedKeyword(keyword.trim());
    }, 240);
    return () => {
      window.clearTimeout(timer);
    };
  }, [keyword]);

  // Sync with sessions prop or query backend when filters are active
  useEffect(() => {
    const activeTrack = trackFilter.trim();
    const activeQuery = debouncedKeyword.trim();

    if (!activeTrack && !activeQuery) {
      setFilteredSessions(sessions);
      setLoading(false);
      setListError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setListError(null);

    void listSessions(conferenceCode, {
      track: activeTrack || undefined,
      q: activeQuery || undefined,
    })
      .then((result) => {
        if (!cancelled) {
          setFilteredSessions(result);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          const message =
            err instanceof ApiError
              ? err.detail
              : "筛选议程失败，请稍后重试";
          setListError(message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [conferenceCode, sessions, trackFilter, debouncedKeyword]);

  const openCreate = useCallback(() => {
    const maxSort = sessions.reduce(
      (max, item) => (item.sort_order > max ? item.sort_order : max),
      0
    );
    setEditingSession(null);
    setFormState(createEmptyFormState(Math.min(maxSort + 1, 9999)));
    setFormErrors({});
    setSubmitError(null);
    setEditorOpen(true);
  }, [sessions]);

  const openEdit = useCallback((item: SessionItem) => {
    setEditingSession(item);
    setFormState(toFormState(item));
    setFormErrors({});
    setSubmitError(null);
    setEditorOpen(true);
  }, []);

  const openDelete = useCallback((item: SessionItem) => {
    setDeletingSession(item);
    setDeleteError(null);
  }, []);

  const handleRequestCreate = () => {
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => openCreate());
      return;
    }
    openCreate();
  };

  const handleRequestEdit = (item: SessionItem) => {
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => openEdit(item));
      return;
    }
    openEdit(item);
  };

  const handleRequestDelete = (item: SessionItem) => {
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => openDelete(item));
      return;
    }
    openDelete(item);
  };

  const validateForm = (): SessionCreate | null => {
    const errors: AgendaFormErrors = {};
    const title = formState.title.trim();
    const speaker = formState.speaker.trim();
    const affiliation = formState.affiliation.trim();
    const track = formState.track.trim() || "主会场";
    const room = formState.room.trim();
    const startTime = formState.start_time.trim();
    const endTime = formState.end_time.trim();
    const abstractText = formState.abstract.trim();
    const sortOrderRaw = formState.sort_order.trim();

    if (!title) {
      errors.title = "请填写议程题目";
    }
    if (!speaker) {
      errors.speaker = "请填写主讲人";
    }
    if (!room) {
      errors.room = "请填写会场地点";
    }
    if (!startTime) {
      errors.start_time = "请填写开始时间";
    }
    if (!endTime) {
      errors.end_time = "请填写结束时间";
    } else if (startTime) {
      const timeError = validateSessionTimes(startTime, endTime);
      if (timeError) {
        errors.end_time = timeError;
      }
    }

    let sortOrder = 0;
    if (sortOrderRaw) {
      const parsed = Number(sortOrderRaw);
      if (!isValidSortOrder(parsed)) {
        errors.sort_order = "排序须为 0 至 9999 的整数";
      } else {
        sortOrder = parsed;
      }
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      return null;
    }

    return {
      title,
      speaker,
      affiliation,
      track,
      room,
      start_time: startTime,
      end_time: endTime,
      abstract: abstractText,
      sort_order: sortOrder,
    };
  };

  const handleSubmitEditor = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);

    const payload = validateForm();
    if (!payload) {
      return;
    }

    setSubmitting(true);
    try {
      if (editingSession) {
        await updateSession(conferenceCode, editingSession.id, payload);
        onToast({
          tone: "ok",
          title: "议程已更新",
          detail: payload.title,
        });
      } else {
        await createSession(conferenceCode, payload);
        onToast({
          tone: "ok",
          title: "已新增议程",
          detail: payload.title,
        });
      }
      setEditorOpen(false);
      await onChanged();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.isUnauthorized) {
        setSubmitError("主办方口令已失效，请重新解锁后再试。");
        onToast({
          tone: "warn",
          title: "需要主办方解锁",
          detail: "请先验证主办方管理口令",
        });
        onUnauthorized();
      } else {
        const message =
          err instanceof ApiError ? err.detail : "保存议程失败，请稍后重试";
        setSubmitError(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingSession) {
      return;
    }
    setDeleteError(null);
    setDeleting(true);

    try {
      await deleteSession(conferenceCode, deletingSession.id);
      const removedTitle = deletingSession.title;
      setDeletingSession(null);
      onToast({
        tone: "ok",
        title: "议程已删除",
        detail: `${removedTitle}（关联资料已保留）`,
      });
      await onChanged();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.isUnauthorized) {
        setDeleteError("主办方口令已失效，请重新解锁后再试。");
        onToast({
          tone: "warn",
          title: "需要主办方解锁",
          detail: "请先验证主办方管理口令",
        });
        onUnauthorized();
      } else {
        const message =
          err instanceof ApiError ? err.detail : "删除议程失败，请稍后重试";
        setDeleteError(message);
      }
    } finally {
      setDeleting(false);
    }
  };

  const hasActiveFilter = Boolean(trackFilter.trim() || debouncedKeyword.trim());

  return (
    <section className="cm-card p-5" aria-label="议程管理">
      <div className="cm-toolbar-row">
        <div>
          <h2 className="m-0 text-lg font-bold theme-ink-primary">会议议程管理</h2>
          <p className="mt-1 mb-0 text-xs theme-ink-muted">
            按专题与关键词检索议程，支持主会场与分论坛排期维护（当前共 {sessions.length} 场）
          </p>
        </div>

        <div className="cm-filter-bar">
          <select
            className="cm-select"
            aria-label="按专题筛选议程"
            value={trackFilter}
            onChange={(event) => setTrackFilter(event.target.value)}
            style={{ width: "auto", minWidth: "136px" }}
          >
            <option value="">全部专题</option>
            {trackOptions.map((track) => (
              <option key={track} value={track}>
                {track}
              </option>
            ))}
          </select>

          <div className="relative" style={{ minWidth: "210px" }}>
            <Search
              size={14}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 theme-ink-muted"
            />
            <input
              type="search"
              className="cm-input"
              aria-label="搜索议程题目、主讲人或会场"
              placeholder="搜索题目 / 主讲人 / 会场"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              style={{ paddingLeft: "32px" }}
            />
          </div>

          <button
            type="button"
            className="cm-btn cm-btn-primary"
            onClick={handleRequestCreate}
          >
            {isOrganizerUnlocked ? (
              <Plus size={15} aria-hidden="true" />
            ) : (
              <Lock size={14} aria-hidden="true" />
            )}
            <span>新增议程</span>
          </button>
        </div>
      </div>

      {listError ? (
        <div className="mt-3 cm-empty-inline" role="alert">
          {listError}
        </div>
      ) : null}

      {loading ? (
        <div className="mt-4 cm-empty-inline" aria-busy="true">
          正在筛选议程...
        </div>
      ) : filteredSessions.length === 0 ? (
        <div className="mt-4 cm-empty-inline space-y-2">
          <div className="text-sm font-semibold theme-ink-primary">
            {hasActiveFilter ? "未找到匹配的议程" : "暂无会议议程"}
          </div>
          <div className="text-xs theme-ink-muted">
            {hasActiveFilter
              ? "请尝试更换专题筛选或清空关键词后重试。"
              : "点击右上角「新增议程」录入首场报告或主题演讲。"}
          </div>
          {hasActiveFilter ? (
            <div className="pt-1">
              <button
                type="button"
                className="cm-btn cm-btn-sm"
                onClick={() => {
                  setTrackFilter("");
                  setKeyword("");
                }}
              >
                重置筛选条件
              </button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="cm-table-wrap">
          <table className="cm-table">
            <thead>
              <tr>
                <th style={{ width: "52px" }}>排序</th>
                <th style={{ minWidth: "132px" }}>时间</th>
                <th style={{ minWidth: "84px" }}>专题</th>
                <th style={{ minWidth: "196px" }}>题目与摘要</th>
                <th style={{ minWidth: "132px" }}>主讲人与单位</th>
                <th style={{ minWidth: "100px" }}>会场</th>
                <th style={{ width: "128px" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {filteredSessions.map((item) => (
                <tr key={item.id}>
                  <td className="tabular font-semibold theme-ink-secondary">
                    #{item.sort_order}
                  </td>
                  <td className="tabular">
                    <div className="flex items-start gap-1.5 theme-ink-primary">
                      <Clock
                        size={13}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 theme-ink-muted"
                      />
                      <div>
                        <div className="font-medium">{item.start_time}</div>
                        <div className="text-xs theme-ink-muted">至 {item.end_time}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="cm-badge cm-badge-accent">
                      {item.track || "主会场"}
                    </span>
                  </td>
                  <td>
                    <div className="font-semibold theme-ink-primary">{item.title}</div>
                    {item.abstract ? (
                      <div className="mt-1 text-xs leading-5 theme-ink-secondary">
                        {item.abstract}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div className="flex items-start gap-1.5">
                      <User
                        size={13}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 theme-ink-muted"
                      />
                      <div>
                        <div className="font-medium theme-ink-primary">{item.speaker}</div>
                        {item.affiliation ? (
                          <div className="text-xs theme-ink-muted">{item.affiliation}</div>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="flex items-start gap-1.5 theme-ink-secondary">
                      <MapPin
                        size={13}
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 theme-ink-muted"
                      />
                      <span>{item.room}</span>
                    </div>
                  </td>
                  <td>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        className="cm-btn cm-btn-sm"
                        onClick={() => handleRequestEdit(item)}
                      >
                        {isOrganizerUnlocked ? (
                          <Pencil size={13} aria-hidden="true" />
                        ) : (
                          <Lock size={12} aria-hidden="true" />
                        )}
                        <span>编辑</span>
                      </button>
                      <button
                        type="button"
                        className="cm-btn cm-btn-sm cm-btn-bad"
                        onClick={() => handleRequestDelete(item)}
                      >
                        {isOrganizerUnlocked ? (
                          <Trash2 size={13} aria-hidden="true" />
                        ) : (
                          <Lock size={12} aria-hidden="true" />
                        )}
                        <span>删除</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add / Edit Session Modal */}
      <ModalFrame
        open={editorOpen}
        title={editingSession ? "编辑议程" : "新增议程"}
        subtitle={
          editingSession
            ? `正在修改议程 #${editingSession.id}（${conferenceCode}）`
            : `为会议 ${conferenceCode} 添加新的议程安排`
        }
        onClose={() => {
          if (!submitting) {
            setEditorOpen(false);
          }
        }}
        width="md"
      >
        <form onSubmit={(event) => void handleSubmitEditor(event)} className="space-y-3">
          <div className="cm-field">
            <label htmlFor="cm-agenda-title" className="cm-label">
              议程题目 *
            </label>
            <input
              id="cm-agenda-title"
              type="text"
              className="cm-input"
              placeholder="例如：高校智慧校园与 AI 会务实践"
              value={formState.title}
              onChange={(event) =>
                setFormState((prev) => ({ ...prev, title: event.target.value }))
              }
            />
            {formErrors.title ? (
              <div className="cm-field-error">{formErrors.title}</div>
            ) : null}
          </div>

          <div className="cm-form-grid">
            <div className="cm-field">
              <label htmlFor="cm-agenda-speaker" className="cm-label">
                主讲人 *
              </label>
              <input
                id="cm-agenda-speaker"
                type="text"
                className="cm-input"
                placeholder="例如：林致远 教授"
                value={formState.speaker}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, speaker: event.target.value }))
                }
              />
              {formErrors.speaker ? (
                <div className="cm-field-error">{formErrors.speaker}</div>
              ) : null}
            </div>

            <div className="cm-field">
              <label htmlFor="cm-agenda-affiliation" className="cm-label">
                主讲人单位
              </label>
              <input
                id="cm-agenda-affiliation"
                type="text"
                className="cm-input"
                placeholder="例如：PTU 信息工程学院"
                value={formState.affiliation}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, affiliation: event.target.value }))
                }
              />
            </div>

            <div className="cm-field">
              <label htmlFor="cm-agenda-track" className="cm-label">
                所属专题
              </label>
              <input
                id="cm-agenda-track"
                type="text"
                className="cm-input"
                placeholder="主会场"
                value={formState.track}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, track: event.target.value }))
                }
              />
            </div>

            <div className="cm-field">
              <label htmlFor="cm-agenda-room" className="cm-label">
                会场地点 *
              </label>
              <input
                id="cm-agenda-room"
                type="text"
                className="cm-input"
                placeholder="例如：图书馆学术报告厅"
                value={formState.room}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, room: event.target.value }))
                }
              />
              {formErrors.room ? (
                <div className="cm-field-error">{formErrors.room}</div>
              ) : null}
            </div>

            <div className="cm-field">
              <label htmlFor="cm-agenda-start" className="cm-label">
                开始时间 *
              </label>
              <input
                id="cm-agenda-start"
                type="text"
                className="cm-input tabular"
                placeholder="2026-05-16 09:00"
                value={formState.start_time}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, start_time: event.target.value }))
                }
              />
              {formErrors.start_time ? (
                <div className="cm-field-error">{formErrors.start_time}</div>
              ) : null}
            </div>

            <div className="cm-field">
              <label htmlFor="cm-agenda-end" className="cm-label">
                结束时间 *
              </label>
              <input
                id="cm-agenda-end"
                type="text"
                className="cm-input tabular"
                placeholder="2026-05-16 10:00"
                value={formState.end_time}
                onChange={(event) =>
                  setFormState((prev) => ({ ...prev, end_time: event.target.value }))
                }
              />
              {formErrors.end_time ? (
                <div className="cm-field-error">{formErrors.end_time}</div>
              ) : null}
            </div>
          </div>

          <div className="cm-field" style={{ maxWidth: "180px" }}>
            <label htmlFor="cm-agenda-sort" className="cm-label">
              排序序号
            </label>
            <input
              id="cm-agenda-sort"
              type="number"
              min={0}
              max={9999}
              step={1}
              className="cm-input tabular"
              value={formState.sort_order}
              onChange={(event) =>
                setFormState((prev) => ({ ...prev, sort_order: event.target.value }))
              }
            />
            {formErrors.sort_order ? (
              <div className="cm-field-error">{formErrors.sort_order}</div>
            ) : null}
          </div>

          <div className="cm-field">
            <label htmlFor="cm-agenda-abstract" className="cm-label">
              报告摘要
            </label>
            <textarea
              id="cm-agenda-abstract"
              className="cm-textarea"
              placeholder="简要说明报告核心内容或议程亮点（选填）"
              value={formState.abstract}
              onChange={(event) =>
                setFormState((prev) => ({ ...prev, abstract: event.target.value }))
              }
            />
          </div>

          {submitError ? (
            <div className="cm-field-error" role="alert">
              {submitError}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              className="cm-btn cm-btn-ghost"
              disabled={submitting}
              onClick={() => setEditorOpen(false)}
            >
              取消
            </button>
            <button
              type="submit"
              className="cm-btn cm-btn-primary"
              disabled={submitting}
            >
              {submitting
                ? "保存中..."
                : editingSession
                  ? "保存修改"
                  : "确认新增"}
            </button>
          </div>
        </form>
      </ModalFrame>

      {/* Delete Confirmation Modal */}
      <ModalFrame
        open={Boolean(deletingSession)}
        title="确认删除议程"
        subtitle={deletingSession ? `议程：${deletingSession.title}` : undefined}
        onClose={() => {
          if (!deleting) {
            setDeletingSession(null);
          }
        }}
        width="sm"
      >
        <div className="space-y-3">
          <p className="m-0 text-sm leading-6 theme-ink-secondary">
            确定要删除「{deletingSession?.title}」吗？
          </p>
          <p className="m-0 rounded-xl p-3 text-xs leading-5 theme-subtile theme-ink-secondary">
            删除议程后，关联的会议资料不会被删除，其关联议程将自动置空保留。
          </p>

          {deleteError ? (
            <div className="cm-field-error" role="alert">
              {deleteError}
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              className="cm-btn cm-btn-ghost"
              disabled={deleting}
              onClick={() => setDeletingSession(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="cm-btn cm-btn-bad"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {deleting ? "删除中..." : "确认删除"}
            </button>
          </div>
        </div>
      </ModalFrame>
    </section>
  );
}
