# Kiểm thử topping theo món

[Phạm vi và tình huống gốc](product-toppings-plan.md) · [Migration 021](../database/021_product_toppings.sql)

## Kết quả trên môi trường QA

Ứng dụng chạy bản build production Next.js với MySQL 8 cục bộ và hai phiên trình duyệt Edge tách riêng cho Chef và khách. Bộ kiểm thử tạo dữ liệu riêng, thay đổi giờ phục vụ trên máy chủ QA, gửi webhook SePay giả lập tới API local và dọn dữ liệu cuối lượt. Goong trả tuyến mô phỏng 2,4 km. Không chuyển tiền thật. Luồng khách chưa đăng nhập dùng API giả lập. Chưa xác nhận trên TiDB, Vercel, iPhone hoặc Android thật.

| Đơn thử | Tiền món | Voucher | Giao hàng | Tổng trên QR | Kết quả |
|---|---:|---:|---:|---:|---|
| Giao ngay, 1 phần thường và 1 phần thêm bò, trứng | 158.000đ | −10.000đ | 12.000đ | 160.000đ | Hoàn thành, đánh giá, đặt lại |
| Đặt trước bữa tối hôm nay, 1 phần thêm bò | 84.000đ | 0đ | 12.000đ | 96.000đ | Hoàn thành theo giờ chọn |
| Đặt trước bữa trưa ngày mai, 1 phần thêm bò | 84.000đ | 0đ | 12.000đ | 96.000đ | Hoàn thành sau khi chuyển ngày |

## Đối chiếu theo ca

Các ca dưới đây đạt trong phạm vi đã chạy. Xem [kiểm thử đơn vị](../tests/toppings.test.ts), [tích hợp MySQL](../tests/toppings.integration.ts), [trình duyệt hai vai trò](../tests/toppings.browser.ts), [giỏ khách](../tests/guest-checkout.browser.cjs) và [hồi quy đặt trước](../tests/preorders.browser.cjs).

| Mã | Kết quả quan sát và cách kiểm tra |
|---|---|
| T01 | Bấm + thêm món thường trực tiếp trên Home ở bài giỏ khách. |
| T02 | Chef tạo 3 topping, sửa giá và tên, ngưng, bật lại, xóa. Từ chối bếp khác và phiên chỉnh sửa cũ. |
| T03 | Chặn trùng tên sau chuẩn hóa, tên trống, giá sai, quá 10 loại. Giữ dữ liệu còn lại trên form. Rau 0đ hiện Miễn phí. |
| T04 | Báo hết đúng ngày và bữa, bán lại được. Khi bỏ bò hết trong giỏ vẫn giữ trứng. |
| T05 | Hai cách làm tách hai dòng. Tồn từ 30 còn 28. |
| T06 | Chọn trứng rồi bò hoặc bò rồi trứng cho cùng kết quả. Hai phần tổng 178.000đ. |
| T07 | Thoát bằng Escape giữ giỏ. Sửa thành trùng gộp được, giảm một phần, thêm phần khác mặc định trống. |
| T08 | Chạy đủ ba loại đơn trong bảng trên. Giỏ khác lịch tách nhóm và mỗi đơn chỉ thu phí giao một lần. |
| T09 | Trì hoãn phản hồi bữa trước khi chuyển ngày, kiểm tra kết quả đến muộn. Qua giờ mở bán, xác nhận lại lịch và nhận báo giá mới có bò. |
| T10 | Đổi giá 15.000đ thành 16.000đ khóa tạo đơn đến khi khách xác nhận. Đổi tên cùng giá, ngưng hoặc xóa sau báo giá đều bị kiểm tra lại trên máy chủ. |
| T11 | Chặn ID sai món, lặp lựa chọn, trùng dòng hoặc trùng cấu hình. Giá người dùng tự gửi bị loại. |
| T12 | Còn một suất, hai cấu hình bị từ chối. Hai yêu cầu tranh suất cuối chỉ tạo được một đơn. Kiểm tra tổng tối đa 30 phần. |
| T13 | Sale chỉ giảm giá gốc. Voucher ngưỡng 150.000đ áp dụng khi tính cả topping. Phí lũy tiến 12.400đ làm tròn 12.000đ. |
| T14 | Khách chọn trứng, tải lại và đăng nhập. Giỏ, nhóm và ID topping gửi báo giá được giữ. Giỏ cũ đọc được. |
| T15 | Ngắt phản hồi sau khi ghi đơn, tìm lại chỉ một đơn. Gửi lại cùng mã giao dịch trả về DUPLICATE. |
| T16 | Xóa món khi đơn chờ trả tiền, webhook vẫn khớp 101.000đ. Lịch sử giữ đúng tên và giá đã chốt. |
| T17 | Kiểm tra hủy sau thanh toán, trả thiếu rồi hết hạn, hoàn suất, số tiền cần hoàn và chống xử lý lại. |
| T18 | Chef bắt đầu nấu, giao, báo đã giao. Khách xác nhận, đánh giá một lần, mở lại đúng phần đã chọn hai topping. |
| T19 | Admin thấy hai dòng, ba topping trên dòng tùy chọn. Báo cáo sản phẩm ghi 2 suất, 1 đơn, 148.000đ sau voucher. Đặt trước tổng hợp một suất dù có nhiều topping. |
| T20 | Bảng chọn không tràn ngang ở 320, 390, 440, 768, 1280px. Kiểm tra Escape, Back, cuộn sau khi đóng, chế độ giảm chuyển động và thử lại sau lỗi mạng. |

## Chạy lại

- Chạy `npm test` và `npm run typecheck` tại thư mục dự án. Bản build QA dùng `next build --webpack`.
- `npm run test:toppings:integration` cần MySQL cục bộ với quyền tạo database kiểm thử tạm. Bài kiểm thử tự tạo và xóa database có tên ngẫu nhiên, mặc định kiểm tra cổng 3307. Dùng `TEST_MYSQL_PORT` nếu cổng QA khác.
- Bài trình duyệt cần bản sao QA riêng. Dùng MySQL tại 127.0.0.1 cổng 3328, tên database bắt đầu bằng `qa_` đã chạy đủ migration. Đặt `SITE_URL` và `TEST_BASE_URL` cùng trỏ tới http://127.0.0.1:3210. Dùng cùng `DATABASE_URL` và hai đường dẫn tuyệt đối `TEST_CLOCK_OFFSET_FILE` (tệp chứa số 0), `TEST_GOONG_STUB_FILE` (tệp JSON chứa `{"metres":2400}`) cho máy chủ và tiến trình kiểm thử. Dùng Edge và khai báo `PLAYWRIGHT_MODULE` nếu Playwright nằm ngoài dự án.
- Khởi động bản build QA với `node -r ./tests/fixtures/toppings-clock.cjs -r ./tests/fixtures/goong-preload.cjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3210`. Từ cửa sổ thứ hai, chạy `npm run test:toppings:browser`. Không dùng đồng hồ mô phỏng trên máy chủ dùng chung.
- Ảnh tạo trong `.local/toppings-check` hoặc thư mục `TEST_OUTPUT`. Để phát hành, áp dụng migration 021 sau 020, sau đó triển khai ứng dụng. Giữ bảng lịch sử nếu cần quay lại bản ứng dụng cũ.
