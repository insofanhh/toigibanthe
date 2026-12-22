# Topping theo món · Kế hoạch triển khai

**Trạng thái** — Đề xuất cho Dev và QA. [Mở bản mô phỏng mobile](product-toppings-preview.html) để thử vai khách và bếp. Dữ liệu trong bản mô phỏng chỉ tồn tại khi mở trang.

## 1. Kết quả cần đạt

Khách gọi được hai phần cùng món với hai cách làm khác nhau trong cùng đơn. Bếp nhìn vào danh sách là biết phải chuẩn bị phần nào. Món không có topping vẫn thêm nhanh bằng một lần chạm. Giá hiện trên nút thêm giỏ, khi xác nhận, trên QR và trong lịch sử phải khớp nhau.

**Phạm vi đề xuất cho lần đầu** — Topping tùy chọn theo từng món trong Kho món, nhiều loại trên một phần, mỗi loại chọn một lần. Bếp có thể đặt giá 0đ, tạm ngưng toàn món hoặc đánh dấu hết riêng từng bữa theo ngày. Mặc định không chọn sẵn bất kỳ topping nào. Nếu cần hai phần khác nhau, khách thêm hai cấu hình. Chưa có định lượng tồn riêng, topping dùng chung nhiều món, lựa chọn bắt buộc, combo hoặc chọn nhiều lần cùng loại. Các nhóm như kích cỡ, mức cay nên được thiết kế riêng khi có nhu cầu.

## 2. Trải nghiệm trên điện thoại

| Điểm vào | Thao tác và phản hồi |
|---|---|
| Kho món → Thêm / Sửa | Sau giá và thời gian chuẩn bị, thêm hàng thu gọn **Topping** với số loại đang bán. Chưa có thì hiện **+ Thêm topping**. Mỗi hàng chỉ cần tên và giá, có tùy chọn thêm lưu ý dị ứng. Nút **Lưu món** lưu toàn bộ một lần. |
| Thực đơn → Hôm nay / Ngày mai | Ở món có topping, mở **Topping · 2/3 đang bán**. Chạm công tắc để báo hết hoặc bán lại trong đúng bữa. Hiện rõ bữa và ngày ngay trên đầu. Lỗi lưu thì khôi phục công tắc và hiện **Thử lại**. |
| Home, tìm kiếm, yêu thích, trang bếp | Không thêm nhãn lên ảnh. Dấu **+** của món đang bán có topping khả dụng mở bảng chọn từ dưới lên. Nếu không có gì để chọn thì thêm nhanh như cũ. Món chỉ đặt trước giữ biểu tượng lịch và dẫn tới chi tiết món. |
| Chi tiết món | Giữ **Thêm vào giỏ** và **Đặt trước** theo điều kiện thực tế. Giao ngay mở thẳng bảng tùy chọn, không hỏi giờ. Đặt trước chọn ngày, bữa và khung giao có sẵn rồi hiện topping của bữa đó trong cùng bảng. |
| Bảng chọn | Tên món, giá một phần, khung giao nếu có, tiêu đề **Thêm topping · Không bắt buộc**. Mỗi hàng có ô chọn, tên, giá cộng thêm hoặc **Miễn phí**. Bấm cả hàng được. Mục đã hết xếp cuối, ghi **Hết** và khóa chọn mới, vẫn cho bỏ lựa chọn cũ. Giữ thanh dưới với bộ đếm **Số phần** và nút **Thêm vào giỏ · 89.000đ**. |
| Giỏ hàng | Ghi topping ngay dưới từng dòng, có **Sửa** và nút tăng giảm riêng. Khi số phần lớn hơn 1 ghi **Áp dụng cho cả 2 phần**. Chọn **Thêm phần khác** để tạo phần mới từ cùng món, lịch giao giữ nguyên và topping để trống. Đóng bảng khi chưa lưu giữ nguyên dòng cũ. |
| Xác nhận đơn | Hiện món, topping theo từng phần và thành tiền từng dòng. Nêu rõ phụ thu đã nằm trong tạm tính. **Sửa** quay về đúng nhóm và đúng dòng. Thay đổi phải báo giá lại. |
| Bếp → Cần làm / Đặt trước | Xếp từng cách làm thành một dòng. Ví dụ **1 × Lẩu cô đơn** bên dưới ghi **+ Bò thêm, Trứng**. Phần thường có cùng món trong đơn ghi **Không topping**. Hiện ngay thông tin cần nấu, tránh buộc bếp mở từng đơn. |
| Chi tiết đơn, lịch sử, Admin | Hiện đúng tên, đơn giá và số phần tại lúc đặt. Tóm tắt danh sách được rút gọn, chi tiết phải đủ. **Đặt lại** mở món, đối chiếu topping còn bán và giá hiện tại, yêu cầu khách xác nhận lại lựa chọn. |

**Ví dụ kiểm chứng** — Lẩu 69.000đ, bò 15.000đ, trứng 5.000đ. Một phần thường và một phần thêm bò, trứng phải ra hai dòng 69.000đ và 89.000đ. Tiền món 158.000đ, voucher 10.000đ, phí giao 12.000đ, QR 160.000đ. Với hai phần cùng thêm bò và trứng, dòng gộp là 178.000đ, bếp cần hai phần bò và hai trứng.

### Quy tắc tương tác

- Bảng chọn dùng lại `UserSheet` và `ChefSheet`. Chỉ dùng một bảng tại một thời điểm. Đặt trước cho phép quay về chọn giờ trong bảng. Nếu đổi bữa, kiểm tra lại topping, báo rõ lựa chọn nào không còn bán. Không tự bỏ hoặc tự thay topping đã chọn.
- Thanh thao tác luôn nằm trong vùng nhìn thấy, chừa khoảng an toàn cho iPhone và bàn phím. Nút chạm tối thiểu 44px, cả hàng có nhãn tương tác, tiền canh phải. Dùng xanh hiện tại, chữ dễ đọc, ô chọn và chữ **Hết** để bổ trợ màu. Tiền đổi theo lựa chọn, dùng `AnimatedValue` hiện có và hỗ trợ giảm chuyển động.
- Mỗi topping tính theo một phần. Khi tăng số phần, nhân cả món lẫn topping. Chỉ hiển thị giải thích khi số phần lớn hơn 1. Nút **Sửa** áp dụng cho cả dòng. Có thể giảm dòng 2 phần xuống 1 rồi thêm phần khác.
- Đề xuất giới hạn ban đầu 10 loại/món, tên 1–60 ký tự sau khi cắt khoảng trắng, giá nguyên 0–500.000đ. Chặn tên trùng trong cùng món sau chuẩn hóa khoảng trắng và chữ hoa/thường. Giá để trống báo lỗi, giá 0 hợp lệ. Báo lỗi tại trường, tự mở phần chứa lỗi. Không yêu cầu ảnh topping.
- Khi món có tùy chọn nhưng tải thất bại, hiện **Chưa tải được topping** và **Thử lại**. Chỉ thêm phần thường khi khách chủ động chọn **Tiếp tục không topping**. Nếu món hoặc bữa đã hết hiệu lực, khóa thêm và gợi ý chọn bữa còn nhận.
- Khi đang chọn mà topping bị ngưng, giữ dòng chọn cũ kèm cảnh báo, yêu cầu bỏ hoặc đổi. Trong giỏ cho phép **Bỏ topping hết** hoặc **Sửa**. Chỉ chặn nhóm bị ảnh hưởng. Khi cài đặt quay lại hợp lệ phải kiểm tra lại. Khách mất mạng không bị mất lựa chọn.

## 3. Giá, số suất và đơn đã tạo

1. Đơn giá mỗi phần = giá món đang áp dụng sau sale + tổng giá topping đã chọn. Sale chỉ áp dụng lên món chính. Đề xuất tính cả topping vào ngưỡng voucher và tiền được giảm. Phí giao tính một lần cho từng đơn theo quy tắc hiện tại. Không làm tròn thêm tiền topping.
2. Tổng số phần của mọi cấu hình cùng `menuId` trong một đơn không vượt tồn món và giới hạn 30 phần hiện tại. Mỗi cấu hình chỉ trừ suất món chính. Không giữ suất khi mới thêm giỏ. Máy chủ khóa và kiểm tra tổng trước khi trừ. Khi hủy hoặc hết hạn, hoàn suất theo luồng hiện tại đúng một lần.
3. Giữ nguyên cách chia nhóm theo bếp, ngày, bữa, hạn nhận, kiểu giao và khung giờ. Hai cấu hình khác topping không tách đơn hay nhân phí giao. Hai nhóm giao khác nhau vẫn thanh toán riêng.
4. Giá thay đổi hoặc topping đổi tên, ngưng bán trước lúc tạo đơn phải báo cụ thể theo dòng. Khi thay đổi giá, hiện giá cũ → mới và tổng mới, buộc xác nhận lại kể cả khi voucher khiến tổng cuối không đổi. Không tạo QR từ báo giá cũ.
5. Sau khi tạo đơn, dùng dữ liệu đã chốt cho cả đơn chờ thanh toán, đặt trước và giao ngay. Bếp ngưng topping hoặc xóa món không sửa đơn đã nhận. Nếu không thể thực hiện, bếp liên hệ khách và xử lý theo luồng hủy/hoàn hiện có. Hoàn tiền tự động riêng từng topping nằm ngoài phạm vi lần đầu.
6. Khi khách đặt trước chuyển qua ngày mới hoặc bữa đã mở, dùng lại bước xác nhận lịch hiện có và kiểm tra lại cấu hình. Khách chưa đăng nhập đi qua đăng nhập, quay lại checkout phải giữ toàn bộ nhóm và lựa chọn.

## 4. Thiết kế kỹ thuật đề xuất

### Dữ liệu MySQL và TiDB

Migration bổ sung dự kiến `021_product_toppings.sql` nếu số thứ tự còn trống. Dùng ID ổn định, thời gian UTC, giá VND nguyên. Không thay cấu trúc `order_items` để giữ tương thích với lệnh insert hiện có.

| Bảng | Cột và ràng buộc chính |
|---|---|
| `product_toppings` | `id` PK, `product_id`, `name`, `price`, `ingredients` tùy chọn, `sort_order`, `active`, `deleted_at`, `updated_at`. Index theo món và thứ tự. Xóa mềm, ngưng toàn cục không bị ghi đè bởi bữa. |
| `menu_topping_unavailable` | PK kép `menu_id, topping_id`, `updated_at`. Có bản ghi nghĩa là hết tại bữa đó. Bán lại thì gỡ ngoại lệ. Bữa mới mặc định kế thừa loại đang bán, không sao chép tình trạng hết của hôm trước. Giữ ngoại lệ khi sửa lại cùng bữa. |
| `order_item_toppings` | `order_item_id, topping_id` là PK kép, lưu `name`, `unit_price`, `sort_order` và lưu ý đi kèm lúc đặt. Mỗi loại một lần cho mỗi phần. Không join bảng hiện tại để dựng đơn cũ. |

Giữ `order_items.unit_price` bằng giá một phần **đã gồm topping**. Giá món đã giảm tại lúc đặt bằng đơn giá này trừ tổng giá topping của một phần. Đơn cũ không có topping cho kết quả gốc. Không cộng topping lần hai trong báo cáo. Dùng giá món sau sale **chưa gồm topping** khi tính giảm giá chiến dịch trong `orders.ts`. Báo cáo doanh thu hiện tại đang nhân `unit_price × quantity` nên kiểm thử riêng để tránh đếm trùng khi join. Không coi topping là món bán thêm trong số món và số phần.

### API và xử lý đồng thời

- Mở rộng `POST/PATCH /api/chef/products` cho mảng topping có thứ tự, lưu cùng món trong một giao dịch. Thuộc tính vắng mặt giữ nguyên danh sách khi client cũ gửi yêu cầu. Mảng rỗng có chủ đích là xóa hết. Kiểm tra ID thuộc đúng món, khóa bếp rồi món, chỉ bếp sở hữu đang hoạt động được sửa. Kiểm tra phiên bản để ngăn ghi đè từ hai thiết bị.
- Đề xuất `PATCH /api/chef/menu/{menuId}/toppings` để báo hết theo bữa. Kiểm tra quyền, bữa, ngày, topping và món chưa bị xóa. Phát sự kiện cập nhật catalog sau khi lưu thành công. Sửa giá toàn cục áp dụng cho lượt đặt mới của cả hôm nay và ngày mai, hiển thị phạm vi này cho Chef trước lưu.
- Catalog chỉ thêm dấu hiệu `hasToppings` theo từng lựa chọn thực đơn, truy vấn theo lô trước khi trả kết quả. Chi tiết và bảng chọn dùng chung dữ liệu `GET /api/menus/{menuId}/toppings` cho khách cả khi chưa đăng nhập. Chỉ trả thông tin công khai của món đủ điều kiện. Tải theo nhu cầu, cache theo mã thực đơn, làm mới khi quay lại hoặc có sự kiện. Hủy kết quả cũ nếu khách đổi bữa nhanh.
- Mở rộng dòng giỏ có `lineId` ổn định và lựa chọn gồm ID, tên, giá đã thấy. Khóa để gộp = nhóm giao + `menuId` + danh sách ID topping đã sắp xếp. Dòng giống nhau gộp, dòng khác tách. Khi sửa thành trùng dòng khác, gộp đúng số lượng và báo cho khách. Đọc giỏ cũ như danh sách topping rỗng. Dùng `lineId` để sửa, xóa, tăng giảm, React key và đối chiếu báo giá.
- `POST /api/orders/quote` và `POST /api/orders` cùng nhận `items[{lineId,menuId,quantity,toppingIds}]`. Chấp nhận payload cũ không có topping. Bỏ điều kiện cấm lặp `menuId` đơn thuần, thay bằng kiểm tra cấu hình trùng, ID dòng trùng, ID topping lặp và tổng số suất của món. Giữ trần số dòng hiện tại. Cùng dùng một hàm định giá phía server, chỉ tin ID, lấy giá theo DB và trả chi tiết theo từng dòng.
- Báo giá trả dữ liệu từng phần, từng topping và phiên bản cấu hình đã chọn. Lúc tạo đơn, đọc lại cùng dữ liệu trong transaction, khóa theo thứ tự bếp → thực đơn sắp theo ID → topping/ngoại lệ → voucher. Chặn thay đổi giá hoặc cấu hình bằng 409 kèm mã dòng và lý do. Kiểm tra tổng VND không tràn cột INT. Chỉ lưu đơn khi toàn bộ hợp lệ. Giữ cơ chế tìm lại đơn theo idempotency trước khi kiểm tra thay đổi mới.
- Bổ sung kiểm tra lựa chọn theo dòng cho giỏ cũ và giỏ khách. Giữ quy tắc hiện tại với món bị xóa. Không chặn lấy lại đơn đã tạo khi kết nối bị mất. Mọi khóa cache báo giá, lần xác nhận giá và dữ liệu thử lại cần chứa danh sách topping.
- Lấy snapshot theo lô cho chi tiết khách, Chef và Admin. Trong tổng hợp chuẩn bị đặt trước, tách theo cách làm trong từng bữa, khung giờ và món. Nếu thêm tổng nguyên liệu, tính riêng theo ID topping và số phần. Không nhân dòng món khi join nhiều topping.

### Các điểm chạm đã kiểm tra trong dự án

| Khu vực | File cần rà khi triển khai |
|---|---|
| Kho món, thực đơn | `components/dashboard.tsx`, `chef-workspace.tsx`, `lib/manage.ts`, `validation.ts` |
| Danh sách và tùy chọn | `lib/catalog.ts`, `domain.ts`, `preorder-domain.ts`, `components/app.tsx` (DishCard/DishDetail), `menu-choice.tsx` |
| Giỏ và checkout | `lib/cart.ts`, `components/providers.tsx`, `customer-cart.tsx`, `use-cart-availability.ts`, `app.tsx` (PortionPicker/CheckoutGroup) |
| Báo giá và đặt đơn | `app/api/[...path]/route.ts`, `lib/validation.ts`, `quote.ts`, `orders.ts`, `preorders.ts` |
| Sau đặt | `lib/reorder.ts`, `chef-workspace.ts`, `admin-orders.ts`, `order-report-ledger.ts`, `components/customer-order-detail.tsx`, `chef-orders.tsx`, `admin-orders.tsx` |

Các đường dẫn tính từ `src/`. Hiện tại `addLine` và nhiều vị trí tăng giảm, hiển thị, tìm báo giá dựa trên `menuId`. Schema checkout cấm lặp mã thực đơn. Phải sửa cả hai phía trong cùng đợt triển khai. Khi tách dòng, đặc biệt kiểm tra logic đặt lại, đánh giá một món duy nhất và khôi phục tồn kho.

## 5. Trình tự phát hành

1. **Nền dữ liệu** — Migration chạy lặp được trên MySQL/TiDB thử nghiệm, quy tắc định giá, gộp dòng, giới hạn, và kiểm thử đơn vị. Đọc đơn cũ vẫn đúng.
2. **API và đơn hàng** — Lưu topping, trạng thái theo bữa, báo giá, tạo đơn, chốt chi tiết và đọc đơn cho ba vai trò. Kiểm thử đồng thời và so khớp QR trước khi mở chức năng cho bếp.
3. **Giao diện** — Tạo/sửa món, chọn nhanh, đặt trước, giỏ, checkout, hiển thị cho bếp và Admin. Dùng cùng bộ chọn cho thêm mới và chỉnh sửa.
4. **QA và mở bán** — Chạy kịch bản dưới trên môi trường thử nghiệm, ưu tiên một bếp thử trước. Triển khai schema trước ứng dụng. Khi cần dừng, khóa thêm topping mới nhưng giữ khả năng xem, chế biến, thanh toán và hoàn tiền các đơn đã có topping. Không xóa bảng snapshot.

## 6. Ca kiểm thử và tiêu chí bàn giao

Đây là ca kiểm thử **dự kiến**, chưa phải kết quả QA của tính năng.

| ID | Thao tác | Kết quả cần đạt |
|---|---|---|
| T01 | Món không có topping, bấm + | Thêm nhanh đúng một phần như hiện tại. |
| T02 | Tạo, sửa tên/giá, ngưng, bán lại, xóa topping | Chỉ bếp sở hữu được thao tác, lưu lại đúng thứ tự, đơn cũ giữ nguyên. |
| T03 | Tên trống/trùng, giá trống, âm, lẻ, quá giới hạn hoặc 0 | Chặn dữ liệu sai, 0 hiện Miễn phí, không mất form. |
| T04 | Hết bò bữa trưa hôm nay | Bữa tối và ngày mai vẫn bán được bò, bật lại đúng bữa. |
| T05 | Thêm phần thường và phần bò + trứng | Hai dòng cùng nhóm, tổng món 158.000đ, tồn giảm hai phần khi tạo đơn. |
| T06 | Thêm bò + trứng rồi trứng + bò | Một dòng hai phần, tổng 178.000đ, bếp thấy đủ nguyên liệu. |
| T07 | Tăng giảm, xóa, sửa thành trùng, đóng bảng không lưu | Chỉ tác động dòng cần sửa, gộp đúng, không mất dòng khác. |
| T08 | Đặt ngay, đặt trước bữa tới và ngày mai | Đúng lịch, từng nhóm riêng, giờ trước topping, phí giao một lần mỗi đơn. |
| T09 | Đổi bữa liên tục, qua giờ mở bán, qua nửa đêm | Không dùng kết quả cũ, báo thay đổi và yêu cầu xác nhận lịch khi cần. |
| T10 | Chef đổi giá/ngưng/xóa sau khi khách lấy báo giá | Không tạo đơn sai. Nêu đúng dòng, cho sửa hoặc xác nhận lại, không tự xóa. |
| T11 | Gửi ID của món khác, lặp ID, giá giả, lặp cấu hình, ID dòng trùng | Máy chủ từ chối hoặc dùng giá DB, không trừ kho khi không hợp lệ. |
| T12 | Còn 1 suất nhưng đặt 2 cấu hình, hoặc hai khách tranh suất cuối | Không bán vượt tồn. Đặt nhiều dòng cùng món vượt 30 phần bị chặn. |
| T13 | Món sale, topping miễn phí/trả phí, voucher, phí giao lũy tiến | Tổng khớp ví dụ, giảm giá chiến dịch chỉ tính trên món chính. |
| T14 | Khách chưa đăng nhập, tải lại, đăng nhập rồi checkout | Giữ đúng nhóm, lựa chọn, số lượng, tiền. Giỏ từ phiên bản cũ vẫn đọc được. |
| T15 | Mất mạng sau tạo đơn, gửi lại, webhook SePay lặp | Duy nhất một đơn, một lần trừ kho, QR và số tiền khớp. |
| T16 | Bếp ngưng hoặc xóa món khi đơn đang chờ trả tiền | Đơn và QR đã tạo giữ nguyên. Sau thanh toán bếp vẫn đọc đúng topping. |
| T17 | Hủy, hết hạn, trả một phần, hoàn tiền | Hoàn suất phù hợp đúng một lần, đối soát đúng tiền, không mở bán lại món đã xóa. |
| T18 | Chef nhận, nấu, giao, khách xác nhận, đánh giá, đặt lại | Không mất topping ở bước nào, không lặp đánh giá, đặt lại kiểm tra giá mới. |
| T19 | Admin, tổng hợp đặt trước, thống kê doanh số | Phân biệt cách làm, số món và doanh thu không bị nhân khi có nhiều topping. |
| T20 | Mobile 320/390/440px, tablet, desktop, bàn phím, Back, giảm chuyển động | Không tràn ngang, không kẹt cuộn, nút xác nhận dễ chạm, báo lỗi ngay tại dòng. |

**Điều kiện bàn giao** — T01–T20 đạt với bằng chứng. Kiểm thử đơn vị cho tính giá, chuẩn hóa ID, giỏ, gộp dòng và tổng tồn. Kiểm thử tích hợp cho quyền, giao dịch đồng thời, lịch sử, thanh toán và hoàn tiền. Kiểm thử giao diện hai vai trò từ chọn món tới hoàn thành cho cả giao ngay và đặt trước. Báo riêng các bước chỉ mô phỏng và phần chưa chạy trên thiết bị thật.
