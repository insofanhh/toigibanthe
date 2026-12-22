# Đặt trước theo bữa

## Bật và sử dụng

1. Chạy migration bằng `npm run db:migrate` với `DATABASE_URL` trỏ đúng database. Migration mới là `database/017_preorders.sql`, chỉ thêm bảng; không xóa dữ liệu cũ. Các entrypoint sử dụng tính năng cũng khởi tạo bảng theo cơ chế idempotent hiện có của dự án.
2. Admin vào **Cài đặt → Đặt trước theo bữa**, kiểm tra giờ mở bán từng bữa (phải trước giờ hết nhận), bật nhận đặt trước và lưu. Các giá trị mặc định: sáng 06:00, trưa 09:00, tối 16:00, đêm 20:00; giờ hết nhận lấy từ cài đặt bữa đang có.
3. Chef vào **Thực đơn → Ngày mai**, thêm món, chọn một hoặc nhiều bữa và nhập số suất còn nhận riêng cho từng bữa. Các bữa được lưu cùng một giao dịch; bữa không chọn vẫn giữ nguyên nếu đã có. Có thể sao chép món hôm nay sang bản nháp; thao tác này không ghi đè món ngày mai đã có và không tự đăng.
4. Trong form món của Hôm nay, có thể tick **Cho phép đặt trước món này vào ngày mai**. Khi lưu, hệ thống tạo món trong các bữa tương ứng ở tab Ngày mai và tự đăng nhận đặt trước. Số suất của hai ngày độc lập; số suất ngày mai khởi tạo theo số vừa nhập. Món đã có ngày mai giữ nguyên số suất, giá và đơn cũ. Bỏ tick không xóa thực đơn ngày mai đã tạo; chỉnh trực tiếp trong tab Ngày mai.
5. Bấm **Đăng bữa** ngay trong bữa đã có món; bấm **Tạm dừng** để ngừng nhận đơn mới. Không còn khối bốn thẻ bản nháp riêng hoặc form trạng thái. Chef không nhập khung giao hoặc giới hạn đơn từng khung. Hệ thống tự chia mỗi 1 giờ từ giờ mở bán đến giờ hết nhận; đoạn cuối ngắn hơn nếu cần. Ví dụ 06:00–11:00 tạo 06:00–07:00, 07:00–08:00…10:00–11:00.
6. Home không có tab ngày. Món hôm nay và đặt trước ngày mai nằm chung trong các section; một sản phẩm của một chef chỉ có một thẻ, gộp lựa chọn của cùng sản phẩm. Thẻ ghi rõ khi món có thể đặt trước. Khách chọn khung giao theo bữa, không tự nhập ngày.
7. Món đã mở bán hôm nay thêm thẳng vào giỏ, không chọn bữa/khung giao; nếu nhiều bữa đang mở thì ưu tiên bữa hết nhận sớm nhất. Từ chi tiết món, nút **Đặt trước** hiển thị các bữa chưa mở hôm nay và các bữa ngày mai theo từng ngày. Checkout chỉ cho đổi khung của đơn đặt trước trong cùng bữa; phải kiểm tra lại giá, tồn kho và chỗ trống. Giỏ hàng giữ các nhóm theo bếp, ngày, bữa và khung giao. Mỗi nhóm có phí giao, voucher và thanh toán riêng. Khi tạo đơn, chỉ nhóm vừa đặt được xóa khỏi giỏ.

## Quy tắc

- Có thể đặt trước bữa đã đăng nhưng chưa mở hôm nay và các bữa ngày mai theo `Asia/Ho_Chi_Minh`. Sau khi thêm món cho bữa chưa mở hôm nay, chef bấm **Đăng bữa** để nhận đặt trước. Bếp đang mở không tự biến món mới của bữa sau thành món mua ngay. API không cho chef tạo thực đơn cách nhiều ngày.
- Tab Hôm nay/Ngày mai chỉ còn ở quản trị chef. Sang 00:00 theo giờ Việt Nam, ngày phục vụ cũ của tab Ngày mai trở thành Hôm nay, tab Ngày mai trỏ sang ngày kế tiếp và trống nếu chưa tạo. Không sao chép hay reset tồn kho.
- Form món đang nhập được giữ nguyên theo ngày ban đầu khi chuyển ngày; có thông báo rõ ràng, không tự lưu sang ngày mới.
- Sang ngày mới, thực đơn trở thành hôm nay. Trước giờ mở, chỉ hiển thị món của bữa đã đăng, còn bật đặt trước ở cả bếp và hệ thống, còn suất và có khung giao hợp lệ. Đúng giờ mở, chuyển sang đặt thường. Lọc giờ mở trước khi gộp sản phẩm/phân trang; một món vẫn hiện nếu có lựa chọn đặt trước hợp lệ cho ngày mai. Chuyển chế độ được tính từ giờ server, không cần cron cập nhật trạng thái từng món.
- Giỏ đã lưu qua nửa đêm không tự chuyển ngày. Sau nửa đêm, giỏ vẫn giữ lịch đặt trước nếu chưa mở bán. Đúng giờ mở, khách phải xác nhận đổi sang giao theo thời gian chuẩn bị nếu muốn tiếp tục. Sau xác nhận, bỏ khung giờ khỏi giỏ và báo giá lại rồi mới đặt thường. Đơn đã tạo giữ nguyên ngày/khung giao, tiếp tục thanh toán tới hạn hợp lệ kể cả qua nửa đêm.
- Đặt trước và đặt thường dùng cùng `daily_menu.id`, không nhân bản/reset tồn kho lúc mở bán. Hết suất thì ẩn lựa chọn; hết tất cả lựa chọn thì ẩn thẻ. Chef tăng số suất còn nhận sẽ hiện lại nếu còn khung giao chưa kết thúc và còn giờ nhận. Khung tự động không giới hạn số đơn riêng; số suất món quyết định khả năng đặt.
- Lọc suất, khung giao, trạng thái bếp, ngày và giờ trước khi gộp/phân trang; bản đồ và danh mục bữa dùng cùng điều kiện. Một bữa hết giờ hôm nay vẫn có thể có món đặt trước ngày mai.
- Mỗi bữa/ngày có lịch riêng. Bếp đóng hôm nay chỉ tạm dừng lịch hôm nay; ngày mai không bị ảnh hưởng. Tạm dừng chỉ ngừng đơn mới; đơn đã đặt vẫn phải thực hiện hoặc xử lý hủy/hoàn tiền.
- Khung giao tự động dài 1 giờ, khung cuối dừng đúng giờ hết nhận. Khung qua nửa đêm thuộc ngày phục vụ của bữa quẩy đêm. Khung giờ chỉ dùng cho đơn đặt trước. Sau khi lịch chuyển thành hôm nay và đã mở bán, đơn mới dùng luồng giao theo thời gian chuẩn bị, không phụ thuộc chỗ trống hay trạng thái của các khung giờ cũ. Giữ suất/thanh toán không vượt giờ hết nhận hoặc giờ kết thúc khung tự động.
- Giữ suất và chỗ giao khi tạo đơn, tối đa 10 phút để thanh toán, không vượt giờ hết nhận hoặc giờ kết thúc khung tự động. Hết hạn/hủy trả suất và chỗ giao trong cùng transaction. Không trả suất của đơn đã kết thúc lần thứ hai.
- Thanh toán dùng SePay và tài khoản chef đã chốt trên đơn; webhook và xác nhận thủ công giữ luồng hiện tại. Không thu thêm tiền lúc mở bán.
- Chef được nhận đơn trước. Giờ xuất phát sớm nhất là đầu khung giao trừ thời gian di chuyển (mặc định 15 phút khi thiếu dữ liệu). Giờ chuẩn bị trừ thêm thời gian nấu lâu nhất trong đơn (mặc định 25 phút). Cả hai mốc không sớm hơn giờ mở bán. Chỉ được báo đã giao từ đầu khung. Sau khi bữa mở, khách có thể xác nhận đồng ý nhận sớm để bếp thực hiện ngay. Hệ thống lưu sự đồng ý trong lịch sử đơn và giữ nguyên khung giờ gốc. Đơn đặt trước đã nhận được khách hủy trước hạn hủy, đi kèm yêu cầu hoàn tiền theo luồng hiện tại. Sau hạn, khách vẫn có thể hủy nếu bếp trễ theo quy tắc bên dưới.
- Đổi giờ mặc định không đổi lịch đã tạo hoặc đơn cũ. Lịch trên đơn đã tạo không đổi. Khung thủ công từ phiên bản cũ được thay bằng khung tự động cho đơn mới; các bản ghi và ảnh chụp lịch trên đơn cũ được giữ nguyên. Giá mới chỉ áp dụng cho đơn mới.

## Realtime và tác vụ nền

- `catalog-changed` đi qua `realtime_outbox` và WebSocket, chỉ chứa tín hiệu tải lại danh sách, không chứa dữ liệu đơn. Client giữ cache cũ khi tải lại để tránh nháy UI.
- Frontend kiểm tra lại tại giờ mở, giờ hết nhận, giờ bắt đầu khung, nửa đêm và khi trở lại tab. Catalog cũng dùng cơ chế refresh nền hiện có cho khách chưa đăng nhập hoặc mất WebSocket.
- `processPreorderReminders` được gọi bởi service realtime và `/api/cron` hiện có, dùng khóa và `reminded_at` chống gửi trùng. Nhắc chef các đơn đã trả tiền sắp phục vụ, qua thông báo và push hiện có.
- Không có biến môi trường mới. Cần duy trì cấu hình WebSocket, push và scheduler hiện có; khi deploy phải cập nhật cả service web và realtime.

## Theo dõi

Khách có nhóm đặt trước. Bếp lọc đơn theo tiến độ và xem tổng suất từng món theo khung giao. Chờ nhận, cần nấu và đang nấu lần lượt chỉ tính đơn đã thanh toán chờ bếp, đơn đã nhận và đơn đang chuẩn bị. Đơn hoàn thành chỉ tính vào số đã bán. Admin tổng quan có số đơn cần phục vụ, số suất, giá trị đã trả và đơn quá giờ giao, cùng bảng theo ngày/bếp. Giá trị đã nhận trước được ghi rõ và không cộng thành doanh số hoàn thành.

## Bếp chưa phản hồi sau khi nhận tiền

Áp dụng cho đơn đã nhận và đã xác nhận đủ tiền qua SePay hoặc thủ công. Đơn giao ngay bắt đầu tính từ khi xác nhận đủ tiền. Đơn đặt trước tính từ mốc muộn hơn giữa lúc đủ tiền và giờ cần nấu theo lịch gốc. Việc khách đồng ý nhận sớm không rút ngắn thời hạn của bếp.

- Sau 5 phút chưa bấm **Bắt đầu nấu**, hệ thống nhắc bếp một lần.
- Sau 10 phút hoặc khi hết khung giao, tùy mốc nào đến trước, hệ thống báo khách, bếp và admin. Khách được chọn chờ hoặc hủy kèm yêu cầu hoàn tiền. Khi chỉ còn ít thời gian hoặc tác vụ chạy muộn, hệ thống gửi thẳng cảnh báo quá hạn.
- Khi hủy, hệ thống kiểm tra lại đơn trong giao dịch, trả suất và voucher, tạo yêu cầu hoàn tiền và báo admin. Bếp thực hiện chuyển tiền lại cho khách rồi gửi bằng chứng theo quy trình đối soát. Trạng thái chờ hoàn tiền không xác nhận khách đã nhận lại tiền.
- Khi bếp đã chuyển sang đang nấu, quyền hủy do chậm phản hồi kết thúc. Hệ thống không tự hủy các đơn cũ. Đơn đã nhận còn treo khi triển khai cũng được kiểm tra.

Các mốc nằm trong `src/lib/order-timing.ts`. Lịch sử nhắc và cảnh báo dùng bảng `order_events` hiện có. Dịch vụ realtime kiểm tra mỗi 30 giây khi đang chạy. Duy trì lịch gọi `GET /api/cron` mỗi phút theo README để gửi cảnh báo cả khi không có kết nối. Kết quả trả về có `kitchenReminders.reminded` và `kitchenReminders.overdue`. Trang chi tiết cũng kiểm tra bù. Quyền hủy được tính trên máy chủ ngay lúc khách xác nhận, độc lập với thời điểm gửi thông báo.

## Kiểm thử

```powershell
npm test
npm run test:preorders
npm run typecheck
npm run build
```

Integration chỉ chạy trên database local, tạo fixture riêng và dọn theo ID. Browser regression dùng `npm run test:preorders:browser`, Playwright (`PLAYWRIGHT_MODULE` nếu cài ngoài repo), app local và API mock; kiểm tra mobile không tràn, chọn bữa/khung, ngày chỉ đọc, payload checkout và chef đăng lịch.

## Tương thích dữ liệu khung giao tự động

Không cần migration mới. `delivery_slots.capacity=0` là khung tự động không giới hạn số đơn riêng; API trả `automatic: true`. Khung thủ công cũ luôn có capacity dương. Khi đọc/đăng thực đơn, hệ thống tạo khung 1 giờ theo giờ bữa, tái sử dụng ID nếu thời gian khớp và chỉ tắt khung cũ không khớp; không sửa thời gian trên `order_delivery`. Tồn kho vẫn được trừ/hoàn trong transaction của đơn.
