"use client";

import React, { useState } from "react";
import { RotateCcw, Send, Clock, ShieldCheck } from "lucide-react";
import { formatDateTimeVN } from "@/lib/format";
import type { ConfirmMethod } from "@/lib/types";

export interface ConfirmResultCelebrationProps {
  status: "confirmed" | "partial";
  justConfirmed: boolean;
  code: string;
  confirmedByName: string;
  confirmedByDept: string;
  confirmedAt: string;
  confirmMethod: ConfirmMethod;
  checkedCount?: number;
  totalCount?: number;
  webhookStatus?: "sent" | "failed" | "disabled";
}

function HappyEnvelopeMascot() {
  return (
    <svg
      className="mascot-svg"
      viewBox="0 0 220 176"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse
        className="mascot-shadow"
        cx="110"
        cy="154"
        rx="48"
        ry="8"
        fill="#0f766e"
        fillOpacity="0.12"
      />

      {/* Pastel confetti burst pieces */}
      <rect className="confetti-piece p1" x="108" y="84" width="7" height="12" rx="2" fill="#10b981" />
      <circle className="confetti-piece p2" cx="110" cy="84" r="4.5" fill="#fb7185" />
      <rect className="confetti-piece p3" x="107" y="84" width="8" height="6" rx="2" fill="#f59e0b" />
      <circle className="confetti-piece p4" cx="110" cy="84" r="4" fill="#38bdf8" />
      <rect className="confetti-piece p5" x="108" y="84" width="6" height="11" rx="2" fill="#a78bfa" />
      <circle className="confetti-piece p6" cx="110" cy="84" r="3.5" fill="#34d399" />
      <rect className="confetti-piece p7" x="108" y="84" width="9" height="5" rx="2" fill="#fda4af" />
      <circle className="confetti-piece p8" cx="110" cy="84" r="4" fill="#fcd34d" />

      {/* Twinkling stars */}
      <path
        className="sparkle-twinkle s1"
        d="M42 52L44.2 58.2L50.4 60.4L44.2 62.6L42 68.8L39.8 62.6L33.6 60.4L39.8 58.2L42 52Z"
        fill="#fbbf24"
      />
      <path
        className="sparkle-twinkle s2"
        d="M178 44L179.7 48.8L184.5 50.5L179.7 52.2L178 57L176.3 52.2L171.5 50.5L176.3 48.8L178 44Z"
        fill="#34d399"
      />

      {/* Floating pink heart */}
      <path
        className="heart-float"
        d="M58 46C58 42.6 55.3 40 52 40C49.9 40 48.1 41.1 47 42.8C45.9 41.1 44.1 40 42 40C38.7 40 36 42.6 36 46C36 52.4 47 58 47 58C47 58 58 52.4 58 46Z"
        fill="#fb7185"
      />

      {/* Happy bouncing envelope character */}
      <g className="mascot-body happy">
        {/* Waving left arm */}
        <path
          className="mascot-arm-left"
          d="M64 108C53 103 48 93 48 84"
          stroke="#0f766e"
          strokeWidth="5"
          strokeLinecap="round"
        />
        {/* Waving right arm */}
        <path
          className="mascot-arm-right"
          d="M156 108C167 102 171 91 170 82"
          stroke="#0f766e"
          strokeWidth="5"
          strokeLinecap="round"
        />

        {/* Little feet */}
        <ellipse cx="94" cy="142" rx="8" ry="5" fill="#0f766e" />
        <ellipse cx="126" cy="142" rx="8" ry="5" fill="#0f766e" />

        {/* Envelope body */}
        <rect
          x="62"
          y="66"
          width="96"
          height="74"
          rx="14"
          fill="#ffffff"
          stroke="#0f766e"
          strokeWidth="3.5"
        />
        {/* Subtle bottom tint */}
        <path
          d="M64 118C64 118 82 138 110 138C138 138 156 118 156 118V126C156 133.7 149.7 140 142 140H78C70.3 140 64 133.7 64 126V118Z"
          fill="#ecfdf5"
        />
        {/* Envelope top flap */}
        <path
          d="M65 73L104.5 101.2C107.8 103.5 112.2 103.5 115.5 101.2L155 73"
          fill="#f0fdfa"
          stroke="#0f766e"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Cute mini EMS seal line */}
        <rect x="80" y="75" width="22" height="5" rx="2.5" fill="#99f6e4" />

        {/* Happy arched eyes ^ ^ */}
        <path
          d="M84 110C87 104 94 104 97 110"
          stroke="#134e4a"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          d="M123 110C126 104 133 104 136 110"
          stroke="#134e4a"
          strokeWidth="3.2"
          strokeLinecap="round"
        />

        {/* Rosy cheeks */}
        <ellipse cx="79" cy="117" rx="7" ry="4.2" fill="#fda4af" fillOpacity="0.65" />
        <ellipse cx="141" cy="117" rx="7" ry="4.2" fill="#fda4af" fillOpacity="0.65" />

        {/* Cheerful open smile */}
        <path
          d="M101 116C104 125 116 125 119 116Z"
          fill="#fb7185"
          stroke="#134e4a"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path d="M105 117H115" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" />

        {/* Emerald check badge popping in top-right */}
        <g className="mascot-badge-pop">
          <circle cx="152" cy="64" r="19" fill="#059669" stroke="#ffffff" strokeWidth="4" />
          <path
            className="mascot-check-draw"
            d="M144 64.5L149.5 70L160.5 58"
            stroke="#ffffff"
            strokeWidth="3.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
}

function CaringEnvelopeMascot() {
  return (
    <svg
      className="mascot-svg"
      viewBox="0 0 220 176"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse
        className="mascot-shadow"
        cx="104"
        cy="154"
        rx="46"
        ry="8"
        fill="#b45309"
        fillOpacity="0.12"
      />

      {/* Dashed expressive trail for swooping paper plane */}
      <path
        className="express-trail"
        d="M140 84C154 74 163 60 176 46"
        stroke="#f59e0b"
        strokeWidth="2.2"
        strokeDasharray="4 5"
        strokeLinecap="round"
      />

      {/* Animated paper plane carrying "bổ sung ngay" message */}
      <g className="express-plane">
        <path
          d="M168 42L198 30L183 56L177 45L168 42Z"
          fill="#fffbeb"
          stroke="#d97706"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M177 45L198 30"
          stroke="#f59e0b"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>

      {/* Subtle twinkling stars */}
      <path
        className="sparkle-twinkle s1"
        d="M42 64L43.8 69.2L49 71L43.8 72.8L42 78L40.2 72.8L35 71L40.2 69.2L42 64Z"
        fill="#fbbf24"
      />
      <path
        className="sparkle-twinkle s2"
        d="M174 102L175.4 106L179.4 107.4L175.4 108.8L174 112.8L172.6 108.8L168.6 107.4L172.6 106L174 102Z"
        fill="#fb923c"
      />

      {/* Floating warm caring heart */}
      <path
        className="heart-float"
        d="M64 49C64 46.1 61.6 43.8 58.8 43.8C57 43.8 55.4 44.8 54.5 46.2C53.6 44.8 52 43.8 50.2 43.8C47.4 43.8 45 46.1 45 49C45 54.6 54.5 59.5 54.5 59.5C54.5 59.5 64 54.6 64 49Z"
        fill="#fb923c"
      />

      {/* Caring, attentive envelope character */}
      <g className="mascot-body caring">
        {/* Left arm holding tiny comforting wave */}
        <path
          className="mascot-arm-left"
          d="M58 110C48 106 44 97 45 89"
          stroke="#d97706"
          strokeWidth="5"
          strokeLinecap="round"
        />

        {/* Little feet */}
        <ellipse cx="88" cy="142" rx="8" ry="5" fill="#d97706" />
        <ellipse cx="120" cy="142" rx="8" ry="5" fill="#d97706" />

        {/* Envelope body */}
        <rect
          x="56"
          y="68"
          width="96"
          height="72"
          rx="14"
          fill="#fffbeb"
          stroke="#d97706"
          strokeWidth="3.5"
        />
        {/* Flap */}
        <path
          d="M59 75L98.5 101.8C101.8 104 106.2 104 109.5 101.8L149 75"
          fill="#fef3c7"
          stroke="#d97706"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Shiny earnest eyes */}
        <circle cx="85" cy="109" r="5" fill="#78350f" />
        <circle cx="83.4" cy="107.2" r="1.8" fill="#ffffff" />
        <circle cx="123" cy="109" r="5" fill="#78350f" />
        <circle cx="121.4" cy="107.2" r="1.8" fill="#ffffff" />

        {/* Rosy cheeks */}
        <ellipse cx="73" cy="117" rx="7" ry="4" fill="#fdba74" fillOpacity="0.7" />
        <ellipse cx="135" cy="117" rx="7" ry="4" fill="#fdba74" fillOpacity="0.7" />

        {/* Sweet reassuring smile */}
        <path
          d="M96 118C100 123 108 123 112 118"
          stroke="#78350f"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Right arm holding a tiny memo note slip */}
        <g transform="rotate(8 148 112)">
          <rect
            x="138"
            y="95"
            width="28"
            height="34"
            rx="5"
            fill="#ffffff"
            stroke="#d97706"
            strokeWidth="2.5"
          />
          <line x1="144" y1="104" x2="160" y2="104" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="144" y1="111" x2="157" y2="111" stroke="#fbbf24" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="144" y1="118" x2="154" y2="118" stroke="#fcd34d" strokeWidth="2.2" strokeLinecap="round" />
        </g>

        {/* Golden badge popping in top-right */}
        <g className="mascot-badge-pop">
          <circle cx="144" cy="64" r="18" fill="#d97706" stroke="#ffffff" strokeWidth="4" />
          <path
            className="mascot-check-draw"
            d="M144 55.5V65.5M144 71.5H144.02"
            stroke="#ffffff"
            strokeWidth="3.6"
            strokeLinecap="round"
          />
        </g>
      </g>
    </svg>
  );
}

export function ConfirmResultCelebration({
  status,
  justConfirmed,
  code,
  confirmedByName,
  confirmedByDept,
  confirmedAt,
  confirmMethod,
  checkedCount,
  totalCount,
  webhookStatus,
}: ConfirmResultCelebrationProps) {
  const [playKey, setPlayKey] = useState(0);
  const isFull = status === "confirmed";
  const countText =
    checkedCount !== undefined && totalCount !== undefined
      ? ` (${checkedCount}/${totalCount} mục)`
      : "";

  const headline = isFull
    ? justConfirmed
      ? "Cảm ơn bạn đã xác nhận!"
      : "Hồ sơ đã xác nhận nhận đủ"
    : justConfirmed
      ? "Cảm ơn bạn đã báo — mình sẽ bổ sung ngay!"
      : "Đã ghi nhận báo thiếu — đang bổ sung";

  let zaloPill: React.ReactNode = null;
  if (justConfirmed) {
    if (webhookStatus === "sent") {
      zaloPill = (
        <div
          className={`zalo-status-pill stagger-3 ${isFull ? "sent-ok" : "sent-warn"}`}
        >
          <span className="zalo-live-dot" aria-hidden="true" />
          <Send size={13} strokeWidth={1.9} />
          <span>
            {isFull
              ? "Đã báo tin nhận đủ về nhóm Zalo"
              : "Đã báo tin nhận thiếu về nhóm Zalo để bổ sung ngay"}
          </span>
        </div>
      );
    } else if (webhookStatus === "failed") {
      zaloPill = (
        <div className="zalo-status-pill pending stagger-3">
          <Clock size={13} strokeWidth={1.9} />
          <span>Đã lưu xác nhận · Thông báo nhóm Zalo đang chờ gửi lại</span>
        </div>
      );
    } else if (webhookStatus === "disabled") {
      zaloPill = (
        <div className="zalo-status-pill muted stagger-3">
          <ShieldCheck size={13} strokeWidth={1.8} />
          <span>Đã lưu xác nhận trên hệ thống (chưa cấu hình Webhook Zalo)</span>
        </div>
      );
    }
  }

  return (
    <main className="confirm-shell" style={{ paddingBottom: 48 }}>
      <div className="confirm-container">
        <div className={`confirm-receipt-card ${isFull ? "is-full" : "is-partial"}`}>
          <div className="celebration-stage" key={playKey}>
            <div
              className={`celebration-halo ${isFull ? "ok" : "warn"}`}
              aria-hidden="true"
            />
            {isFull ? <HappyEnvelopeMascot /> : <CaringEnvelopeMascot />}
          </div>

          <h1 className={`celebration-title stagger-1 ${isFull ? "ok" : "warn"}`}>
            {headline}
          </h1>

          <p className="celebration-sub stagger-2">
            {isFull ? (
              justConfirmed ? (
                <>
                  Hồ sơ <span className="mono">{code}</span> đã được ghi nhận nhận đủ
                  {countText}. Cảm ơn <strong>{confirmedByName}</strong> rất nhiều vì đã phản hồi nhanh chóng!
                </>
              ) : (
                <>
                  Cảm ơn bạn! Mã QR của hồ sơ <span className="mono">{code}</span> đã hoàn tất xác nhận trước đó và đã được khóa bảo mật.
                </>
              )
            ) : justConfirmed ? (
              <>
                Cảm ơn <strong>{confirmedByName}</strong> đã kiểm đếm giúp hồ sơ{" "}
                <span className="mono">{code}</span>
                {countText}. Ghi chú phần thiếu đã được chuyển ngay để đối chiếu và gửi bổ sung sớm nhất!
              </>
            ) : (
              <>
                Cảm ơn bạn! Phản hồi thiếu hồ sơ <span className="mono">{code}</span> đã được ghi nhận và khóa mã QR bảo mật.
              </>
            )}
          </p>

          {zaloPill}

          <div className="receipt-meta-box stagger-4">
            <div className="receipt-meta-row">
              <span className="muted">Người xác nhận</span>
              <span style={{ fontWeight: 500 }}>{confirmedByName}</span>
            </div>
            {confirmedByDept && (
              <div className="receipt-meta-row">
                <span className="muted">Đơn vị</span>
                <span>{confirmedByDept}</span>
              </div>
            )}
            <div className="receipt-meta-row">
              <span className="muted">Thời gian</span>
              <span>{formatDateTimeVN(confirmedAt)}</span>
            </div>
            <div className="receipt-meta-row">
              <span className="muted">Phương thức</span>
              <span>
                {confirmMethod === "qr" ? "Quét mã QR" : "Xác nhận thủ công"}
              </span>
            </div>
          </div>

          {justConfirmed && (
            <button
              type="button"
              className="celebration-replay-btn stagger-4"
              onClick={() => setPlayKey((k) => k + 1)}
            >
              <RotateCcw size={13} />
              <span>Xem lại hiệu ứng</span>
            </button>
          )}
        </div>

        <p className="field-hint" style={{ textAlign: "center" }}>
          EMS Tracker · Toàn bộ danh mục và ảnh tài liệu đã được ẩn sau khi xác nhận.
        </p>
      </div>
    </main>
  );
}
