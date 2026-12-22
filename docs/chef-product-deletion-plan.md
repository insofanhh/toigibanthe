# Xóa món trong Kho món của chef

**Đã triển khai và kiểm thử trước phát hành.** Phạm vi gồm một món của một bếp, trên mọi bữa và ngày. [Bộ ca kiểm thử](chef-product-deletion-qa.md) dùng cùng quy tắc bên dưới. Xem [kết quả và giới hạn kiểm thử](chef-product-deletion-results.md) trước khi phát hành.

## 1. Quyết định nghiệp vụ

**Xóa món chặn lượt mua mới. Mọi đơn đã tạo vẫn được xử lý theo cam kết ban đầu.** Mốc phân biệt là lúc giao dịch tạo đơn được lưu thành công trên máy chủ. Mở trang thanh toán, giữ món trong giỏ hoặc nhận báo giá đều chưa tạo đơn.

| Chef muốn làm gì?      | Thao tác                                   | Kết quả                                                                                      |
| ---------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Hết món ở một bữa      | Tắt món hoặc chỉnh số suất trong Thực đơn  | Chỉ ảnh hưởng dòng của bữa đó.                                                               |
| Tạm dừng bán ở mọi bữa | Bỏ chọn “Cho phép dùng món trong thực đơn” | Món vẫn có trong Kho món, có thể bật lại theo quyền hiện tại.                                |
| Bỏ hẳn khỏi Kho món    | Chọn “Xóa món” và xác nhận                 | Gỡ khỏi các bữa, ngừng bán và nhận đặt trước. Giữ dữ liệu để xử lý đơn, đối soát và báo cáo. |

Đề xuất phiên bản đầu dùng **xóa mềm**, áp dụng cả với món chưa từng bán. Chef không thể tự khôi phục trong phiên bản này. Tạo lại cùng tên sẽ sinh mã món mới, không kế thừa lượt thích, đánh giá, lịch giao hoặc doanh số của mã cũ. Chưa làm xóa hàng loạt, thùng rác, tự hoàn tiền hoặc xóa ảnh trên Blob.

### Khi món đã có khách đặt

| Tình huống tại thời điểm xóa                           | Xử lý bắt buộc                                                                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Khách đang xem món, thêm giỏ hoặc đã có báo giá        | Dừng tạo đơn cho nhóm có món đó. Chỉ rõ dòng cần bỏ. Nhóm hợp lệ khác vẫn thanh toán được.                                                               |
| Đơn đã tạo còn hạn thanh toán, kể cả chuyển thiếu      | Giữ QR, số tiền, thời hạn và suất đã trừ. SePay hoặc chef vẫn có thể xác nhận theo quy tắc hiện hành. Nếu hết hạn, áp dụng luồng hết hạn và đối soát cũ. |
| Đã trả tiền, đã nhận, đang nấu, đang giao hoặc đã giao | Hai bên xử lý tới hoàn thành như cũ. Giữ các bước nhắc bếp, nhắc nhận món và quyền hủy hợp lệ.                                                           |
| Đặt trước trong ngày hoặc ngày mai                     | Giữ ngày, bữa, khung giờ, hạn hủy và danh sách cần nấu của chef, kể cả khi đó là món cuối cùng của bữa.                                                  |
| Đã hủy, hết hạn, từ chối hoặc có yêu cầu hoàn tiền     | Giữ lịch sử và bằng chứng. Việc trả suất và voucher do luồng đơn đảm nhiệm một lần. Hoàn suất không làm món xuất hiện trở lại.                           |
| Đã hoàn thành                                          | Xem lại được tên, ảnh, số lượng, giá và phí cũ. Vẫn được đánh giá theo đơn nếu đủ điều kiện. “Đặt lại” báo “Món đã ngừng bán” cho riêng món đã xóa.      |

Nếu chef không còn khả năng giao, chef xử lý từng đơn theo quyền và quy trình hủy, hoàn tiền đang có. Không diễn giải việc xóa món là hủy đơn hay đã hoàn tiền.

## 2. Trải nghiệm trên điện thoại

1. Vào **Bếp → Kho món → Sửa**. Trong bảng “Chỉnh sửa món” như ảnh, giữ nguyên ô bật/tắt và nút chính **Lưu món**. Bên dưới thêm đường phân cách và nút chữ đỏ **Xóa món** có biểu tượng thùng rác, vùng chạm tối thiểu 44 px. Chỉ hiện khi món có ID. Không đặt cạnh nút lưu hoặc ngoài thẻ danh sách.
2. Bấm **Xóa món** sẽ mở bước xác nhận ngay trong bảng hiện tại. Nút có kiểu `button`, không gửi form, không yêu cầu các trường đang sửa phải hợp lệ. Dùng tên đã lưu để chef nhận diện đúng món. Nếu có sửa chưa lưu, nhắc “Thay đổi chưa lưu sẽ bị bỏ.”
3. Hủy, bấm quay lại, chạm nền hoặc nhấn Escape ở bước xác nhận sẽ trở về đúng bản đang sửa, giữ giá trị và vị trí cuộn. Ưu tiên focus vào **Giữ lại**. Trong lúc gửi, khóa thao tác gửi lặp, thể hiện “Đang xóa…”. Khi đóng bảng, trả lại khả năng cuộn trang và focus hợp lý.
4. Thành công mới đóng bảng, cập nhật số món và danh sách, hiện toast “Đã xóa Lẩu cô đơn”. Nếu xóa món cuối, dùng trạng thái “Kho món trống” có lối thêm món. Lỗi mạng thì giữ bảng, tải lại trạng thái, cho thử lại khi cần. Không báo thành công khi chưa có xác nhận.

**Nội dung xác nhận mẫu**

> **Xóa “Lẩu cô đơn”?**
>
> Món sẽ bị gỡ khỏi Kho món và tất cả các bữa. Bạn vẫn cần xử lý các đơn đã tạo, kể cả đơn chờ thanh toán và đơn đặt trước.
>
> Bạn không thể tự khôi phục món này. Nếu chỉ tạm ngừng bán, hãy chọn ẩn món.
>
> **Giữ lại**　 **Xóa món**

**Bên khách.** Khi món trong giỏ đã bị xóa, hiển thị “Lẩu cô đơn đã ngừng bán” ngay tại dòng, kèm **Bỏ món**. Không tự ý xóa dòng hoặc tự thanh toán các món còn lại. Khóa tăng số lượng và nút tiếp tục của nhóm lỗi. Sau khi khách bỏ món, tính lại tạm tính, điều kiện voucher và phí giao. Nếu nhóm trống thì bỏ nhóm, giữ các nhóm khác và yêu cầu chọn lại trước khi thanh toán. Tại checkout, bỏ báo giá cũ và đưa khách về đúng nhóm qua **Sửa giỏ hàng**.

## 3. Kế hoạch triển khai

### D1. Dữ liệu và quyền

- Hiện tại [products](../database/001_initial.sql) có cờ `active` cho ẩn/bật. [Màn quản lý](../src/lib/manage.ts) lấy cả món ẩn. [Quản trị](../src/app/api/%5B...path%5D/route.ts) cũng có đường bật lại. Cần dấu xóa riêng để hai thao tác không ghi đè nhau.
- Đề xuất migration tiếp theo `020_product_deletions.sql` tạo bảng `product_deletions` bằng `CREATE TABLE IF NOT EXISTS`. Gồm `product_id VARCHAR(36) PRIMARY KEY`, `deleted_by VARCHAR(36) NOT NULL`, `deleted_at DATETIME(3) NOT NULL` theo UTC. Lấy chủ bếp qua `products.chef_id`. Không cần cập nhật hàng loạt dữ liệu cũ. [Trình migrate](../scripts/migrate.ts) chạy lại các tệp SQL nên phải thử chạy hai lần.
- Dùng chung điều kiện “chưa có bản ghi xóa” cho dữ liệu vận hành. Điều kiện bán còn phải thỏa `active`, trạng thái bếp, bữa, tồn, lịch nhận và vùng giao như hiện tại. Giữ bản ghi sản phẩm để tính thời gian chuẩn bị cho các đơn cũ và giữ liên kết ảnh, đánh giá, báo cáo.
- Bổ sung `DELETE /api/chef/products/{id}` trong [route hiện tại](../src/app/api/%5B...path%5D/route.ts). Dùng phiên, kiểm tra nguồn yêu cầu và quyền bếp như các thao tác ghi. Suy ra bếp từ tài khoản, chỉ cho chủ bếp đang hoạt động và đã duyệt. Không nhận mã chủ bếp từ client. Không cho admin xóa tùy ý qua đường này.

| Kết quả API           | Quy ước                                                                                                                                                                 |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200                   | Trả `{ ok: true, id, alreadyDeleted: false }`. Gửi lại cho đúng món đã xóa của chính bếp trả 200 và `alreadyDeleted: true`, không ghi sự kiện lần hai.                  |
| 400 / 401 / 403       | Mã món sai định dạng / chưa đăng nhập / thiếu quyền, bếp không đủ điều kiện hoặc nguồn yêu cầu bị từ chối. Thiếu ID thì không khớp đường dẫn xóa.                       |
| 404                   | Món không tồn tại hoặc thuộc bếp khác. Dùng cùng thông báo.                                                                                                             |
| 409 · PRODUCT_DELETED | Bản sửa cũ, bật lại, thêm vào bữa, chỉnh suất, báo giá hoặc tạo **đơn mới** đụng món đã xóa. Với giỏ, trả các `menuId` lỗi trong phạm vi yêu cầu để đánh dấu chính xác. |
| 500 hoặc mất kết nối  | Không giả định thao tác thất bại khi mất phản hồi. Đọc lại kho hoặc gửi lại DELETE an toàn.                                                                             |

### D2. Xóa một lần, xử lý đúng khi thao tác đồng thời

1. Trong một giao dịch, khóa bếp và kiểm tra chủ tài khoản, sau đó khóa sản phẩm theo cả ID món và ID bếp. Dùng cùng thứ tự khóa bếp với [tạo đơn](../src/lib/orders.ts) và [lưu thực đơn](../src/lib/manage.ts). Đọc trạng thái xóa mới nhất sau khi khóa. Nếu đã xóa, trả kết quả lặp an toàn.
2. Ghi dấu xóa, đặt `products.active = FALSE`. Tắt `daily_menu.enabled` ở mọi dòng còn hiệu lực hoặc tương lai của món. Dựa vào `cutoff_at` theo thời gian máy chủ để bao gồm Quẩy đêm qua 0 giờ, cả bữa tạm dừng và bản nháp. Không đặt tồn về 0, không sửa giá cũ, không xóa dòng thực đơn, không tắt cả bếp hay xóa khung giao dùng chung.
3. Ghi một `product.deleted` trong `audit_logs` gồm người thao tác, ID món, ID bếp, trạng thái cũ và số dòng đã tắt. Gọi `catalogChanged(db)` và `analyticsLive(db, productId)` trong cùng giao dịch. Lỗi ở bất kỳ bước ghi nào phải hoàn tác toàn bộ. Sau khi lưu thành công, làm mới cache báo cáo sản phẩm và bếp.
4. Khóa và kiểm tra lại tại các đường ghi liên quan, đặc biệt sửa món, admin bật lại, chỉnh tồn nhanh, đăng bữa và sao chép ngày mai. Không dựa vào dữ liệu đã đọc trước giao dịch. Khi thao tác nhiều dòng, sắp thứ tự ID ổn định. Nếu giao dịch bị xung đột, xử lý theo kết quả đã lưu, tránh báo thành công giả.
5. Nếu tạo đơn lưu trước, đơn còn nguyên hiệu lực. Nếu xóa lưu trước, yêu cầu tạo mới thất bại toàn nhóm, không trừ tồn, giữ voucher hay sinh QR. Giữ kiểm tra `idempotencyKey` của đơn đã tạo trước khi từ chối món, kể cả khi máy khách gửi lại do rớt mạng. Kiểm tra lại sau khi gọi Goong, bên trong giao dịch tạo đơn.

### D3. Các màn hình và điểm tích hợp

| Phạm vi                                                                                                                                                                              | Việc Dev cần làm                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Form món](../src/components/dashboard.tsx) và [Kho món](../src/components/chef-workspace.tsx)                                                                                       | Thực hiện luồng xác nhận, tải lại kho, hai ngày thực đơn và tổng quan. Không làm mất bản sửa của món khác khi có cập nhật nền.                                                                                                                                                                                                                                 |
| [Thực đơn](../src/lib/manage.ts), [lịch bữa](../src/lib/preorders.ts), [suất còn lại](../src/lib/chef-workspace.ts)                                                                  | Loại khỏi danh sách chọn, sao chép, đăng bữa và cảnh báo hết suất. Bữa trống không nhận đơn mới. Danh sách món cần nấu lấy theo đơn đã tạo, không lọc mất món đã xóa.                                                                                                                                                                                          |
| [Danh mục](../src/lib/catalog.ts), [đánh giá](../src/lib/product-reviews.ts), yêu thích                                                                                              | Lọc trước khi phân trang, tính số món, chọn bếp và marker bản đồ. Giữ bếp nếu còn món khác đủ điều kiện. Link cũ hiện “Món đã ngừng bán” và lối xem món khác. Ẩn khỏi cả danh sách yêu thích đầy đủ và danh sách ID khả dụng. Chặn thích mới, cho phép bỏ thích cũ. Giữ dữ liệu lịch sử.                                                                       |
| [Giỏ](../src/components/customer-cart.tsx), [phiên khách](../src/components/providers.tsx), [checkout](../src/components/app.tsx)                                                    | Giỏ lưu ở `tgbd-cart` cả khi chưa đăng nhập. Đề xuất một API kiểm tra theo lô `POST /api/cart/availability` chỉ nhận danh sách ID thực đơn đã giới hạn, trả ID không khả dụng, không trả dữ liệu nội bộ. Kiểm tra khi mở giỏ, quay lại app, đăng nhập và khi có `catalog-changed`. Gộp yêu cầu trùng, bỏ phản hồi cũ. Mất mạng không được kết luận món đã xóa. |
| [Báo giá](../src/lib/quote.ts), [tạo đơn](../src/lib/orders.ts), [phản hồi lỗi](../src/lib/http.ts)                                                                                  | Kiểm tra phía máy chủ dù khách dùng bản cũ. Phân biệt món bị xóa với hết suất hoặc quá giờ. Hiện lỗi chỉ có `error` và `code`, cần bổ sung danh sách ID lỗi có kiểm soát hoặc lấy lại qua kiểm tra giỏ. Vô hiệu báo giá cũ, kể cả nếu phản hồi cũ về sau.                                                                                                      |
| [Đặt lại](../src/lib/reorder.ts), đơn và đối soát                                                                                                                                    | Dùng đúng ID món. Đơn nhiều món chỉ chặn dòng bị xóa. Giữ ảnh và tên từ `order_items`, lịch từ `order_delivery`, phí đã chốt từ đơn và `order_delivery_pricing`. Không thêm bộ lọc loại món đã xóa vào các truy vấn lịch sử, nhắc nấu, thanh toán và hoàn tiền.                                                                                                |
| [Quản trị sản phẩm](../src/lib/admin-products.ts), [giao diện](../src/components/admin-products.tsx), [quản trị bếp](../src/lib/admin-chefs.ts), [thống kê](../src/lib/analytics.ts) | Gắn nhãn và bộ lọc “Đã xóa”, chỉ đọc. Tách khỏi “Đã ẩn” và “Thiếu liên kết”. Loại khỏi tổng kho hiện tại, giữ doanh số lịch sử đúng một lần. Chặn nút và API bật lại.                                                                                                                                                                                          |

### D4. Thứ tự phát hành và nghiệm thu

1. Dev chuẩn bị migration, quy tắc đọc và khóa ghi. Thử trên MySQL tách biệt và TiDB thử nghiệm với dữ liệu cũ. Đo truy vấn danh mục và xóa món có nhiều dòng thực đơn. Kiểm tra kế hoạch truy vấn trước khi thêm chỉ mục.
2. Phát hành các đường đọc và kiểm tra đơn trước, sau đó mở chức năng xóa khi mọi phiên bản máy chủ đang phục vụ đã hiểu dấu xóa. Nếu cần dừng, khóa API xóa và ẩn nút, giữ bộ lọc và dữ liệu. Không tự bật lại món cũ hoặc gỡ bảng khi quay lui.
3. Tester chạy [bộ kiểm thử](chef-product-deletion-qa.md) trong môi trường riêng. Phải đạt toàn bộ P0, P1, kiểm tra kiểu, build và các bộ hồi quy đặt trước, SePay, phí giao. Các lỗi còn lại cần ghi mức ảnh hưởng và người phụ trách trước khi phát hành.
4. Sau phát hành, theo dõi số lỗi xóa, xung đột ghi, lỗi tạo đơn và chênh lệch số món. Đối chiếu theo ID món, thời điểm và nhật ký. Không thử xóa món thật của chef trên production để kiểm tra.
