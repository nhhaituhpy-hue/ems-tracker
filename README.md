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
## Vận đơn Zalo: chỉ theo dõi cho tới khi người dùng nâng cấp

- Nhóm Đài: `@Bot Auto TUH ems EE123456789VN` (một mã liền 6–40 ký tự chữ Latin, số hoặc gạch ngang; cần ít nhất một chữ số; dành riêng chuỗi 6 chữ số cho xác thực). Không xử lý ảnh, chú thích ảnh hoặc lệnh xác nhận ảnh trong nhóm. Lệnh văn bản không yêu cầu OTP. Bot chỉ xác nhận đã ghi nhận sau khi lưu thành công; đây chưa phải xác nhận của Ship24.
- Ảnh: nhắn `@Bot Auto TUH ems otp` trong nhóm Đài. Chỉ tài khoản yêu cầu được dùng mã đó trong chat **riêng** với cùng bot: `ems <6 chữ số>`. Sau khi xác thực, gửi một ảnh nhãn riêng; xem lại kết quả nhận dạng rồi trả lời trong chat riêng `Xác nhận <mã>` hoặc `Hủy <mã>` theo hướng dẫn của bot. Đây không phải xác nhận nhận hàng. Không nhận ảnh qua URL người dùng gõ. Không chuyển thông tin OCR, ảnh, QR hoặc mã xác nhận ảnh lên nhóm. Sau khi người gửi đồng ý lưu, số vận đơn sẽ được dùng cho Ship24 và tin báo phát trên nhóm Đài. Nếu Zalo cấp mã định danh người gửi khác nhau giữa hai kênh, từ chối thay vì hạ điều kiện xác thực.
- Ảnh gửi riêng: EMS tải ảnh từ Zalo, thử lại riêng bước tải nếu nhận HTTP 202, kiểm tra định dạng, kích thước và giải mã. EMS lưu tạm bản gốc trong cơ sở dữ liệu riêng trước khi gửi chính dữ liệu đã lưu cho Gemini. Không dùng liên kết Zalo để OCR. Nếu ảnh mờ, sai định dạng, quá lớn hoặc không nhận diện được vận đơn, bot trả lời riêng và cho gửi tối đa hai ảnh thay thế trong thời hạn xác thực 15 phút ban đầu. Ảnh lỗi không được gắn vào vận đơn. Khi xác nhận, bản gốc được chuyển thành ảnh vận đơn chính thức; khi hủy, đề xuất bị xóa. Đề xuất hết hiệu lực sau 10 phút và được dọn theo lịch.
- Các bản ghi này có `tracking_only=1`. Chúng hiện trên dashboard, không lập checklist, không tính vào sổ hồ sơ, không có QR hợp lệ, không xác nhận thủ công, không nhắc quá hạn. Giao thành công báo một lần, sau đó dừng tra cứu. Mã đang tồn tại ở bất kỳ loại bản ghi nào đều không được tạo lại. Link `/s/` của vận đơn chỉ hiển thị trạng thái, không có thông tin người gửi, người nhận hay ảnh.
- Trên trang chi tiết có thể nâng cấp tại chỗ bằng tiêu đề và danh mục thực tế. Bản ghi giữ ID, mã, ảnh, thời gian, hành trình và chủ tracker, không đăng ký lại; liên kết xem cũ được thu hồi để không lộ danh mục vừa bổ sung. Bắt đầu áp dụng QR một lần và nhắc quá hạn **từ ngày gửi**, không tính lại từ ngày nâng cấp. Các hồ sơ đã có trước nâng cấp phần mềm giữ nguyên nghiệp vụ cũ.

### Vận hành n8n

Hai route `POST /api/integrations/zalo/{ems,private}` dùng khóa riêng `ZALO_EMS_API_KEY` qua credential HTTP Header Auth (`X-Api-Key`, chỉ cho `ems.cnsvn.com`, không theo chuyển hướng). `ZALO_EMS_GROUP_ID` phải trùng `zalo_bot_config.default_group_id`. Không dùng lại khóa Ship24. Không lưu bản xuất n8n hoặc khóa vào Git.

`ops/zalo-ems.mjs` chỉ dành cho khởi tạo phiên bản đầu tiên. Trên hệ thống đã tích hợp, dùng `watchWorkflows(inbound, command, help)` trong `ops/zalo-watch.mjs` với bản gốc trước nâng cấp của `zalo-bot-inbound`, `zalo-bot-cmd-ems` và `zalo-bot-cmd-help`. Chạy `ZALO_WATCH_DIR=/thư-mục-bản-xuất node --test tests/zalo-watch.mjs` với các tệp JSON đặt theo tên workflow. Giữ bản khôi phục. Cập nhật app, workflow con, inbound rồi help; không sửa tracking/notifier. Chỉ một trigger Zalo: chuyển sang `anyMessage` và tắt lưu lượt chạy inbound để không lưu ảnh và mã trong lịch sử. Cần duyệt riêng thay đổi production vì cập nhật trigger có thể đăng ký lại webhook dùng chung. Tuyệt đối không chạy lại transformer trên bản đã nâng cấp. Kiểm tra bằng ảnh không chứa thông tin cá nhân; không dùng vận đơn thật nếu chưa đồng ý tiêu lượt Ship24.
