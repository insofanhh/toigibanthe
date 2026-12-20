# Đặt trước ngày mai

## Bật và sử dụng

1. Chạy migration bằng `npm run db:migrate` với `DATABASE_URL` trỏ đúng database. Migration mới là `database/017_preorders.sql`, chỉ thêm bảng; không xóa dữ liệu cũ. Các entrypoint sử dụng tính năng cũng khởi tạo bảng theo cơ chế idempotent hiện có của dự án.
2. Admin vào **Cài đặt → Đặt trước cho ngày mai**, kiểm tra giờ mở bán từng bữa (phải trước giờ hết nhận), bật nhận đặt trước và lưu. Các giá trị mặc định: sáng 06:00, trưa 09:00, tối 16:00, đêm 20:00; giờ hết nhận lấy từ cài đặt bữa đang có.
3. Chef vào **Thực đơn → Ngày mai**, thêm món và số suất còn nhận. Có thể sao chép món hôm nay sang bản nháp; thao tác này không ghi đè món ngày mai đã có và không tự đăng.
4. Mở phần **Lịch giao** của từng bữa, thêm các khung giao và sức chứa tối đa theo số đơn, chọn **Đăng thực đơn, tự mở bán theo lịch**, rồi lưu.
5. User xem **Ngày mai** hoặc section **Đặt trước cho ngày mai** trên Home. Một sản phẩm được gộp các bữa thành một thẻ; chọn bữa/khung giao trước khi thêm giỏ. Ngày giao chỉ đọc và được kiểm tra lại trên server.
6. Checkout cho đổi sang khung khác của cùng bữa; phải kiểm tra lại giá, tồn kho và chỗ trống. Không trộn bếp, ngày, bữa hoặc khung giao trong một đơn.

## Quy tắc

- Chỉ ngày mai theo `Asia/Ho_Chi_Minh` được đặt trước. API không cho chef tạo thực đơn cách nhiều ngày.
- Sang ngày mới, thực đơn trở thành hôm nay. Trước giờ mở: chờ mở bán; từ giờ mở đến giờ hết nhận: đặt thường. Chuyển chế độ được tính từ giờ server, không cần cron cập nhật trạng thái từng món.
- Giỏ đã lưu qua nửa đêm không tự chuyển ngày. User được yêu cầu chọn lại lịch; đơn đã tạo giữ nguyên ngày và khung giao đã chốt.
- Đặt trước và đặt thường dùng cùng `daily_menu.id`, không nhân bản/reset tồn kho lúc mở bán.
- Mỗi bữa/ngày có lịch riêng. Bếp đóng hôm nay chỉ tạm dừng lịch hôm nay; ngày mai không bị ảnh hưởng. Tạm dừng chỉ ngừng đơn mới; đơn đã đặt vẫn phải thực hiện hoặc xử lý hủy/hoàn tiền.
- Khung giao không chồng nhau trong cùng bữa, tối đa 2 giờ mỗi khung, kết thúc chậm nhất 3 giờ sau giờ hết nhận. Khung qua nửa đêm thuộc ngày phục vụ của bữa quẩy đêm. Không nhận thêm khi đã tới giờ bắt đầu khung.
- Giữ suất và chỗ giao khi tạo đơn, tối đa 10 phút để thanh toán, không vượt giờ hết nhận hoặc giờ bắt đầu khung. Hết hạn/hủy trả suất và chỗ giao trong cùng transaction. Không trả suất của đơn đã kết thúc lần thứ hai.
- Thanh toán dùng SePay và tài khoản chef đã chốt trên đơn; webhook và xác nhận thủ công giữ luồng hiện tại. Không thu thêm tiền lúc mở bán.
- Chef được nhận đơn trước, nhưng chỉ bắt đầu chuẩn bị từ giờ mở bán. Đơn đặt trước đã nhận được khách hủy trước hạn hủy, đi kèm yêu cầu hoàn tiền theo luồng hiện tại. Sau hạn, liên hệ bếp/hỗ trợ.
- Đổi giờ mặc định không đổi lịch đã tạo hoặc đơn cũ. Khung đã có đơn không đổi giờ và không giảm sức chứa dưới số đơn đang giữ chỗ. Giá mới chỉ áp dụng cho đơn mới.

## Realtime và tác vụ nền

- `catalog-changed` đi qua `realtime_outbox` và WebSocket, chỉ chứa tín hiệu tải lại danh sách, không chứa dữ liệu đơn. Client giữ cache cũ khi tải lại để tránh nháy UI.
- Frontend kiểm tra lại tại giờ mở, giờ hết nhận, giờ bắt đầu khung, nửa đêm và khi trở lại tab. Catalog cũng dùng cơ chế refresh nền hiện có cho khách chưa đăng nhập hoặc mất WebSocket.
- `processPreorderReminders` được gọi bởi service realtime và `/api/cron` hiện có, dùng khóa và `reminded_at` chống gửi trùng. Nhắc chef các đơn đã trả tiền sắp phục vụ, qua thông báo và push hiện có.
- Không có biến môi trường mới. Cần duy trì cấu hình WebSocket, push và scheduler hiện có; khi deploy phải cập nhật cả service web và realtime.

## Theo dõi

User có nhóm đặt trước; chef có bộ lọc đặt trước và tổng suất theo món/bữa. Admin tổng quan có số đơn cần phục vụ, số suất, giá trị đã trả và đơn quá giờ giao, cùng bảng theo ngày/bếp. Giá trị đã nhận trước được ghi rõ và không cộng thành doanh số hoàn thành.

## Kiểm thử

```powershell
npm test
npm run test:preorders
npm run typecheck
npm run build
```

Integration chỉ chạy trên database local, tạo fixture riêng và dọn theo ID. Browser regression dùng `npm run test:preorders:browser`, Playwright (`PLAYWRIGHT_MODULE` nếu cài ngoài repo), app local và API mock; kiểm tra mobile không tràn, chọn bữa/khung, ngày chỉ đọc, payload checkout và chef đăng lịch.
