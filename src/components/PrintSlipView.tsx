"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { formatDateVN, formatSenderDisplay } from "@/lib/format";
import type { ParcelDetailDTO } from "@/lib/types";

type PrintFormat = "a6" | "quarter-a4" | "label";

function SlipContent({
  parcel,
  showItems,
}: {
  parcel: ParcelDetailDTO;
  showItems: boolean;
}) {
  const senderDisplay = formatSenderDisplay(parcel.senderName, parcel.senderUnit);
  return (
    <>
      <div>
        <div className="slip-header">
          <div>
            <div className="slip-brand">EMS Tracker · Phiếu xác nhận</div>
            <div style={{ fontSize: "7.5pt", color: "#52525b" }}>
              Ngày tạo: {formatDateVN(parcel.createdAt)}
            </div>
          </div>
          <div className="slip-code">{parcel.code}</div>
        </div>

        <div className="slip-title">{parcel.title}</div>
        <div className="slip-meta">
          {senderDisplay && (
            <div>
              <strong>Gửi từ:</strong> {senderDisplay}
              {parcel.senderPhone ? ` (${parcel.senderPhone})` : ""}
            </div>
          )}
          <div>
            <strong>Nơi nhận:</strong> {parcel.recipientDept}
            {parcel.recipientContact ? ` — ${parcel.recipientContact}` : ""}
          </div>
          <div>
            <strong>Số lượng hồ sơ:</strong> {parcel.itemCount} đầu mục
            {parcel.trackingNumber ? ` · VĐ: ${parcel.trackingNumber}` : ""}
          </div>
        </div>

        <div
          className="slip-qr-wrap"
          dangerouslySetInnerHTML={{ __html: parcel.qrSvg }}
        />

        <div className="slip-instruction">
          Anh/chị đội HC-TH nhận được bưu kiện này, dành 1 phút quét mã QR bằng <strong>Zalo</strong> hoặc <strong>Camera điện thoại</strong> để xác nhận đã nhận hồ sơ giúp em ạ! Em xin cảm ơn!
        </div>

        {showItems && (
          <div className="slip-items">
            <div style={{ fontWeight: 600, marginBottom: 3 }}>Danh mục tài liệu:</div>
            <ol style={{ paddingLeft: 14 }}>
              {parcel.items.map((it) => (
                <li key={it.id}>
                  {it.title} (SL: {it.quantity})
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      <div className="slip-footer">
        <span>Mã QR chỉ có hiệu lực 1 lần</span>
        <span>ems.cnsvn.com</span>
      </div>
    </>
  );
}

export function PrintSlipView({ parcel }: { parcel: ParcelDetailDTO }) {
  const [format, setFormat] = useState<PrintFormat>("a6");
  const [showItems, setShowItems] = useState(true);

  return (
    <div className="print-page-wrap">
      <div className="print-toolbar no-print">
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <Link href={`/parcels/${parcel.id}`} className="btn btn-secondary btn-sm">
            <ArrowLeft size={14} />
            <span>Quay lại</span>
          </Link>

          <select
            className="select"
            style={{ width: "auto", height: 32, fontSize: "0.84rem" }}
            value={format}
            onChange={(e) => setFormat(e.target.value as PrintFormat)}
            aria-label="Chọn khổ in"
          >
            <option value="a6">Phiếu kẹp A6 (105 × 148 mm)</option>
            <option value="quarter-a4">Phiếu 1/4 tờ A4 (có đường cắt)</option>
            <option value="label">Nhãn dán ngoài phong bì</option>
          </select>

          {format !== "label" && (
            <label className="checkbox-row" style={{ fontSize: "0.83rem" }}>
              <input
                type="checkbox"
                checked={showItems}
                onChange={(e) => setShowItems(e.target.checked)}
              />
              <span>In kèm danh sách đầu mục</span>
            </label>
          )}
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => window.print()}
        >
          <Printer size={14} />
          <span>In ngay</span>
        </button>
      </div>

      <div className="print-sheet-stage">
        {format === "a6" && (
          <div className="print-sheet format-a6">
            <SlipContent parcel={parcel} showItems={showItems} />
          </div>
        )}

        {format === "quarter-a4" && (
          <div className="print-sheet format-quarter-a4">
            <div className="quarter-a4-cell">
              <SlipContent parcel={parcel} showItems={showItems} />
            </div>
          </div>
        )}

        {format === "label" && (
          <div className="print-sheet format-label">
            <div className="slip-header">
              <div className="slip-brand">THƯ / BƯU KIỆN HỒ SƠ CHUYỂN PHÁT NHANH EMS</div>
              <div className="slip-code">{parcel.code}</div>
            </div>

            <div className="label-grid">
              <div>
                <div className="label-box-title">Người gửi</div>
                <div className="label-text" style={{ fontWeight: 600 }}>
                  {formatSenderDisplay(parcel.senderName, parcel.senderUnit) || "—"}
                </div>
                {parcel.senderPhone && (
                  <div className="label-text">SĐT: {parcel.senderPhone}</div>
                )}
                {parcel.senderAddress && (
                  <div className="label-text">{parcel.senderAddress}</div>
                )}
              </div>

              <div className="label-recipient-box">
                <div className="label-box-title">Người nhận</div>
                <div className="label-recipient-name">{parcel.recipientDept}</div>
                {parcel.recipientContact && (
                  <div className="label-text">
                    <strong>Chuyển tới:</strong> {parcel.recipientContact}
                  </div>
                )}
                {parcel.recipientPhone && (
                  <div className="label-text">
                    <strong>SĐT:</strong> {parcel.recipientPhone}
                  </div>
                )}
                {parcel.recipientAddress && (
                  <div className="label-text">{parcel.recipientAddress}</div>
                )}
              </div>
            </div>

            <div className="slip-footer">
              <span>Nội dung: {parcel.title} ({parcel.itemCount} đầu mục)</span>
              <span>Có phiếu QR xác nhận bên trong phong bì</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
