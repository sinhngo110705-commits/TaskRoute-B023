# TaskRoute · B-023

TaskRoute điều phối yêu cầu công việc trong Google Sheets. n8n kiểm tra dữ liệu, dùng Gemini để đề xuất đầu việc và người phụ trách, rồi ghi kết quả về bảng điều phối.

| Làn | Xử lý |
| --- | --- |
| Xanh | Ghi đầu việc và thông báo cho người được giao theo kênh đã cấu hình. |
| Vàng | Chờ điều phối viên duyệt phương án qua Telegram rồi ghi đầu việc. |
| Đỏ | Ghi lỗi có mã và hướng dẫn sửa yêu cầu. Dòng thiếu hạn bàn giao trả về ERR_MISSING_DEADLINE. |

## Bắt đầu với workspace thử nghiệm

1. Tạo một Google Sheets mới. Trong **Tiện ích mở rộng → Apps Script**, thêm các tệp trong thư mục [apps_script](apps_script). Tải lại Sheets, chạy mục khởi tạo từ menu **TaskRoute** và nhập các thành viên thử nghiệm.
2. Mở n8n hoặc chạy bản Docker ở dưới. Nhập [TaskRoute_Main](n8n/TaskRoute_Main.json) và [TaskRoute_HITL_Callback](n8n/TaskRoute_HITL_Callback.json). Tạo các credential của riêng bạn cho Google Sheets OAuth2, Gemini Header Auth, Telegram Bot và xác thực webhook. Trong Main, header tiếp nhận là **x-taskroute-secret**. Callback Telegram dùng header **x-telegram-bot-api-secret-token**.
3. Trỏ Apps Script đến URL HTTPS có đường dẫn **/webhook/taskroute-ingest** theo cấu hình nút Webhook Ingest và điền cùng mã xác thực. Với luồng Vàng, đăng ký webhook bot **/webhook/taskroute-telegram**, bật sự kiện **callback_query**, cấu hình bảng tính và người có quyền duyệt. Chỉ lưu mã xác thực trong cấu hình riêng hoặc kho credential.
4. Bật hai workflow. Trên Sheets, chọn một dòng rồi bấm **TaskRoute → Xử lý dòng đang chọn**. Kiểm tra n8n Executions, Telegram và Canvas trong Google Sheets.

## n8n bằng Docker

1. Sao chép [env.example](env.example) thành tệp .env tại thư mục gốc. Đặt khóa mã hóa riêng và WEBHOOK_URL theo địa chỉ HTTPS của môi trường chạy.
2. Chạy lệnh dưới từ thư mục gốc. Trình biên tập mặc định ở cổng 5679. Google Apps Script và Telegram cần một địa chỉ HTTPS với cấu hình webhook phù hợp.

    docker compose --env-file .env -f docker/docker-compose.yml up -d

[config](config) chứa quy tắc dự án. [prompts](prompts) chứa prompt điều phối của TaskRoute. Repo phục vụ việc xem và thử nghiệm mã của hồ sơ B-023. [Dữ liệu thử nghiệm và kết quả XLSX](https://drive.google.com/drive/folders/1_sCJJ2Y_VS5E1TYnuu-lGVUY8-dh1ZmQ) dùng thành viên hư cấu.
