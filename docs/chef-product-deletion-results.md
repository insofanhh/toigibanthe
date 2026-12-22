# Kết quả triển khai và kiểm thử xóa món

Tính năng đã triển khai theo [kế hoạch](chef-product-deletion-plan.md). Các bộ kiểm thử tự động đã chạy thành công trên dữ liệu riêng. Đây là kết quả kiểm thử trước phát hành, chưa phải xác nhận bản production đã cập nhật.

## Kết quả có thể sử dụng

- Trong Bếp → Kho món → Sửa, nút **Xóa món** nằm dưới Lưu món. Xác nhận hai bước, giữ bản sửa khi hủy, khóa thao tác khi đang gửi. Escape, chạm nền và quay lại đóng bước xác nhận. Khi đóng bảng, trang cuộn lại được.
- Xóa mềm toàn bộ món khỏi kho và các dòng thực đơn còn hiệu lực, bao gồm ngày mai và Quẩy đêm qua ngày. Không xóa ảnh, tồn đã giữ, đơn hoặc bằng chứng.
- Giỏ của khách và khách chưa đăng nhập nhận diện món ngừng bán, hiển thị Bỏ món và chặn đúng nhóm. Giá được tính lại sau khi sửa giỏ. Mạng lỗi không tự đánh dấu món đã xóa, báo giá cũ không mở lại nút thanh toán.
- Đơn tạo trước vẫn thanh toán và hoàn thành được. Đơn mới không thể đặt món đã xóa. Gửi lại yêu cầu tạo đơn đã lưu vẫn trả đúng đơn cũ.
- Admin có trạng thái và bộ lọc Đã xóa, không có quyền bật lại qua thao tác cũ. Doanh số, đơn và đánh giá lịch sử được giữ.

## Kiểm chứng

| Bộ kiểm thử                                        | Kết quả                      |
| -------------------------------------------------- | ---------------------------- |
| Kiểm tra kiểu TypeScript                           | Đạt                          |
| Build production Next.js                           | Đạt                          |
| Toàn bộ unit tests                                 | 95 đạt, 0 lỗi                |
| Kiểm thử tích hợp xóa món trên MySQL riêng         | Đạt                          |
| Kiểm thử tích hợp trên cơ sở dữ liệu TiDB tạm, TLS | Đạt, đã dọn dữ liệu thử      |
| Trình duyệt với API thật và MySQL thử              | Đạt ở màn 320, 390 và 768 px |
| Hồi quy khách chưa đăng nhập và quay lại checkout  | Đạt ở 320, 390 và 1280 px    |
| Hồi quy đặt trước                                  | Đạt                          |
| Hồi quy phí giao lũy tiến                          | Đạt                          |
| Hồi quy SePay, đối soát, đánh giá và đặt lại       | Đạt                          |

MySQL có ca cố tình gây lỗi khi ghi audit để kiểm tra hoàn tác. TiDB chạy các kiểm tra cạnh tranh giao dịch, thanh toán, dữ liệu và báo cáo trên database có tên ngẫu nhiên, tách khỏi database ứng dụng. Ca gây lỗi bằng trigger chỉ chạy trên MySQL vì TiDB không hỗ trợ trigger này.

## Đối chiếu 40 ca đã lập

“Rà soát” là kiểm tra cấu trúc giao diện, mã và quy trình phát hành. Các ca còn lại có bằng chứng trong các bài kiểm thử tự động bên dưới. Bảng này không đại diện cho việc đã thử trên mọi thiết bị thật hoặc mọi công nghệ hỗ trợ.

| Ca     | Kết quả                          | Bằng chứng và phạm vi                                                                                                                       |
| ------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| DEL-01 | Đạt                              | Trình duyệt xác nhận nút chỉ có khi sửa.                                                                                                    |
| DEL-02 | Đạt                              | Sửa tên chưa lưu, để trống giá, vẫn mở xác nhận.                                                                                            |
| DEL-03 | Đạt                              | Hủy, Escape, chạm nền, quay lại, giữ bản sửa và khôi phục cuộn.                                                                             |
| DEL-04 | Đạt                              | Xóa món chưa đăng, tải lại, xóa món cuối và trạng thái kho trống.                                                                           |
| DEL-05 | Đạt                              | Trạng thái ẩn và dấu xóa riêng, không sửa hoặc bật lại món đã xóa.                                                                          |
| DEL-06 | Đạt                              | 320/390/768 px, không tràn ngang, focus nút Giữ lại và vùng chạm từ 44 px.                                                                  |
| DEL-07 | Đạt rà soát                      | Có nhãn, nút chữ, biểu tượng và trạng thái chờ. Đã chạy với giảm chuyển động. Chưa chạy trình đọc màn hình trên điện thoại thật.            |
| DEL-08 | Đạt                              | API trả 401/403, chặn nguồn gửi khác.                                                                                                       |
| DEL-09 | Đạt                              | Bếp khác nhận 404 và không sửa món của chủ bếp.                                                                                             |
| DEL-10 | Đạt                              | Bếp chưa duyệt, từ chối, cần sửa, tạm ngưng hoặc chủ bị khóa đều bị chặn.                                                                   |
| DEL-11 | Đạt                              | Thiếu ID, ID sai, đoạn đường dẫn thừa và giới hạn danh sách kiểm tra giỏ.                                                                   |
| DEL-12 | Đạt                              | Dấu xóa, audit, thực đơn tắt, tồn và dữ liệu món giữ nguyên. Không có thao tác xóa Blob.                                                    |
| DEL-13 | Đạt                              | Hai yêu cầu xóa đồng thời và gửi lại không tạo tác động trùng.                                                                              |
| DEL-14 | Đạt                              | Lỗi audit làm hoàn tác dấu xóa, trạng thái món và thực đơn trên MySQL.                                                                      |
| DEL-15 | Đạt                              | Mất mạng trước gửi và mất phản hồi sau khi đã lưu đều phục hồi được.                                                                        |
| DEL-16 | Đạt                              | Chặn sửa sản phẩm, bật lại từ admin, sửa suất và thêm bữa bằng dữ liệu cũ.                                                                  |
| DEL-17 | Đạt                              | Cùng món nhiều bữa, ngày mai và dòng chưa đăng đều ngừng bán. Món còn lại giữ nguyên.                                                       |
| DEL-18 | Đạt                              | Dòng đã hết hạn giữ lịch sử, dòng Quẩy đêm từ ngày trước còn hạn bị tắt. Điều kiện đúng mốc được rà soát tại truy vấn cutoff.               |
| DEL-19 | Đạt                              | Không sao chép lại hoặc đăng bữa chỉ có món đã xóa, giao dịch sao chép cạnh tranh không hồi sinh món.                                       |
| DEL-20 | Đạt                              | Kho, thực đơn và cảnh báo dùng dữ liệu hợp lệ, đơn phải nấu vẫn còn trong luồng xử lý.                                                      |
| DEL-21 | Đạt                              | Danh mục và marker loại món bị xóa, bếp còn món hợp lệ vẫn có marker, link cũ có lối chọn món khác.                                         |
| DEL-22 | Đạt                              | 13 món hợp lệ, đọc nhiều trang không thiếu, trùng hoặc lẫn ID đã xóa.                                                                       |
| DEL-23 | Đạt                              | Danh sách và ID yêu thích đều loại món xóa, thích mới bị chặn, bỏ thích cũ được.                                                            |
| DEL-24 | Đạt                              | Giỏ khách chưa đăng nhập và hồi quy đăng nhập quay về checkout đúng nhóm.                                                                   |
| DEL-25 | Đạt                              | Chỉ chặn nhóm có dòng lỗi, unit test chặn tự chọn nhóm khác khi nhóm cũ biến mất.                                                           |
| DEL-26 | Đạt                              | Salad còn lại báo giá 27.000đ, voucher dưới điều kiện bị từ chối, đơn cũ giữ tiền đã chốt.                                                  |
| DEL-27 | Đạt                              | Hai menuId của cùng món hôm nay/ngày mai đều báo ngừng bán, bỏ riêng từng dòng và giỏ trống đúng.                                           |
| DEL-28 | Đạt                              | Báo giá và tạo đơn mới bị từ chối, không sinh đơn hay trừ thêm suất.                                                                        |
| DEL-29 | Đạt                              | Giữ phản hồi quote cũ đến sau xóa vẫn khóa checkout. Kiểm tra giỏ mất mạng chỉ báo thử lại.                                                 |
| DEL-30 | Đạt                              | Đơn 71.000đ tạo trước vẫn nhận tiền, webhook trùng không nhận hai lần.                                                                      |
| DEL-31 | Đạt                              | Thanh toán thủ công, chuyển thiếu, hết hạn lặp, hoàn suất và đối soát giữ đúng.                                                             |
| DEL-32 | Đạt                              | Trình duyệt thực hiện đủ nhận tiền → nấu → giao → nhận món → hoàn thành sau khi xóa.                                                        |
| DEL-33 | Đạt                              | Đơn đặt trước giữ lịch và hoàn thành khi chuyển đồng hồ tới giờ giao, kể cả bữa không còn món bán mới.                                      |
| DEL-34 | Đạt                              | Hủy đơn đã trả tạo đúng số tiền hoàn, không hoàn trùng. Bộ SePay hồi quy kiểm tra bằng chứng và admin duyệt.                                |
| DEL-35 | Đạt                              | Gửi đánh giá theo đơn đã hoàn thành, đặt lại món xóa bị chặn. Tên và ảnh đơn giữ từ snapshot. Món mới dùng ID mới theo đường tạo hiện hành. |
| DEL-36 | Đạt                              | Đơn lưu trước xóa giữ hiệu lực, xóa trong lúc gọi Goong chặn đơn mới, thử lại đúng idempotencyKey trả đơn cũ.                               |
| DEL-37 | Đạt                              | Sao chép và lưu nhiều bữa cạnh tranh với xóa đạt trên cả MySQL và TiDB.                                                                     |
| DEL-38 | Đạt                              | Bộ lọc Đã xóa, nhãn riêng, không có nút bật lại và API admin bị chặn.                                                                       |
| DEL-39 | Đạt                              | Tổng kho loại món xóa, lịch sử số suất và tiền vẫn có, snapshot phí không thay đổi.                                                         |
| DEL-40 | Đạt migration, rà soát phát hành | Chạy migration lặp trên MySQL/TiDB. Chưa chạy quay lui deployment production. Khi dừng tính năng phải giữ các bộ lọc đã xóa.                |

## Lỗi đã tìm thấy và sửa khi kiểm thử

1. Escape tại xác nhận làm đóng luôn form phía dưới. Đã chặn sự kiện lan lên và chạy lại giữ bản sửa.
2. Đóng rồi mở xác nhận liên tiếp có thể gặp sự kiện quay lại còn chờ. Đã chờ hoàn tất bước lịch sử trước khi tạo bước mới, chạy lại thao tác quay lại.
3. Khi nhóm giỏ biến mất, nhóm còn lại có thể được tự chọn. Đã dùng nhóm chỉ định và yêu cầu chọn lại khi nhóm cũ không còn.
4. TiDB có thể cho giao dịch sao chép đọc ảnh dữ liệu cũ sau lúc chờ khóa bếp. Đã chuyển truy vấn vận hành liên quan sang đọc có khóa để lấy trạng thái mới nhất, chạy lại trên cả hai hệ quản trị.
5. Trình duyệt có thể nhận báo giá cũ sau khi kiểm tra món đã xóa. Checkout kiểm tra phiên dữ liệu và trạng thái giỏ trước khi cho tạo đơn, ca phản hồi trễ đã đạt.

## Tệp kiểm thử và phát hành

- [Unit tests](../tests/product-deletion.test.ts)
- [Kiểm thử tích hợp](../tests/product-deletion.integration.ts)
- [Kiểm thử trình duyệt](../tests/product-deletion.browser.ts)
- [Migration 020](../database/020_product_deletions.sql)

Các lệnh chạy tương ứng là `npm run test:product-deletion`, `npm run test:product-deletion:integration` và `npm run test:product-deletion:browser`. Tích hợp yêu cầu MySQL local để tạo database thử riêng. Trình duyệt yêu cầu môi trường QA 3328/3210, Goong giả lập và Playwright như kiểm thử phí giao đang dùng.

Chưa áp dụng migration 020 vào database production và chưa đẩy Git. Khi phát hành, áp dụng migration trước rồi triển khai code. Hệ thống cũng có kiểm tra tạo bảng khi lần đầu sử dụng để hỗ trợ local. Không quay về phiên bản cũ chưa hiểu dấu xóa sau khi đã dùng tính năng. Khi cần dừng, triển khai bản vẫn giữ bộ lọc và khóa thao tác xóa.

Chưa thử Safari/iOS hoặc Android trên thiết bị thật. SePay và Goong dùng giao dịch, tuyến đường giả lập trong môi trường QA. Không chuyển tiền thật, không xóa món hay thay đổi đơn đang vận hành trên production.
