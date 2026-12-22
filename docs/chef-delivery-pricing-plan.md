# Phí giao hàng lũy tiến theo từng bếp

**Đã triển khai và kiểm thử local.** Cài đặt bếp, báo giá, tạo đơn và chi tiết đơn đã dùng [delivery-pricing.ts](../src/lib/delivery-pricing.ts). Có [unit test](../tests/delivery-pricing.test.ts), [kiểm thử tích hợp](../tests/delivery-pricing.integration.ts) và [kiểm thử trình duyệt](../tests/delivery-pricing.browser.ts). Migration [019_chef_delivery_pricing.sql](../database/019_chef_delivery_pricing.sql) đã áp dụng trên local và TiDB production, database `toigibanthe`. Đã xác nhận đủ 10 cột và hai khóa chính. Hai bảng mới chưa có dữ liệu lúc kiểm tra. Schema TiDB đã sẵn sàng để phát hành code tính năng.

## 1. Quy tắc đã chốt

Chef đặt đơn giá cho từng khoảng đường. Mỗi đoạn chỉ chịu giá của vùng mà nó đi qua. Dùng chiều dài tuyến đường từ bếp đến **địa chỉ nhận đã chọn**, giữ chính xác đến mét. Cộng tiền các đoạn rồi làm tròn **một lần** đến 1.000đ gần nhất. Đề xuất làm tròn lên khi phần lẻ đúng 500đ.

| Khoảng đường minh họa | Đơn giá | Phần tính cho chuyến 2,4 km | Thành tiền |
|---|---:|---:|---:|
| 0 đến 2 km | 5.000đ/km | 2 km | 10.000đ |
| Trên 2 đến 5 km | 6.000đ/km | 0,4 km | 2.400đ |
| **Phí trước làm tròn** | | | **12.400đ** |
| **Phí giao thu khách** | | | **12.000đ** |

Với 69.000đ tiền món và voucher 10.000đ, **tổng thanh toán là 71.000đ**. Giao ngay, đặt trước trong ngày và đặt trước ngày mai đều dùng cùng công thức. Mỗi nhóm giao được tạo thành một đơn và chỉ cộng phí một lần, dù nhóm có nhiều món hoặc nhiều phần.

Với mỗi vùng, số mét tính phí bằng phần giao nhau giữa tuyến đường và khoảng của vùng. Dùng số nguyên để tránh sai lệch khi làm tròn.

~~~text
S = tổng (số mét từng đoạn × đơn giá đồng/km của đoạn)
phí giao = floor((S + 500.000) / 1.000.000) × 1.000 đồng
tổng đơn = tiền món sau giảm giá − min(voucher hợp lệ, tiền món) + phí giao
~~~

Mốc 2.000 m thuộc vùng đầu. Tuyến 2.001 m có 2.000 m ở vùng đầu và 1 m ở vùng sau. Không làm tròn km hoặc tiền từng vùng. Nếu số tiền trước làm tròn dưới 500đ, phí bằng 0đ. Không tự thêm mức phí tối thiểu.

## 2. Các quyết định đề xuất để bảo toàn đơn cũ

| Tình huống | Cách xử lý đề xuất |
|---|---|
| Bếp chưa cấu hình hoặc chọn dùng giá hệ thống | Giữ nguyên `platform_settings.delivery` hiện tại, gồm phí cơ bản cộng đơn giá admin nhân số km làm tròn lên. Cấu hình khởi tạo là 15.000đ cố định. Đọc giá thật từ DB. |
| Bếp bật giá riêng | Thay toàn bộ phí admin bằng bảng lũy tiến. Đơn giá 0đ có nghĩa miễn phí cho đoạn đó. Bảng rỗng hoặc lỗi phải báo lỗi, tránh rơi về giá admin. |
| Khách ở ngoài bán kính | Giữ nguyên kiểm tra khoảng cách đường thẳng theo tọa độ như trang chủ và bản đồ. Ngoài bán kính thì chặn, đúng biên vẫn được xét. |
| Khách ở trong bán kính nhưng đường đi dài hơn | So sánh tuyến Goong với bảng giá. Vượt mốc cuối hữu hạn thì chặn và cho đổi địa chỉ. Cho phép chef chủ động chọn vùng cuối mở để tính nốt phần vượt. Vẫn áp dụng bán kính. |
| Thiếu tuyến, mất mạng, Goong lỗi | Khi cần tính phí theo tuyến, giữ giỏ, báo lỗi và cho thử lại. Không tự dùng khoảng cách đường thẳng hay giá 0đ. Giá cố định của hệ thống vẫn tính được khi không có tuyến. |
| Giá thay đổi sau khi đặt thành công | Đơn cũ dùng phí, tổng và lịch giao đã lưu. Đặt lại là đơn mới, phải báo giá lại. |
| Tổng sau voucher và phí bằng 0đ | Hàm tính trả 0. Đề xuất chặn xác nhận với hướng dẫn bỏ voucher cho đến khi có luồng đơn 0đ được duyệt. Không phát QR 0đ hoặc giả lập giao dịch SePay. |

## 3. Giao diện mobile

**Chef → Cài đặt → Thông tin và vùng giao.** Đặt mục **Phí giao** ngay dưới bán kính. Chọn **Theo hệ thống** hoặc **Tự đặt giá**. Mặc định hiển thị chế độ và giá đã lưu. Tên vùng được tạo từ mốc trước, chef chỉ nhập mốc trên và đơn giá.

~~~text
Phí giao                           Tự đặt giá
Từ 0 đến [ 2 ] km           [ 5.000 ] đ/km
Trên 2 đến [ 5 ] km         [ 6.000 ] đ/km
+ Thêm vùng                   Xóa vùng cuối
□ Áp giá vùng cuối cho cả phần đường vượt mốc

Thử khoảng cách [ 2,4 ] km           12.000đ
2 km × 5.000đ + 0,4 km × 6.000đ
                              [ Lưu thay đổi ]
~~~

- Dùng các trường và nút có sẵn. Trên màn hẹp, cho nhãn và ô giá xuống hàng, giữ đơn vị bên cạnh ô. Hỗ trợ dấu phẩy hoặc chấm cho km, tối đa ba chữ số sau dấu thập phân. Tiền là số nguyên, định dạng theo tiếng Việt. Ô trống phải báo lỗi ngay tại ô, không tự biến thành 0đ.
- Khi chọn vùng cuối mở, đổi nhãn thành “Trên 2 km”, ẩn mốc trên và gửi `null`. Khi thêm vùng, yêu cầu nhập lại mốc trên hữu hạn của dòng trước. Dùng cùng hàm tính để xem thử, không gọi Goong cho ô thử km.
- Kiểm tra mốc tăng nghiêm ngặt. Đề xuất giới hạn mỗi đơn giá 0–20.000đ/km theo giới hạn admin hiện có. Báo rõ nếu mốc cuối hữu hạn thấp hơn bán kính và có thể loại một số địa chỉ. Nút lưu bị khóa khi đang gửi hoặc còn lỗi.
- **Khách → Xác nhận đặt món.** Hiện “Phí giao · 2,4 km” và “12.000đ”, chạm để xem hai đoạn, tổng trước làm tròn và số tiền thu. Phí 0đ ghi “Miễn phí”. Hiển thị tổng tiền ở nút đặt. Cho biết khoảng cách hiển thị trên trang chủ là ước tính khi cần phân biệt với tuyến thực tế.
- **Chi tiết đơn của khách, chef và admin.** Hiển thị số tiền đã chốt. Chỉ mở bảng phân tích khi có dữ liệu lịch sử. Tránh dùng `||` khi hiển thị tuyến 0 m vì sẽ bị thay bằng khoảng cách khác.

## 4. Các đầu việc cho Dev

### D1. Lưu giá riêng và bảo vệ quyền cập nhật

- Thêm migration dự kiến `database/019_chef_delivery_pricing.sql` với hai bảng bổ sung dùng MySQL/TiDB. Dùng `CREATE TABLE IF NOT EXISTS` để chạy lại được. Không sửa số liệu đơn đã có.
- `chef_delivery_pricing` gồm `chef_id VARCHAR(36) PRIMARY KEY`, `enabled BOOLEAN`, `bands JSON`, `version INT`, `updated_at DATETIME(3)`. Khi tắt, giữ bảng giá gần nhất cho lần bật sau. Thiếu bản ghi tương đương dùng hệ thống.
- `order_delivery_pricing` gồm `order_id VARCHAR(36) PRIMARY KEY`, `source VARCHAR(16)`, `pricing_version INT NULL`, `route_meters INT NULL`, `breakdown JSON` lưu các đoạn thực tính và quy tắc làm tròn. Tiền cuối cùng vẫn lấy từ `orders.delivery_fee` và `orders.total`.
- Mở rộng `KitchenSettings` trong `src/components/dashboard.tsx`, `kitchenSettingsSchema` trong `src/lib/validation.ts`, `chefOverview` trong `src/lib/manage.ts` và `POST /api/chef/settings` trong `src/app/api/[...path]/route.ts`. Dùng `ownedChef` theo phiên đăng nhập. Không nhận ID bếp từ form. Kiểm tra quyền bếp đang được phép cập nhật.
- Cho phép bỏ qua trường `deliveryPricing` để khách dùng phiên bản giao diện cũ lưu thông tin bếp mà không mất giá. Nếu có trường này, lưu cùng giao dịch với vị trí và bán kính. Khóa dòng bếp trước, đối chiếu phiên bản, trả 409 khi màn hình khác đã sửa. Tăng phiên bản và ghi lịch sử thay đổi.

Ví dụ phần dữ liệu bổ sung khi lưu cài đặt

~~~json
{
  "deliveryPricing": {
    "enabled": true,
    "version": 0,
    "bands": [
      { "upToMeters": 2000, "pricePerKm": 5000 },
      { "upToMeters": 5000, "pricePerKm": 6000 }
    ]
  }
}
~~~

### D2. Báo giá và tạo đơn dùng cùng dữ liệu

1. Giữ `distanceKm` trong `src/lib/goong.ts` cho các màn hiện tại, bổ sung `distanceMeters` từ `leg.distance.value` của tuyến xe máy bếp → địa chỉ nhận. Kiểm tra số mét nguyên, hữu hạn, không âm. Tách trường hợp không có tuyến với tuyến hợp lệ 0 m.
2. Tại `src/lib/quote.ts` và `src/lib/orders.ts`, thay hai đoạn tính phí riêng bằng `priceDelivery()` sau khi tính tiền món và voucher. Đọc cấu hình theo bếp một lần cho mỗi đơn. Chỉ truyền `bands: null` khi chủ động áp giá hệ thống. Hạn chế gọi Goong theo từng món. Thực hiện gọi mạng trước khi khóa dòng trong DB.
3. `POST /api/orders/quote` trả các trường hiện có và `deliveryPricing` gồm nguồn giá, phiên bản, số mét và các đoạn. Không nhận giá, tuyến hay phí do client tự tính. Đổi địa chỉ, đổi nhóm, sửa giỏ, voucher hoặc lịch giao phải báo giá lại và bỏ phản hồi cũ về trễ.
4. `POST /api/orders` kiểm tra đơn đã tạo theo `idempotencyKey` trước. Trong giao dịch, xác nhận lại tọa độ, bán kính, giá, suất, khung giờ và voucher theo dữ liệu mới nhất. Tính lại phí bằng cùng hàm. Nếu giá riêng đổi trong lúc lấy tuyến mà chưa có tuyến hợp lệ, yêu cầu báo giá lại.
5. Mở rộng `checkoutSchema` và payload với `expectedDeliveryFee` cùng `expectedTotal`. Bắt buộc cả hai khi dùng bảng giá riêng. Dùng `assertDeliveryQuote` so sánh phí và tổng, kể cả trường hợp voucher bù đúng phần tăng phí. Khi khác, trả `409 QUOTE_CHANGED`, không tạo đơn, không trừ suất, không ghi lượt voucher. Client cũ thiếu giá xác nhận cần tải lại báo giá. Giữ tương thích cho đơn giá hệ thống trong giai đoạn chuyển đổi.
6. Trong `src/components/app.tsx`, lưu trạng thái xác nhận theo cả phí và tổng của báo giá hiện tại. Khi có thay đổi, hiện phí cũ → mới và yêu cầu xác nhận lại. Khi tạo thành công, lưu thông tin phân tích cùng giao dịch với đơn, chỉ xóa nhóm vừa đặt.

### D3. Thanh toán, doanh thu và hoàn tiền

- QR SePay dùng phần còn thiếu `max(0, orders.total − received_amount)`. Webhook đối chiếu số tiền đã nhận với `orders.total`. Giữ nguyên luồng thiếu tiền, dư tiền, chuyển lại và xác nhận thủ công. Không cộng phí lần hai ở bước này.
- Khi hủy đơn đã thanh toán, đối soát theo số tiền thực nhận được lưu trên đơn, bao gồm phần phí đã thu. Không tra lại bảng giá hiện tại. Tiền món và phí giao vẫn tách riêng trong báo cáo.
- Sau khi có bảng mới, chạy migration trên DB kiểm thử trước. Triển khai API đọc được cả dữ liệu cũ và mới, sau đó mở giao diện cho một bếp kiểm thử. Khi cần quay về giá hệ thống, tắt giá riêng cho đơn mới, giữ nguyên đơn và dữ liệu lịch sử.

## 5. Bàn giao cho Tester

Từ thư mục dự án, chạy lần lượt

~~~powershell
npm run test:delivery-pricing
npm run typecheck
npm test
~~~

Unit test dùng dữ liệu cố định, không cần MySQL, Goong, tài khoản ngân hàng hay giao dịch thật. Test QR chỉ kiểm tra tham số số tiền trên URL do hàm hiện có tạo. Khi Dev tích hợp, giữ các test này chạy trực tiếp với hàm được cả hai API sử dụng.

**Kiểm thử tích hợp sau D1–D3.** Dùng DB riêng và giả lập tuyến Goong theo mét để tái hiện chính xác. Ghi nhận báo giá, dữ liệu đơn và số tiền QR cho cùng một mã đơn.

| Mã | Thao tác | Kết quả bắt buộc |
|---|---|---|
| QA01 | Bếp A lưu bảng mẫu rồi tải lại. Bếp B dùng phiên khác. Thử gửi ID bếp A từ B. | A giữ đúng giá. B không sửa được A. Gửi form thiếu trường giá không xóa cấu hình. |
| QA02 | Kiểm tra form ở 320 và 390 px. Nhập 2,4 rồi 2.4, mốc lặp, ô trống, giá 0 và giá âm. | Hai cách nhập hợp lệ đều cho 2.400 m. Mốc lặp, trống và âm chặn lưu. Giá 0 được lưu. |
| QA03 | Giao ngay 2.400 m, tiền món 69.000đ, voucher 10.000đ. | Báo giá, đơn và QR cùng 71.000đ. Chi tiết hiển thị phí 12.000đ. |
| QA04 | Đặt trước bữa hôm nay và ngày mai, nhiều phần cùng nhóm, sau đó đặt riêng nhóm giao ngay. | Mỗi đơn tính phí một lần. Không xóa nhóm khác. Sang ngày mới giữ nguyên phí và tổng đã chốt. |
| QA05 | Đổi địa chỉ liên tục từ tuyến 2.400 m sang 3.000 m. Cho phản hồi đầu về sau. | Chỉ dùng báo giá mới 16.000đ. Không đặt khi đang chờ báo giá. |
| QA06 | Bếp sửa đơn giá trong khi khách đang xác nhận. Gửi lại cả trường hợp tổng không đổi do voucher. | API trả 409 khi phí đổi. Giỏ, suất và lượt voucher giữ nguyên đến khi xác nhận lại. |
| QA07 | Khách cách 4 km theo đường thẳng, tuyến 5.001 m. Thử vùng cuối hữu hạn, vùng mở rồi vượt bán kính. | Hữu hạn 5 km bị chặn, vùng mở tính đủ 5.001 m. Ngoài bán kính luôn bị chặn. |
| QA08 | Giả lập Goong hết thời gian, thiếu tuyến rồi thử lại. | Giữ giỏ, không tạo đơn nếu thiếu tuyến bắt buộc. Hết lỗi thì tính lại được. |
| QA09 | Với đơn 71.000đ, giả lập nhận 60.000đ rồi 11.000đ, gửi lặp webhook. Thử thêm đơn chuyển dư. | Còn thiếu 11.000đ sau lần đầu. Đủ tiền nhận đơn một lần. Chuyển dư được đối soát. |
| QA10 | Gửi tạo đơn hai lần cùng khóa. Đổi bảng giá sau khi đặt, xem lại đơn, hủy và đặt lại. | Một đơn, một lần giữ suất. Phí cũ và khoản cần hoàn không đổi. Đặt lại lấy giá mới. |
| QA11 | Tắt giá riêng và thử bếp chưa từng cài đặt. So sánh với đơn cũ. | Dùng đúng cấu hình admin. Không cộng thêm phí nền vào bảng riêng. Đơn cũ vẫn mở được. |
| QA12 | Voucher phủ hết tiền món và phí giao được làm tròn về 0đ. | Không tạo QR 0đ, không tự ghi nhận chuyển khoản. Hiện hướng dẫn xử lý theo quy tắc đã duyệt. |

Chỉ nghiệm thu tích hợp sau khi kiểm tra các trường hợp trên, chạy lại các bộ đơn hàng, đặt trước và SePay trong môi trường kiểm thử, đồng thời build thành công. Unit test riêng chưa xác nhận luồng thanh toán thực tế.

## 6. Kết quả bàn giao

| Bộ kiểm tra | Kết quả |
|---|---|
| Unit test phí giao | 34 bài qua |
| Toàn bộ unit test | 91 bài qua |
| TypeScript | Qua |
| Production build trong bản sao QA | Qua |
| MySQL tích hợp | Qua, DB riêng được xóa sau kiểm thử |
| Trình duyệt với API và MySQL local | Qua form chef ở 320/390 px, giao ngay và đặt trước đến hoàn thành, phí trên đơn và QR |
| Dữ liệu về chậm và Goong lỗi | Qua thử lại, giữ giỏ và bỏ báo giá cũ về sau |
| Kiểm thử đặt trước hiện có | Qua |
| Kiểm thử SePay hiện có | Qua trên server QA dùng đồng hồ thực |

Tuyến Goong và giao dịch ngân hàng được giả lập, không chuyển tiền hay gửi push thật. Trình duyệt gọi API ứng dụng thật. Kiểm tra sang ngày mới dùng đồng hồ của server QA riêng. Đơn 0đ được chặn với hướng dẫn bỏ voucher theo quy tắc đã chọn trong kế hoạch.

Lệnh unit và tích hợp

~~~powershell
npm run test:delivery-pricing
npm run test:delivery-pricing:integration
npm run typecheck
npm test
~~~

Kiểm thử tích hợp chỉ chấp nhận MySQL local và tự tạo DB ngẫu nhiên. Kiểm thử trình duyệt yêu cầu server QA riêng ở port 3210, DB tên bắt đầu bằng `qa_` ở port 3328, Playwright cùng Edge và dữ liệu tuyến từ `TEST_GOONG_STUB_FILE`. Nạp `tests/fixtures/goong-preload.cjs` vào tiến trình server bằng `node --require`, cùng các biến DB/SITE_URL của QA. File JSON tuyến có dạng `{"metres":2400}`. Chạy `npm run test:delivery-pricing:browser` trong cùng cấu hình QA. Không bật bộ giả lập này trên server phục vụ khách.

Nếu cấu hình `TEST_CLOCK_OFFSET_FILE` cho server QA hỗ trợ đồng hồ giả lập, bài trình duyệt chạy thêm phần sang ngày mới và hoàn thành đơn đặt trước. File đồng hồ được trả về giá trị cũ sau kiểm thử. Báo cáo ở trên đã chạy cả phần này.
