Logo app đã thay spinner tại màn hình chờ tài khoản, khởi tạo giỏ hàng, khởi tạo bếp và khởi tạo quản trị. Loading trong các mục quản trị dùng cùng nét vẽ trong vùng nội dung. Skeleton danh sách món và spinner của button tiếp tục phục vụ từng ngữ cảnh.

Logo dùng SVG từ `src/components/app-icon.tsx`, chia thành miệng bát, thân bát và ba làn hơi. Header và biểu tượng trong đăng nhập dùng chung hình học này. Hiệu ứng chuyển icon của header sau 4 giây vẫn hoạt động riêng.

| Mốc từ lúc bắt đầu chờ | Hành vi |
|---|---|
| Dưới 180ms | Chưa hiện nét logo |
| 180–400ms | Vẽ miệng bát |
| 350–740ms | Vẽ thân bát |
| 670–1.130ms | Vẽ lần lượt ba làn hơi |
| Sau khi vẽ | Hơi chuyển động nhẹ theo chu kỳ 1,65 giây |
| Từ 2,5 giây | Hiện dòng trạng thái bên dưới |
| Dữ liệu sẵn sàng hoặc có lỗi | Gỡ loading ngay |

Logo có kích thước 88px trên mobile và 104px từ 768px khi chờ toàn trang. Lớp chờ nằm trực tiếp trong body để không bị lệch bởi animation chuyển trang. Thanh điều hướng ở trên lớp chờ và tiếp tục dùng được.

`BrandLoadingProvider` giữ một lớp chờ chung khi các bước tải tài khoản, tải mã giao diện và tải dữ liệu diễn ra liên tiếp. Các component đăng ký trong effect và hủy khi rời màn hình. Khi đổi bước chờ, dòng trạng thái cập nhật mà không khởi động lại nét vẽ. Khi dữ liệu nền làm mới, component tiếp tục hiển thị dữ liệu hiện có.

`BrandLoading` mặc định dùng toàn màn hình. `mode="section"` giữ hiệu ứng trong vùng nội dung có chiều cao tối thiểu 240px. Cả hai hỗ trợ `prefers-reduced-motion` bằng logo tĩnh và có văn bản dành cho trình đọc màn hình. Component không khóa cuộn trang.

Kiểm thử tự động dùng `npm run test:loading:browser` với `PLAYWRIGHT_MODULE` trỏ đến Playwright đã cài và `TEST_BASE_URL` trỏ đến máy chủ local. API được giả lập trong từng phiên trình duyệt, không tạo đơn hay đổi dữ liệu tài khoản.

Các tình huống đã đạt trên bản build production chạy local gồm tải nhanh, tải chậm, căn giữa ở 320/390/768/1280px, nét vẽ hoàn tất, vòng lặp hơi nước, giảm chuyển động, lỗi và thử lại, chuyển bước tài khoản sang bếp, làm mới dữ liệu nền, rời trang khi đang chờ và loading trong vùng quản trị. Không ghi nhận lỗi JavaScript trong các tình huống này.

TypeScript và build production đã đạt. Bộ kiểm tra luồng giỏ hàng dành cho khách chưa đăng nhập cũng đạt ở 320/390/1280px, gồm đăng nhập, đăng ký, xác minh, khôi phục mật khẩu và quay lại đúng checkout. Việc kiểm tra mobile dùng Edge mô phỏng kích thước và cảm ứng. Chưa kiểm tra trực tiếp bằng thiết bị iOS, Android hoặc trình đọc màn hình thực tế.

Thay đổi này không cần migration hay biến môi trường mới.
