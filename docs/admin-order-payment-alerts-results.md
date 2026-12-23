# Kết quả triển khai badge Đơn hàng và Đối soát

Đã triển khai hai badge đỏ trên thanh điều hướng admin. Đơn hàng tăng một lần theo đơn mới. Đối soát gộp các cập nhật chưa xem của cùng hồ sơ. Số trên 99 hiển thị 99+, nhãn truy cập giữ số chính xác. Dùng chung thành phần badge cho Users, Chefs, Đơn hàng và Đối soát.

Mỗi admin có trạng thái riêng, đồng bộ giữa nhiều cửa sổ qua WebSocket. Khi kết nối mất, một yêu cầu chung kiểm tra hai nhóm mỗi 5 giây khi trang hiện. Mở danh sách hoặc chi tiết sẽ ghi nhận các phiên bản đã tải thành công. Các mục ngoài bộ lọc, khoảng ngày hoặc trang đang xem tiếp tục giữ badge. Toast gộp theo từng nhóm. Ghi chú và hộp thoại đang mở được giữ khi dữ liệu làm mới.

## Kết quả kiểm thử

| Bộ kiểm thử | Kết quả |
| --- | --- |
| Unit test toàn dự án | 104/104 đạt |
| Tích hợp badge trên MySQL | 14/14 nhóm đạt |
| Trình duyệt trên bản build production | 12/12 nhóm đạt |
| Hồi quy phân nhóm thông báo | 47/47 kiểm tra đạt |
| Hồi quy đối soát và hoàn tiền | 30/30 nhóm đạt |
| TypeScript | Đạt |
| Build production | Đạt |

Đã chạy trên MySQL 8.0.30, Node.js 24.20.0, Next.js 16.3.8 và Chromium headless. Dữ liệu thử tách riêng, dùng hai admin, hai cửa sổ cùng tài khoản, một khách và một bếp. Luồng kiểm thử đặt thật qua hàm checkout gồm giao ngay, đặt trước trong ngày và ngày mai. Webhook SePay được mô phỏng, không sử dụng giao dịch ngân hàng thật.

## Đối chiếu các ca trong kế hoạch

| Ca | Bằng chứng đã kiểm tra |
| --- | --- |
| B01 | Chạy migration lặp lại, dữ liệu lịch sử không thành tin mới |
| B02–B04 | Checkout ba loại, gửi trùng, hết suất và rollback giao dịch |
| B05–B06 | Hủy chưa thanh toán không tạo đối soát, hủy đã thu tiền tạo hồ sơ, gửi lại webhook không tăng trùng |
| B07–B08 | Bằng chứng và phản hồi gộp cùng hồ sơ, cảnh báo đến hẹn và quá hạn chỉ phát một lần theo sự kiện |
| B09–B10 | Mở tab tự ghi nhận, đồng bộ hai cửa sổ A và giữ trạng thái độc lập cho B |
| B11–B12 | Phiên bản đọc cũ không xóa cập nhật mới, trang lọc chỉ ghi nhận hồ sơ đang hiển thị |
| B13 | Nhận WebSocket thật, chặn kết nối WebSocket để kiểm tra cơ chế dự phòng dưới 10 giây, tab ẩn không tự ghi nhận |
| B14 | Giả lập POST lỗi, badge trở lại, không lặp POST tự động, Thử lại thành công |
| B15–B16 | Đóng hồ sơ gỡ badge mọi admin, mở tranh chấp tạo lại, thao tác cảnh báo của admin không tự tăng badge |
| B17 | Chặn khách, tài khoản mất quyền và ID của admin khác. Đổi admin trên trình duyệt dùng đúng số của tài khoản mới |
| B18 | Kiểm tra 99+, 1.001 mục phân trang và lưu theo lô tối đa 500, phát lại sự kiện sau khi đọc không tạo lại badge |
| B19 | 320px, 390px, 768px, 1280px và sidebar thu gọn, số chính xác trong nhãn truy cập, không tràn chiều ngang trang |
| B20–B21 | Bốn badge độc lập, giữ hộp thoại và ghi chú, hồ sơ cập nhật trong lúc đọc vẫn hiện badge phiên bản mới |

## Sửa lỗi phát hiện khi kiểm thử

- Bổ sung phép tính badge tạm thời theo phiên bản. Nếu hồ sơ vừa cập nhật trong lúc lệnh đọc cũ đang chờ, badge mới tiếp tục hiển thị.
- Khi một lô ghi nhận thất bại, giữ đúng phần còn lại để Thử lại. Không gửi lại phần đã thành công trong các lô trước.
- Giữ nguyên số điện thoại trong nhóm Hệ thống của chef cho cả tin mới và tin cũ đã bị phân loại nhầm. Cảnh báo hoàn tiền vẫn thuộc Đối soát.

## Dữ liệu và phát hành

Migration `database/024_admin_activity_alerts.sql` tạo hai bảng, không xóa hoặc thay đổi đơn, số tiền hay xác nhận của khách. Đã áp dụng và xác minh hai bảng trên MySQL local và TiDB production. Trên TiDB đã xác minh 12 cột, khóa chính tự tăng và 4 chỉ mục, đồng thời chạy lại migration thành công. Kết quả được lưu tại `.local/tidb-admin-activity-migration/result.json`.

Luồng nghiệp vụ đã kiểm thử trên MySQL, chưa chạy lại toàn bộ luồng trên TiDB production hoặc thiết bị iOS/Android thật. Kiểm tra kích thước màn hình dùng Chromium. Web và worker realtime cần phát hành cùng phiên bản mã. Có thể tạm tắt hai badge bằng `ADMIN_ACTIVITY_ALERTS_ENABLED=false`, mặc định được bật.

Mã nguồn, migration và các bài kiểm thử được đưa cùng đợt phát hành này. Thông tin kết nối database và dữ liệu thử được giữ ngoài Git.

Ảnh nghiệm thu nằm trong `.local/admin-activity-qa/screenshots/`, gồm `mobile-badges.png`, `320.png`, `390.png`, `768.png`, `1280.png`, `collapsed.png`. Kết quả trình duyệt được lưu trong `results.json` cùng thư mục.
