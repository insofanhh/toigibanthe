# Làm mới dữ liệu và phục hồi truy vấn đọc

## Hoạt động phía trình duyệt

ClientLoadCache dùng chung một request cho mỗi khóa dữ liệu khi nhiều thành phần, polling hoặc sự kiện focus cùng đọc. Lượt làm mới sau thay đổi dữ liệu sẽ chờ request hiện tại kết thúc, rồi đọc tiếp bằng hàm tải mới nhất. Các yêu cầu thay đổi đến trong cùng lúc được gộp thành một lượt tiếp theo. Request không còn bị hủy chỉ vì có lượt làm mới khác cùng khóa.

Các trang giữ dữ liệu đã tải trong lúc làm mới hoặc khi request nền thất bại. Dữ liệu báo cáo có requestVersion mới vẫn được đọc lại sau request cũ. invalidate, set và clear vẫn hủy request đã hết hiệu lực để dữ liệu từ phiên cũ không xuất hiện trở lại.

useLoad có hai thao tác. reload yêu cầu đọc lại sau thay đổi, revalidate dùng cho kiểm tra nền và chia sẻ request hiện tại. Polling và focus của catalog, workspace bếp và hộp thư dùng revalidate. Các thao tác, realtime và mốc thời gian nghiệp vụ vẫn yêu cầu dữ liệu mới.

RefreshTask gộp request kiểm tra phiên và bộ đếm. Kiểm tra phiên nền không tạo lại đối tượng user/chef nếu dữ liệu không đổi. Đăng nhập hoặc thay đổi tài khoản yêu cầu thêm lượt đọc nếu đang có request cũ, để bước điều hướng chờ được đúng phiên mới.

Bộ đếm thông báo chỉ hủy request khi thay đổi tài khoản hoặc thành phần bị dỡ. Thay đổi revision không tạo lại AbortController. Bộ đếm từ request bắt đầu trước thao tác đọc thông báo vẫn bị loại bằng số thứ tự kết quả. WebSocket tiếp tục làm mới dữ liệu, có polling dự phòng và cập nhật khi quay lại cửa sổ.

Các request bị hủy do đăng xuất, đổi tài khoản, đổi dữ liệu đã hết hiệu lực hoặc đóng trang vẫn là hành vi cần thiết.

## Database

Pool bật TCP keep-alive với thời gian chờ ban đầu 10 giây. Khi rows dùng pool chung để chạy SELECT/CTE chỉ đọc, mất kết nối được thử lại tối đa một lần sau 100 ms. mysql2 loại kết nối lỗi nghiêm trọng khỏi pool, lượt đọc tiếp theo nhận kết nối từ pool.

Không thử lại tự động cho exec, thao tác ghi, câu lệnh khóa, nhiều câu SQL hoặc rows dùng kết nối transaction. Lỗi sai mật khẩu, database không tồn tại, quyền truy cập và cú pháp SQL được trả về ngay. Mất kết nối kéo dài vẫn được báo lỗi sau lần thử lại.

Cơ chế retry deadlock hiện có của transaction được giữ nguyên. Thay đổi này không tạo cơ chế phát lại ghi đơn hàng hoặc thanh toán khi mất kết nối.

## Kiểm thử

- npm test kiểm tra gộp request, giữ dữ liệu, kết quả mới nhất, hủy phiên cũ, kiểm tra phiên sau đăng nhập và giới hạn thử lại truy vấn đọc.
- npm run test:refresh:browser mô phỏng request chậm, sự kiện focus/visibility liên tiếp, realtime đến giữa request, lỗi HTTP và thử lại. Chỉ chạy trên localhost/127.0.0.1, dùng API fixture.
- npm run test:checkout:guest:browser kiểm tra giỏ hàng và điều hướng thanh toán sau xác thực.
- Bộ kiểm thử thông báo kiểm tra thêm hai cửa sổ dùng WebSocket thật với database fixture local.

Không cần migration hoặc biến môi trường mới. Chưa thay đổi cấu hình production khi triển khai mã local.

## Kết quả kiểm tra

- TypeScript và build production đạt.
- 55 unit test và 41 kiểm tra tích hợp thông báo đạt.
- Kiểm thử trên bản build production với 15 sự kiện focus/visibility liên tiếp và request chậm xác nhận tối đa một request đang chạy trên mỗi API workspace, counts và auth/me. Không có request bị hủy trong tình huống này.
- Thông báo realtime đến giữa request được đọc lại đến trạng thái mới nhất. Lỗi làm mới nền giữ nguyên dữ liệu đã tải, thao tác Thử lại phục hồi được.
- Kiểm thử hai cửa sổ với WebSocket thật xác nhận badge độc lập, trạng thái đã đọc đồng bộ, phân trang 105 thông báo, tab/vị trí cuộn và quyền truy cập.
- Kiểm thử guest checkout tại 320, 390 và 1280 px xác nhận đăng nhập, đăng ký, xác minh, quên mật khẩu, tải lại và quay về đúng nhóm thanh toán.
- Lỗi mất kết nối database được tiêm vào unit test. Không chủ động ngắt kết nối TiDB production. Các kiểm thử tích hợp dùng database fixture local.
- Chưa đẩy Git hoặc triển khai production cho thay đổi này.
