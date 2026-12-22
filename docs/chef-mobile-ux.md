# Giao diện chef trên mobile

## Các trang

- Thanh dưới giữ Tổng quan, Đơn hàng, Thực đơn, Thông báo và Chuyển đổi. Kho món mở từ Thực đơn, Cài đặt mở từ Tổng quan. Đường dẫn cũ vẫn dùng được.
- Đơn hàng mặc định Cần làm. Hai nhóm còn lại là Đặt trước và Lịch sử. Bộ lọc mở dạng bảng chọn, có mã đơn hoặc tên người nhận, trạng thái và ngày. Phân trang 20 đơn, đếm toàn bộ dữ liệu tại máy chủ.
- Cần làm có đơn chờ chef kiểm tra tiền thủ công, đơn PAID cũ chờ nhận, đơn đủ tiền đến giờ nấu, đơn đang nấu và đang giao. Đơn chờ SePay xác nhận nằm trong Chờ tiền. Đơn đã giao nằm trong Lịch sử, bộ lọc Chờ khách xác nhận.
- Đặt trước giữ các đơn hẹn còn hiệu lực. Đơn đến giờ nấu cũng xuất hiện trong Cần làm. Hai bộ đếm có phần trùng nhau. Có tổng hợp số suất theo món, ngày và khung giao.
- Thẻ chef ưu tiên số phần, tên món, khung giao và mã đơn. Chỉ cho nấu nhanh với đơn đã nhận, đủ tiền, đến giờ, một món, không có ghi chú hoặc yêu cầu thanh toán cần xử lý.
- Chi tiết chef đặt món, ghi chú và người nhận trước tiến trình. Nút chính cố định gần đáy. Xác nhận tiền thủ công, báo giao và từ chối đều mở bảng xác nhận. Bằng chứng đối soát giữ luồng hiện có.
- Thực đơn gộp ngày vào tab. Bữa trống và hết giờ được thu gọn. Có chỉnh số suất còn bán ngay tại bữa. Kho món có ảnh xem trước, upload ảnh và tùy chọn nhập URL trong mục mở rộng.
- Tổng quan hiển thị việc tiếp theo, yêu cầu hoàn tiền, món hết suất và doanh số hoàn thành trong ngày. Tiền thu trước được ghi riêng. Báo cáo toàn kỳ thu gọn.
- Cài đặt chia nhóm nhận tiền, vận hành và giấy tờ. Hướng dẫn SePay nằm trong mục mở rộng. Thông báo của chef mặc định mở nhóm Đơn hàng và có lối vào yêu cầu hoàn tiền.

## Máy chủ và đồng bộ

API GET /api/chef/workspace sử dụng quyền sở hữu bếp. Giờ nấu và xuất phát tính theo snapshot đơn, cùng quy tắc với orderTiming. Đơn quá khung được ưu tiên. Máy khách làm mới tại mốc nấu kế tiếp, khi trở lại ứng dụng, mỗi 30 giây và khi nhận thông báo WebSocket.

Doanh số hôm nay dùng thời điểm hoàn thành, không dùng ngày tạo đơn. Khi mở doanh số, bộ lọc Hoàn thành sử dụng cùng ngày ghi nhận. Tổng số yêu cầu hoàn tiền gồm cả đơn đã hủy và yêu cầu đang chờ hệ thống.

API POST /api/chef/stock nhận id thực đơn, số suất đã đọc và số suất mới. Máy chủ khóa bản ghi và kiểm tra lại tồn. Nếu số đã đổi vì đơn mới hoặc thao tác thiết bị khác, trả lỗi 409, giữ nguyên tồn và yêu cầu mở lại. Thay đổi có nhật ký và thông báo làm mới catalog. Không thay đổi đơn đã đặt.

Các bảng chọn dùng khóa cuộn chung với bộ chọn ngày và dropdown. Đóng hoặc áp dụng sẽ trả quyền cuộn trang. Animation tiến trình ngừng khi đơn kết thúc và tôn trọng cài đặt giảm chuyển động.

## Kiểm thử

Không cần migration hoặc biến môi trường mới.

- npm run typecheck và npm test
- npm run test:chef-workspace để kiểm tra phân loại theo giờ, quyền sở hữu, tìm kiếm, hơn 100 đơn, doanh số và cập nhật số suất đồng thời. Test tạo và xóa một database riêng trên MySQL local.
- npm run test:preorders và npm run test:sepay để kiểm tra quy tắc thanh toán, tồn kho, đặt trước và hoàn tiền.
- npm run test:preorders:browser để kiểm tra lựa chọn món, form nhiều bữa và bản đang sửa qua nửa đêm. Cần máy chủ local và Playwright.

Giao diện cần tiếp tục được quan sát với chef thật trong giờ cao điểm. Thử đơn nhiều món, ghi chú dài, tên dài, các màn 320–430 px, mất kết nối và số suất thay đổi trong lúc sửa.
