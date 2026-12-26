import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  Download,
  Lock,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  ShieldCheck,
  UserX,
} from "lucide-react";
import {
  ApiError,
  buildQrCodeUrl,
  createRegistration,
  exportRegistrationsCsv,
  listRegistrations,
  updateRegistrationStatus,
} from "../api/client";
import type {
  RegistrationCreate,
  RegistrationItem,
  RegistrationStatus,
} from "../types";
import {
  downloadBlob,
  formatDateTimeShort,
  formatRegistrationStatusLabel,
} from "../utils/format";
import { ModalFrame } from "./ModalFrame";
import type { PushToastInput } from "./ToastStack";

export interface RegistrationsPanelProps {
  conferenceCode: string;
  refreshSeq: number;
  overviewCount: number;
  checkedInCount: number;
  isOrganizerUnlocked: boolean;
  onUnauthorized: (afterUnlock?: () => void) => void;
  onRequestUnlock: (afterUnlock?: () => void) => void;
  onChanged: () => Promise<boolean>;
  onToast: (toast: PushToastInput) => void;
  onQuickCheckin?: (checkinCode: string) => void;
}

type StatusFilter = "" | RegistrationStatus;

interface StatusChip {
  value: StatusFilter;
  label: string;
}

const STATUS_CHIPS: StatusChip[] = [
  { value: "", label: "全部" },
  { value: "registered", label: "已报名" },
  { value: "checked_in", label: "已签到" },
  { value: "cancelled", label: "已取消" },
];

interface CreateFieldErrors {
  name?: string;
  organization?: string;
  role?: string;
  contact?: string;
}

interface StatusModalState {
  row: RegistrationItem;
  targetStatus: "registered" | "cancelled";
}

function getStatusBadgeClass(status: RegistrationStatus): string {
  switch (status) {
    case "checked_in":
      return "cm-badge cm-status-ok";
    case "registered":
      return "cm-badge cm-status-warn";
    case "cancelled":
      return "cm-badge cm-status-bad";
  }
}

export function RegistrationsPanel({
  conferenceCode,
  refreshSeq,
  overviewCount,
  checkedInCount,
  isOrganizerUnlocked,
  onRequestUnlock,
  onUnauthorized,
  onChanged,
  onToast,
  onQuickCheckin,
}: RegistrationsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");
  const [keyword, setKeyword] = useState("");
  const [debouncedKeyword, setDebouncedKeyword] = useState("");

  const [rows, setRows] = useState<RegistrationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  // Create registration modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createOrg, setCreateOrg] = useState("");
  const [createRole, setCreateRole] = useState("参会代表");
  const [createContact, setCreateContact] = useState("");
  const [createErrors, setCreateErrors] = useState<CreateFieldErrors>({});
  const [createSubmitError, setCreateSubmitError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  // Status update modal
  const [statusModal, setStatusModal] = useState<StatusModalState | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusOperator, setStatusOperator] = useState("会务管理员");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  // QR ticket modal
  const [ticketRow, setTicketRow] = useState<RegistrationItem | null>(null);

  const requestSeqRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedKeyword(keyword.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [keyword]);

  const fetchList = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    if (!isOrganizerUnlocked) {
      setRows([]);
      setTicketRow(null);
      setStatusModal(null);
      setListError(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setListError(null);

    try {
      const items = await listRegistrations(conferenceCode, {
        status: statusFilter,
        q: debouncedKeyword || undefined,
      });
      if (seq !== requestSeqRef.current) return;
      setRows(items);
      setTicketRow((ticket) => ticket
        ? items.find((item) => item.id === ticket.id && item.status !== "cancelled") ?? null
        : null);
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      if (err instanceof ApiError && err.isUnauthorized) {
        onUnauthorized();
        return;
      }
      const message =
        err instanceof ApiError
          ? err.detail
          : err instanceof Error
            ? err.message
            : "加载报名名单失败，请稍后重试。";
      setListError(message);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [conferenceCode, debouncedKeyword, isOrganizerUnlocked, onUnauthorized, statusFilter]);

  useEffect(() => {
    void fetchList();
  }, [fetchList, reloadTick, refreshSeq]);

  const triggerReload = useCallback(() => {
    setReloadTick((prev) => prev + 1);
  }, []);

  const performExportCsv = useCallback(async () => {
    setExporting(true);
    try {
      const { blob, filename } = await exportRegistrationsCsv(conferenceCode, {
        status: statusFilter,
        q: debouncedKeyword || undefined,
      });
      downloadBlob(blob, filename);
      onToast({
        tone: "ok",
        title: "已导出报名名单 CSV",
        detail: `文件：${filename}`,
      });
    } catch (err) {
      if (err instanceof ApiError && err.isUnauthorized) {
        onToast({
          tone: "warn",
          title: "主办方口令已失效",
          detail: "请重新验证口令后再导出 CSV。",
        });
        onUnauthorized();
      } else {
        const message =
          err instanceof ApiError
            ? err.detail
            : err instanceof Error
              ? err.message
              : "导出 CSV 失败，请稍后重试。";
        onToast({
          tone: "bad",
          title: "导出 CSV 失败",
          detail: message,
        });
      }
    } finally {
      setExporting(false);
    }
  }, [conferenceCode, debouncedKeyword, onUnauthorized, onToast, statusFilter]);

  const handleExportClick = () => {
    if (!isOrganizerUnlocked) {
      onRequestUnlock(() => {
        void performExportCsv();
      });
      return;
    }
    void performExportCsv();
  };

  // Create modal helpers
  const openCreateModal = () => {
    setCreateName("");
    setCreateOrg("");
    setCreateRole("参会代表");
    setCreateContact("");
    setCreateErrors({});
    setCreateSubmitError(null);
    setCreateSubmitting(false);
    setCreateOpen(true);
  };

  const validateCreate = (): CreateFieldErrors => {
    const errors: CreateFieldErrors = {};
    const name = createName.trim();
    const org = createOrg.trim();
    const role = createRole.trim();
    const contact = createContact.trim();

    if (name.length < 1 || name.length > 60) {
      errors.name = "姓名长度需在 1 至 60 个字符之间。";
    }
    if (org.length > 120) {
      errors.organization = "单位名称不能超过 120 个字符。";
    }
    if (role.length > 40) {
      errors.role = "参会身份不能超过 40 个字符。";
    }
    if (contact.length < 3 || contact.length > 120) {
      errors.contact = "联系方式长度需在 3 至 120 个字符之间。";
    }
    return errors;
  };

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors = validateCreate();
    setCreateErrors(errors);
    setCreateSubmitError(null);
    if (Object.keys(errors).length > 0) {
      return;
    }

    const payload: RegistrationCreate = {
      name: createName.trim(),
      organization: createOrg.trim() ? createOrg.trim() : undefined,
      role: createRole.trim() ? createRole.trim() : "参会代表",
      contact: createContact.trim(),
    };

    setCreateSubmitting(true);
    try {
      const created = await createRegistration(conferenceCode, payload);
      setCreateOpen(false);
      onToast({
        tone: "ok",
        title: `报名成功：${created.name}`,
        detail: `已生成电子签到码 ${created.checkin_code}`,
      });
      await onChanged();
      if (isOrganizerUnlocked) {
        triggerReload();
      }
    } catch (err) {
      if (err instanceof ApiError && err.isConflict) {
        setCreateSubmitError(err.detail);
      } else if (err instanceof ApiError) {
        setCreateSubmitError(err.detail);
      } else if (err instanceof Error) {
        setCreateSubmitError(err.message);
      } else {
        setCreateSubmitError("提交报名失败，请稍后重试。");
      }
    } finally {
      setCreateSubmitting(false);
    }
  };

  // Status modal helpers
  const openStatusModal = (
    row: RegistrationItem,
    targetStatus: "registered" | "cancelled"
  ) => {
    setStatusModal({ row, targetStatus });
    setStatusReason("");
    setStatusOperator("会务管理员");
    setStatusError(null);
    setStatusSubmitting(false);
  };

  const handleStatusSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!statusModal) return;

    const trimmedReason = statusReason.trim();
    const trimmedOperator = statusOperator.trim();

    if (trimmedReason.length > 200) {
      setStatusError("变更原因不能超过 200 个字符。");
      return;
    }
    if (trimmedOperator.length < 1 || trimmedOperator.length > 60) {
      setStatusError("操作人长度需在 1 至 60 个字符之间。");
      return;
    }

    setStatusSubmitting(true);
    setStatusError(null);
    try {
      const result = await updateRegistrationStatus(conferenceCode, statusModal.row.id, {
        status: statusModal.targetStatus,
        reason: trimmedReason || undefined,
        operator: trimmedOperator,
      });
      const actionLabel =
        statusModal.targetStatus === "cancelled" ? "已取消报名" : "已恢复报名";
      setStatusModal(null);
      onToast({
        tone: "ok",
        title: `${actionLabel}：${result.registration.name}`,
        detail: `签到码 ${result.registration.checkin_code} 状态已写入审计日志`,
      });
      await onChanged();
      triggerReload();
    } catch (err) {
      if (err instanceof ApiError && err.isConflict) {
        setStatusError(err.detail);
        triggerReload();
      } else if (err instanceof ApiError && err.isUnauthorized) {
        onUnauthorized();
      } else if (err instanceof ApiError) {
        setStatusError(err.detail);
      } else if (err instanceof Error) {
        setStatusError(err.message);
      } else {
        setStatusError("更新报名状态失败，请稍后重试。");
      }
    } finally {
      setStatusSubmitting(false);
    }
  };

  const isCancelAction = statusModal?.targetStatus === "cancelled";

  return (
    <section aria-label="报名管理与名单核查">
      {/* Top Action Bar */}
      <div className="cm-toolbar-row" style={{ marginBottom: "16px" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "6px",
          }}
          role="group"
          aria-label="报名状态筛选"
        >
          {STATUS_CHIPS.map((chip) => {
            const active = statusFilter === chip.value;
            return (
              <button
                key={chip.label}
                type="button"
                className={active ? "cm-btn cm-btn-sm cm-btn-primary" : "cm-btn cm-btn-sm"}
                aria-pressed={active}
                onClick={() => setStatusFilter(chip.value)}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
            marginLeft: "auto",
          }}
        >
          <div style={{ position: "relative", minWidth: "220px", flex: "1 1 220px" }}>
            <Search
              size={15}
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "11px",
                top: "50%",
                transform: "translateY(-50%)",
                opacity: 0.6,
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              className="cm-input"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索姓名、单位、联系方式或签到码"
              aria-label="搜索报名记录"
              style={{ paddingLeft: "34px" }}
              disabled={!isOrganizerUnlocked}
            />
          </div>

          <button
            type="button"
            className="cm-btn cm-btn-sm cm-btn-primary"
            onClick={openCreateModal}
          >
            <Plus size={15} aria-hidden="true" />
            <span>新增报名</span>
          </button>

          <button
            type="button"
            className="cm-btn cm-btn-sm"
            onClick={handleExportClick}
            disabled={exporting}
          >
            <Download size={15} aria-hidden="true" />
            <span>{exporting ? "导出中…" : "导出 CSV"}</span>
          </button>
        </div>
      </div>

      {/* Locked Privacy Shield vs Unlocked Data Table */}
      {!isOrganizerUnlocked ? (
        <div
          className="cm-card cm-state-card"
          style={{
            padding: "28px 24px",
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: "14px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span
              className="cm-badge cm-badge-accent"
              style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
            >
              <Lock size={13} aria-hidden="true" />
              <span>隐私保护模式已开启</span>
            </span>
            <span className="tabular" style={{ fontSize: "13px", opacity: 0.85 }}>
              当前概览：已报名 {overviewCount} 人 · 已签到 {checkedInCount} 人
            </span>
          </div>

          <div style={{ maxWidth: "620px" }}>
            <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
              参会者个人联系方式与明细名单已隐藏
            </h3>
            <p style={{ margin: "6px 0 0", fontSize: "13px", opacity: 0.82, lineHeight: 1.6 }}>
              为保护参会代表隐私，未解锁主办方口令时仅展示聚合统计人数，不渲染任何个人联系方式或明细列表。您仍可通过右上角「新增报名」提交公开报名，或解锁后进行名单核查、状态变更与 CSV 导出。
            </p>
          </div>

          <button
            type="button"
            className="cm-btn cm-btn-primary"
            onClick={() => onRequestUnlock()}
          >
            <ShieldCheck size={16} aria-hidden="true" />
            <span>解锁主办方口令以查看明细与导出 CSV</span>
          </button>
        </div>
      ) : loading ? (
        <div className="cm-card" style={{ padding: "20px" }} aria-busy="true">
          <div className="cm-skeleton" style={{ height: "20px", width: "36%", marginBottom: "12px" }} />
          <div className="cm-skeleton" style={{ height: "42px", width: "100%", marginBottom: "8px" }} />
          <div className="cm-skeleton" style={{ height: "42px", width: "100%", marginBottom: "8px" }} />
          <div className="cm-skeleton" style={{ height: "42px", width: "100%" }} />
        </div>
      ) : listError ? (
        <div className="cm-card cm-state-card" style={{ padding: "24px" }} role="alert">
          <div style={{ fontWeight: 700, marginBottom: "6px" }}>加载报名名单失败</div>
          <div style={{ fontSize: "13px", opacity: 0.82, marginBottom: "14px" }}>{listError}</div>
          <button type="button" className="cm-btn cm-btn-sm" onClick={triggerReload}>
            <RotateCcw size={14} aria-hidden="true" />
            <span>重新加载</span>
          </button>
        </div>
      ) : rows.length === 0 ? (
        <div className="cm-card cm-state-card" style={{ padding: "28px 24px" }}>
          <div style={{ fontWeight: 700, marginBottom: "6px" }}>暂无符合条件的报名记录</div>
          <div style={{ fontSize: "13px", opacity: 0.8 }}>
            可尝试切换状态筛选条件、清空搜索关键词，或点击「新增报名」录入模拟参会代表。
          </div>
        </div>
      ) : (
        <div className="cm-card" style={{ padding: 0, overflow: "hidden" }}>
          <div className="cm-table-wrap">
            <table className="cm-table">
              <thead>
                <tr>
                  <th>签到码</th>
                  <th>姓名与身份</th>
                  <th>单位</th>
                  <th>联系方式</th>
                  <th>状态</th>
                  <th>报名与签到时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <code
                        className="tabular"
                        style={{
                          fontWeight: 700,
                          fontSize: "13px",
                          letterSpacing: "0.03em",
                        }}
                      >
                        {row.checkin_code}
                      </code>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.name}</div>
                      <div style={{ fontSize: "12px", opacity: 0.75 }}>
                        {row.role || "参会代表"}
                      </div>
                    </td>
                    <td>{row.organization || "—"}</td>
                    <td className="tabular">{row.contact}</td>
                    <td>
                      <span className={getStatusBadgeClass(row.status)}>
                        {formatRegistrationStatusLabel(row.status)}
                      </span>
                    </td>
                    <td>
                      <div className="tabular" style={{ fontSize: "12px" }}>
                        报名：{formatDateTimeShort(row.created_at)}
                      </div>
                      {row.checked_in_at ? (
                        <div className="tabular" style={{ fontSize: "12px", opacity: 0.8 }}>
                          签到：{formatDateTimeShort(row.checked_in_at)}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                        <button
                          type="button"
                          className="cm-btn cm-btn-sm"
                          disabled={row.status === "cancelled"}
                          onClick={() => setTicketRow(row)}
                        >
                          <QrCode size={14} aria-hidden="true" />
                          <span>电子票据</span>
                        </button>

                        {row.status === "checked_in" ? (
                          <button
                            type="button"
                            className="cm-btn cm-btn-sm"
                            disabled
                            title="已签到的参会记录不可取消"
                          >
                            <Lock size={13} aria-hidden="true" />
                            <span>已签到锁定</span>
                          </button>
                        ) : row.status === "registered" ? (
                          <button
                            type="button"
                            className="cm-btn cm-btn-sm cm-btn-bad"
                            onClick={() => openStatusModal(row, "cancelled")}
                          >
                            <UserX size={14} aria-hidden="true" />
                            <span>取消报名</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="cm-btn cm-btn-sm cm-btn-ok"
                            onClick={() => openStatusModal(row, "registered")}
                          >
                            <RotateCcw size={14} aria-hidden="true" />
                            <span>恢复报名</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 新增报名 Modal */}
      <ModalFrame
        open={createOpen}
        onClose={() => {
          if (!createSubmitting) setCreateOpen(false);
        }}
        width="md"
        title="新增参会报名"
        subtitle="公开报名入口：提交后将自动生成唯一 CF-XXXXXX 电子签到码（模拟演示数据）。"
      >
        <form onSubmit={handleCreateSubmit} noValidate>
          <div className="cm-form-grid">
            <div className="cm-field">
              <label className="cm-label" htmlFor="reg-create-name">
                姓名 <span aria-hidden="true">*</span>
              </label>
              <input
                id="reg-create-name"
                type="text"
                className="cm-input"
                value={createName}
                onChange={(event) => {
                  setCreateName(event.target.value);
                  if (createErrors.name) {
                    setCreateErrors((prev) => ({ ...prev, name: undefined }));
                  }
                }}
                placeholder="例如：林知行"
                maxLength={60}
                disabled={createSubmitting}
              />
              {createErrors.name ? (
                <div className="cm-field-error">{createErrors.name}</div>
              ) : null}
            </div>

            <div className="cm-field">
              <label className="cm-label" htmlFor="reg-create-role">
                参会身份
              </label>
              <input
                id="reg-create-role"
                type="text"
                className="cm-input"
                value={createRole}
                onChange={(event) => {
                  setCreateRole(event.target.value);
                  if (createErrors.role) {
                    setCreateErrors((prev) => ({ ...prev, role: undefined }));
                  }
                }}
                placeholder="例如：参会代表 / 汇报人"
                maxLength={40}
                disabled={createSubmitting}
              />
              {createErrors.role ? (
                <div className="cm-field-error">{createErrors.role}</div>
              ) : null}
            </div>
          </div>

          <div className="cm-field" style={{ marginTop: "12px" }}>
            <label className="cm-label" htmlFor="reg-create-org">
              所属单位
            </label>
            <input
              id="reg-create-org"
              type="text"
              className="cm-input"
              value={createOrg}
              onChange={(event) => {
                setCreateOrg(event.target.value);
                if (createErrors.organization) {
                  setCreateErrors((prev) => ({ ...prev, organization: undefined }));
                }
              }}
              placeholder="例如：PTU 计算机与信息学院"
              maxLength={120}
              disabled={createSubmitting}
            />
            {createErrors.organization ? (
              <div className="cm-field-error">{createErrors.organization}</div>
            ) : null}
          </div>

          <div className="cm-field" style={{ marginTop: "12px" }}>
            <label className="cm-label" htmlFor="reg-create-contact">
              联系方式（手机号或邮箱） <span aria-hidden="true">*</span>
            </label>
            <input
              id="reg-create-contact"
              type="text"
              className="cm-input"
              value={createContact}
              onChange={(event) => {
                setCreateContact(event.target.value);
                if (createErrors.contact) {
                  setCreateErrors((prev) => ({ ...prev, contact: undefined }));
                }
                if (createSubmitError) {
                  setCreateSubmitError(null);
                }
              }}
              placeholder="例如：13800138000 或 demo@ptu.edu.cn"
              maxLength={120}
              disabled={createSubmitting}
            />
            {createErrors.contact ? (
              <div className="cm-field-error">{createErrors.contact}</div>
            ) : null}
          </div>

          {createSubmitError ? (
            <div className="cm-field-error" role="alert" style={{ marginTop: "10px" }}>
              {createSubmitError}
            </div>
          ) : null}

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "8px",
              marginTop: "18px",
            }}
          >
            <button
              type="button"
              className="cm-btn"
              onClick={() => setCreateOpen(false)}
              disabled={createSubmitting}
            >
              取消
            </button>
            <button
              type="submit"
              className="cm-btn cm-btn-primary"
              disabled={createSubmitting}
            >
              <Plus size={15} aria-hidden="true" />
              <span>{createSubmitting ? "提交中…" : "提交报名"}</span>
            </button>
          </div>
        </form>
      </ModalFrame>

      {/* 状态变更 Modal */}
      <ModalFrame
        open={statusModal !== null}
        onClose={() => {
          if (!statusSubmitting) setStatusModal(null);
        }}
        width="sm"
        title={isCancelAction ? "取消参会报名" : "恢复参会报名"}
        subtitle={
          statusModal
            ? `${statusModal.row.name}（${statusModal.row.checkin_code}）`
            : undefined
        }
      >
        {statusModal ? (
          <form onSubmit={handleStatusSubmit} noValidate>
            <div
              className="cm-card"
              style={{
                padding: "12px",
                marginBottom: "14px",
                fontSize: "12.5px",
                lineHeight: 1.6,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600 }}>
                <ShieldCheck size={15} aria-hidden="true" />
                <span>审计留痕说明</span>
              </div>
              <div style={{ marginTop: "4px", opacity: 0.84 }}>
                本次状态变更（
                {formatRegistrationStatusLabel(statusModal.row.status)} →{" "}
                {formatRegistrationStatusLabel(statusModal.targetStatus)}
                ）将自动写入后台审计日志 <code>registration_audits</code>，便于会务追溯与核查。
              </div>
            </div>

            <div className="cm-field">
              <label className="cm-label" htmlFor="reg-status-operator">
                操作人 <span aria-hidden="true">*</span>
              </label>
              <input
                id="reg-status-operator"
                type="text"
                className="cm-input"
                value={statusOperator}
                onChange={(event) => {
                  setStatusOperator(event.target.value);
                  if (statusError) setStatusError(null);
                }}
                maxLength={60}
                disabled={statusSubmitting}
              />
            </div>

            <div className="cm-field" style={{ marginTop: "12px" }}>
              <label className="cm-label" htmlFor="reg-status-reason">
                变更原因（可选）
              </label>
              <textarea
                id="reg-status-reason"
                className="cm-textarea"
                rows={3}
                value={statusReason}
                onChange={(event) => {
                  setStatusReason(event.target.value);
                  if (statusError) setStatusError(null);
                }}
                placeholder={
                  isCancelAction
                    ? "例如：参会者因行程冲突申请取消"
                    : "例如：参会者确认可按期到会，恢复名额"
                }
                maxLength={200}
                disabled={statusSubmitting}
              />
            </div>

            {statusError ? (
              <div className="cm-field-error" role="alert" style={{ marginTop: "10px" }}>
                {statusError}
              </div>
            ) : null}

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "8px",
                marginTop: "18px",
              }}
            >
              <button
                type="button"
                className="cm-btn"
                onClick={() => setStatusModal(null)}
                disabled={statusSubmitting}
              >
                返回
              </button>
              <button
                type="submit"
                className={
                  isCancelAction ? "cm-btn cm-btn-bad" : "cm-btn cm-btn-ok"
                }
                disabled={statusSubmitting}
              >
                {isCancelAction ? (
                  <UserX size={15} aria-hidden="true" />
                ) : (
                  <RotateCcw size={15} aria-hidden="true" />
                )}
                <span>
                  {statusSubmitting
                    ? "处理中…"
                    : isCancelAction
                      ? "确认取消报名"
                      : "确认恢复报名"}
                </span>
              </button>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      {/* 电子票据 QR Modal */}
      <ModalFrame
        open={ticketRow !== null}
        onClose={() => setTicketRow(null)}
        width="sm"
        title="电子参会证与签到码"
        subtitle={`${conferenceCode} · PTU 学术会议模拟电子票据`}
      >
        {ticketRow ? (
          <div>
            <div className="cm-ticket" style={{ position: "relative" }}>
              <div style={{ padding: "18px 18px 14px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: "12px",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "18px", fontWeight: 700 }}>
                      {ticketRow.name}
                    </div>
                    <div style={{ fontSize: "13px", opacity: 0.8, marginTop: "2px" }}>
                      {ticketRow.role || "参会代表"}
                      {ticketRow.organization ? ` · ${ticketRow.organization}` : ""}
                    </div>
                  </div>
                  <span className={getStatusBadgeClass(ticketRow.status)}>
                    {formatRegistrationStatusLabel(ticketRow.status)}
                  </span>
                </div>

                {ticketRow.status === "checked_in" ? (
                  <div className="cm-stamp" aria-label="已核销">
                    已核销
                  </div>
                ) : null}
              </div>

              <div className="cm-ticket-cut" aria-hidden="true" />

              <div
                style={{
                  padding: "16px 18px 18px",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <img
                  src={buildQrCodeUrl(conferenceCode, ticketRow.checkin_code)}
                  alt="电子签到二维码"
                  width={184}
                  height={184}
                  style={{
                    borderRadius: "10px",
                    background: "#ffffff",
                    padding: "8px",
                    border: "1px solid var(--cm-border)",
                  }}
                />
                <code
                  className="tabular"
                  style={{
                    fontSize: "18px",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                  }}
                >
                  {ticketRow.checkin_code}
                </code>
                <div style={{ fontSize: "12px", opacity: 0.75, textAlign: "center" }}>
                  报名时间：{formatDateTimeShort(ticketRow.created_at)}
                  {ticketRow.checked_in_at
                    ? ` · 签到时间：${formatDateTimeShort(ticketRow.checked_in_at)}`
                    : ""}
                </div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                gap: "8px",
                marginTop: "16px",
              }}
            >
              <button
                type="button"
                className="cm-btn"
                onClick={() => setTicketRow(null)}
              >
                关闭
              </button>
              {onQuickCheckin ? (
                <button
                  type="button"
                  className="cm-btn cm-btn-primary"
                  onClick={() => {
                    const code = ticketRow.checkin_code;
                    setTicketRow(null);
                    onQuickCheckin(code);
                  }}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>前往核销台</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </ModalFrame>
    </section>
  );
}
