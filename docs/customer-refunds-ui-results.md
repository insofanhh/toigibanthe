# Kết quả cập nhật UI đối soát và hoàn tiền của user

Đã triển khai danh sách, chi tiết và hộp thoại phản hồi theo [kế hoạch](customer-refunds-ui-plan.md). Các bộ kiểm thử tự động đã chạy thành công trên môi trường local tách biệt. Đợt này không cập nhật database production và không cần migration database.

## Kết quả giao diện

- Đồng bộ ba tab với giao diện user, thể hiện rõ tab đang chọn và số hồ sơ từng nhóm. Badge giới hạn hiển thị `99+`, nhãn truy cập giữ số chính xác.
- Thẻ gọn hơn, tên bếp và số tiền nằm cùng hàng, mã đơn và ngày ở dòng phụ. Mỗi hồ sơ có một trạng thái chính và hướng dẫn theo góc nhìn người đang dùng.
- Nút **Xác nhận tiền hoàn** nằm trực tiếp trên thẻ khi đủ điều kiện, tách khỏi liên kết xem chi tiết.
- Xác nhận qua hai bước, chọn nhận đủ, nhận một phần hoặc chưa nhận, rồi kiểm tra lại trước khi gửi. Không có lựa chọn mặc định.
- Chi tiết gom số tiền và trạng thái ở đầu, đưa thao tác cần làm lên trước, thu gọn thông tin yêu cầu. Tiến trình hiển thị bốn mốc gần nhất và có thể mở toàn bộ.
- Chứng từ chỉ tải khi user mở liên kết. Nội dung ghi nhận liên hệ nội bộ của admin không xuất hiện trong tiến trình công khai.
- Tải thêm nối danh sách, cập nhật nền giữ thẻ đang xem, tab đang chọn và nội dung đang nhập. Quay lại từ chi tiết hoặc đơn hàng giữ danh sách đã tải và vị trí cuộn.
- Hồ sơ được admin duyệt vẫn phân biệt với việc user đã thực nhận tiền. Đã xác nhận đủ nhưng còn chờ chứng từ thì hiển thị đúng việc đang chờ.

Ảnh kiểm tra ở chiều rộng 390px nằm tại các đường dẫn local sau.

- [Danh sách cần xác nhận](../.local/customer-refunds-ui-qa/screenshots/list-confirm-390.png)
- [Chi tiết yêu cầu](../.local/customer-refunds-ui-qa/screenshots/detail-390.png)
- [Phản hồi nhận một phần](../.local/customer-refunds-ui-qa/screenshots/sheet-partial-390.png)

## Kết quả kiểm thử

| Bộ kiểm tra | Kết quả |
| --- | --- |
| Unit tests toàn dự án, gồm helper UI hoàn tiền | 110/110 đạt |
| Tích hợp đối soát và hoàn tiền | 31/31 nhóm đạt |
| Tích hợp phân vùng thông báo | 47/47 kiểm tra đạt |
| Browser UI hoàn tiền mới | 18/18 nhóm đạt |
| Browser hồi quy luồng hoàn tiền cũ, gồm Chef/Admin | 17/17 nhóm đạt |
| TypeScript | Đạt |
| Production build | Đạt |

Browser test dùng Chromium headless và bản build production local, MySQL tách biệt trên cổng 3328, app trên cổng 3210 và WebSocket trên cổng 3211. Không dùng giao dịch ngân hàng thật, không gửi email hoặc push tới khách thật, không thay đổi database production.

### Đối chiếu nhóm tình huống trong kế hoạch

| Mã | Bằng chứng kiểm thử tự động |
| --- | --- |
| R01, R03 | Dữ liệu 0/3/0, tab mặc định Cần xác nhận, active và số lượng đúng, câu chữ hướng user và CTA rõ |
| R02 | Tên dài, tiền 99.999.999đ, không tràn ở 320/390/430/768/1280px, nhãn số lượng 1.001 chính xác |
| R04, R05 | Cả ba phản hồi qua hai bước, không chọn thì chưa gửi, chặn số âm, 0, số thập phân, bằng hoặc vượt khoản cần hoàn |
| R06 | Cập nhật phiên bản và số tiền khi sheet đang mở yêu cầu xem lại, giữ dữ liệu nhập còn hợp lệ |
| R07 | Bấm gửi lặp chỉ lưu một lần, mất phản hồi sau khi server đã lưu không tạo xác nhận tài chính lần hai |
| R08, R09 | Phân biệt nhận đủ với chờ chứng từ hoặc chờ duyệt, admin duyệt không tự ghi user đã nhận tiền |
| R10 | Nhận một phần và chưa nhận mở đúng luồng kiểm tra, hồ sơ chuyển nhóm nhưng tab đang xem giữ nguyên, hồi quy kiểm tra Báo nhầm |
| R11, R12 | Quá hạn sau khi đã nhận đủ không nhắc hoàn lại tiền, yêu cầu không có khoản hoàn không có CTA nhận tiền |
| R13 | Quay lại qua trang đơn hàng giữ đúng tab, 69 thẻ đã tải và vị trí cuộn, mở trực tiếp chi tiết có hướng quay về đúng nhóm |
| R14, R15 | Tải thêm 20→40→44, cập nhật hồ sơ đã tải ở trang sau, thêm 25 hồ sơ đầu danh sách được 69 ID duy nhất, lỗi lần đầu không hiện danh sách rỗng giả và thử lại phục hồi |
| R16 | Đóng sheet khôi phục cuộn và focus, hủy không ghi phản hồi, mở toàn bộ tiến trình rồi đóng trả focus |
| R17 | Không đọc được hồ sơ hoặc dữ liệu làm mới của người khác, link sai bị chặn, đổi tài khoản xóa dữ liệu và hành động của phiên trước |
| R18 | Kiểm tra tràn ngang và bố cục trên năm chiều rộng, vùng thao tác và dữ liệu dài được xem lại qua ảnh |
| R19 | Chạy với reduced motion, điều khiển radio và gửi bằng bàn phím, Escape đóng và trả focus |
| R20 | Bộ hồi quy Chef/Admin kiểm tra liên hệ, cảnh báo, tạm dừng bếp, gửi chứng từ, xem phản hồi và phân quyền |

Trường hợp badge 1.001 dùng dữ liệu phản hồi đọc được giả lập ở browser để kiểm tra hiển thị và nhãn truy cập. Bộ tích hợp riêng có dữ liệu 1.000 hồ sơ để kiểm tra phân trang và quyền sở hữu, không tạo 1.001 giao dịch ngân hàng thật.

## Các điểm đã chỉnh trong quá trình test

- Lỗi tải lần đầu chỉ hiện trạng thái lỗi và nút thử lại, tránh hiển thị nhầm là chưa có yêu cầu.
- Bảo toàn thông tin khôi phục cuộn trước cập nhật nền, hoàn thành khôi phục sau khi nội dung đã được dựng. Test điều hướng chờ URL hoàn tất trước thao tác quay lại.
- Làm mới cả các thẻ đã tải ở trang sau, loại hồ sơ chuyển nhóm và nối đủ hồ sơ mới, tránh thiếu hoặc trùng thẻ khi dữ liệu thay đổi.
- Sheet vẫn cập nhật đúng khi server đã lưu nhưng phản hồi bị mất, hoặc hồ sơ đổi phiên bản và số tiền trong lúc đang xem bước xác nhận.
- Cập nhật dữ liệu theo tài khoản, tránh dùng lại danh sách và sheet của người trước trên cùng thiết bị.

## Phạm vi kỹ thuật

Thành phần và CSS mới nằm riêng trong khu vực customer refunds. Các hành động tài chính tiếp tục dùng endpoint và điều kiện xác thực hiện có, khóa chống trùng và phiên bản khoản tiền.

API đọc bổ sung `group_id` và cho phép làm mới tối đa 100 ID mỗi lần. Cùng truy vấn vẫn kiểm tra chủ sở hữu. ID sai định dạng hoặc quá giới hạn bị từ chối. Không thêm bảng hay đổi dữ liệu thanh toán.

Các bộ test và lệnh đã có trong `package.json`.

```powershell
npm test
npm run typecheck
npm run test:refunds
npm run test:notifications
npm run test:refunds:browser
npm run test:refunds:ui:browser
npm run build
```

Các bài tích hợp/browser cần cấu hình database QA local có quyền tạo database tạm, app và WebSocket cùng môi trường. Chúng kiểm tra địa chỉ local trước khi chạy. Dữ liệu fixture được dọn sau khi hoàn tất.

## Giới hạn nghiệm thu

Chưa kiểm thử trực tiếp trên Safari iOS và Chrome Android của thiết bị thật. Phóng chữ theo hệ điều hành, bàn phím ảo và trình đọc màn hình thật vẫn cần kiểm tra trên thiết bị trước khi coi mobile đã được nghiệm thu đầy đủ. Kết quả hiện tại xác nhận bộ tự động và giao diện trong Chromium mô phỏng mobile đã đạt.
