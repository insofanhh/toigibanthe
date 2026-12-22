# Thông báo cá nhân và thông báo bếp

## Giao diện

- /notifications luôn là hộp thư mua hàng, gồm Đơn hàng, Tin tức và Ưu đãi. Áp dụng cả khi chủ tài khoản là chef.
- /chef/notifications là hộp thư vận hành bếp, gồm Đơn hàng, Đối soát và Hệ thống. Chỉ bếp đã duyệt truy cập được.
- Danh sách có thời gian tương đối, nhóm theo ngày, ảnh snapshot món, mã đơn và số tiền. Bên bếp có thêm người nhận và số phần.
- Badge thanh dưới đếm riêng từng giao diện. Trang Tôi có chấm báo thông báo bếp. Nút Chuyển đổi có chấm báo thông báo cá nhân.
- Đọc tất cả áp dụng trong nhóm đang chọn của hộp thư hiện tại. Tin chung dùng một bản ghi, đồng bộ trạng thái đã đọc và gửi một push trên mỗi thiết bị.
- Cảnh báo đối soát dựa trên yêu cầu OPEN/REVIEW. Đọc thông báo không giải quyết yêu cầu.
- Tab và vị trí cuộn được giữ khi trở lại. Các trang đã tải được giữ trong phiên điều hướng, tải tiếp mỗi 20 thông báo.
- Thông báo quan trọng của bếp có toast khi đang mua hàng, kèm nút Xem. Thông báo đơn mua cá nhân có nhãn riêng khi đang trong bếp. Khuyến mãi cá nhân không hiện toast trong bếp.

## Dữ liệu và quyền

Migration database/018_notification_scopes.sql tạo notification_context và push_role_preferences. Dùng bảng bổ sung để giữ tương thích các bản ghi notifications hiện có và các lệnh INSERT cũ. notification_context chứa scope, event_type, order_id và priority, liên kết theo notification_id.

Scope gồm customer, chef, shared và admin. Thông báo đơn được xác định theo chủ đơn và chủ bếp ngay trong giao dịch tạo thông báo. Sự kiện đối soát, thanh toán và nhắc đặt trước có loại riêng, không dựa vào nội dung hiển thị đối với dữ liệu mới.

Dữ liệu cũ đối chiếu quyền sở hữu đơn và đường dẫn. Thông báo không xác định được giữ trong nhóm chung. Phân loại sự kiện cũ theo nội dung chỉ là phương án chuyển đổi dữ liệu lịch sử. Cờ đã đọc được giữ nguyên. Migration chạy lại được, không gửi lại thông báo cũ.

Phần đọc dữ liệu cũng có phương án phân loại cho bản ghi cũ chưa có context. Những lần gửi mới luôn ghi context cùng notification, realtime outbox và hàng đợi push trong cùng giao dịch.

## API

- GET /api/notifications?scope=customer|chef|admin&tab=... lấy 20 bản ghi. cursor là ID cuối trang trước. Có thứ tự created_at và id để phân trang khi nhiều tin cùng thời điểm.
- open lấy riêng thông báo theo ID, kể cả khi nằm ngoài trang đầu. Vẫn kiểm tra chủ sở hữu và scope.
- GET /api/notifications/counts trả scopedCounts cho từng hộp thư, tính trên toàn bộ lịch sử chưa đọc.
- POST /api/notifications/:id/read chỉ cập nhật thông báo thuộc tài khoản. Thao tác lặp không giảm bộ đếm thêm lần nữa. scopedCounts là kết quả dùng cho giao diện mới. unreadCounts duy trì kết quả mặc định của hộp thư cá nhân.
- POST /api/notifications/read-all?scope=...&tab=... chỉ đọc trong phạm vi chỉ định.
- POST /api/notifications/status?scope=... lấy cờ đã đọc cho tối đa 100 ID thuộc tài khoản, giúp cập nhật các trang đã tải khi đọc trên thiết bị khác.
- POST /api/notifications cũ chỉ đọc toàn bộ hộp thư cá nhân, giữ các thông báo riêng của bếp.

Thông báo bếp mở đơn bằng /chef?tab=orders&order=ID. Đơn khách mua mở bằng /orders/ID. Các liên kết từ danh sách đơn bếp đã chuyển sang đường dẫn bếp. Đường dẫn /orders/ID cũ của đơn thuộc bếp được chuyển về khu vực bếp sau khi kiểm tra quyền sở hữu.

## Realtime và Web Push

Payload notification bổ sung scope, eventType và priority. Sự kiện notification-read làm mới danh sách và bộ đếm trên những thiết bị đang kết nối. Phía khách bỏ qua cùng notification ID khi nhận lặp trong một phiên kết nối. Khi kết nối lại hoặc trở lại trang, dữ liệu được đọc lại từ máy chủ. Sự kiện cũ trước thời điểm kết nối chỉ làm mới dữ liệu, tránh hiện lại toast cũ.

Bộ đếm có kiểm tra dự phòng mỗi 30 giây khi trang đang hiển thị. Hộp thư cũng làm mới mỗi 30 giây và khi trở lại cửa sổ. Dữ liệu hiện tại được giữ trong lúc cập nhật.

Service Worker đưa thông báo bếp về /chef/notifications và thông báo cá nhân về /notifications, chọn nhóm tương ứng rồi đánh dấu đọc và mở nội dung. Việc kiểm tra tài khoản và phiên thiết bị của hệ thống push hiện có được giữ.

Cài đặt cá nhân gồm đơn mua, tin tức, ưu đãi. Cài đặt bếp gồm đơn mới, thanh toán, nhắc đặt trước, đối soát, vận hành và sự kiện sale. Lưu một nhóm cài đặt giữ nguyên tùy chọn của vai trò còn lại. Tin chung kiểm tra quyền nhận ở cả hai phía, chỉ tạo một lượt gửi trên thiết bị. Quyền Web Push của trình duyệt dùng chung cho thiết bị, nút Tắt trên thiết bị có tác dụng với cả hai vai trò. Tắt một loại thông báo không xóa lịch sử.

## Triển khai

1. Sao lưu database và chạy migration 018 trên database production bằng quy trình migrate đang dùng của dự án.
2. Deploy bản web và dịch vụ realtime cùng phiên bản mã nguồn này.
3. Kiểm tra hai đường dẫn bằng tài khoản chef vừa mua vừa bán. Kiểm tra push trên thiết bị đã cấp quyền.
4. Không cần biến môi trường mới. Dùng cấu hình WebSocket và VAPID hiện tại.

Runtime có thể tạo hai bảng mới khi cần. Chạy migration trước khi đưa bản mới lên production sẽ phân loại dữ liệu lịch sử sẵn và tránh thao tác tạo bảng trong lượt truy cập đầu.

## Kiểm thử

- npm run test:notifications chạy các tình huống dữ liệu, quyền, phân trang, broadcast và tùy chọn push bằng database fixture riêng trên MySQL local.
- npm run test:notifications:browser cần TEST_BASE_URL, DATABASE_URL của cùng môi trường local và PLAYWRIGHT_MODULE trỏ tới Playwright khi chưa cài vào dự án. Test tạo các tài khoản, đơn và thông báo riêng rồi dọn dữ liệu.
- npm run test:push:worker kiểm tra mở đúng hộp thư từ push, nhóm đối soát, khuyến mãi và xác nhận tài khoản.
- test:sepay kiểm tra các luồng thanh toán và hoàn tiền hiện tại sau khi thay cơ chế gửi thông báo.

Các kiểm thử tự động mô phỏng trình duyệt mobile. Chưa thay thế kiểm tra Web Push trên thiết bị iOS/Android thật. Chưa chạy trực tiếp trên TiDB production.

## Kết quả kiểm thử triển khai

- TypeScript và build production đạt trên bản sao QA riêng.
- 41 kiểm tra dữ liệu thông báo đạt, gồm sở hữu đơn, quyền vai trò, phân trang 105 tin, dữ liệu cũ, migration chạy lặp, trạng thái đã đọc và tùy chọn push riêng.
- 47 unit test hiện tại và 3 kiểm tra Service Worker đạt.
- Bộ kiểm thử Web Push và hồi quy SePay, đối soát, hoàn tiền đạt.
- Trình duyệt kiểm tra tài khoản vừa mua vừa bán, hai cửa sổ cùng tài khoản nhận WebSocket thật, badge độc lập, toast chuyển vai trò, đọc đồng bộ, quay lại đúng tab và vị trí cuộn, tải 105 thông báo, mở tin ngoài trang đầu.
- Không phát hiện lỗi JavaScript hoặc tràn ngang tại các chiều rộng 320, 390, 768 và 1280 px trong hai hộp thư.
- Kiểm thử dùng dữ liệu fixture local. Chưa deploy production, chưa kiểm tra push trên iPhone/Android thật hoặc TiDB production.
