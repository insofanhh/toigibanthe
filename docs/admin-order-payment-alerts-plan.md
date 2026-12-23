# Badge Đơn hàng và Đối soát cho admin

**Trạng thái** · Đã triển khai và hoàn tất kiểm thử MySQL, trình duyệt cùng build production. Xem kết quả trong `admin-order-payment-alerts-results.md`. Migration 024 đã áp dụng trên MySQL local và xác minh trên TiDB production.

## 1. Trải nghiệm cần đạt

Admin đang xem Tổng quan có thể nhận biết ngay có đơn mới hoặc hồ sơ đối soát vừa thay đổi. Dùng kiểu badge đỏ, chữ trắng và hiệu ứng số như Users và Chefs. Giữ nguyên icon túi hàng và ví hiện tại.

| Mục | Khi mở rộng | Khi thu gọn | Toast khi admin mở mục |
| --- | --- | --- | --- |
| Đơn hàng | **+3 đơn** | **+3** | Có 3 đơn hàng mới |
| Đối soát | **+2 hồ sơ** | **+2** | Có 2 hồ sơ đối soát mới hoặc vừa cập nhật |

- Bằng 0 thì ẩn hẳn. Từ 100 trở lên hiển thị **99+**, đọc số chính xác trong toast, tiêu đề khi rê chuột và nhãn cho trình đọc màn hình.
- Trên điện thoại giữ dải tab cuộn ngang, không cắt badge, không tự cuộn khi có tin. Khi chọn tab, cuộn vừa đủ để thấy mục đang chọn. Khi có tin ở tab ngoài màn hình, toast vẫn xuất hiện.
- Badge là số mục **chưa xem của từng admin**. Mở tab không đổi trạng thái đơn, không duyệt chứng từ, không xác nhận hoàn tiền và không xóa cảnh báo quá hạn. Bộ lọc Cần can thiệp, Quá hạn và Chờ duyệt tiếp tục phản ánh công việc thực tế.
- Khi một nhóm có nhiều sự kiện trong khoảng 1 giây, gộp thành một toast và hiển thị tổng chưa xem của nhóm. Tách khóa toast cho từng mục. Nếu đã có toast chi tiết từ cùng sự kiện, chỉ cập nhật badge. Khi mở tab, dùng lại toast cùng khóa để tránh xếp hàng hai tin giống nhau.

## 2. Quy tắc đếm đề xuất

| Sự kiện đã lưu thành công | Đơn hàng | Đối soát |
| --- | --- | --- |
| Tạo đơn giao ngay, đặt trước trong ngày hoặc ngày mai, kể cả chờ chuyển khoản | +1 theo order_id | Không đổi |
| Bấm đặt hai lần với cùng khóa yêu cầu, tải lại QR, thanh toán, nhận đơn, bắt đầu nấu, giao, hoàn thành | Không tăng lại | Không đổi |
| Bếp chậm phản hồi | Giữ cảnh báo vận hành hiện có, không cộng đơn thứ hai | Chỉ cộng nếu phát sinh hồ sơ |
| Hủy đơn chưa thu tiền và không có hồ sơ | Không cộng thêm | Không cộng |
| Hủy đơn đã thu tiền, khách gửi yêu cầu hợp lệ hoặc SePay tạo giao dịch cần kiểm tra | Không cộng thêm | +1 theo payment_exceptions.id hiển thị cho admin |
| Bếp gửi bằng chứng, khách xác nhận nhận đủ / một phần / chưa nhận, mở tranh chấp, yêu cầu hỗ trợ, quá hạn hoặc đến hẹn liên hệ | Không đổi | Cập nhật hồ sơ. Chỉ tăng nếu admin đã xem phiên bản trước |
| Admin ghi chú, nhắc bổ sung số, gửi cảnh báo, mở chi tiết, đổi bộ lọc | Không đổi | Không tạo tin mới cho chính thao tác này |
| Hồ sơ đóng, hết tranh chấp | Không đổi | Gỡ cảnh báo chưa xem của hồ sơ đã đóng cho mọi admin. Lưu lịch sử |
| Tranh chấp mới sau khi hồ sơ đã đóng | Không đổi | Hiện lại một lần nếu hồ sơ được mở để kiểm tra |

Đơn hàng đếm theo lúc tạo thành công. Đơn đã hủy vẫn là một đơn đã tạo trong lịch sử, không tự cộng hay trừ theo các bước vận hành. Đối soát đếm theo hồ sơ, vì một đơn có thể phát sinh nhiều giao dịch cần kiểm tra độc lập. Chỉ lấy hồ sơ thỏa điều kiện hiển thị của `listAdminPaymentExceptions`. Một đơn mới bị hủy sau thanh toán có thể làm tăng cả hai badge vì hai mục theo dõi hai đối tượng khác nhau.

**Ví dụ nghiệm thu** · Admin A và B thấy một hồ sơ mới. A mở Đối soát và thấy badge về 0, B vẫn thấy 1. Bếp gửi bằng chứng, A và B cùng thấy 1. Khách xác nhận trước khi hai người xem lại, cả hai vẫn thấy 1. Khi admin duyệt xong và hồ sơ không còn tranh chấp, cả hai về 0.

## 3. Chính xác thời điểm đánh dấu đã xem

1. Khi vào dashboard, đọc số hiện tại. Nếu tab tương ứng chưa mở, giữ badge cho đến khi admin xem. Không phát lại từng toast lịch sử khi kết nối lại.
2. Mở trực tiếp mục từ thanh điều hướng, chụp danh sách ID và phiên bản đang chưa xem. Sau khi dữ liệu mặc định tải thành công và trang đang hiển thị, báo tổng trong toast và ẩn badge ngay, lưu trạng thái nền. Không yêu cầu bấm Đã xem. Không xóa badge nếu trang lỗi hoặc admin đã rời tab trước khi tải xong.
3. Mở từ liên kết tới một đơn hoặc hồ sơ cụ thể chỉ ghi nhận đối tượng đó. Tại màn hình có bộ lọc hạn chế, chỉ ghi nhận các mục khớp đang hiển thị. Giữ số còn lại trên tab và cho phép bấm lại mục để về danh sách mặc định. Với Đơn hàng, kiểm tra cả khoảng ngày, bếp và trang lọc. Với Đối soát, kiểm tra cả chef, order, request và bộ lọc trạng thái.
4. Khi admin đang xem danh sách mặc định và có tin mới, làm mới dữ liệu nền, hiện toast một lần và đánh dấu phần vừa tải thành công. Nếu tab trình duyệt đang ẩn, chờ đến khi quay lại. Không làm mất bộ lọc, vị trí cuộn, hộp thoại hay ghi chú đang nhập.
5. Nếu lưu đã xem thất bại, lấy lại số thật, khôi phục badge và cho phép Thử lại. Không được để phản hồi cũ ghi đè dữ liệu mới. Thiết bị khác của cùng admin đồng bộ sau khi lưu, tài khoản khác giữ trạng thái độc lập.

## 4. Hạng mục Dev

### Dữ liệu và phát sự kiện

- Tham chiếu `src/lib/admin-registration-alerts.ts` và `src/lib/admin-chef-application-alerts.ts`. Đề xuất migration tiếp theo `024_admin_activity_alerts.sql` cho MySQL/TiDB. Kiểm tra lại số thứ tự khi triển khai. Không đánh dấu hàng loạt dữ liệu lịch sử là mới.
- Bảng `admin_activity_alerts` có `id`, `admin_id`, `kind` (orders hoặc payments), `entity_id`, `revision`, `seen_at`, `updated_at`. Khóa duy nhất theo admin, loại và đối tượng. Tạo chỉ mục cho truy vấn chưa xem theo admin, loại, thời gian và ID. Mỗi thay đổi hợp lệ tăng revision và đặt seen_at về NULL trên cùng bản ghi.
- Chỉ phát khi thực sự tạo đơn hoặc chuyển trạng thái nghiệp vụ. Dùng khóa sự kiện ổn định từ lần ghi nguồn, chống xử lý lại kể cả sau khi đã đọc. Khóa duy nhất theo đối tượng chưa đủ chống phát lại sự kiện cũ. Dùng khóa idempotency sẵn có hoặc bảng ghi sự kiện đã xử lý nếu nguồn chưa bảo đảm. Ghi cập nhật và `realtime_outbox` trong cùng giao dịch, gửi cho admin đang hoạt động. Nếu rollback thì không có badge.
- Đơn hàng nối sau sự kiện `PLACED` trong `src/lib/orders.ts`. Không đếm từ lượt tải trang hoặc từ bảng analytics. Đối soát nối vào `payment-request-store.ts`, `payment-requests.ts`, `sepay-webhook.ts`, `refund-cases.ts` và `refund-reminders.ts`. Rà cả nhánh tái sử dụng hồ sơ khi đơn hủy và nhánh SePay tạo ngoại lệ trực tiếp. Tránh phát hai lần từ thao tác nghiệp vụ và thông báo đi kèm.
- Khi đóng hồ sơ, chỉ đánh dấu hết hiệu lực nếu phiên bản và trạng thái hiện tại vẫn khớp. Một tranh chấp mới đến sau đó phải tạo được cảnh báo mới. Không liên kết trạng thái này với `notifications.is_read` của khách hoặc bếp.

### API, realtime và giao diện

- Đề xuất một GET `/api/admin/activity-alerts` trả hai nhóm gồm tổng chính xác, các cặp ID và revision chưa xem cùng thông tin phân trang. POST cùng đường dẫn nhận một loại và danh sách cặp ID, revision, trả số còn lại. Dùng phiên đăng nhập để xác định admin. Chặn tài khoản chưa đăng nhập, sai vai trò, bị khóa và ID ngoài phạm vi.
- Đọc tổng và lô ID nhất quán. Khi lưu, lọc theo admin, loại, ID, revision và seen_at còn trống. Nếu phiên bản đã đổi, bỏ qua bản cũ. Giới hạn 500 mục mỗi lần. Với hơn 500, lấy hết các lô của lần mở bằng mốc phân trang ổn định trước khi xác nhận, chỉ hiện một toast. Không dùng lệnh cập nhật toàn bộ theo thời điểm POST.
- Tận dụng WebSocket hiện có trong `src/components/providers.tsx`. Khi có thay đổi hoặc đã xem, đồng bộ số từ server. Gộp sự kiện sát nhau và bỏ phản hồi cũ. Khi mất kết nối, dùng một lần kiểm tra chung cho hai mục mỗi 5 giây khi trang hiện, tránh yêu cầu chồng nhau. Đồng bộ khi kết nối lại hoặc chuyển về trang.
- Tái sử dụng cách hiển thị của `src/components/admin-registration-alerts.ts`, `dashboard.tsx` và `.admin-registration-badge` trong `globals.css`. Tách phần vẽ badge dùng chung cho bốn mục. Không nhân đôi luồng làm mới toàn dashboard, không gắn bộ hẹn giờ riêng cho từng badge mới. Giữ nguyên hành vi Users và Chefs.
- Gắn trạng thái tải thành công của `admin-orders.tsx` và danh sách `payments` trong `dashboard.tsx` với việc đánh dấu đã xem. Cập nhật nhãn truy cập và tooltip. Đổi tài khoản phải xóa số cũ khỏi bộ nhớ hiển thị. Không gửi số điện thoại, địa chỉ, bằng chứng hoặc ghi chú nội bộ trong sự kiện badge.

## 5. Bộ kiểm thử bàn giao

Chuẩn bị hai admin A/B, hai cửa sổ của A, một khách và một bếp. Dùng DB kiểm thử riêng và webhook mô phỏng. Mỗi ca ghi số trước và sau tại API, giao diện, số toast và trạng thái nghiệp vụ.

| Mã | Thao tác | Kết quả cần đạt |
| --- | --- | --- |
| B01 | Chạy migration hai lần trên DB có lịch sử | Không lỗi, không phát thông báo hàng loạt |
| B02 | Tạo lần lượt đơn giao ngay, đặt trước hôm nay, đặt trước ngày mai | Đơn hàng +3, Đối soát 0 |
| B03 | Gửi trùng yêu cầu đặt, thanh toán lặp, chuyển đến hoàn thành | Mỗi đơn chỉ tăng một lần |
| B04 | Tạo đơn thất bại, hết suất hoặc rollback | Không lưu badge hay sự kiện thừa |
| B05 | Hủy chưa thu tiền, sau đó hủy một đơn đã thu tiền | Chỉ đơn có hồ sơ hoàn tiền tăng Đối soát |
| B06 | Tạo yêu cầu thủ công và ngoại lệ SePay, phát lại cùng webhook | Hai hồ sơ độc lập tăng hai, phát lại không tăng |
| B07 | Một hồ sơ nhận bằng chứng rồi khách phản hồi khi chưa xem | Chỉ một badge, dữ liệu là phiên bản mới nhất |
| B08 | Xem xong rồi khách báo chưa nhận hoặc hồ sơ quá hạn | Hiện lại một lần, tác vụ định kỳ chạy lại không tăng |
| B09 | A mở Đơn hàng rồi Đối soát | Toast đúng số, chỉ ẩn badge tương ứng, không đổi trạng thái nghiệp vụ |
| B10 | Cửa sổ thứ hai của A và tài khoản B đang mở | Hai cửa sổ A đồng bộ, B độc lập |
| B11 | Đang lưu đã xem thì đến đơn khác hoặc bản mới của cùng hồ sơ | Lệnh cũ không xóa cập nhật mới |
| B12 | Mở liên kết chi tiết, lọc theo bếp, trạng thái hoặc ngày | Không đánh dấu mục ngoài phạm vi, trở lại danh sách mặc định thấy phần còn lại |
| B13 | Tab ẩn, mất WebSocket, kết nối lại, nhận trùng hoặc đảo thứ tự | Số khớp DB, không lặp toast, không đánh dấu khi tab ẩn |
| B14 | Lỗi tải danh sách, lỗi POST, thử lại và tải lại trang | Không mất số, không tự lặp yêu cầu lỗi, thử lại thành công thì lưu bền |
| B15 | Admin duyệt đóng hồ sơ, sau đó khách mở tranh chấp | Cả A/B hết badge cũ, có lại đúng một hồ sơ |
| B16 | Admin gửi nhắc số, thêm ghi chú hoặc cảnh báo bếp | Không tự tăng hai badge, nhắc số vẫn vào Hệ thống của bếp |
| B17 | Đăng xuất, đổi tài khoản, thu hồi quyền, gửi ID của B từ phiên A | Không lộ số cũ, API chặn truy cập trái quyền, B không bị thay đổi |
| B18 | Kiểm tra 0, 1, 99, 100, 501 và 1.001 mục | Ẩn đúng lúc, 99+ đúng ngưỡng, đọc đủ theo lô, không bỏ sót hoặc lặp toast |
| B19 | Mobile 320/390px, tablet 768px, desktop mở và thu menu, dùng bàn phím | Badge rõ, không che icon, nhãn đọc đúng số, không tràn |
| B20 | Có đồng thời Users, Chefs, Đơn hàng, Đối soát khi đang nhập ghi chú | Bốn badge độc lập, không nháy trang, mất nội dung hay reset bộ lọc |
| B21 | Mở tab đúng lúc tin mới tới, giữ tab đang xem và tạo thêm tin | Chỉ xác nhận sau khi dữ liệu mới tải xong, không báo hai lần cho cùng lượt |

## 6. Điều kiện phát hành

1. Dev viết kiểm thử đơn vị cho quy tắc đếm, chống trùng, giới hạn 99+ và xử lý phiên bản. Kiểm thử tích hợp MySQL cho giao dịch, phân quyền, cạnh tranh và phân lô. Tester chạy B01–B21 trên môi trường thử nghiệm, gồm kiểm tra migration trên TiDB thử nghiệm.
2. Đề xuất mục tiêu khi kết nối ổn định là hiển thị trong 2 giây qua WebSocket và trong 10 giây khi dùng cơ chế dự phòng. So sánh số yêu cầu mạng trước và sau, không phát sinh hai vòng kiểm tra riêng.
3. Chạy typecheck, unit test, kiểm thử trình duyệt và build production. Lưu bằng chứng cho hai kích thước màn hình, hai admin và tình huống mất mạng. Chỉ phát hành khi không còn lỗi mất hoặc đếm trùng thông báo, sai quyền hay ảnh hưởng luồng đặt và hoàn tiền.
4. Triển khai migration trước, bật tính năng sau. Theo dõi lỗi ghi sự kiện, độ trễ và tải DB. Nếu có sự cố, tắt cả ghi và hiển thị badge mới, giữ dữ liệu để đối chiếu và giữ nguyên Users, Chefs cùng các thông báo nghiệp vụ hiện có.
