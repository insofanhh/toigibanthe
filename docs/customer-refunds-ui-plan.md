# Kế hoạch đồng bộ UI đối soát và hoàn tiền của user

**Phạm vi** · Danh sách `/me/refunds`, chi tiết `/me/refunds/[id]`, các hộp thoại xác nhận và đường quay lại. Đã triển khai P0/P1 và kiểm thử tự động trên môi trường local tách biệt. Không cần migration database. Kết quả và giới hạn kiểm thử được ghi trong [báo cáo bàn giao](customer-refunds-ui-results.md).

## 1. Nhận xét từ ảnh và mã hiện tại

| Hiện trạng | Ảnh hưởng | Hướng cập nhật |
| --- | --- | --- |
| Ba tab đứng sát nhau, tab đang chọn khó nhận biết | Khó phân biệt nhóm yêu cầu | Dùng `.user-tabs` và `.selected` như trang Đơn hàng |
| Hai tag xanh cùng xuất hiện | “Chờ hệ thống” và “Khách chưa xác nhận” có mức nhấn tương đương | Một tag trạng thái chính, một dòng hướng dẫn thao tác |
| Ngôn ngữ “Khách chưa xác nhận” trên giao diện của khách | Thiếu cảm giác đây là việc người đang xem cần làm | Dùng “Bạn chưa xác nhận tiền hoàn” hoặc “Xác nhận khoản tiền bạn đã nhận” |
| Cần xác nhận nhưng chỉ có dấu mũi tên vào chi tiết | User phải tự tìm thao tác tiếp theo | Thêm nút “Xác nhận tiền hoàn” trên thẻ, mở hộp thoại chung |
| Nhiều khối lặp trong chi tiết | Thông tin về bếp, số tiền và trạng thái bị lặp | Gộp phần tóm tắt, đưa phản hồi lên đầu, thu gọn thông tin phụ |
| Các thẻ dùng `.spread` với `flex-wrap` chung | Tên dài, mã đơn và giá có thể xuống hàng lệch | Chia vùng nội dung bằng grid, kiểm soát rõ vị trí từng dòng |

`customer-refunds.tsx` đang dùng `tabs refund-tabs` với lớp `active`. CSS của `refund-tabs` mới định dạng từng liên kết, chưa có bố cục cha và kiểu active tương ứng. Trong khi đó `customer.css` đã có đầy đủ `.user-tabs` và `.selected`. Tái sử dụng thành phần này sẽ đồng bộ giao diện và xử lý nguyên nhân các tab sát nhau.

## 2. Cấu trúc màn hình danh sách

Giữ tên trang **Đối soát & hoàn tiền**. Tiêu đề theo kích thước chung của các trang user, khoảng 24–26px, độ đậm 500. Không bổ sung mô tả dài hoặc tổng số tiền của tất cả hồ sơ.

Thứ tự trên mobile được giữ nhất quán.

1. Nút Trở về, tiêu đề.
2. Tab Đang xử lý, Cần xác nhận, Lịch sử và số lượng từng nhóm.
3. Khi chọn Cần xác nhận, một dòng ngắn “Xác nhận khoản tiền bạn đã nhận từ bếp.” Không dùng banner cảnh báo cho mọi hồ sơ.
4. Danh sách thẻ yêu cầu.
5. Tải thêm khi có trang kế tiếp và trạng thái hết danh sách.
6. Thanh điều hướng dưới của user, mục Tôi tiếp tục được chọn.

Giữ mặc định hiện tại của API, ưu tiên Cần xác nhận khi có hồ sơ trong nhóm này. Khi URL đã chỉ rõ tab thì giữ tab trong URL. Không tự chuyển nhóm khi có cập nhật nền.

### Thẻ yêu cầu

| Vùng | Nội dung | Quy cách |
| --- | --- | --- |
| Đầu thẻ | Tên bếp bên trái, số tiền bên phải | Tên tối đa hai dòng, số tiền giữ nguyên một dòng |
| Dòng phụ | Mã đơn, ngày tạo yêu cầu | 11–12px, màu chữ phụ |
| Trạng thái | Một tag chính và icon nhỏ | Từ màu vàng, xanh dương, tím, xanh lá hoặc xám theo trạng thái |
| Hướng dẫn | Một câu cho biết việc đang chờ | Không dùng thêm một tag lớn “Khách chưa xác nhận” |
| Cuối thẻ | Xem chi tiết, nút Xác nhận tiền hoàn nếu hợp lệ | Nút chính bên phải. Không đặt button bên trong link bao toàn thẻ |

Ví dụ cho hồ sơ trong ảnh, nội dung sau cập nhật sẽ là tên bếp, `74.000đ`, mã đơn và ngày, tag **Cần xác nhận**, dòng “Bếp đã gửi chứng từ. Xác nhận khoản tiền bạn đã nhận.” Cuối thẻ có **Xem chi tiết** và **Xác nhận tiền hoàn**. Trạng thái hệ thống đang duyệt tiếp tục được thể hiện trong phần chi tiết.

Vùng mở chi tiết có thể là phần đầu và nội dung thẻ dưới dạng link. Hàng thao tác nằm riêng để hai thao tác không chồng vùng bấm. Khi bấm xác nhận, mở hộp thoại chọn phản hồi, không gửi yêu cầu xác nhận tiền ngay.

## 3. Ánh xạ trạng thái và câu chữ

Tách trạng thái xử lý hồ sơ với phản hồi tiền thực nhận. Dùng dữ liệu hiện có để tính phần hiển thị. Không lưu thêm trạng thái UI trong database.

| Điều kiện | Tag chính trên danh sách | Dòng phụ và thao tác |
| --- | --- | --- |
| Có tranh chấp, kể cả hồ sơ từng đóng | Đang kiểm tra lại, màu tím | “Hệ thống đang kiểm tra phản hồi của bạn.” Xem chi tiết |
| Thuộc nhóm confirm và user chưa phản hồi | Cần xác nhận, màu vàng | “Bếp đã gửi chứng từ.” Nút Xác nhận tiền hoàn |
| OPEN, đang chờ bếp | Chờ bếp xử lý, màu vàng | Hiển thị hạn xử lý nếu có. Cho phản hồi nhận tiền khi `receipt_eligible` cho phép |
| REVIEW, user đã xác nhận đủ | Chờ hệ thống duyệt, màu xanh dương | “Bạn đã xác nhận nhận đủ tiền.” Xem chi tiết |
| OPEN, user đã xác nhận đủ nhưng bếp chưa gửi chứng từ | Chờ chứng từ, màu xanh dương | “Bạn đã nhận đủ tiền. Bếp đang bổ sung chứng từ.” |
| REVIEW thuộc đối soát thông thường, không có khoản hoàn cần xác nhận | Chờ hệ thống duyệt, màu xanh dương | Không hiển thị nút xác nhận tiền hoàn |
| Đã phản hồi nhận một phần hoặc chưa nhận | Giữ trạng thái xử lý hiện tại, ưu tiên Đang kiểm tra lại nếu có tranh chấp | “Bạn báo chưa nhận tiền” hoặc “Đã nhận 20.000đ · Còn thiếu 54.000đ” theo phản hồi đã lưu |
| Quá hạn và user chưa xác nhận đủ | Giữ trạng thái chính, thêm dòng cảnh báo đỏ | “Đã quá hạn xử lý.” Hiện Nhờ hỗ trợ nếu API cho phép, hoặc “Đã báo hệ thống hỗ trợ” |
| REFUNDED hoặc RESOLVED, không có tranh chấp | Đã xử lý, màu xanh lá hoặc xám | FULL thì “Bạn đã xác nhận nhận đủ tiền”. UNKNOWN thì “Hệ thống đã duyệt hồ sơ” và giữ đường yêu cầu kiểm tra lại khi hợp lệ |

Thứ tự ưu tiên tag là tranh chấp, cần xác nhận, phản hồi đã nhận đủ nhưng còn thiếu bước xử lý, trạng thái hồ sơ. Quá hạn là thông tin bổ sung về thời hạn. Nếu user đã xác nhận đủ tiền, diễn đạt quá hạn theo việc bổ sung chứng từ hoặc duyệt hồ sơ, không tiếp tục nhắc là bếp chưa trả tiền.

`REFUNDED` là kết quả hệ thống duyệt hồ sơ. Chỉ phản hồi `FULL` mới thể hiện user đã tự xác nhận nhận đủ. Không biến thao tác xem chứng từ, mở hồ sơ, hết hạn hoặc bấm vào thẻ thành xác nhận tiền đã nhận.

Số tiền trên thẻ có nhãn truy cập “Số tiền yêu cầu”. Trong chi tiết, hiển thị “Khoản cần hoàn” nếu yêu cầu là hoàn tiền, “Số tiền đối soát” với các loại còn lại. Không cộng chung các hồ sơ vì có thể có phạm vi giao dịch khác nhau.

## 4. Trang chi tiết

Thứ tự ưu tiên nội dung được tổ chức lại.

| Khối | Cách hiển thị |
| --- | --- |
| Tóm tắt | Tên bếp, mã đơn, số tiền nổi bật 24px, tag trạng thái và hạn xử lý nếu có |
| Việc cần làm | Phản hồi tiền hoàn, trạng thái đang chờ hoặc việc cần hệ thống hỗ trợ. Chỉ một nhóm hành động chính |
| Chứng từ từ bếp | Nút Xem chứng từ, thời điểm gửi và kết quả xử lý. Không tải ảnh đầy đủ trước khi user mở |
| Tiến trình | Mở mặc định, tối đa bốn mốc gần nhất. Có Xem toàn bộ để mở lịch sử đầy đủ |
| Thông tin yêu cầu | Lý do, số điện thoại liên hệ, thời gian tạo, ghi chú được phép hiển thị. Thu gọn mặc định |
| Đơn hàng liên quan | Một hàng Xem đơn hàng |

Nếu có tranh chấp, khối phản hồi hiện tại được thay bằng thông báo hệ thống đang kiểm tra, không cho gửi thêm cùng yêu cầu. Trạng thái đã nhận đủ vẫn được giữ trong lịch sử nếu user chọn Báo nhầm.

Tiến trình dùng icon nét mảnh và đường nối đứng. Hiển thị đúng thời điểm đã có từ API, không tạo mốc nhận tiền hoặc duyệt giả định. Dùng câu “Bạn xác nhận nhận tiền”, “Bếp gửi chứng từ”, “Hệ thống duyệt” để user phân biệt người thực hiện. Nội dung ghi chú liên hệ nội bộ của admin tiếp tục được ẩn.

Không đặt thêm footer cố định trong đợt đầu. Các thao tác được đưa ngay dưới tóm tắt, tránh chồng lên thanh điều hướng dưới và bàn phím trên mobile.

## 5. Hộp thoại phản hồi

Dùng `UserSheet` đang có, padding 16–20px, khoảng cách khối 16px, vùng thao tác 44px trở lên. Khi mở hoặc đóng, giữ nguyên vị trí danh sách và trả focus về nút đã mở hộp thoại.

### Bước chọn phản hồi

Tiêu đề **Xác nhận tiền hoàn**, kèm tên bếp, mã đơn và số tiền yêu cầu. Ba lựa chọn dạng radio card.

- Đã nhận đủ tiền.
- Mới nhận một phần.
- Chưa nhận tiền.

Không chọn sẵn. Nút Tiếp tục chỉ được bật khi có lựa chọn. Một phần thì hiện input số tiền đã nhận, dùng bàn phím số. Chỉ chấp nhận lớn hơn 0 và nhỏ hơn khoản cần hoàn. Giá trị là tổng đã nhận, không phải số tiền của riêng lần chuyển gần nhất.

### Bước kiểm tra trước khi gửi

Hiện phản hồi đã chọn và số tiền liên quan. Với nhận đủ, nhắc ngắn “Chỉ xác nhận khi tiền đã vào tài khoản của bạn.” Nút gửi ghi rõ **Xác nhận đã nhận đủ**, **Gửi phản hồi nhận một phần** hoặc **Báo chưa nhận tiền**. Có nút Trở lại để chỉnh lựa chọn.

Hai bước dùng chung một lần mở sheet, không chồng hai modal. Tái sử dụng endpoint hiện tại, khóa chống gửi trùng và `expectedVersion`/`amountVersion`. Nếu hồ sơ vừa đổi số tiền hoặc phiên bản, tải lại thông tin, yêu cầu kiểm tra lại trước khi gửi. Giữ phần user đang nhập khi vẫn phù hợp với khoản tiền mới.

Khi đã gửi thành công, đóng sheet, hiện một toast và cập nhật thẻ cùng số lượng tab. Giữ nguyên tab đang xem. Nếu hồ sơ chuyển nhóm, gỡ thẻ khỏi nhóm hiện tại và hiển thị thông báo ngắn “Đã chuyển yêu cầu sang Đang xử lý” kèm liên kết xem. Không tự điều hướng sang một tab khác.

Các hành động Báo nhầm, Yêu cầu kiểm tra lại, Nhờ hỗ trợ tiếp tục tuân theo điều kiện đang có trên server. Nút không đủ điều kiện sẽ được ẩn hoặc thay bằng thông báo đang chờ, tránh lặp form đã gửi.

## 6. Kích thước và chuyển động

| Thành phần | Quy cách đề xuất |
| --- | --- |
| Khoảng cách hai bên mobile | 16px |
| Tiêu đề trang | 24–26px, weight 500 |
| Tên bếp và số tiền trên thẻ | 14–15px, weight 500 |
| Nội dung chính | 13–14px, weight 400 |
| Mã đơn, ngày, nội dung phụ | 11–12px, dùng màu chữ phụ hiện có |
| Tag | 11px, padding khoảng 4px 7px, không cố định chiều cao khi chữ dài |
| Tab | 13px, ít nhất 44px chiều cao, nền và active theo `.user-tabs` |
| Thẻ | Padding 14–16px, border-radius 12–14px, border màu `--line`, không đổ bóng lớn |
| Khoảng cách thẻ | 12px |
| Khoảng cách tab và danh sách | 16px |
| Danh sách tablet/desktop | Một cột, rộng tối đa khoảng 760px, dùng cùng nội dung mobile |

Dùng font Be Vietnam Pro và bảng màu hiện có của hệ thống. Chữ phụ nhạt phải được kiểm tra độ tương phản. Không dùng màu làm dấu hiệu duy nhất, mỗi trạng thái luôn có tên và có thể kèm icon.

Thẻ không cố định chiều cao. Bố cục thường khoảng 124–146px với hồ sơ theo dõi, 156–178px với hồ sơ có nút thao tác. Cho phép cao thêm khi tên bếp, nội dung hoặc cỡ chữ tăng. Tại 320px ưu tiên tab vừa chiều rộng, có thể giảm chữ tab xuống 12px hoặc xuống hai dòng gọn khi cỡ chữ hệ điều hành tăng. Không ép nhỏ nút để giữ một hàng.

Giữ slide trang hiện có. Đổi tab giữ trang và chỉ chuyển nội dung với opacity/translate nhẹ khoảng 160–200ms. Đóng mở khối thông tin khoảng 180–220ms. Không animate toàn danh sách khi polling. Tôn trọng `prefers-reduced-motion`.

## 7. Tải dữ liệu và điều hướng

- Tải lần đầu dùng BrandLoading đang có. Làm mới nền giữ nội dung hiện tại, lỗi nền hiện thông báo gọn kèm Thử lại.
- Khi có WebSocket hoặc quay lại trình duyệt, cập nhật lại thẻ và counts. Cơ chế dự phòng chỉ chạy khi trang hiển thị. Không thay toàn màn hình bằng loading khi có dữ liệu cũ.
- Thay Trang tiếp theo bằng Tải thêm cho API cursor hiện tại. Nối và loại trùng theo ID, giữ thứ tự đang hiển thị. Khi quay lại từ chi tiết, khôi phục tab, danh sách đã tải và vị trí cuộn theo tài khoản.
- Đi từ Cần xác nhận vào chi tiết hoặc Xem đơn rồi Trở về phải quay đúng nơi đã mở. Khi mở trực tiếp URL mà không có lịch sử nội bộ, quay về `/me/refunds` với tab phù hợp của hồ sơ.
- User A đăng xuất rồi user B đăng nhập không được thấy danh sách, counts hoặc dữ liệu sheet của A.
- Không dùng tên, số tiền hoặc trạng thái chỉ từ dữ liệu client để quyết định quyền xác nhận. Server tiếp tục quyết định điều kiện thực hiện.

## 8. Hạng mục Dev

| Mức | Việc cần làm | Điểm sửa chính |
| --- | --- | --- |
| P0 | Đồng bộ tab, typography và khoảng cách, active rõ | `customer-refunds.tsx`, `customer.css` |
| P0 | Tách thẻ theo dõi và nút thao tác, thay câu chữ hướng user | `customer-refunds.tsx`, helper trạng thái UI |
| P0 | Gộp tóm tắt chi tiết, đưa việc cần làm lên đầu | `customer-refunds.tsx`, tách biến thể customer của nội dung yêu cầu |
| P0 | Sheet phản hồi dùng chung ở danh sách và chi tiết, giữ chống trùng/version | `refund-case-actions.tsx`, `UserSheet` |
| P0 | Giữ counts, phân nhóm, quay lại và nội dung nền đúng | `customer-refunds.tsx`, cache theo user/tab |
| P1 | Tải thêm, nhớ danh sách và scroll, trạng thái rỗng/lỗi | API cursor hiện có và thành phần danh sách |
| P1 | Mở rộng lịch sử, xem bằng chứng khi cần và animation giảm chuyển động | Thành phần chi tiết customer |

Không sửa `ReceiptStatus` dùng chung theo cách thay mọi chữ “Khách” thành “Bạn”. Cần biến thể theo người xem hoặc component riêng cho customer, giữ nguyên câu chữ phù hợp ở Chef và Admin. CSS thay đổi phải nằm trong phạm vi customer refunds, không đổi `.panel`, `.spread` hoặc `.status` toàn hệ thống.

Dữ liệu API hiện tại đủ để triển khai phần trọng tâm. Không cần migration database. Nếu muốn thêm avatar bếp hoặc ảnh món trong giai đoạn sau, Dev chỉ bổ sung các trường đọc phù hợp. Đợt này tập trung tên bếp, mã đơn, số tiền và thao tác.

## 9. Bộ test cho Tester

| Mã | Tình huống | Kết quả cần đạt |
| --- | --- | --- |
| R01 | 0/3/0 như ảnh, chọn từng tab | Tab vừa chiều rộng, active rõ, counts đúng, trạng thái rỗng đúng nhóm |
| R02 | Tên bếp dài, số tiền lớn, 99/100/1.001 hồ sơ | Không đè số tiền, không tràn trang, nhãn truy cập đọc đúng số |
| R03 | Bếp đã gửi chứng từ nhưng user chưa phản hồi | Cần xác nhận có CTA rõ, không hiển thị “Khách chưa xác nhận” |
| R04 | Chọn nhận đủ, một phần, chưa nhận rồi gửi | Nội dung tóm tắt đúng, API đúng lựa chọn, mỗi lần thành công một yêu cầu |
| R05 | Không chọn, 0, âm, bằng/vượt số tiền cần hoàn | Không gửi được, validation sát trường và có khoảng cách |
| R06 | Bếp/admin cập nhật phiên bản hoặc số tiền khi sheet đang mở | Không gửi bằng dữ liệu cũ, kiểm tra lại số tiền, không xác nhận nhầm |
| R07 | Bấm gửi nhanh hai lần, mất mạng, thử lại | Chống trùng, không nhân lịch sử, giữ thông tin nhập hợp lệ |
| R08 | Đã nhận đủ, bếp chưa gửi chứng từ hoặc admin chưa duyệt | Giải thích đúng việc đang chờ, không tạo lại form xác nhận đủ |
| R09 | Admin duyệt khi user chưa xác nhận | Lịch sử không được tự ghi “Bạn đã nhận đủ”, vẫn có quyền kiểm tra lại nếu hợp lệ |
| R10 | Nhận một phần, chưa nhận, tranh chấp, Báo nhầm | Tag và dòng phụ đúng, không thể tạo yêu cầu trùng, lịch sử được giữ |
| R11 | Quá hạn với UNKNOWN và FULL | Nội dung phân biệt chưa nhận với chờ chứng từ/duyệt, không nhắc trả tiền lại khi đã nhận đủ |
| R12 | Yêu cầu đối soát không có tiền hoàn hoặc chưa đủ điều kiện | Không hiển thị nút xác nhận nhận tiền sai loại |
| R13 | Mở chi tiết, Xem đơn, xem chứng từ, Trở về | Giữ đúng tab, danh sách đã tải và vị trí cuộn |
| R14 | Tải thêm, dữ liệu cập nhật sát lúc tải, hết danh sách | Không trùng thẻ, không mất thẻ đã tải, thông báo kết thúc đúng |
| R15 | Cập nhật realtime, polling và lỗi tải nền | Không nháy trang, không tự đổi tab, không mất nội dung sheet |
| R16 | Đóng bằng Để sau, nút X, Back, bấm nền khi cho phép | Khôi phục cuộn trang và focus. Đang gửi thì không đóng gây gửi lại |
| R17 | User khác, đổi tài khoản, bị khóa, link hồ sơ không tồn tại | Không lộ dữ liệu, thông báo lỗi và hướng quay lại rõ |
| R18 | Mobile 320/390/430px, tablet, desktop, chữ lớn và bàn phím | Không tràn, không che nút, thao tác đủ vùng bấm |
| R19 | Reduced motion và điều hướng bằng bàn phím/trình đọc màn hình | Hiển thị đúng active, trạng thái có chữ, sheet quản lý focus đúng |
| R20 | Mở hồ sơ cùng trạng thái ở Chef/Admin sau khi đổi customer UI | Nội dung và quyền thao tác của Chef/Admin không bị thay đổi |

## 10. Điều kiện bàn giao

Dev triển khai P0 trước, kiểm tra với bộ trạng thái thực từ API và đối chiếu bản xem trước `customer-refunds-ui-preview.html`. Sau đó triển khai P1 trong cùng đợt để luồng quay lại và tải thêm hoàn chỉnh.

Tester nghiệm thu R01–R20, chạy lại các bài tích hợp refund receipt và notification scopes đã có, cùng typecheck và build production. Kiểm thử thực tế trên Safari iOS và Chrome Android trước khi coi bản mobile đã được nghiệm thu trên thiết bị. Không xác nhận giao dịch ngân hàng thật để thử giao diện.
