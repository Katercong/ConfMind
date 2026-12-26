import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CalendarPlus } from "lucide-react";
import { ApiError } from "../api/client";
import type { ConferenceCreate, ConferenceStatus, ConferenceSummary } from "../types";
import { ModalFrame } from "./ModalFrame";

export interface CreateConferenceModalProps {
  open: boolean;
  onClose: () => void;
  onUnauthorized: () => void;
  onCreate: (payload: ConferenceCreate) => Promise<ConferenceSummary>;
}

const CODE_REGEX = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;

interface FieldErrors {
  code?: string;
  title?: string;
  subtitle?: string;
  venue?: string;
  organizer?: string;
  start_date?: string;
  end_date?: string;
}

export function CreateConferenceModal({
  open,
  onClose,
  onUnauthorized,
  onCreate,
}: CreateConferenceModalProps) {
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [venue, setVenue] = useState("");
  const [organizer, setOrganizer] = useState("PTU 学术会议会务组");
  const [startDate, setStartDate] = useState("2026-11-15");
  const [endDate, setEndDate] = useState("2026-11-16");
  const [status, setStatus] = useState<ConferenceStatus>("upcoming");
  const [isDemo, setIsDemo] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode("");
    setTitle("");
    setSubtitle("");
    setVenue("");
    setOrganizer("PTU 学术会议会务组");
    setStartDate("2026-11-15");
    setEndDate("2026-11-16");
    setStatus("upcoming");
    setIsDemo(true);
    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(false);
  }, [open]);

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};
    const normalizedCode = code.trim().toUpperCase();
    const trimmedTitle = title.trim();
    const trimmedSubtitle = subtitle.trim();
    const trimmedVenue = venue.trim();
    const trimmedOrganizer = organizer.trim();

    if (!CODE_REGEX.test(normalizedCode)) {
      errors.code = "会议编码需为 3~32 位大写字母、数字、连字符或下划线，且以字母或数字开头。";
    }
    if (trimmedTitle.length < 2 || trimmedTitle.length > 120) {
      errors.title = "会议名称长度需在 2 至 120 个字符之间。";
    }
    if (trimmedSubtitle.length > 200) {
      errors.subtitle = "副标题不能超过 200 个字符。";
    }
    if (trimmedVenue.length < 2 || trimmedVenue.length > 120) {
      errors.venue = "会议地点长度需在 2 至 120 个字符之间。";
    }
    if (trimmedOrganizer.length < 2 || trimmedOrganizer.length > 120) {
      errors.organizer = "主办单位长度需在 2 至 120 个字符之间。";
    }
    if (!startDate) {
      errors.start_date = "请选择开始日期。";
    }
    if (!endDate) {
      errors.end_date = "请选择结束日期。";
    } else if (startDate && endDate < startDate) {
      errors.end_date = "结束日期不能早于开始日期。";
    }

    return errors;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors = validate();
    setFieldErrors(errors);
    setSubmitError(null);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const payload: ConferenceCreate = {
      code: code.trim().toUpperCase(),
      title: title.trim(),
      subtitle: subtitle.trim() ? subtitle.trim() : undefined,
      venue: venue.trim(),
      organizer: organizer.trim(),
      start_date: startDate,
      end_date: endDate,
      status,
      is_demo: isDemo,
    };

    setSubmitting(true);
    try {
      await onCreate(payload);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setSubmitError(err.detail || "该会议编码已存在，请更换编码后重试。");
        } else if (err.status === 401) {
          onUnauthorized();
          setSubmitError("主办方口令无效或已过期，请重新解锁后再创建。");
        } else if (err.status === 422) {
          setSubmitError(err.detail || "提交参数校验失败，请检查表单内容。");
        } else {
          setSubmitError(err.detail || err.message || "创建会议失败，请稍后重试。");
        }
      } else if (err instanceof Error) {
        setSubmitError(err.message);
      } else {
        setSubmitError("创建会议失败，请稍后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalFrame
      open={open}
      onClose={onClose}
      width="md"
      title="新建学术会议"
      subtitle="创建后将立即切换至新会议工作台，所有数据与 PTU-2026 相互隔离。"
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="cm-form-grid">
          <div className="cm-field">
            <label className="cm-label" htmlFor="conf-code">
              会议编码 *
            </label>
            <input
              id="conf-code"
              type="text"
              className="cm-input"
              value={code}
              onChange={(event) => {
                setCode(event.target.value.toUpperCase());
                if (fieldErrors.code) {
                  setFieldErrors((prev) => ({ ...prev, code: undefined }));
                }
              }}
              placeholder="PTU-2026-AI"
              maxLength={32}
              disabled={submitting}
            />
            {fieldErrors.code ? <div className="cm-field-error">{fieldErrors.code}</div> : null}
          </div>

          <div className="cm-field">
            <label className="cm-label" htmlFor="conf-status">
              会议状态
            </label>
            <select
              id="conf-status"
              className="cm-select"
              value={status}
              onChange={(event) => setStatus(event.target.value as ConferenceStatus)}
              disabled={submitting}
            >
              <option value="upcoming">筹备中 (upcoming)</option>
              <option value="ongoing">进行中 (ongoing)</option>
              <option value="ended">已结束 (ended)</option>
            </select>
          </div>

          <div className="cm-field" style={{ gridColumn: "1 / -1" }}>
            <label className="cm-label" htmlFor="conf-title">
              会议名称 *
            </label>
            <input
              id="conf-title"
              type="text"
              className="cm-input"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (fieldErrors.title) {
                  setFieldErrors((prev) => ({ ...prev, title: undefined }));
                }
              }}
              placeholder="2026 闽台青年学者人工智能论坛"
              maxLength={120}
              disabled={submitting}
            />
            {fieldErrors.title ? <div className="cm-field-error">{fieldErrors.title}</div> : null}
          </div>

          <div className="cm-field" style={{ gridColumn: "1 / -1" }}>
            <label className="cm-label" htmlFor="conf-subtitle">
              会议副标题（选填）
            </label>
            <input
              id="conf-subtitle"
              type="text"
              className="cm-input"
              value={subtitle}
              onChange={(event) => {
                setSubtitle(event.target.value);
                if (fieldErrors.subtitle) {
                  setFieldErrors((prev) => ({ ...prev, subtitle: undefined }));
                }
              }}
              placeholder="选填：会议副标题或分论坛主题"
              maxLength={200}
              disabled={submitting}
            />
            {fieldErrors.subtitle ? (
              <div className="cm-field-error">{fieldErrors.subtitle}</div>
            ) : null}
          </div>

          <div className="cm-field">
            <label className="cm-label" htmlFor="conf-venue">
              会议地点 *
            </label>
            <input
              id="conf-venue"
              type="text"
              className="cm-input"
              value={venue}
              onChange={(event) => {
                setVenue(event.target.value);
                if (fieldErrors.venue) {
                  setFieldErrors((prev) => ({ ...prev, venue: undefined }));
                }
              }}
              placeholder="PTU 紫霄校区 李文正学术交流中心"
              maxLength={120}
              disabled={submitting}
            />
            {fieldErrors.venue ? <div className="cm-field-error">{fieldErrors.venue}</div> : null}
          </div>

          <div className="cm-field">
            <label className="cm-label" htmlFor="conf-organizer">
              主办单位 *
            </label>
            <input
              id="conf-organizer"
              type="text"
              className="cm-input"
              value={organizer}
              onChange={(event) => {
                setOrganizer(event.target.value);
                if (fieldErrors.organizer) {
                  setFieldErrors((prev) => ({ ...prev, organizer: undefined }));
                }
              }}
              placeholder="PTU 学术会议会务组"
              maxLength={120}
              disabled={submitting}
            />
            {fieldErrors.organizer ? (
              <div className="cm-field-error">{fieldErrors.organizer}</div>
            ) : null}
          </div>

          <div className="cm-field">
            <label className="cm-label" htmlFor="conf-start">
              开始日期 *
            </label>
            <input
              id="conf-start"
              type="date"
              className="cm-input"
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                if (fieldErrors.start_date || fieldErrors.end_date) {
                  setFieldErrors((prev) => ({
                    ...prev,
                    start_date: undefined,
                    end_date: undefined,
                  }));
                }
              }}
              disabled={submitting}
            />
            {fieldErrors.start_date ? (
              <div className="cm-field-error">{fieldErrors.start_date}</div>
            ) : null}
          </div>

          <div className="cm-field">
            <label className="cm-label" htmlFor="conf-end">
              结束日期 *
            </label>
            <input
              id="conf-end"
              type="date"
              className="cm-input"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => {
                setEndDate(event.target.value);
                if (fieldErrors.end_date) {
                  setFieldErrors((prev) => ({ ...prev, end_date: undefined }));
                }
              }}
              disabled={submitting}
            />
            {fieldErrors.end_date ? (
              <div className="cm-field-error">{fieldErrors.end_date}</div>
            ) : null}
          </div>
        </div>

        <div className="cm-field" style={{ marginTop: "10px" }}>
          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              cursor: submitting ? "not-allowed" : "pointer",
              fontSize: "13px",
            }}
          >
            <input
              type="checkbox"
              checked={isDemo}
              onChange={(event) => setIsDemo(event.target.checked)}
              disabled={submitting}
            />
            <span>标记为虚构模拟演示会议</span>
          </label>
        </div>

        {submitError ? (
          <div
            className="cm-field-error"
            role="alert"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              marginTop: "10px",
            }}
          >
            <AlertCircle size={14} aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        ) : null}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: "8px",
            marginTop: "16px",
          }}
        >
          <button
            type="button"
            className="cm-btn cm-btn-sm cm-btn-ghost"
            onClick={onClose}
            disabled={submitting}
          >
            取消
          </button>
          <button
            type="submit"
            className="cm-btn cm-btn-sm cm-btn-primary"
            disabled={submitting}
          >
            <CalendarPlus size={14} aria-hidden="true" />
            <span>{submitting ? "创建中..." : "创建并切换工作台"}</span>
          </button>
        </div>
      </form>
    </ModalFrame>
  );
}
