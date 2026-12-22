# UI khách hàng trên mobile

Triển khai dựa trên báo cáo User tại .local/user-ux/output/pdf/Bao-cao-UX-User.html.

## Trang và thao tác

- Home thu gọn biểu tượng và địa chỉ vào một hàng trên mobile, giữ tìm kiếm, bản đồ và bốn bữa. Tránh lặp các món đầu tiên của Gần bạn trong Nên thử. Không đưa tab ngày trở lại Home.
- Thẻ món bán ngay dùng dấu cộng. Món chỉ đặt trước dùng biểu tượng lịch và hiển thị giờ đầu tiên còn nhận. Món có cả hai cách vẫn thêm ngay bằng dấu cộng, có nút đặt trước riêng trong chi tiết.
- Chi tiết món giữ ảnh, giá, đánh giá, thành phần và thông tin bếp. Nút đặt món cố định phía trên thanh điều hướng mobile.
- Chọn lịch dùng bảng ở đáy, lựa chọn ngày nếu có hai ngày, mở từng bữa. Giá và tồn ghi một lần theo bữa. Khung tự động không có hạn mức riêng. Khách phải chọn giờ, có số lượng và lịch tóm tắt trước khi thêm. Đổi ngày bỏ lựa chọn giờ cũ.
- Giỏ có nhiều nhóm yêu cầu chọn nhóm trước khi tiếp tục. Một nhóm được chọn sẵn. Mỗi nhóm giữ bếp, bữa, ngày, chế độ và khung riêng. Nhóm khác còn trong giỏ sau khi tạo đơn.
- Xác nhận hiển thị địa chỉ và người nhận đã lưu. Chỉ mở ô sửa khi thiếu dữ liệu hoặc khách bấm sửa. Ghi chú thu gọn, mã giảm giá mở bảng chọn của đúng bếp. Tổng tiền và nút tạo đơn cố định ở đáy, thay thanh điều hướng.
- Báo giá tính lại khi đổi số lượng, địa chỉ, giờ hoặc voucher. Giá món khác giỏ hoặc tổng thay đổi cho cùng dữ liệu đầu vào yêu cầu khách xác nhận. Thay đổi voucher chủ động được tính lại mà không thêm bước xác nhận giá. Máy chủ vẫn kiểm tra expectedTotal trước khi tạo.
- NeedLogin đưa đường dẫn đầy đủ vào next, dùng chung cho email, Google và xác minh email. Giỏ được lưu trên thiết bị. Xác minh ở thiết bị khác không mang giỏ sang.
- Mã yêu cầu và dữ liệu lần gửi được lưu trong sessionStorage theo tài khoản và nhóm. Khi mất phản hồi, tải lại sẽ tra đơn theo mã. Thử lại dùng cùng dữ liệu và mã. Chỉ xóa nhóm sau khi biết mã đơn thành công. Máy chủ giữ cơ chế idempotency và khóa tồn hiện có.
- Đơn hàng có Đang đặt, Đặt trước và Lịch sử, mỗi đơn thuộc một mục. Đơn chưa trả tiền vẫn nằm trong Đang đặt dù hẹn ngày mai. Đơn đã trả còn chờ bữa nằm trong Đặt trước. Đơn hủy, từ chối, hết hạn và hoàn thành nằm trong Lịch sử. Đã giao vẫn chờ khách xác nhận trong Đang đặt. Danh sách chia trang 20 đơn và đếm trên toàn bộ dữ liệu.
- Thẻ đơn giữ ảnh, số phần, món, bếp, giá và mã ngắn. Có Thanh toán kèm đếm ngược, Xem tuyến, Đã nhận món hoặc Đặt lại theo trạng thái.
- Chi tiết khi chờ tiền ưu tiên số tiền, hạn trả, QR và thông tin chép. Khi đã trả, ưu tiên trạng thái và lịch. Tiến trình luôn hiển thị, giữ animation hiện có. Chạm từng mốc để xem thời gian và lịch sử của mốc đó.
- Chỉ kết quả máy chủ mới chuyển trạng thái thanh toán. Báo chuyển thủ công chỉ gửi thông tin cho chef kiểm tra. QR bị ẩn khi hết hạn hoặc cần đối soát. Bản đồ ghi rõ vị trí xe minh họa, chưa phải GPS người giao.
- Hủy và nhận sớm dùng bảng xác nhận có lịch và tác động. Quyền hủy, thời gian chuẩn bị, xuất phát và giao vẫn kiểm tra ở máy chủ. Luồng bằng chứng và admin xét duyệt giữ nguyên.
- Đánh giá sau hoàn thành dùng năm nút sao, không chọn sẵn. Giữ danh sách món và nhận xét. Đặt lại vẫn kiểm tra điều kiện rồi mở chi tiết món.
- Thích kiểm tra khả năng nhận đặt cho toàn bộ mã món đã lưu, độc lập với trang đầu của catalog. Món còn nhận được tải thêm theo trang, phần chưa có lịch phù hợp thu gọn.
- Thông báo có Đơn hàng, Tin tức, Ưu đãi. Khi chưa chỉ định tab và có tin đơn chưa đọc, ưu tiên Đơn hàng. URL giữ tab sau khi đọc và quay lại. Giữ cơ chế trừ đúng một lần và số chưa đọc theo nhóm.
- Tôi chia nhóm địa chỉ, voucher, cài đặt, trợ giúp và vai trò. Cài đặt thu gọn bảo mật, thông báo thiết bị và xóa tài khoản. Quyền xóa của admin giữ khóa. Địa chỉ mặc định phân biệt với địa chỉ đang giao.
- Trợ giúp bổ sung nhóm giao, đặt trước và tiền chưa cập nhật. Nội dung chính sách vận hành hiện có vẫn cần chủ sản phẩm hoàn thiện trước khi mở bán công khai.

## API và dữ liệu

Không có migration hoặc biến môi trường mới.

- GET /api/orders/list?tab=current|preorder|history&page=1 chỉ trả đơn của tài khoản đăng nhập. Mặc định ưu tiên mục có việc, giới hạn trang hiện có.
- GET /api/orders/attempt?key=UUID tra đơn theo tài khoản và mã yêu cầu. Không trả đơn của tài khoản khác.
- GET /api/catalog thêm sort=near|price|rating, maxPrice và receiving=all|regular|preorder. Bộ lọc và sắp xếp chạy trước khi chia trang các sản phẩm. Vẫn trả các bữa của mỗi món đã chọn.
- GET /api/favorites?lat=...&lng=... thêm availableIds cho toàn bộ món đã lưu tại vị trí hiện hành.
- GET /api/vouchers trả chef_id và mức giảm, bỏ mã tài khoản đã dùng.

Bảng chọn User, chọn lịch, đánh giá món và popup dùng khóa cuộn chung để không làm kẹt trang sau khi đóng hoặc áp dụng. CSS khách hàng nằm trong src/app/customer.css. Các màn hình vận hành Chef và Admin có phạm vi riêng.

## Kiểm thử

- npm run typecheck, npm test, npm run build.
- npm run test:customer-workspace tạo database riêng trên MySQL local. Kiểm tra hơn 100 đơn, phân loại không trùng, quyền sở hữu, bộ lọc/sắp xếp trước chia trang, hơn 100 món yêu thích và thay đổi tồn.
- npm run test:preorders kiểm tra lịch, tồn đồng thời, snapshot, hủy, hết hạn, qua ngày và thực đơn gộp.
- npm run test:sepay dùng TEST_BASE_URL trỏ đến máy chủ có cùng database và AUTH_SECRET. Kiểm tra xác nhận tiền, yêu cầu hoàn tiền, bằng chứng, admin duyệt, đánh giá, đặt lại và đọc thông báo.
- npm run test:preorders:browser dùng fixture API để kiểm tra giao diện lịch, nhiều nhóm, báo giá, qua ngày, xuất bản bữa và bố cục. Cần PLAYWRIGHT_MODULE nếu Playwright nằm ngoài node_modules của dự án.

Vòng kiểm thử hai vai trò dùng một bản build production local và MySQL riêng cổng 3328. Không có thanh toán ngân hàng thật hoặc thay đổi dữ liệu production. Ảnh và nhật ký nằm trong .local/qa-retest/user-ux. Mô phỏng trình duyệt mobile không thay thế kiểm thử Safari iOS hoặc Chrome Android trên thiết bị thật.
