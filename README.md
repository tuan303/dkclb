# NSHM Clubs

MVP full-stack cho quy trình đăng ký câu lạc bộ ngoại khóa của Trường Ngôi Sao Hoàng Mai. Hệ thống giữ nguyên định hướng giao diện mobile-first của prototype và bổ sung API, xác thực theo phiên, kiểm tra nghiệp vụ phía server, Cloud Firestore và SQLite dự phòng cho phát triển/kiểm thử.

## Chức năng đã triển khai

### Cổng Phụ huynh

- Đăng nhập bằng tài khoản demo và duy trì phiên làm việc bằng cookie `HttpOnly`.
- Chuẩn hóa SĐT từ Sheet: `912345678` thành tài khoản `0912345678`; cùng một SĐT tự động liên kết nhiều con.
- Khi tạo tài khoản từ Sheet, SĐT là mật khẩu **khởi tạo một lần** và phụ huynh bắt buộc đổi sang mật khẩu riêng tối thiểu 8 ký tự, có chữ hoa, chữ thường, số và ký tự đặc biệt.
- Khóa tạm 15 phút sau 5 lần đăng nhập sai liên tiếp.
- Chỉ xem học sinh đã liên kết với tài khoản.
- Lọc CLB theo học sinh, nhóm môn và tình trạng quota.
- Chỉ hiển thị lớp thuộc đợt đăng ký đang mở, kèm hạn nộp và đếm ngược theo giờ máy chủ.
- Kiểm tra điều kiện khối, đăng ký trùng CLB, giao nhau lịch học và giới hạn số CLB của đợt.
- Đăng ký lớp còn chỗ hoặc vào danh sách chờ khi lớp đầy.
- Thời khóa biểu tuần theo từng học sinh, kèm phòng, giáo viên và trạng thái từng đơn.
- Theo dõi trạng thái kèm hướng dẫn việc cần làm tiếp, và gửi yêu cầu hỗ trợ.

### Cổng Nhà trường

- Giao diện đăng nhập Microsoft 365 bằng Authorization Code Flow + PKCE, giới hạn đúng tenant và tên miền `@hoangmaistarschool.edu.vn`.
- Dashboard lấy dữ liệu trực tiếp từ cơ sở dữ liệu.
- **Quản trị đợt đăng ký:** tạo/sửa đợt, đặt thời gian mở–đóng theo giờ Việt Nam, giới hạn số CLB mỗi học sinh, mở/đóng đăng ký. Hệ thống tự ngừng nhận đơn khi hết hạn và chỉ cho phép một đợt mở tại một thời điểm.
- **Khai báo danh mục:** khai báo nhóm môn (Thể thao, Nghệ thuật…) và tên CLB ở một màn riêng, tách khỏi việc xếp lịch. Đổi tên một nhóm môn sẽ đổi luôn nhóm ghi trên mọi CLB đang dùng, trong một giao dịch.
- **Quản trị CLB và lớp:** tạo/sửa CLB, thêm nhiều ca học cho một CLB (mỗi ca có lịch, phòng, giáo viên, sĩ số, học phí và khối áp dụng riêng), ngừng mở hoặc mở lại từng ca.
- **Nhập danh mục hàng loạt từ Excel/CSV** với bước rà soát trước khi ghi.
- Chốt an toàn khi sửa danh mục: không hạ sĩ số xuống dưới số chỗ đã dùng, không ngừng mở lớp đang có đơn hiệu lực, không xếp hai lớp trùng phòng cùng khung giờ trong một đợt.
- Danh sách CLB/lớp, quota, học phí và tỷ lệ lấp đầy.
- Lọc đơn theo trạng thái và tìm kiếm.
- Xác nhận phí với kiểm tra chuyển trạng thái và audit log.
- Xuất báo cáo đăng ký CSV từ server.
- Hiển thị cấu trúc module và ma trận phân quyền đề xuất.
- Kiểm tra kết nối Google Sheets ở chế độ chỉ đọc, tự nhận diện mapping cột và thống kê lỗi nguồn mà không trả dữ liệu cá nhân về log.

## Chạy ứng dụng

Yêu cầu Node.js `22.5+`.

```powershell
pnpm install
pnpm start
```

Mở [http://127.0.0.1:4173](http://127.0.0.1:4173).

Các lệnh hỗ trợ nếu sử dụng npm:

```powershell
npm run dev
npm test
npm run check
```

## Tài khoản demo (chỉ khi bật NSHM_SEED_DEMO=1)

| Cổng | Tài khoản | Mật khẩu/OTP |
|---|---|---|
| Phụ huynh | `0901234567` | `123456` |
| Nhà trường · quản trị | `admin@nshm.edu.vn` | `Admin@123` |
| Nhà trường · giáo vụ | `giaovu@nshm.edu.vn` | `Admin@123` |

Các tài khoản này chỉ dùng cho demo. Luồng production: phụ huynh đăng nhập bằng số điện thoại (mật khẩu khởi tạo cũng là số đó, bắt buộc đổi ngay lần đầu), nhà trường dùng Microsoft 365 SSO.

## Cấu hình Microsoft 365

Tạo **App registration** trong Microsoft Entra ID của trường, chọn mô hình single-tenant và thêm Redirect URI loại **Web**. Production dùng Vercel OIDC Federated Credential nên không tạo và không lưu Client Secret:

```text
MICROSOFT_TENANT_ID=<Directory tenant ID>
MICROSOFT_CLIENT_ID=<Application client ID>
MICROSOFT_REDIRECT_URI=https://clb.nshm.vn/api/auth/microsoft/callback
MICROSOFT_ALLOWED_DOMAIN=hoangmaistarschool.edu.vn
```

Redirect URI trên Entra ID phải khớp tuyệt đối với biến môi trường. Ở production, đổi thành URL HTTPS thật. Backend xác thực cả `tid` (tenant) và hậu tố email; frontend không nhận hoặc lưu access token Microsoft.

## Chạy với Cloud Firestore

Frontend đã dùng Firebase Web config của dự án `dkclb-2626f` để khởi tạo ứng dụng và Analytics. Dữ liệu nghiệp vụ không được ghi trực tiếp từ trình duyệt; Firestore Rules chặn toàn bộ client và chỉ backend được IAM cho phép truy cập.

1. Bật Cloud Firestore trong Firebase Console của dự án `dkclb-2626f`.
2. Cấp service account quyền `Cloud Datastore User` và quyền đọc Sheet bằng cách share Viewer.
3. Kết nối Vercel Production với service account qua Workload Identity Federation và Vercel OIDC.
4. Cấu hình các biến Production trong Vercel:

```powershell
DATA_BACKEND=firestore
FIREBASE_PROJECT_ID=dkclb-2626f
GCP_PROJECT_NUMBER=810121949696
GCP_SERVICE_ACCOUNT_EMAIL=nshm-sheet-reader@dkclb-2626f.iam.gserviceaccount.com
GCP_WORKLOAD_IDENTITY_POOL_ID=vercel
GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID=vercel
```

Lần kết nối đầu tiên, backend tạo catalog CLB và các collection cần thiết. Production đọc/ghi tài khoản, liên kết phụ huynh–học sinh, phiên đăng nhập, trạng thái OAuth, đơn đăng ký, hỗ trợ và audit trực tiếp trong Firestore. Token phiên chỉ được lưu dưới dạng SHA-256; cookie gốc là `HttpOnly`, `Secure`, `SameSite=Lax`.

Production không dùng service-account JSON hoặc private key dài hạn. Máy local vẫn có thể dùng ADC ngắn hạn khi cần kiểm tra.

Để triển khai Firestore Rules và indexes sau khi đăng nhập Firebase CLI:

```powershell
firebase deploy --only firestore
```

Rules hiện chặn toàn bộ truy cập client; backend Admin SDK được kiểm soát bằng IAM.

## Quản trị danh mục và nhập từ Excel

Trong cổng Nhà trường:

1. **Đợt đăng ký → + Tạo đợt đăng ký.** Đặt tên, năm học, học kỳ, thời gian mở–đóng (giờ Việt Nam) và số CLB tối đa mỗi học sinh. Đợt ở trạng thái `Bản nháp` chưa hiển thị với phụ huynh.
2. **Khai báo danh mục** — khai nhóm môn và tên CLB (xem mục dưới).
3. **CLB & lịch học → + Tạo CLB**, sau đó thêm từng ca học. Một CLB có thể có nhiều ca khác thứ, khác phòng, khác khối áp dụng.
4. **CLB & lịch học → Nhập từ Excel** để khai hàng loạt.

File nhập có **mỗi dòng là một ca học**; các dòng cùng mã hoặc cùng tên CLB được gộp thành một CLB nhiều ca. Cột bắt buộc:

| Cột | Ví dụ giá trị chấp nhận |
|---|---|
| Tên CLB | `Guitar` |
| Khối | `3-5`, `1,2,3`, `Khối 6-9` |
| Thứ | `Thứ 2`, `T2`, `2`, `CN`, `Monday` |
| Khung giờ | `16:15-17:30`, `16h15 – 17h30` (hoặc tách hai cột Giờ bắt đầu / Giờ kết thúc) |
| Phòng | `Phòng Nhạc 2` |
| Giáo viên | `Thầy Sơn` |
| Sĩ số | `14` |
| Học phí | `1.500.000`, `1500000` |

Cột tùy chọn: `Mã CLB`, `Nhóm môn`, `Tên lớp`, `Mô tả`, `Biểu tượng`, `Sĩ số tối thiểu`.

File `.xlsx` được đọc ngay trong trình duyệt (không tải file lên máy chủ). Máy chủ chỉ nhận bảng dữ liệu đã đọc, tự nhận diện cột, kiểm tra từng dòng rồi trả về bản rà soát: số dòng hợp lệ, dòng lỗi kèm lý do, cảnh báo trùng phòng và trùng ca. Chỉ khi không còn dòng lỗi mới xuất hiện nút ghi vào hệ thống. Thao tác ghi **chỉ thêm hoặc cập nhật** theo mã CLB và khung lịch, không xóa CLB hay lớp đang có, và được ghi vào audit log.

### Khai báo danh mục: nhóm môn và tên CLB (10/11/2026)

Danh mục của trường có ba tầng: **Nhóm môn → Tên CLB → Tên lớp**. Một CLB có nhiều lớp khác giờ, khác phòng, khác giáo viên; đơn đăng ký của phụ huynh treo vào **lớp** chứ không vào CLB.

Menu **Khai báo danh mục** (quyền `danh-muc`, giáo vụ trở lên) hiện đủ ba tầng và là nơi khai cấu trúc. Màn **CLB & lịch học** vẫn là nơi xếp lịch theo từng đợt. Hai màn dùng CHUNG bảng `clubs` và `club_classes`; tầng Lớp ở màn Khai báo gọi lại ĐÚNG form lớp của màn kia, nên mọi lá chắn (không hạ sĩ số dưới số chỗ đã dùng, không trùng phòng cùng khung giờ, không ngừng mở lớp đang có đơn) vẫn còn nguyên.

Mỗi lớp có **Tên lớp** và **Mã lớp**, cả hai do nhà trường tự đặt — mã **không** tự sinh, vì họ đang mã hoá sẵn khối và ca vào đó theo quy ước riêng (`BD2A1.1`, `BD3A1CS`), máy đoán là đoán sai. Mã để trống được (dữ liệu cũ và file nhập hàng loạt chưa có cột này), nhưng đã đặt thì **không được trùng** với lớp nào khác; máy chủ trả 409 `CLASS_CODE_TAKEN` và nói rõ mã đang thuộc lớp nào của CLB nào. Riêng **mã CLB** thì vẫn tự sinh từ tên khi để trống.

Từ 10/11/2026, giao diện quản trị gọi thống nhất là **lớp** thay cho "ca học"; cột "Mã lớp" cũng đọc được khi nhập danh mục từ Excel.

**Nhóm môn** là bảng riêng `club_categories`, nhưng `clubs.category` **vẫn là chữ** chứ không đổi sang khoá ngoại: cổng phụ huynh lọc theo chữ, Dashboard gom theo chữ, file Excel nhập vào cũng mang chữ. Danh mục là lớp khai báo nằm trên dữ liệu chữ sẵn có.

- **Nạp lần đầu tự động.** Lượt mở màn đầu tiên nhận hết nhóm môn đang có trong dữ liệu CLB vào danh mục, nên không phải gõ lại. Nhóm xuất hiện sau đó (ví dụ từ một file Excel) hiện ở hàng **"chưa khai báo"** để nhận vào hoặc sửa tên.
- **Đổi tên là sửa dữ liệu hàng loạt.** Đổi tên một nhóm sẽ ghi tên mới xuống mọi CLB đang dùng, trong MỘT giao dịch. Cập nhật theo `id` của từng CLB chứ không bằng `WHERE category = tên cũ`: MySQL chạy `utf8mb4_unicode_ci` nên `=` không phân biệt dấu lẫn hoa thường, còn SQLite của bộ kiểm thử so từng byte — cùng một câu lệnh sẽ cho hai kết quả khác nhau.
- **Sửa chính tả cũng cascade.** Đổi "Nghệ Thuật" thành "Nghệ thuật" vẫn đẩy chữ mới xuống CLB; không đẩy thì phụ huynh thấy hai nút lọc gần giống hệt nhau.
- **Đổi sang tên của nhóm khác là GỘP**, phải xác nhận riêng vì không tự hoàn lại được.
- **Xoá nhóm** chỉ khi không còn CLB nào dùng (đếm cả CLB đang ẩn). Còn CLB thì chặn và kể tên.
- **Xoá CLB** chỉ khi CLB chưa có BẤT KỲ ca học nào, kể cả ca đã ẩn. CLB đã có ca thì "bớt" đúng cách là **ẩn**, vì đơn đăng ký của phụ huynh treo vào ca chứ không vào CLB.
- **Thứ tự** khai ở đây chính là thứ tự hàng nút lọc bên cổng phụ huynh; nhóm chưa khai báo xếp cuối.
- Ô "Nhóm môn" trong form CLB gợi ý từ danh mục nhưng **vẫn nhập tự do được**, và luôn giữ giá trị đang có của CLB kể cả khi nó chưa nằm trong danh mục.

Nền Firestore (bản kế thừa) không có bảng này; máy chủ trả 501 với thông báo rõ thay vì vỡ. Danh mục nằm trong bản sao lưu (`clubCategories`); tệp sao lưu cũ không có khoá này vẫn khôi phục được bình thường.

## Khảo sát "học tiếp khóa sau" (10/12/2026)

Một năm hai khóa theo học kỳ. Gần cuối khóa, nhà trường mở phiếu cho **từng lớp**; phụ huynh trả lời ngay trong cổng. Đủ em thì khai giảng khóa tiếp theo, thiếu thì mở đăng ký cho phụ huynh mới.

Luật tính toán nằm trọn ở `khao-sat.mjs`. Ba quyết định của nhà trường được khoá lại bằng test, vì sửa nhầm một trong ba là quyết định khai giảng dựa trên số sai:

- **Quyết định theo TỪNG LỚP**, không gộp các lớp cùng CLB.
- **"Chưa chắc" KHÔNG tính là học tiếp.** Phiếu có bốn lựa chọn: Có · Có nhưng cần đổi buổi · Chưa chắc · Không. Chỉ hai lựa chọn đầu được đếm vào "đủ".
- **Ngưỡng sĩ số được CHỤP lúc mở phiếu**, không đọc sống từ `club_classes`: giáo vụ sửa lớp giữa chừng thì con số đổi dưới chân người đang quyết định. Cùng lý do `registrations` chụp `fee_snapshot`.

Sĩ số tối thiểu mặc định của hệ thống là **0**, và nhập Excel không có cột thì cũng là 0 — nên phần lớn lớp trên dữ liệu thật chưa khai ngưỡng. Với ngưỡng 0 thì phép so nào cũng ra "đủ", kể cả khi không em nào trả lời, nên hệ thống **từ chối nói đủ hay thiếu** và bảo khai ngưỡng trước.

Bảng số liệu tách **ba** cột chứ không hai: *đã trả lời* / *chưa trả lời* / *không liên hệ được* (em chưa có tài khoản phụ huynh liên kết). Gộp hai cột sau là đọc một lớp chưa ai nhận được phiếu thành "không ai muốn học tiếp" rồi đóng oan.

Vài chốt khác, mỗi cái vá một lỗi đã đo được ở chỗ khác trong hệ thống:

- `UNIQUE (khao_sat_id, student_id)` ở cả hai nền, ghi bằng upsert: phụ huynh bấm hai lần vì mạng chậm mà thành hai dòng là số liệu sai — đúng lỗi khiến `CHO_PHEP_NHAP_HANG_LOAT` bị khoá tới giờ.
- `khao_sat_tra_loi` có khoá chính **một cột** (`id`): cơ chế phân trang của bản sao lưu đi theo `id`, khoá kép không qua được nó và bảng sẽ bị cắt im lặng ở trang đầu.
- Phiếu chỉ hiện cho em **đang giữ chỗ** ở lớp đó, và phụ huynh chỉ trả lời được cho **con mình** (`parentOwnsStudent`).
- Trạng thái thật đi theo **hạn trả lời**, không chỉ theo cờ trong bảng: giáo vụ mở phiếu rồi quên đóng là chuyện thường.
- Bấm "Có" **không** tạo đơn ngay. Đơn chỉ sinh ra khi nhà trường đã quyết mở khóa tiếp — phụ huynh còn đổi ý được tới hạn, và cổng này không có nút huỷ đơn cho phụ huynh.
- Thẻ khảo sát ở cổng phụ huynh **không phụ thuộc đợt đang mở**: đúng lúc cần hỏi thì đợt thường đã đóng và `/api/clubs` trả rỗng.

Quyền: màn số liệu mở cho `danh-muc` (giáo vụ có), và **không trả email phụ huynh** — địa chỉ liên hệ là phạm vi của quyền cao hơn.

Chưa làm: gửi email mời khảo sát và nhắc đóng phí, và nút quyết định tự dựng lớp khóa sau. Xem *Việc còn mở*.

## Thêm học sinh vào lớp từ màn Danh sách lớp CLB (10/11/2026)

Màn này trước đây **cố ý** không có nút thêm tay: thêm tay là đi vòng qua kiểm tra sĩ số lẫn bước thu phí, và chỗ đó không có đơn nào để đối chiếu. Nhà trường cần thêm bù những em đăng ký ngoài cổng, nên nút đã mở lại — nhưng đúng những lo ngại đó được trả lời:

- Thêm một em là **tạo một đơn thật**: có mã đơn, có nhật ký `ADD_STUDENT_TO_CLASS`, hiện trong danh sách lớp, trong báo cáo và trong cổng của phụ huynh em đó.
- Đi qua **cùng bộ luật** của cổng phụ huynh (`them-hoc-sinh-vao-lop.mjs`): trùng lớp, trùng khung giờ, sai khối, hạn mức số CLB mỗi đợt. Đơn đã huỷ không tính là trùng. Nhiều lớp của cùng một CLB vẫn chỉ tính một CLB.
- **Chặn khi lớp đã đủ sĩ số** — chặt hơn cả cổng phụ huynh, vốn chỉ đẩy sang danh sách chờ. Sĩ số cộng dồn trong một lượt, nên thêm 5 em vào lớp còn 2 chỗ thì em thứ ba trở đi bị chặn kèm lý do.
- **Hạ "ghi danh sẵn ngoài hệ thống" trong cùng giao dịch**, và chỉ cho em chưa từng có đơn ở lớp đó. Không hạ là sĩ số đếm hai lần; hạ cho em đã từng bị huỷ đơn là mở ra chỗ trống không có thật.
- Đơn gắn **một** phụ huynh, chọn theo thứ tự ổn định. Em chưa có tài khoản phụ huynh vẫn thêm được, nhưng giao diện báo rõ **gia đình em đó sẽ không thấy đơn trong cổng** (truy vấn của cổng lọc theo `parent_user_id`).

Trạng thái mặc định là **Đã đóng phí** (giữ chỗ ngay) kèm ô tích *Đã thu phí* tách riêng — trạng thái và việc đã thu tiền là hai chuyện.

Hai đường vào, cùng một nút Thêm và cùng bộ luật:

1. **Gõ tìm** mã học sinh, họ tên hoặc lớp hành chính (`GET /api/admin/tim-hoc-sinh?q=`). Chờ 300ms mới hỏi máy chủ: trên MySQL mỗi lượt tìm là một lượt giải mã cả bảng danh bạ.
2. **Chọn file .xlsx/.csv** có cột *Mã học sinh* hoặc *Họ và tên*. File đọc ngay trong trình duyệt, chỉ bảng ô chữ được gửi lên; việc dò cột nằm trọn ở máy chủ (`docKhoaTuBang`) để hai nơi không dò ra hai kết quả. Mã khớp chính xác trước, rồi mới tới họ tên bỏ dấu; **tên trùng nhiều em thì không chọn hộ**, báo ra để người vận hành tự chọn.

Quyền: `duyet-don` (quản trị trở lên) — cùng cap đang gác mọi thao tác tạo/đổi đơn. Giáo vụ không thấy nút này, và ô tìm học sinh **không** trả SĐT hay email phụ huynh. Xoá học sinh khỏi lớp thì vẫn không có: đường đúng vẫn là đổi trạng thái đơn.

## Xoá dữ liệu CLB để khai báo lại từ đầu

`xoa-du-lieu-clb.mjs` xoá đơn đăng ký → ca học → CLB, giữ nguyên danh bạ học sinh, tài khoản phụ huynh (kèm mật khẩu đã đặt), đợt đăng ký, tài khoản nhà trường và nhật ký.

```bash
node xoa-du-lieu-clb.mjs              # chỉ đếm và ghi tệp sao lưu, KHÔNG xoá
node xoa-du-lieu-clb.mjs --xoa-that   # xoá thật
```

Luôn ghi `data/sao-luu-truoc-khi-xoa-clb-<thời-gian>.json` trước khi xoá, chạy trong một giao dịch, và ghi nhật ký `WIPE_CATALOG`. Thư mục `data/` nằm trong `.gitignore`.

## Kết nối Google Sheets

Danh sách học sinh nằm ở **ba file riêng theo cấp học**, mỗi bộ phận giáo vụ giữ file của mình:

| Cấp học | Spreadsheet ID | Tab |
| --- | --- | --- |
| Tiểu học | `1h4UXgj7HXNEU6Gm1sTrEC-oZlJQC5Mc4i8QZjtSd38o` | gid `0` |
| THCS | `1dO1Y8wc3-XpeyrHCzblyCZ6jJKj40OpwAO2Bj6tirUo` | gid `0` |
| THPT | `1aGSuLq9sgbHDDn8KCABnTKlXQnsRZkLGUYaQ9jua5Ps` | gid `804479104` |

Service account: `nshm-sheet-reader@dkclb-2626f.iam.gserviceaccount.com` — cần được share **Viewer** trên cả ba file.

Tab được trỏ theo **gid** chứ không theo tên, vì tên tab hay bị đổi trong lúc dùng còn gid thì không đổi. Nếu không khai gid lẫn tên tab, hệ thống lấy tab hiển thị đầu tiên.

### Vì sao phải gộp ba file rồi mới đối chiếu

Em lớp 5 sang năm nằm ở file THCS và biến mất khỏi file Tiểu học. Nếu đồng bộ từng file rời rạc và coi "vắng mặt trong file này = nghỉ học", em đó sẽ bị vô hiệu hóa rồi tạo lại thành một người mới, mất hết liên kết phụ huynh và lịch sử đăng ký. Vì vậy hệ thống đọc cả ba file, gộp thành **một ảnh chụp duy nhất**, rồi mới so với cơ sở dữ liệu. Một phụ huynh có con ở hai cấp cũng được gộp về một tài khoản với đủ hai con.

### Ba lá chắn khi đánh dấu nghỉ học

Đánh dấu nghỉ học là thao tác nguy hiểm nhất trong toàn bộ luồng đồng bộ, nên có ba lớp chặn:

1. **Chỉ đánh dấu khi cả ba file đều đọc được.** Một file mất quyền chia sẻ hoặc đổi gid thì lần đồng bộ đó bỏ qua hoàn toàn phần nghỉ học và đếm riêng số em bị bỏ qua — hai file còn lại vẫn cập nhật bình thường.
2. **Danh sách tụt bất thường thì dừng hẳn** (`DIRECTORY_SNAPSHOT_SHRANK`, HTTP 409). Phải vượt **cả** ngưỡng tỉ lệ 20% **lẫn** 10 học sinh mới coi là sự cố: chỉ xét tỉ lệ thì nhóm nhỏ bị chặn oan mỗi lần đồng bộ, chỉ xét số lượng thì trường lớn mất cả trăm em vẫn lọt.
3. **Không bao giờ xóa bản ghi.** Học sinh nghỉ chỉ đổi `status` sang `inactive`; đơn đăng ký và lịch sử vẫn còn để đối soát.

Mã học sinh trùng giữa hai file được báo rõ (giữ bản gặp trước) chứ không ghi đè im lặng.

### Nhập file chỉ tạo mới, sửa liên hệ ở màn Thông tin học sinh (15/09/2026)

Nhập danh bạ từ file **chỉ thêm học sinh mới**. Em đã có mã trong hệ thống được bỏ qua và báo lại ở màn xem trước; tài khoản phụ huynh đã có **không bao giờ** bị file ghi (không đè email, không tạo lại SĐT cũ đã đổi). Riêng chế độ đối chiếu toàn trường (khoá sau `CHO_PHEP_DOI_CHIEU`) còn cập nhật lớp của em đã có, nhưng cũng không đụng liên hệ phụ huynh.

Sửa SĐT, email, họ tên phụ huynh ở menu **Thông tin học sinh** — chỉ quản trị (`thong-tin-hoc-sinh`), giáo vụ không vào. SĐT phụ huynh là số đăng nhập: đổi số là đổi số đăng nhập của tài khoản đó tại chỗ (giữ mật khẩu, các con, các đơn), bị chặn nếu số mới đã là tài khoản khác. Ô "số cũ sai người" xoá mật khẩu riêng và đăng xuất mọi thiết bị. "Thêm SĐT phụ huynh" gắn em vào tài khoản đã có hoặc tạo tài khoản mới (mật khẩu khởi tạo là chính số). Nhật ký chỉ ghi số đã che (`091****678`).

Đồng bộ Google Sheets vào hệ thống **đã khoá** (cả nút bấm tay lẫn lịch tự chạy) cho tới khi đặt `CHO_PHEP_DONG_BO_GOOGLE=1`; nút Kiểm tra kết nối vẫn dùng được.

### Tự đồng bộ và theo dõi

Lịch tự đồng bộ **mặc định TẮT** (`SHEETS_SYNC_INTERVAL_MINUTES` không đặt hoặc đặt 0). Đặt `SHEETS_SYNC_INTERVAL_MINUTES=15` nếu muốn máy chủ tự chạy 15 phút một lần. Bấm tay trong lúc lịch đang chạy thì cùng chờ lượt đó, không mở thêm một lượt ghi song song.

### Đối chiếu toàn trường — mặc định TẮT

Chế độ **đối chiếu** coi các file vừa nạp là TOÀN BỘ danh sách trường và đánh dấu nghỉ học những em vắng mặt. Từ khi nhà trường ngừng nuôi file Google Sheet và sửa thẳng trong phần mềm, chế độ này không còn việc gì để làm, mà nó lại là thao tác nguy hiểm nhất hệ thống — nên nó bị khoá sau biến môi trường `CHO_PHEP_DOI_CHIEU=1`.

Đã đo trên máy chủ thật, không phải suy đoán:

- Van co rút chỉ dừng khi tụt **quá 20%** VÀ thiếu **từ 10 em trở lên**. Với 4.445 em đang học, một lần bấm nhầm cho tới **889 em** nghỉ học mà không van nào chặn.
- Ô "sẽ cho nghỉ học" ở màn xem trước đếm bằng **hiệu số lượng**, không so mã học sinh — đã dựng được trường hợp màn hình ghi "Không em nào bị cho nghỉ học" rồi ghi xong thì 3 em vừa nhập biến mất thật.
- Em bị cho nghỉ thì mất khỏi cổng phụ huynh và phụ huynh không đăng ký tiếp được, **nhưng đơn đã đóng phí vẫn giữ chỗ trong lớp** — sai lệch im lặng ở cả hai đầu.

Bật lại thì sao lưu trước (`POST /api/admin/export/backup`). Nhập lại đúng em đó ở chế độ **bổ sung** phục hồi được id cũ, liên kết phụ huynh và đơn cũ.

Màn hình **Cấu hình & phân quyền → Google Sheets** hiện từng file kèm trạng thái đọc, tình trạng đồng bộ và kết quả lần chạy gần nhất. Trạng thái chuyển sang **quá hạn** khi đã quá ba chu kỳ không có lần nào thành công — bắt được cả trường hợp tác vụ nền chết mà không ném ra lỗi nào. Đây chính là thứ giữ cho một sự cố đồng bộ không nằm im hàng tuần.

Nút **Kiểm tra kết nối** chỉ đọc metadata, tiêu đề và tối đa 100 dòng mỗi file; không ghi và không sửa Google Sheet.

### Tài khoản phụ huynh sinh ra từ đồng bộ

Tài khoản PH mới lấy số điện thoại làm tên đăng nhập theo quy tắc `912345678` → `0912345678`, và **mật khẩu khởi tạo chính là số điện thoại đó**, bắt buộc đổi ngay lần đăng nhập đầu tiên (xem mục mật khẩu khởi tạo bên dưới). Các lần đồng bộ sau không đặt lại mật khẩu đã đổi.

### Biến môi trường

```text
GOOGLE_SHEETS_SOURCES           # JSON, ghi đè toàn bộ danh sách nguồn
GOOGLE_SHEETS_SERVICE_ACCOUNT   # email service account hiển thị trên giao diện
SHEETS_SYNC_INTERVAL_MINUTES    # chu kỳ tự đồng bộ, đặt 0 để tắt
CHO_PHEP_DONG_BO_GOOGLE         # 1 mới cho đồng bộ Google Sheets ghi vào hệ thống (mặc định khoá)
```

`GOOGLE_SHEETS_SOURCES` nhận nguyên đường dẫn dán từ thanh địa chỉ, không phải tự bóc mã file:

```json
[
  { "key": "tieuhoc", "label": "Tiểu học", "url": "https://docs.google.com/spreadsheets/d/…/edit?gid=0#gid=0" },
  { "key": "thcs", "label": "THCS", "url": "https://docs.google.com/spreadsheets/d/…/edit?gid=0#gid=0" },
  { "key": "thpt", "label": "THPT", "url": "https://docs.google.com/spreadsheets/d/…/edit?gid=804479104", "headerRow": 1 }
]
```

Cấu hình một file kiểu cũ (`GOOGLE_SHEETS_SPREADSHEET_ID` + `GOOGLE_SHEETS_TAB` + `GOOGLE_SHEETS_HEADER_ROW`) vẫn chạy được và sẽ được hiểu là một nguồn duy nhất.

Trên Vercel lịch tự đồng bộ không bật, vì mỗi request là một tiến trình riêng nên bộ hẹn giờ trong tiến trình không có tác dụng.

Để nút kiểm tra đọc được, service account phải được share Viewer trên **cả ba file** và runtime phải nhận danh tính ngắn hạn. Production đổi Vercel OIDC token thành access token Google qua Workload Identity Federation; không dùng khóa JSON dài hạn.

Trên máy phát triển, phương án an toàn là cài Google Cloud CLI rồi dùng service-account impersonation với credential ngắn hạn:

```powershell
gcloud auth application-default login --impersonate-service-account=nshm-sheet-reader@dkclb-2626f.iam.gserviceaccount.com --scopes=https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/spreadsheets.readonly
```

Tài khoản thực hiện lệnh cần quyền `Service Account Token Creator` trên service account. Khởi động lại ứng dụng sau khi xác thực xong.

## Dữ liệu cục bộ

- Backend mặc định là `sqlite`, phù hợp chạy nhanh và kiểm thử.
- File SQLite mặc định: `data/nshm-clubs.sqlite`.
- CSDL và dữ liệu mẫu được tạo tự động trong lần chạy đầu tiên.
- Các file SQLite đã được loại khỏi Git bằng `.gitignore`.
- Có thể chỉ định vị trí khác qua biến môi trường `DATA_FILE`.

## Kiểm thử

```powershell
node --test tests/api.test.mjs
```

Chạy toàn bộ:

```powershell
npm test
```

Bộ kiểm thử hiện bao phủ:

- Health check.
- Phạm vi dữ liệu phụ huynh-học sinh.
- Lọc điều kiện CLB theo khối, kể cả khối khai riêng cho từng ca.
- Chặn trùng lịch và trùng đúng một lớp với đăng ký hiện có. Một học sinh được học nhiều lớp của cùng một CLB (yêu cầu giáo vụ 11/09/2026). Chọn lớp trùng lịch với đơn chưa đóng phí thì phụ huynh đổi được ngay.
- Tạo đơn danh sách chờ.
- Dashboard và xác nhận phí của admin.
- Đọc dữ liệu danh mục: thứ, giờ (kể cả số thực của Excel), khối, học phí.
- Quản trị đợt: chặn mở hai đợt cùng lúc, chặn thời gian đóng trước thời gian mở, đóng đợt là ngừng nhận đơn ngay.
- Quản trị lớp: chặn trùng phòng, chặn hạ sĩ số dưới số chỗ đã dùng, chặn ngừng mở lớp đang có đơn.
- Nhập danh mục: rà soát trước khi ghi, gộp CLB nhiều ca, nhập lại cùng file thì cập nhật chứ không nhân đôi.
- Phân quyền: phụ huynh không đọc/ghi được API quản trị.

## Chạy bằng Docker

```powershell
docker compose up --build
```

Ứng dụng chạy tại `http://localhost:4173`; dữ liệu SQLite được lưu trong volume `nshm-club-data`.

## Cấu trúc dự án

```text
.
├── public/                       # Thư mục DUY NHẤT được phục vụ tĩnh ra Internet
│   ├── index.html                # Khung giao diện và đăng nhập
│   ├── styles.css                # Design system responsive
│   ├── app.js                    # Trạng thái UI và kết nối API
│   ├── sheet-reader.js           # Đọc .xlsx/.csv ngay trong trình duyệt
│   └── firebase-client.js        # Firebase Web app và Analytics
├── server.mjs                    # HTTP server, API, auth và rule engine
├── catalog-schema.mjs            # Chuẩn hóa/kiểm tra đợt, CLB, lớp và dữ liệu nhập
├── api/index.mjs                 # Vercel Function duy nhất cho toàn bộ API
├── firestore-store.mjs           # Google Cloud Firestore SDK phía backend
├── google-cloud-auth.mjs         # Vercel OIDC → Google Workload Identity
├── sheets-directory.mjs          # Connector Sheets chỉ đọc và kiểm tra mapping
├── firestore.rules               # Chặn truy cập dữ liệu trực tiếp từ client
├── tests/api.test.mjs            # Kiểm thử tích hợp API
├── tests/catalog-api.test.mjs    # Kiểm thử tích hợp quản trị danh mục
├── tests/catalog-schema.test.mjs # Kiểm thử chuẩn hóa dữ liệu danh mục
├── docs/TECHNICAL_ARCHITECTURE.md
├── BA_CAU_TRUC_HE_THONG_CLB.md
├── Dockerfile
└── docker-compose.yml
```

## Tài liệu

- [Cấu trúc nghiệp vụ BA](./BA_CAU_TRUC_HE_THONG_CLB.md)
- [Kiến trúc kỹ thuật](./docs/TECHNICAL_ARCHITECTURE.md)
- [Thiết kế đồng bộ Google Sheets an toàn](./docs/GOOGLE_SHEETS_SYNC_SECURITY.md)

## Chạy trên MySQL (máy chủ riêng)

Ngoài Firestore và SQLite, hệ thống chạy được trên MySQL 8.0 trở lên. Đây là nền dùng khi tự vận hành trên máy chủ của trường: không có hạn ngạch đọc/ghi theo ngày, dữ liệu nằm tại chỗ, sao lưu bằng `mysqldump`.

```powershell
$env:DATA_BACKEND="mysql"
$env:MYSQL_URL="mysql://nshm:mat-khau@127.0.0.1:3306/dkclb"
npm start
```

Bảng được tạo tự động theo `mysql-schema.sql` ngay lần chạy đầu. Dữ liệu mẫu **không** được tạo trừ khi đặt `NSHM_SEED_DEMO=1`, nên môi trường thật không bao giờ dính CLB minh họa.

MySQL còn chặt hơn Firestore ở khâu giữ chỗ: khi nhiều phụ huynh cùng giành chỗ cuối, giao dịch khóa dòng lớp bằng `SELECT ... FOR UPDATE` rồi mới đếm, nên số chỗ luôn tính từ dữ liệu thật và không cần bảng đếm riêng.

### Chuyển dữ liệu từ Firestore sang MySQL

1. Trên bản đang chạy, vào **Báo cáo & xuất file → Xuất toàn bộ dữ liệu** để tải file JSON.
2. Trên máy chủ mới, nạp file đó vào MySQL:

```bash
node backup-import.mjs NSHM_Clubs_backup_2026-08-21.json --url mysql://nshm:mat-khau@127.0.0.1:3306/dkclb
```

Script tự tạo bảng, nạp theo đúng thứ tự khóa ngoại, và **từ chối ghi đè** nếu cơ sở dữ liệu đích đã có dữ liệu (thêm `--replace` nếu thực sự muốn xóa sạch rồi nạp lại). Bản ghi trỏ tới dữ liệu không tồn tại — ví dụ đơn đăng ký của một lớp đã xóa — được bỏ qua và liệt kê ở cuối, thay vì làm hỏng cả lần nạp.

Số chỗ của từng lớp không được nạp vì MySQL tính trực tiếp từ đơn đăng ký; bộ kiểm thử có đối chiếu để chắc con số sau khi chuyển khớp với trước khi chuyển.

### Kiểm thử trên MySQL

Cùng một bộ kiểm thử nghiệp vụ chạy được trên cả hai nền. Trỏ `TEST_MYSQL_URL` vào một MySQL trống, mỗi file kiểm thử sẽ tự tạo và xóa database riêng:

```bash
TEST_MYSQL_URL="mysql://root@127.0.0.1:3306/" npm run test:mysql
```

Không đặt biến này thì `npm test` chạy trên SQLite và bỏ qua nhóm kiểm thử chuyển đổi dữ liệu.

## Mã hóa dữ liệu

Không có cấu hình nào là tuyệt đối an toàn. Mục tiêu cụ thể và kiểm chứng được của phần này là: **một bản sao cơ sở dữ liệu hoặc một file sao lưu rơi ra ngoài thì không đọc được nếu không có khóa**. Việc kẻ xấu chiếm được toàn quyền máy chủ vẫn là rủi ro còn lại, vì ứng dụng phải có khóa mới chạy được; rủi ro đó chỉ giảm bằng kỷ luật vận hành.

### File sao lưu

File sao lưu **luôn** được mã hóa. Người xuất đặt một mật khẩu tối thiểu 12 ký tự; dữ liệu được mã hóa **ngay trong trình duyệt** bằng AES-256-GCM với khóa dẫn xuất từ mật khẩu qua PBKDF2-SHA256 310.000 vòng, rồi mới ghi ra đĩa. Bản rõ không bao giờ nằm trên máy người dùng dưới dạng file.

Mất mật khẩu là mất luôn file sao lưu, không có đường khôi phục.

Khi nạp lại, script tự nhận biết tệp đã mã hóa:

```bash
BACKUP_PASSPHRASE="mat-khau-cua-ban" node backup-import.mjs ban-sao-luu.enc.json --url mysql://...
```

Nên dùng biến môi trường thay vì `--passphrase`, vì tham số dòng lệnh hiện ra trong danh sách tiến trình của máy chủ.

Cùng một module (`public/backup-crypto.mjs`) chạy ở cả trình duyệt lẫn Node, nên phần mã hóa lúc tải về và phần giải mã lúc nạp vào không thể lệch nhau, và kiểm thử chạy trong Node là kiểm thử đúng đoạn mã mà trình duyệt chạy.

### Khóa mã hóa dữ liệu

Sinh khóa mới:

```bash
node field-crypto.mjs --generate
```

Khóa dài 32 byte dạng base64, đặt vào `ENCRYPTION_KEY` hoặc lưu ở tệp riêng ngoài thư mục mã nguồn và trỏ tới bằng `ENCRYPTION_KEY_FILE`, với quyền NTFS chỉ cho tài khoản chạy dịch vụ đọc.

Từ khóa gốc, hệ thống dẫn xuất hai khóa con bằng HKDF: một khóa để mã hóa AES-256-GCM, và một khóa để sinh **chỉ mục mù** HMAC-SHA256. Chỉ mục mù là thứ cho phép vẫn tra cứu được theo số điện thoại mà không phải giải mã cả bảng, đồng thời không suy ngược ra bản rõ nếu không có khóa.

Mỗi lần mã hóa dùng IV ngẫu nhiên, nên cùng một cái tên ghi hai lần cho ra hai chuỗi khác nhau — nhìn vào cơ sở dữ liệu không biết được hai học sinh có trùng tên hay không.

**Đánh đổi cần biết:** khi mở MySQL Workbench, các cột đã mã hóa hiện ra chuỗi vô nghĩa. Muốn đọc dữ liệu thì phải qua ứng dụng.

### Những gì được mã hóa trong MySQL

Nền MySQL **bắt buộc** có khóa; không có trạng thái nửa vời kiểu "tưởng là đã mã hóa". Thiếu `ENCRYPTION_KEY` thì máy chủ dừng ngay khi khởi động kèm hướng dẫn sinh khóa.

| Dữ liệu | Trong cơ sở dữ liệu |
|---|---|
| Tên học sinh, ngày sinh, mã học sinh | Mã hóa |
| Số điện thoại / email tài khoản, tên hiển thị | Mã hóa |
| Cột tra cứu `account_index`, `code_index` | Chỉ mục mù HMAC, không suy ngược được |
| Khối, lớp hành chính | Để bản rõ |
| Danh mục CLB, lớp, đợt, đơn đăng ký, học phí | Để bản rõ |

Khối và lớp hành chính để bản rõ vì cần cho lọc theo khối và sắp xếp danh sách, và tự chúng không định danh được học sinh nào. Đây là đánh đổi có chủ ý, được ghi trong kiểm thử để người sau không nhầm là bỏ sót.

Vì bản mã thay đổi mỗi lần ghi, việc sắp xếp theo tên được làm sau khi giải mã chứ không dùng `ORDER BY`, và việc đồng bộ danh bạ so sánh trên bản rõ — nếu so trên bản mã thì lần đồng bộ nào cũng thấy "mọi bản ghi đều đổi" và ghi lại toàn bộ.

Cam kết này được kiểm chứng bằng `tests/mysql-encryption.test.mjs`: test truy vấn thẳng MySQL, quét toàn bộ nội dung mọi bảng và khẳng định không còn một mẩu thông tin cá nhân nào ở dạng đọc được — đúng góc nhìn của người cầm được tệp `mysqldump`.

## Sao lưu và xuất toàn bộ dữ liệu

Cổng Nhà trường → **Báo cáo & xuất file → Xuất toàn bộ dữ liệu**. Hệ thống tải về một file JSON chứa đủ mười nhóm dữ liệu: tài khoản, học sinh, liên kết phụ huynh–học sinh, đợt đăng ký, CLB, lớp, đơn đăng ký, yêu cầu hỗ trợ, nhật ký thao tác và bộ đếm chỗ.

Định dạng file **không phụ thuộc nền lưu trữ** (tên trường thống nhất kiểu camelCase), nên dùng được cho cả ba việc: sao lưu định kỳ, phương án xuất dữ liệu khẩn cấp, và chuyển hệ thống sang nền lưu trữ khác.

Hai điểm đáng lưu ý về cách làm:

- Xuất **theo từng trang** rồi ghép lại ngay trong trình duyệt, vì phản hồi của serverless function có giới hạn kích thước mà một trường vài nghìn học sinh thì thừa sức chạm trần.
- Việc ghi nhật ký thao tác là **không bắt buộc thành công**: xuất dữ liệu là thao tác chỉ đọc và phải chạy được cả khi cơ sở dữ liệu đang hết hạn ngạch ghi. Nếu không ghi được nhật ký, giao diện nói rõ điều đó thay vì im lặng.

File chứa thông tin cá nhân của học sinh và phụ huynh; chỉ lưu ở nơi an toàn của nhà trường.

## Hạn ngạch Cloud Firestore

Gói Firebase miễn phí (Spark) giới hạn khoảng **20.000 lượt ghi và 50.000 lượt đọc mỗi ngày**. Một lần đồng bộ danh bạ ghi mỗi học sinh, mỗi tài khoản phụ huynh và mỗi liên kết phụ huynh–học sinh, nên vài nghìn học sinh là đã dùng gần hết hạn mức ghi trong ngày. Khi hết hạn ngạch, các thao tác **ghi** bị từ chối trong khi **đọc** vẫn chạy — biểu hiện dễ gây hiểu nhầm nhất là phụ huynh nhập đúng mật khẩu nhưng không đăng nhập được, vì bước tạo phiên đăng nhập cần ghi.

Lúc đó hệ thống trả về thông báo *"Cơ sở dữ liệu đã dùng hết hạn ngạch trong ngày..."*. Hạn ngạch được đặt lại hằng ngày theo giờ Thái Bình Dương. Trước đợt đăng ký thật, nên chuyển dự án Firebase sang gói **Blaze (trả theo dùng)**: gói này giữ nguyên phần miễn phí và chỉ tính tiền phần vượt, vốn rất nhỏ ở quy mô một trường.

Đồng bộ chỉ ghi những bản ghi **thực sự thay đổi** so với dữ liệu đang có: chạy lại đúng một danh sách không đổi thì không tốn lượt ghi nào. Sau mỗi lần đồng bộ, hệ thống báo rõ đã ghi bao nhiêu bản ghi và bỏ qua bao nhiêu bản ghi không đổi, để theo dõi mức tiêu hạn ngạch.

## Tài khoản nhà trường

Cổng Nhà trường đăng nhập bằng Microsoft 365. **Chỉ những tài khoản đã được tạo sẵn trong hệ thống mới vào được.** Trước đây bất kỳ ai thuộc miền `hoangmaistarschool.edu.vn` đăng nhập là tự có một tài khoản quản trị toàn quyền, và vai trò đặt tay bị ép về `admin` ở mỗi lần người đó đăng nhập lại.

Người chưa được cấp tài khoản sẽ thấy đúng một câu trên màn hình đăng nhập:

> Tài khoản của bạn chưa được kích hoạt, liên hệ với bộ phận CNTT.

Mỗi lần từ chối đều được ghi vào nhật ký kèm email, để bộ phận CNTT biết ai đang cần cấp quyền mà chủ động liên hệ thay vì chờ người đó gọi tới.

### Ba mức quyền

| Vai trò | Làm được | Không làm được |
| --- | --- | --- |
| **Quản trị cao nhất** | Toàn quyền, gồm quản lý tài khoản nhà trường | — |
| **Quản trị vận hành** (`admin`) | Danh mục CLB, đợt đăng ký, duyệt đơn, đồng bộ danh bạ, xuất dữ liệu | Quản lý tài khoản nhà trường |
| **Giáo vụ** (`giaovu`) | Nhập danh mục CLB, xem báo cáo, tra cứu tài khoản phụ huynh, tải danh sách đăng ký để xếp lớp | Cấp lại mã kích hoạt, sao lưu toàn bộ CSDL, duyệt đơn, đồng bộ danh bạ, quản lý tài khoản |

### Vì sao giáo vụ tra cứu được nhưng không cấp lại được mã kích hoạt

Cấp lại mã kích hoạt **xoá mật khẩu riêng của phụ huynh** rồi trả mã mới cho người bấm nút. Ai làm được việc đó là đăng nhập được vào tài khoản phụ huynh và xem hồ sơ con họ, còn phụ huynh thật thì bị đá ra. Tệp cấp mã hàng loạt còn nặng hơn: nó chứa mã đăng nhập của cả 7.119 tài khoản.

Nên hai việc được tách làm hai quyền:

- **Tra cứu hỗ trợ** (giáo vụ): xem một tài khoản đang ở trạng thái nào — đang tắt, bị khoá tạm, chưa kích hoạt, đã có mật khẩu riêng, đã liên kết mấy học sinh. **Không đọc được mã.**
- **Cấp mã kích hoạt** (quản trị vận hành trở lên): cấp lại mã cho một phụ huynh, và xuất tệp mã hàng loạt.

Giáo vụ vẫn trả lời được "vì sao phụ huynh không đăng nhập được"; đến bước cần cấp mã thì chuyển cho quản trị vận hành.

Có hai thứ dễ bị gộp làm một nhưng khác hẳn nhau về mức nhạy cảm:

- **Danh sách đăng ký** (`registrations.csv`): mã đơn, tên học sinh, lớp hành chính, CLB, ca học, lịch, trạng thái, đã thu phí, học phí. Không số điện thoại phụ huynh, không ngày sinh, không mã học sinh. Đây là công cụ làm việc hằng ngày của giáo vụ để xếp lớp và cập nhật thông tin học sinh, nên giáo vụ tải được. Trang **Danh sách lớp CLB** dùng chính endpoint này với `?classId=<mã ca>` để tải danh sách một ca, và `?phamVi=giu-cho` (chỉ em đã đóng phí) hoặc `?phamVi=hieu-luc` (kèm đơn chưa đóng phí) để tệp khớp đúng chế độ đang hiện trên màn hình.
- **Sao lưu toàn bộ cơ sở dữ liệu**: gồm cả tài khoản phụ huynh và mã kích hoạt của họ. Chỉ quản trị vận hành trở lên.

Quyền kiểm tra theo **năng lực** chứ không theo tên vai trò: mỗi endpoint hỏi "thao tác này cần quyền gì". Nhờ vậy thêm một vai trò mới chỉ phải sửa ma trận trong `roles.mjs` thay vì rà lại hơn hai chục điểm kiểm tra rời rạc — kiểu sửa mà bỏ sót một chỗ là mở toang một cánh cửa. Giao diện cũng ẩn/hiện theo danh sách quyền do máy chủ trả về, không tự suy từ tên vai trò.

### SUPERADMIN_ACCOUNTS — đường cứu

```text
SUPERADMIN_ACCOUNTS=tuantm@hoangmaistarschool.edu.vn
```

Email trong danh sách này **luôn đăng nhập được**, kể cả khi chưa có bản ghi (khi đó tự tạo với quyền cao nhất) hoặc bản ghi đã bị vô hiệu hoá (khi đó tự bật lại).

Đây là lớp bảo hiểm **độc lập với dữ liệu**. Khi đã tắt việc tự tạo tài khoản, một bản ghi quản trị bị vô hiệu hoá nhầm sẽ khoá tất cả mọi người ra ngoài, và cách duy nhất còn lại là sửa trực tiếp trong MySQL. Biến môi trường không nằm trong cơ sở dữ liệu nên không thể bị chính hệ thống làm hỏng.

Ba điểm cần biết:

- Quyền cao nhất **chỉ** đến từ biến này, không cấp được từ giao diện. Một tài khoản bị chiếm cũng không thể tự nâng mình lên rồi khoá người khác ra ngoài.
- Tài khoản nằm trong danh sách này hiện là **Khoá bởi cấu hình máy chủ** trên màn hình quản lý: muốn đổi thì sửa biến môi trường rồi khởi động lại dịch vụ.
- Danh sách cứu **không** vượt qua được trường hợp email trùng một bản ghi phụ huynh. Tài khoản phụ huynh định danh bằng số điện thoại nên không thể trùng email thật; trùng được nghĩa là dữ liệu đã hỏng, và im lặng trao toàn quyền lúc đó là sai.

Quên đặt biến này thì máy chủ **cảnh báo to lúc khởi động nhưng vẫn chạy** — chặn khởi động là hạ luôn cổng đăng nhập của hàng nghìn phụ huynh chỉ vì một biến bị quên. Màn hình quản lý tài khoản cũng hiện cảnh báo khi danh sách rỗng.

### Màn hình quản lý

Cổng Nhà trường → **Tài khoản nhà trường** (chỉ quản trị cao nhất thấy mục này).

- Danh sách họ tên, email, vai trò, trạng thái, lần đăng nhập gần nhất; tìm theo tên hoặc email.
- Thêm thủ công: email bắt buộc thuộc miền của trường. Tài khoản mới ở trạng thái **chờ đăng nhập lần đầu** — người đó đăng nhập Microsoft 365 một lần là dùng được ngay, không cần cấp mật khẩu.
- Nhập hàng loạt từ tệp Excel/CSV ba cột (Email, Họ và tên, Vai trò): xem trước rồi mới ghi, còn dòng lỗi thì không ghi gì. Nhập lại đúng tệp đó không tạo thêm bản ghi nào.
- Vô hiệu hoá và kích hoạt lại. **Không xoá cứng bao giờ**: nhật ký thao tác trỏ tới người thực hiện, xoá bản ghi là mất dấu vết ai đã làm gì. Vô hiệu hoá sẽ cắt phiên đang mở ngay lập tức.
- Không tự vô hiệu hoá được tài khoản của chính mình.

Nhật ký ghi lại: tạo tài khoản, đổi vai trò, vô hiệu hoá, kích hoạt lại, và mọi lần đăng nhập bị từ chối.


## Mật khẩu khởi tạo của phụ huynh

**Mật khẩu lần đầu chính là số điện thoại** — trùng với tên tài khoản — và hệ thống bắt buộc đổi ngay ở lần đăng nhập đầu tiên.

Đây là quyết định của nhà trường, với đánh đổi đã biết rõ. Số điện thoại không phải bí mật: nó lưu hành trong nhóm lớp, nhóm Zalo, sổ liên lạc. Ai biết số của một phụ huynh đều đăng nhập được vào tài khoản đó **cho tới khi người đó đổi mật khẩu** — và phụ huynh không bao giờ đăng nhập thì cửa sổ đó mở vô thời hạn. Đổi lại, phát 7.119 mã giấy trước ngày mở đăng ký là bất khả thi về vận hành.

Ba lá chắn còn lại phải chắc, và đều có kiểm thử khoá riêng:

- **Bắt buộc đổi ngay lần đầu.** Chưa đổi thì không dùng được gì ngoài màn hình đổi mật khẩu.
- **Đặt mật khẩu riêng xong là lối vào bằng số điện thoại tắt hẳn.** Không còn hai cách vào song song.
- **Sai 5 lần thì khoá tạm 15 phút**, kể cả sau đó gõ đúng.

Mật khẩu khởi tạo **không lưu hash**: băm 7.119 tài khoản bằng scrypt ở mỗi lần đồng bộ sẽ mất hàng chục phút, mà lịch chạy 15 phút một lần. So khớp trực tiếp bằng `timingSafeEqual`, và số điện thoại vốn đã là tên tài khoản nên băm nó cũng không bảo vệ thêm được gì. Ngay khi phụ huynh đặt mật khẩu riêng, hệ thống lưu hash `scrypt` và nhánh so khớp trực tiếp tắt hẳn cho tài khoản đó.

### Khi phụ huynh quên mật khẩu

Cổng Nhà trường → **Cấu hình & phân quyền → Tra cứu tài khoản phụ huynh** → **Đặt lại về mật khẩu khởi tạo**. Mật khẩu trở về chính số điện thoại, khoá tạm được gỡ, và phụ huynh phải đổi ngay lần đăng nhập kế tiếp.

Quyền này thuộc nhóm **cấp mã kích hoạt** (quản trị vận hành trở lên), không phải nhóm tra cứu — vì đặt lại sẽ xoá mật khẩu riêng của phụ huynh, tức là quyền đăng nhập thay họ.

### Mã kích hoạt — phương án thay thế, không còn là mặc định

Hệ thống vẫn cấp được **mã kích hoạt ngẫu nhiên** 8 ký tự (dạng `ABCD-EFGH`, bảng chữ cái bỏ `0/O` và `1/I/L` để không đọc nhầm trên giấy) qua **Cấp & in mã kích hoạt**. Dùng khi nhà trường muốn onboarding chặt hơn cho một nhóm nào đó.

Hai điều cần biết:

- Tài khoản đã có mã thì **chấp nhận cả mã lẫn số điện thoại**. Cấp mã là thêm một cách vào, không phải đóng cách cũ — vì số điện thoại là mức bảo mật sàn mà nhà trường đã chọn.
- **Đặt lại về mật khẩu khởi tạo sẽ xoá mã**, để một tài khoản chỉ còn đúng một lối vào.

Mã **không bao giờ** được ghi vào nhật ký thao tác, vì nhật ký nằm trong bản sao lưu xuất ra ngoài. Có kiểm thử khoá điều này.

## Phụ huynh không đăng nhập được

Cổng Nhà trường → **Cấu hình & phân quyền → Tra cứu tài khoản phụ huynh**. Nhập số điện thoại rồi bấm Tra cứu. Màn hình trả lời ba câu hỏi cùng lúc:

1. **Hệ thống đã có bao nhiêu tài khoản phụ huynh và lần đồng bộ gần nhất là khi nào.** Nếu hiện `Chưa từng chạy` thì chưa có tài khoản phụ huynh nào — cần chạy đồng bộ từ Google Sheets trước.
2. **Số này đã có tài khoản chưa.** Chưa có thường là do số chưa nằm trong Sheet, nằm ở cột không được nhận diện, hoặc được thêm vào Sheet sau lần đồng bộ gần nhất. Chạy lại đồng bộ là đủ.
3. **Nếu đã có tài khoản** thì đang ở trạng thái nào: chưa dùng mã kích hoạt (màn hình hiện luôn mã đó dạng `ABCD-EFGH` để đọc lại cho phụ huynh), đã đổi mật khẩu riêng, đang bị tạm khóa 15 phút do sai 5 lần, hay đã bị tắt. Kèm danh sách học sinh đã liên kết.

Khi phụ huynh quên mật khẩu, bấm **Cấp mã kích hoạt mới**: hệ thống sinh một mã dùng một lần, xóa mật khẩu cũ, gỡ khóa tạm, và phụ huynh bắt buộc đặt mật khẩu riêng ngay lần đăng nhập kế tiếp. Mã cũ hết hiệu lực ngay. Quản trị không tự đặt mật khẩu và hệ thống không bao giờ hiển thị mật khẩu hiện tại. Thao tác ghi audit log kèm người thực hiện, nhưng **không ghi mã** vì nhật ký nằm trong bản sao lưu xuất ra ngoài.

## Khi sửa tệp trong `public/` (không còn phải làm gì)

`index.html` được phục vụ với `Cache-Control: no-cache` nên luôn tải bản mới, còn `app.js`, `styles.css` và logo thì trình duyệt giữ lại. Trước đây phải tự tay nâng `?v=` trong `index.html` mỗi lần sửa — và đã quên một lần, khiến người dùng thấy CSS cũ không có quy tắc cho logo (ảnh hiện ở kích thước gốc 1746px) cùng với `app.js` cũ còn hiển thị câu đã xoá.

Nay máy chủ tự thay `?v=` bằng **vân tay nội dung của chính tệp đó** khi phục vụ `index.html`. Sửa tệp nào thì chỉ tệp đó được làm mới; các tệp còn lại giữ nguyên cache. Giá trị `?v=` viết trong `index.html` chỉ là chỗ giữ chỗ, không cần cập nhật.

Kiểm chứng bằng `tests/cache-bust.test.mjs`.

## Ranh giới tệp công khai

Chỉ thư mục `public/` được phục vụ ra Internet. `vercel.json` khai báo `"outputDirectory": "public"`, và server local cũng chỉ đọc tệp trong thư mục đó theo một danh sách trắng.

Mọi thứ ngoài `public/` — mã nguồn backend `.mjs`, `firestore.rules`, `package.json`, tài liệu BA nội bộ — **không** được truy cập qua HTTP. Khi thêm tệp giao diện mới, đặt vào `public/` và bổ sung tên tệp vào `PUBLIC_FILES` trong `server.mjs`; bộ kiểm thử có một test chặn hồi quy cho ranh giới này.

## Giới hạn MVP

- Chưa gửi OTP, email, SMS hoặc Zalo thật.
- Chưa tích hợp cổng thanh toán hay hệ thống kế toán/SIS.
- Đã có CRUD cho đợt/CLB/lớp; chưa có CRUD cho tài khoản và phân quyền theo vai trò chi tiết (hiện chỉ hai vai trò `parent` và `admin`).
- Chưa có luồng đổi/hủy đơn, tự động gọi danh sách chờ khi có chỗ trống, khóa và xuất danh sách chính thức.
- Trang Đối soát phí và Báo cáo vẫn là giao diện minh họa; mới có xác nhận phí từng đơn và xuất CSV.
- SQLite chỉ dùng cho demo local và kiểm thử; Production dùng Firestore phân tán.
- Chưa có bước duyệt thay đổi dữ liệu theo từng dòng trước khi đồng bộ hàng loạt từ Sheet.
