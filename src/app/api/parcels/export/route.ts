import ExcelJS from "exceljs";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { formatDateTimeVN, formatMilestone, formatSenderDisplay, STATUS_LABELS } from "@/lib/format";
import { listParcels } from "@/lib/parcels";

export const dynamic = "force-dynamic";

function csvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function GET(req: NextRequest) {
  const auth = requireUser(req);
  if (auth.response) return auth.response;

  const { searchParams } = new URL(req.url);
  const format = (searchParams.get("format") || "xlsx").toLowerCase();
  const status = searchParams.get("status") || "all";
  const q = searchParams.get("q") || "";
  const from = searchParams.get("from") || "";
  const to = searchParams.get("to") || "";
  const unit = searchParams.get("unit") || "all";
  const dateField =
    searchParams.get("dateField") === "confirmed" ? "confirmed" : "activity";
  const overdueOnly = searchParams.get("overdueOnly") === "true";

  const { parcels } = listParcels(
    { status, q, from, to, overdueOnly, unit, dateField },
    auth.user
  );
  const dateStamp = new Date().toISOString().slice(0, 10);

  const headers = [
    "Mã bưu kiện",
    "Tiêu đề",
    "Trạng thái",
    "Quá hạn",
    "Mã vận đơn",
    "Đơn vị gửi",
    "Cước phí (VND)",
    "Người gửi",
    "Nơi nhận",
    "Số đầu mục",
    "Đã tick",
    "Ngày gửi",
    "Ngày xác nhận",
    "Người xác nhận",
    "Phương thức",
    "Ngày tạo",
  ];

  const reportParcels = searchParams.get("scope") === "logbook"
    ? parcels.filter((p) => !p.trackingOnly)
    : parcels;
  const rows = reportParcels.map((p) => [
    p.code,
    p.title,
    p.trackingOnly
      ? ["Chỉ theo dõi", p.status === "cancelled" && STATUS_LABELS.cancelled,
          formatMilestone(p.trackingMilestone) || "Chưa có dữ liệu"].filter(Boolean).join(" · ")
      : STATUS_LABELS[p.status],
    p.trackingOnly ? "" : p.isOverdue ? `Có (${p.elapsedDays}/${p.overdueDays} ngày)` : "Không",
    p.trackingNumber,
    p.carrier,
    p.trackingOnly ? "" : p.shippingFee ?? "",
    p.trackingOnly ? "" : formatSenderDisplay(p.senderName, p.senderUnit),
    p.trackingOnly ? "" : p.recipientDept,
    p.trackingOnly ? "" : p.itemCount,
    p.trackingOnly ? "" : p.checkedCount,
    formatDateTimeVN(p.sentAt),
    p.trackingOnly ? "" : formatDateTimeVN(p.confirmedAt),
    p.trackingOnly ? "" : p.confirmedByName,
    p.trackingOnly ? "" : p.confirmMethod === "qr"
      ? "Quét QR"
      : p.confirmMethod === "manual"
        ? "Thủ công"
        : "",
    formatDateTimeVN(p.createdAt),
  ]);

  if (format === "csv") {
    const csvLines = [
      headers.map(csvCell).join(","),
      ...rows.map((r) => r.map(csvCell).join(",")),
    ];
    const bom = "\uFEFF";
    const body = bom + csvLines.join("\r\n");
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ems-tracker-${dateStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "EMS Tracker";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("Danh sách bưu kiện EMS");

  sheet.columns = [
    { header: headers[0], width: 17 },
    { header: headers[1], width: 34 },
    { header: headers[2], width: reportParcels.some((p) => p.trackingOnly) ? 52 : 18 },
    { header: headers[3], width: 18 },
    { header: headers[4], width: 18 },
    { header: headers[5], width: 12 },
    { header: headers[6], width: 15 },
    { header: headers[7], width: 20 },
    { header: headers[8], width: 25 },
    { header: headers[9], width: 12 },
    { header: headers[10], width: 10 },
    { header: headers[11], width: 18 },
    { header: headers[12], width: 18 },
    { header: headers[13], width: 20 },
    { header: headers[14], width: 14 },
    { header: headers[15], width: 18 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF18181B" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "center" };
  headerRow.height = 24;

  for (const r of rows) {
    sheet.addRow(r);
  }

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: Math.max(1, rows.length + 1), column: headers.length },
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="ems-tracker-${dateStamp}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
