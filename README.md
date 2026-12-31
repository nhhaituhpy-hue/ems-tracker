# EMS Tracker

Hệ thống web gọn nhẹ giúp theo dõi bưu kiện EMS gửi **Đội Hành chính Tổng hợp**, kèm **mã QR xác nhận dùng một lần** (không cần cài app hay đăng nhập cho người nhận), ảnh thumbnail trực quan (chạm để phóng to), nhắc quá hạn và Webhook tích hợp **n8n → Zalo Bot**.

## Tính năng chính

- **Tạo bưu kiện & sinh mã QR 1 lần:** Hỗ trợ áp dụng **Mẫu checklist** có sẵn, nhập danh mục hồ sơ kèm số lượng, gắn **ảnh thumbnail nhỏ** cho từng đầu mục và ảnh tổng thể (kéo thả, chụp camera hoặc dán `Ctrl+V`). Ảnh tự nén WebP/JPEG trên trình duyệt để mở cực nhanh trên 4G trong Zalo.
- **Cập nhật vận đơn EMS:** Sau khi gửi bưu điện, nhập mã vận đơn (hoặc bấm **Chụp ảnh**) kèm cước phí và ảnh hóa đơn EMS; liên kết mở thẳng trang tra cứu hành trình `ems.com.vn`.
- **In phiếu kẹp hồ sơ & nhãn phong bì:** In chuẩn khổ **A6**, **1/4 tờ A4** (có đường cắt) hoặc **nhãn dán ngoài phong bì**.
- **Trang xác nhận QR tối ưu cho Zalo (`/c/[token]`):**
  - Giao diện di động siêu gọn: mỗi dòng chỉ hiển thị checkbox + tên đầu mục + thumbnail `44×44px` (chạm mở **Lightbox** xem phóng to).
  - Nút **"Nhận đủ hết"** để tick nhanh, tự động nhớ tên người nhận bằng `localStorage`.
  - Xử lý **Nhận thiếu / Hư hỏng**: yêu cầu ghi chú lý do + tùy chọn chụp tối đa 3 ảnh minh chứng.
  - **Khóa bảo mật sau khi Submit:** Mã QR lập tức hết hiệu lực; quét lại chỉ hiện biên nhận xác nhận, toàn bộ danh mục và ảnh tài liệu đều bị ẩn/khóa (`410 Gone`).
- **Link trạng thái công khai (`/s/[token]`):** Mỗi bưu kiện có một mã token ngẫu nhiên riêng; tin Zalo/Webhook gửi kèm link `https://<APP_URL>/s/<token>` để ai bấm vào cũng xem được trạng thái, danh mục hồ sơ và người xác nhận mà không cần đăng nhập (chỉ xem, không hiển thị ảnh/điện thoại/địa chỉ).
- **Xác nhận thủ công & tạo lại mã QR:** Hỗ trợ đóng bưu kiện khi xác nhận qua điện thoại hoặc cấp lại mã QR mới nếu làm rách phiếu in.
- **Cảnh báo quá hạn tự động:** Tự kiểm tra mỗi 15 phút (hoặc gọi `POST /api/cron/check-overdue`) và bắn webhook `parcel.overdue` một lần duy nhất cho mỗi bưu kiện quá N ngày làm việc.
- **Webhook cho n8n / Zalo Bot:** Cấu hình URL, Secret, chọn sự kiện, nút **Gửi thử Webhook**, **Nhật ký gửi** và nút **Gửi lại (Retry)** trong `/settings`. Có chữ ký `X-Webhook-Signature` (HMAC-SHA256).
- **Chụp ảnh vận đơn + OCR (Gemini 3.5 Flash Lite):** Nút **Chụp ảnh** cạnh ô mã vận đơn: chụp ảnh nhãn/biên lai → ảnh được lưu vào hồ sơ bưu kiện (`shipping_receipt`) làm tư liệu → giải mã mã vạch ngay trên máy (html5-qrcode `scanFile`) → gọi `POST /api/ocr/shipping-label` (env `OCR_API_BASE`, `OCR_MODEL`, `OCR_API_KEY`; mặc định `studio-gemini-3.5-flash-lite` qua gw.cnsvn.com) để đọc mã vận đơn, đơn vị, cước phí, ngày gửi, người gửi/nhận → tự điền và lưu mã vận đơn.
- **Theo dõi hành trình vận đơn (Ship24):** Workflow n8n `ems-tracker-tracking-sync` chạy mỗi 30 phút, bỏ qua cả bước kiểm tra quota khi không có mã. Mã chưa phát vẫn được theo dõi sau xác nhận đủ/thiếu, trừ bưu kiện bị hủy. Khi đã có tracker dùng GET `/trackers/{id}/results`; chỉ đăng ký mới trong hạn mức. Phản hồi phải khớp `trackingNumber`, `trackingVersion`, tracker và mới hơn lần kiểm tra trước, cập nhật qua `POST /api/integrations/tracking/update` (header `X-Api-Key` = `TRACKING_API_KEY`). Trang chi tiết hiển thị badge + timeline "Hành trình vận đơn"; tự dừng khi đã giao thành công. Đổi mã xóa hành trình cũ. Ảnh có ngày gửi hợp lệ sử dụng ngày Việt Nam, nếu không có thì lấy thời điểm nhập; khi thấy mốc chấp nhận gửi EMA, ưu tiên giờ của bưu điện.
- **Thông báo:** `parcel.delivered` chỉ phát khi nhận mốc giao mới, không hồi tố. QR độc lập. Lưu hàng đợi SQLite và mã giao thông báo cố định. Sau lỗi gửi, kiểm tra lại mỗi 15 phút, tối đa 3 lần thử lại tự động rồi gửi lại thủ công trong Cài đặt. Nhắc quá hạn chỉ được đánh dấu sau khi n8n xác nhận; không nhắc tiếp khi đã xác nhận. n8n lưu biên nhận theo `delivery_id` để bỏ qua lượt gửi trùng. Không bảo đảm tuyệt đối nếu Zalo nhận tin nhưng mất phản hồi trước khi ghi biên nhận.
- **Kiểm thử** `node --test tests/*.mjs`. `ops/ems-workflows.mjs` biến đổi bản xuất n8n trước nâng cấp (không lưu khóa trong Git). Với nâng cấp nhiều tài khoản: triển khai app trước, sau đó dùng `fallback(w, [{id,name}, ...])` trong `ops/ship24-fallback.mjs` trên bản xuất tracking một tài khoản, tối đa hai credential dự phòng (`backup`, `backup2`). Chỉ truyền `{id,name}`, không nhúng khóa. Không quay lại workflow cũ nếu có kiện dự phòng đang chờ.
- **Mã vận đơn duy nhất:** một mã chỉ được gắn với một hồ sơ tại một thời điểm, kể cả hồ sơ đã xác nhận hoặc hủy. Không phân biệt hoa thường và khoảng trắng khi nhập; nhiều hồ sơ có thể chưa có mã. Tạo hoặc sửa trùng trả HTTP 409, chỉ nêu số hồ sơ nếu người dùng có quyền xem. Ảnh nhãn được đính kèm sau khi mã được chấp nhận. Quản trị viên xem tài khoản Ship24 ở chi tiết hồ sơ, không hiển thị khóa.
- **Ship24 dự phòng (3 tài khoản):** n8n → Credentials → `Ship24 Backup - EMS` và `Ship24 Backup 2 - EMS` → Bearer Token (không thêm `Bearer `). Tài khoản chính (`primary`) được ưu tiên cho mỗi mã mới, sau đó `backup`, rồi `backup2`. Chỉ thử tài khoản kế tiếp cho mã chưa đăng ký khi tài khoản trước trả về 401 hoặc 403, trừ lỗi `quota_limit_reached`. Không chuyển vì hết hạn mức, 422 (kể cả `no_active_subscription`), 429 hay lỗi mạng. Nếu Ship24 từ chối lần đăng ký đầu tiên với 422, workflow giải phóng lượt giữ và báo lỗi trên dashboard. Mỗi tài khoản kiểm tra giới hạn `per-shipment` riêng trước khi đăng ký. Khóa thay thế cho một vị trí phải thuộc cùng tài khoản nếu còn tracker đang theo dõi.
- **Chống đăng ký trùng:** `claim` giữ tài khoản trước khi POST. Khi phản hồi không rõ, giữ nguyên tài khoản cho lượt sau. `reject` chỉ giải phóng lần đăng ký bị từ chối rõ ràng, không giải phóng nếu có lần trước chưa rõ kết quả. GET chỉ dùng đúng tài khoản của tracker. Trên dashboard quản trị, cảnh báo tự ẩn khi cập nhật thành công hoặc hủy/đổi mã; không phát cảnh báo kỹ thuật vào nhóm hồ sơ.
- **Cài đặt như app (PWA):** Có `manifest.webmanifest` + bộ icon (192/512, maskable, apple-touch-icon), service worker cache asset tĩnh, trang `/offline` khi mất mạng, nút **Cài đặt ứng dụng** trên Chrome/Android và gợi ý "Thêm vào MH chính" trên Safari iOS.
- **Xuất báo cáo Excel (`.xlsx`) & CSV (UTF-8):** Theo đúng bộ lọc tìm kiếm hiện tại.
- **Khởi tạo Admin an toàn (`/setup`):** Tự động khóa vĩnh viễn sau khi tạo tài khoản Admin đầu tiên (có thể thêm `SETUP_SECRET`).

## Triển khai nhanh bằng Docker Compose (VPS `ems.cnsvn.com`)

```bash
git clone https://github.com/nhhaituhpy-hue/ems-tracker.git
cd ems-tracker
cp .env.example .env
# Chỉnh sửa APP_URL=https://ems.cnsvn.com và đặt SETUP_SECRET trong .env
docker compose up -d --build
```

Sau khi container chạy, mở `https://ems.cnsvn.com/setup` để tạo tài khoản quản trị đầu tiên.

> **Lưu ý về HTTPS:** Bắt buộc chạy qua HTTPS để trình duyệt trên điện thoại cho phép mở camera quét mã vạch EMS.

### Ví dụ cấu hình Caddy Reverse Proxy

```caddy
ems.cnsvn.com {
    reverse_proxy 127.0.0.1:3000
}
```

### Ví dụ cấu hình Nginx Reverse Proxy

```nginx
server {
    listen 443 ssl http2;
    server_name ems.cnsvn.com;

    client_max_body_size 15m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Sao lưu dữ liệu (Backup)

Toàn bộ SQLite database (`ems-tracker.db`) và ảnh đính kèm (`uploads/`) đều nằm trong Docker volume `ems_data` (`/data`):

```bash
docker run --rm -v ems-tracker_ems_data:/data -v $(pwd):/backup alpine \
  tar czf /backup/ems-backup-$(date +%F).tar.gz -C /data .
```

## Tích hợp Webhook với n8n → Zalo Bot

Hệ thống gửi `POST` JSON tới Webhook URL cấu hình trong `/settings` với các header:

- `X-Webhook-Event`: `parcel.confirmed` | `parcel.confirmed_partial` | `parcel.overdue` | `parcel.delivered` | `parcel.shipped` | `parcel.created` | `parcel.cancelled` | `webhook.test`
- `X-Webhook-Delivery`: UUID lượt gửi
- `X-Webhook-Timestamp`: Unix timestamp (giây)
- `X-Webhook-Secret`: giá trị Secret đã cấu hình (nếu có)
- `X-Webhook-Signature`: `sha256=<HMAC_SHA256(secret, timestamp + "." + rawBody)>`

Mỗi payload luôn có sẵn trường **`summary_text`** bằng tiếng Việt để n8n chuyển thẳng tới Zalo Bot.

## Phát triển local

```bash
npm install
npm run dev
# Mở http://localhost:3000/setup
```
## Nhập vận đơn từ nhóm Zalo của Đài

Gửi `@VOR TUH Bot ems EE123456789VN` (hoặc `ems EE123456789VN` nếu bot nhận được tin không tag). Mỗi lệnh một mã liền 6–40 ký tự chữ Latin, số, gạch ngang, có ít nhất một chữ số. Bot không đọc mã tự do từ cuộc trò chuyện. Mọi thành viên trong đúng nhóm Đài được tạo hồ sơ; tin riêng và nhóm khác không được xử lý. Chỉ tạo mới, không cho sửa, hủy hoặc xác nhận qua bot. Mã hợp lệ về cú pháp chưa chắc tồn tại ở hãng.

Hồ sơ vào hàng theo dõi hiện có. Tên và một mục kiểm đếm mặc định theo mã; chỉnh nội dung và in QR trong EMS Tracker trước khi giao hồ sơ cho bên nhận. Trường người gửi/đơn vị dùng mặc định hệ thống, nếu chưa cấu hình đơn vị thì dùng Đài DVOR/DME Tuy Hòa. Ngày gửi tạm tính từ lúc tạo đến khi có mốc bưu điện chấp nhận. Bot chỉ gửi link `/s/`, không bao giờ đưa QR xác nhận lên nhóm. Khi có `delivered` ngừng tra cứu, không tự xác nhận QR. Lịch nhắc theo cấu hình tại thời điểm tạo hồ sơ.

**Chuẩn bị phát hành (không tự kích hoạt):**

1. Tạo một khóa riêng `ZALO_EMS_API_KEY` phía server và credential n8n loại HTTP Header Auth (`X-Api-Key`, chỉ cho `ems.cnsvn.com`); không dùng lại secret webhook hay Ship24. `ZALO_EMS_GROUP_ID` phải trùng `default_group_id` của bảng `zalo_bot_config`. Thiếu cấu hình thì từ chối. API `POST /api/integrations/zalo/ems` nhận `{groupId,messageId,trackingNumber}`. Không gửi tên cá nhân hay nội dung tin gốc. Dấu vết chống lặp là băm của nhóm và ID tin nhắn. Tin cũ không tạo lại sau khi đổi mã hoặc xóa hồ sơ. Mã có sẵn trả 409, không tiết lộ dữ liệu hồ sơ cũ.
2. Dùng bản xuất riêng tư, cùng phiên bản đã kiểm thử của `zalo-bot-inbound`, `zalo-bot-cmd-help` và `ems-tracker-notifier`. `makeCommand(help, notifier, {id,name})` từ `ops/zalo-ems.mjs` tạo định nghĩa sub-workflow `zalo-bot-cmd-ems` dùng trigger nội bộ, không đăng ký webhook Zalo thứ hai. Sau khi có ID thật, chạy `emsCommand(inbound, help, notifier, {id,name}, workflowId)` trên các bản gốc. Chỉ dùng các trường name/nodes/connections/settings để lưu. Phát hành app trước, sub-workflow đã xác minh trước caller, cuối cùng mới cập nhật help. Không ghi đè nếu version thay đổi. Không chỉnh lịch tracking hay notifier. Khi thu hồi, khôi phục inbound/help trước khi vô hiệu hóa workflow con.
3. `node --test tests/*.mjs` dùng dữ liệu cô lập. `ZALO_WORKFLOW_DIR=/đường/dẫn/bản-xuất node --test tests/zalo-ems-workflow.mjs` kiểm lại trên JSON đặt theo tên workflow; không commit bản xuất hay khóa. Các bài test không tự gửi tin vào nhóm thật.
