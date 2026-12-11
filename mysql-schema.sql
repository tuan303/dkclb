-- Schema MySQL cho NSHM Clubs. Yêu cầu MySQL 8.0 trở lên (dùng kiểu JSON và CTE).
--
-- Hai quyết định thiết kế cần nói rõ:
--
-- 1) Mọi mốc thời gian lưu dạng chuỗi ISO 8601 UTC (VARCHAR) chứ không dùng DATETIME.
--    Toàn bộ nghiệp vụ đang so sánh thời gian bằng so sánh chuỗi (hạn đóng đợt, hạn
--    phiên đăng nhập, khóa tạm 15 phút). Giữ nguyên kiểu chuỗi thì hành vi giống hệt
--    các nền lưu trữ khác và không phát sinh lỗi lệch múi giờ khi đổi cấu hình máy chủ.
--
-- 2) Không có bảng đếm chỗ riêng. Firestore cần bảng đếm vì không truy vấn tổng hợp
--    được trong giao dịch; MySQL khóa được dòng lớp bằng SELECT ... FOR UPDATE rồi
--    đếm trực tiếp, nên số chỗ luôn khớp với dữ liệu thật, không thể lệch.
--
-- 3) Các cột chứa thông tin cá nhân được ứng dụng mã hóa trước khi ghi, nên trong
--    cơ sở dữ liệu chúng là chuỗi vô nghĩa. Vì mỗi lần mã hóa dùng IV ngẫu nhiên,
--    không thể tra cứu trực tiếp trên các cột đó; việc tra cứu đi qua các cột
--    *_index chứa chỉ mục mù HMAC, cố định theo giá trị nhưng không suy ngược được.
--    Cột mã hóa rộng hơn hẳn bản rõ vì mang thêm IV, thẻ xác thực và phần base64.

CREATE TABLE IF NOT EXISTS users (
  id                    VARCHAR(64)  NOT NULL,
  account               VARCHAR(512) NOT NULL,
  account_index         VARCHAR(190) NOT NULL,
  display_name          VARCHAR(768) NOT NULL,
  email                 VARCHAR(512)     NULL,
  role                  VARCHAR(16)  NOT NULL,
  password_salt         VARCHAR(64)      NULL,
  password_hash         VARCHAR(191)     NULL,
  activation_code       VARCHAR(512)     NULL,
  auth_provider         VARCHAR(24)  NOT NULL DEFAULT 'local',
  microsoft_object_id   VARCHAR(64)      NULL,
  must_change_password  TINYINT(1)   NOT NULL DEFAULT 0,
  login_failures        INT          NOT NULL DEFAULT 0,
  locked_until          VARCHAR(32)      NULL,
  active                TINYINT(1)   NOT NULL DEFAULT 1,
  created_at            VARCHAR(32)  NOT NULL,
  last_login_at         VARCHAR(32)      NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_account_index (account_index),
  UNIQUE KEY uk_users_microsoft_object_id (microsoft_object_id),
  KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS students (
  id            VARCHAR(64)  NOT NULL,
  code          VARCHAR(512) NOT NULL,
  code_index    VARCHAR(190) NOT NULL,
  name          VARCHAR(768) NOT NULL,
  date_of_birth VARCHAR(256)     NULL,
  grade         INT          NOT NULL,
  homeroom      VARCHAR(64)  NOT NULL,
  level         VARCHAR(64)  NOT NULL,
  status        VARCHAR(24)  NOT NULL DEFAULT 'active',
  PRIMARY KEY (id),
  UNIQUE KEY uk_students_code_index (code_index),
  KEY idx_students_grade (grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS parent_students (
  parent_user_id VARCHAR(64) NOT NULL,
  student_id     VARCHAR(64) NOT NULL,
  relationship   VARCHAR(32) NOT NULL,
  PRIMARY KEY (parent_user_id, student_id),
  KEY idx_parent_students_student (student_id),
  CONSTRAINT fk_parent_students_user    FOREIGN KEY (parent_user_id) REFERENCES users(id)    ON DELETE CASCADE,
  CONSTRAINT fk_parent_students_student FOREIGN KEY (student_id)     REFERENCES students(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS registration_periods (
  id                       VARCHAR(64)  NOT NULL,
  name                     VARCHAR(190) NOT NULL,
  school_year              VARCHAR(32)  NOT NULL,
  term                     VARCHAR(64)  NOT NULL,
  open_at                  VARCHAR(32)  NOT NULL,
  close_at                 VARCHAR(32)  NOT NULL,
  status                   VARCHAR(16)  NOT NULL,
  max_clubs_per_student    INT          NOT NULL DEFAULT 3,
  note                     VARCHAR(500)     NULL,
  updated_at               VARCHAR(32)      NULL,
  PRIMARY KEY (id),
  KEY idx_periods_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clubs (
  id          VARCHAR(64)  NOT NULL,
  code        VARCHAR(64)  NOT NULL,
  name        VARCHAR(190) NOT NULL,
  category    VARCHAR(64)  NOT NULL,
  description TEXT             NULL,
  emoji       VARCHAR(16)      NULL,
  visual      VARCHAR(16)  NOT NULL DEFAULT 'life',
  grades      JSON         NOT NULL,
  sort_order  INT          NOT NULL DEFAULT 0,
  active      TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_clubs_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Danh mục khai báo "Nhóm môn": Thể thao, Nghệ thuật, Kỹ năng & Công nghệ, Học thuật.
--
-- Bảng này nằm TRÊN dữ liệu chữ sẵn có chứ không thay thế nó: clubs.category vẫn là
-- chữ, vì cổng phụ huynh lọc theo chữ, Dashboard gom theo chữ, và file Excel nhập vào
-- cũng mang chữ. Đổi tên nhóm ở đây sẽ ghi chữ mới xuống từng dòng clubs.
--
-- UNIQUE đặt trên name_key (tên đã bỏ dấu, chỉ còn a-z0-9 và dấu cách) chứ KHÔNG đặt
-- trên name: mọi bảng ở đây dùng COLLATE utf8mb4_unicode_ci, vốn không phân biệt dấu
-- lẫn hoa thường, nên UNIQUE trên name tiếng Việt sẽ chặn nhầm cả những tên khác nhau
-- thật sự. name_key chỉ có ASCII nên so trên nó cho cùng kết quả ở MySQL và SQLite.
CREATE TABLE IF NOT EXISTS club_categories (
  id         VARCHAR(64)  NOT NULL,
  name       VARCHAR(190) NOT NULL,
  name_key   VARCHAR(190) NOT NULL,
  emoji      VARCHAR(16)      NULL,
  sort_order INT          NOT NULL DEFAULT 0,
  active     TINYINT(1)   NOT NULL DEFAULT 1,
  updated_at VARCHAR(32)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_club_categories_name_key (name_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS club_classes (
  id              VARCHAR(64)  NOT NULL,
  code            VARCHAR(64)  NOT NULL DEFAULT '',
  club_id         VARCHAR(64)  NOT NULL,
  period_id       VARCHAR(64)  NOT NULL,
  name            VARCHAR(120) NOT NULL DEFAULT '',
  day_of_week     TINYINT      NOT NULL,
  start_time      CHAR(5)      NOT NULL,
  end_time        CHAR(5)      NOT NULL,
  schedule_label  VARCHAR(120) NOT NULL,
  grades          JSON         NOT NULL,
  room            VARCHAR(120) NOT NULL,
  teacher_phone   VARCHAR(40)  NOT NULL DEFAULT '',
  teacher         VARCHAR(160) NOT NULL,
  capacity        INT          NOT NULL,
  min_capacity    INT          NOT NULL DEFAULT 0,
  enrolled_base   INT          NOT NULL DEFAULT 0,
  fee             INT          NOT NULL DEFAULT 0,
  hoc_lieu        INT          NOT NULL DEFAULT 0,
  so_buoi         INT          NOT NULL DEFAULT 0,
  dang_tuyen      TINYINT(1)   NOT NULL DEFAULT 1,
  nguong_sap_du   INT          NOT NULL DEFAULT 3,
  waitlist_enabled TINYINT(1)  NOT NULL DEFAULT 1,
  sort_order      INT          NOT NULL DEFAULT 0,
  active          TINYINT(1)   NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  KEY idx_club_classes_club (club_id),
  KEY idx_club_classes_period (period_id),
  CONSTRAINT fk_club_classes_club   FOREIGN KEY (club_id)   REFERENCES clubs(id),
  CONSTRAINT fk_club_classes_period FOREIGN KEY (period_id) REFERENCES registration_periods(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Phiếu khảo sát "con có học tiếp khóa sau không", MỘT phiếu cho MỘT lớp.
--
-- Nhà trường chốt quyết định theo TỪNG LỚP (10/12/2026), nên UNIQUE trên class_id:
-- mở khảo sát hai lần cho một lớp là hai bộ số liệu cho cùng một quyết định.
--
-- si_so_toi_thieu / si_so_toi_da CHỤP LẠI lúc mở khảo sát, không đọc sống từ
-- club_classes: giáo vụ sửa lớp giữa chừng thì ngưỡng đổi dưới chân người đang quyết
-- định, giống lý do registrations chụp fee_snapshot.
CREATE TABLE IF NOT EXISTS khao_sat (
  id              VARCHAR(64)  NOT NULL,
  class_id        VARCHAR(64)  NOT NULL,
  period_id       VARCHAR(64)  NOT NULL,
  period_sau      VARCHAR(64)      NULL,
  class_id_sau    VARCHAR(64)      NULL,
  si_so_toi_thieu INT          NOT NULL DEFAULT 0,
  si_so_toi_da    INT          NOT NULL DEFAULT 0,
  mo_luc          VARCHAR(32)      NULL,
  dong_luc        VARCHAR(32)      NULL,
  trang_thai      VARCHAR(16)  NOT NULL DEFAULT 'nhap',
  ket_cuc         VARCHAR(24)  NOT NULL DEFAULT 'chua-quyet',
  quyet_dinh_luc  VARCHAR(32)      NULL,
  ghi_chu         VARCHAR(500)     NULL,
  created_at      VARCHAR(32)  NOT NULL,
  updated_at      VARCHAR(32)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_khao_sat_lop (class_id),
  CONSTRAINT fk_khao_sat_lop FOREIGN KEY (class_id) REFERENCES club_classes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Câu trả lời của phụ huynh. UNIQUE (khao_sat_id, student_id) vì bấm hai lần (mạng
-- chậm) mà thành hai dòng là số liệu quyết định khai giảng sai — đúng lỗi đã đo được
-- ở đường nhập hàng loạt và khiến nó bị khoá tới giờ.
--
-- Có cột id một mình làm khoá chính: cơ chế phân trang của bản sao lưu đi theo id,
-- khoá kép không qua được nó và bảng sẽ bị cắt im lặng ở trang đầu.
CREATE TABLE IF NOT EXISTS khao_sat_tra_loi (
  id              VARCHAR(64)  NOT NULL,
  khao_sat_id     VARCHAR(64)  NOT NULL,
  student_id      VARCHAR(64)  NOT NULL,
  registration_id VARCHAR(64)      NULL,
  parent_user_id  VARCHAR(64)      NULL,
  tra_loi         VARCHAR(16)  NOT NULL,
  ghi_chu         VARCHAR(500)     NULL,
  luc             VARCHAR(32)  NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_ks_tra_loi (khao_sat_id, student_id),
  KEY idx_ks_tra_loi_ks (khao_sat_id),
  CONSTRAINT fk_ks_tra_loi_ks FOREIGN KEY (khao_sat_id) REFERENCES khao_sat(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS registrations (
  id                VARCHAR(64)  NOT NULL,
  group_id          VARCHAR(64)  NOT NULL,
  student_id        VARCHAR(64)  NOT NULL,
  parent_user_id    VARCHAR(64)      NULL,
  class_id          VARCHAR(64)  NOT NULL,
  period_id         VARCHAR(64)      NULL,
  status            VARCHAR(24)  NOT NULL,
  fee_snapshot      INT          NOT NULL DEFAULT 0,
  fee_paid          TINYINT(1)   NOT NULL DEFAULT 0,
  schedule_snapshot VARCHAR(120) NOT NULL,
  terms_accepted_at VARCHAR(32)      NULL,
  created_at        VARCHAR(32)  NOT NULL,
  updated_at        VARCHAR(32)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_registrations_student (student_id),
  KEY idx_registrations_class (class_id),
  KEY idx_registrations_parent (parent_user_id),
  KEY idx_registrations_period (period_id),
  KEY idx_registrations_status (status),
  CONSTRAINT fk_registrations_student FOREIGN KEY (student_id) REFERENCES students(id),
  CONSTRAINT fk_registrations_class   FOREIGN KEY (class_id)   REFERENCES club_classes(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS support_requests (
  id              VARCHAR(64) NOT NULL,
  parent_user_id  VARCHAR(64) NOT NULL,
  registration_id VARCHAR(64)     NULL,
  topic           VARCHAR(190) NOT NULL,
  message         TEXT        NOT NULL,
  status          VARCHAR(24) NOT NULL DEFAULT 'open',
  created_at      VARCHAR(32) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_support_parent (parent_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token      CHAR(64)    NOT NULL,
  user_id    VARCHAR(64) NOT NULL,
  expires_at VARCHAR(32) NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (token),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS oauth_states (
  state         VARCHAR(128) NOT NULL,
  nonce         VARCHAR(128) NOT NULL,
  code_verifier VARCHAR(190) NOT NULL,
  expires_at    VARCHAR(32)  NOT NULL,
  created_at    VARCHAR(32)  NOT NULL,
  PRIMARY KEY (state),
  KEY idx_oauth_states_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id            VARCHAR(64)  NOT NULL,
  actor_user_id VARCHAR(64)      NULL,
  action        VARCHAR(64)  NOT NULL,
  entity_type   VARCHAR(64)  NOT NULL,
  entity_id     VARCHAR(128) NOT NULL,
  before_json   JSON             NULL,
  after_json    JSON             NULL,
  reason        VARCHAR(500)     NULL,
  created_at    VARCHAR(32)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_audit_action (action),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Số điện thoại phụ huynh đã bị đổi đi ở màn Thông tin học sinh (15/09/2026). Chỉ giữ
-- CHỈ MỤC MÙ, không giữ số: đủ để lượt nhập file nhận ra "số này đã bị đổi đi" mà không
-- tạo lại tài khoản cho người cầm số cũ. Đổi sang hoặc thêm lại chính số đó thì xoá dòng.
CREATE TABLE IF NOT EXISTS retired_parent_phones (
  account_index VARCHAR(190) NOT NULL,
  created_at    VARCHAR(32)  NOT NULL,
  PRIMARY KEY (account_index)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
